import { address, engines, type Engine, type Page } from "../machine/navigation.ts"
import { HOME } from "../machine/paths.ts"

// A narrow data format shared by the browser cache and private sync service.
// No shell commands, launch arguments, DOM, cookies, Tailscale keys or callbacks.
export const kinds=["terminal","files","web","packages","access","editor","blood","guide","system","settings","browser","switchblade","linux"] as const
export type Kind=typeof kinds[number]
export type Snap="left"|"right"|"tl"|"tr"|"bl"|"br"
export type Folder={path:string;grid:boolean;hidden:boolean;sort:"name"|"size"|"modified"}
export type DocumentView={path:string;folder:string;draft?:string;original?:string;wrap:boolean;cursor:number;crlf?:boolean;copy?:boolean}
export type BrowserView={pages:Page[];index:number;engine:Engine}
export type LauncherView={
  page:"search"|"plugins"|"edit";query?:string;source?:string;editing?:string;module?:"pick"|"removed"
}
export type Content={
  launcher?:LauncherView;program?:string
  folder?:Folder;document?:DocumentView;browser?:BrowserView;section?:string;query?:string;topic?:number
  tabs?:number;tab?:number;console?:boolean;port?:number;path?:string;running?:boolean
}
export type Frame={x:number;y:number;w:number;h:number;max:boolean;min:boolean;snap:Snap|null}
export type SavedWindow={app:Kind;frame:Frame;data:Content}
export type Workspace={version:1;guest:string;updated:number;windows:SavedWindow[];pins?:string[];names?:Record<string,string>}

export const MAX_TEXT=2*1024*1024
export const MAX_WINDOWS=40
export const MAX_DESKTOP=12*1024*1024
const tiles=new Set(["left","right","tl","tr","bl","br"])
const integer=(n:unknown,min:number,max:number,fallback:number)=>
  typeof n==="number"&&Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):fallback
const path=(p:unknown)=>typeof p==="string"&&p.startsWith("/")&&p.length<=4096&&!/[\0\r\n]/.test(p)&&!p.split("/").includes("..")?p:""
const safeFolder=(s:string)=>s===HOME||s.startsWith(HOME+"/")&&!s.includes("/.")
const small=(s:unknown,size=120)=>typeof s==="string"&&s.length<=size&&!s.includes("\0")?s:""
const isRecord=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v)
const slug=(s:unknown):s is string=>typeof s==="string"&&/^[a-z0-9][a-z0-9:_./-]{0,79}$/i.test(s)
const member=<T extends string>(s:unknown,list:readonly T[]):s is T=>typeof s==="string"&&list.includes(s as T)
function browserPage(p:unknown):Page {
  if(isRecord(p)) {
    if(p.kind==="results"&&(p.engine==="Wikipedia"||p.engine==="npm")&&small(p.query,512))
      return {kind:"results",engine:p.engine,query:String(p.query)}
    if(p.kind==="site"&&typeof p.url==="string"&&p.url.startsWith("https://")){
      try{
        const parsed=address(p.url)
        if(parsed.kind==="site"&&new URL(parsed.url).origin!==globalThis.location?.origin)return parsed
      }catch{/* An invalid or credential-bearing URL becomes a start page. */}
    }
  }
  return {kind:"home"}
}
function cleanData(app:Kind,value:unknown):Content {
  const d=isRecord(value)?value:{}
  if(app==="linux"&&typeof d.program==="string"&&/^[a-z0-9][a-z0-9_-]{0,47}$/.test(d.program))return {program:d.program}
  if(app==="files"&&isRecord(d.folder)){
    const f=d.folder
    return {folder:{path:path(f.path)||HOME,grid:f.grid!==false,hidden:f.hidden===true,sort:f.sort==="size"||f.sort==="modified"?f.sort:"name"}}
  }
  if(app==="editor"&&isRecord(d.document)){
    const doc=d.document
    const v:DocumentView={path:path(doc.path),folder:path(doc.folder)||HOME,wrap:doc.wrap!==false,cursor:integer(doc.cursor,0,MAX_TEXT,0),crlf:doc.crlf===true}
    if(typeof doc.draft==="string"&&doc.draft.length<=MAX_TEXT){
      v.draft=doc.draft
      if(typeof doc.original==="string"&&doc.original.length<=MAX_TEXT)v.original=doc.original
      if(doc.copy===true)v.copy=true
    }
    return {document:v}
  }
  if(app==="web"&&isRecord(d.browser)){
    const b=d.browser
    const pages=Array.isArray(b.pages)&&b.pages.length?b.pages.slice(0,24).map(browserPage):[{kind:"home"} as const]
    return {browser:{pages,index:integer(b.index,0,pages.length-1,0),engine:member(b.engine,engines)?b.engine:"Web"}}
  }
  if(app==="switchblade"&&isRecord(d.launcher)){
    const s=d.launcher
    const v:LauncherView={page:s.page==="edit"||s.page==="plugins"?s.page:"search",query:small(s.query,230)}
    if(v.page==="edit"){
      if(typeof s.source==="string"&&s.source.length<=65536&&!s.source.includes("\0"))v.source=s.source
      if(typeof s.editing==="string"&&/^[a-f0-9]{64}$/.test(s.editing))v.editing=s.editing
      if(s.module==="pick"||s.module==="removed")v.module=s.module
    }
    return {launcher:v}
  }
  if(app==="packages")return {section:member(d.section,["all","installed","packages","run"] as const)?d.section:"discover",query:small(d.query,256)}
  if(app==="guide")return {topic:integer(d.topic,0,30,0)}
  if(app==="settings"||app==="system")return {section:small(d.section)}
  if(app==="terminal")return {console:d.console===true,tabs:integer(d.tabs,1,10,1),tab:integer(d.tab,0,9,0)}
  if(app==="blood")return {running:d.running===true}
  if(app==="browser")return {port:integer(d.port,1,65535,8000),path:path(d.path)||"/"}
  return {}
}
export function parseWorkspace(input:unknown,guest:string):Workspace|null {
  if(!isRecord(input)||input.version!==1||input.guest!==guest||!Array.isArray(input.windows)||input.windows.length>MAX_WINDOWS)return null
  const windows:SavedWindow[]=[]
  let terminals=0,hasConsole=false
  for(const win of input.windows) {
    if(!isRecord(win)||!member(win.app,kinds)||!isRecord(win.frame))continue
    const f=win.frame
    const app=win.app
    const data=cleanData(app,win.data)
    if(app==="linux"){
      if(!data.program||windows.some(w=>w.app==="linux"&&w.data.program===data.program))continue
    }else if(app!=="editor"&&app!=="terminal"&&windows.some(w=>w.app===app))continue
    if(app==="terminal"){
      if(data.console&&hasConsole)continue
      if(data.console)hasConsole=true
      else if(terminals>=9)continue
      data.tabs=Math.min(data.tabs||1,9-terminals+Number(data.console))
      terminals+=data.tabs-Number(data.console)
    }
    windows.push({app,frame:{
      x:integer(f.x,-16384,16384,12),y:integer(f.y,0,16384,20),w:integer(f.w,128,16384,760),h:integer(f.h,96,16384,480),
      max:f.max===true,min:f.min===true,snap:typeof f.snap==="string"&&tiles.has(f.snap)?f.snap as Snap:null,
    },data})
  }
  if(!windows.length)return null
  const prefs:Partial<Pick<Workspace,"pins"|"names">>={}
  if(Array.isArray(input.pins))prefs.pins=[...new Set(input.pins.filter(slug))].slice(0,80)
  if(isRecord(input.names))prefs.names=Object.fromEntries(Object.entries(input.names).filter(([k,v])=>slug(k)&&small(v,36)).slice(0,24).map(([k,v])=>[k,String(v)]))
  return {version:1,guest,updated:integer(input.updated,1,Number.MAX_SAFE_INTEGER,1),windows,...prefs}
}

// The cross-device format is more restrictive than local crash recovery.
// Only public folder names, layout, pins and optionally unsaved editor buffers.
// Never turn a remote path into a request to read or overwrite a local file.
export function portable(workspace:Workspace,includeDrafts:boolean):Workspace{
  return {...workspace,windows:workspace.windows.map(w=>{
    const data={...w.data}
    if(data.folder&&!safeFolder(data.folder.path))data.folder={...data.folder,path:HOME,hidden:false}
    if(data.document){
      const d=data.document
      data.document={path:"",folder:HOME,wrap:d.wrap,cursor:d.cursor}
      if(includeDrafts&&d.draft!==undefined&&safeFolder(d.folder)&&(!d.path||safeFolder(d.path))){
        data.document.draft=d.draft
        data.document.copy=true
      }
    }
    // Leave out page history, search terms, ports and URL parameters.
    delete data.launcher;delete data.browser;delete data.query;delete data.port;delete data.path
    if(w.app==="blood")data.running=false
    return {...w,data}
  })}
}

// Normalize property order and defaults before comparing a live capture with
// the same desktop read back from a different device or a browser journal.
export function syncPayload(w:Workspace,includeDrafts:boolean){
  const copy=parseWorkspace(w,w.guest)
  if(!copy)throw Error("The desktop cannot be shared in its current format.")
  return portable(copy,includeDrafts)
}
export function hasDrafts(workspace:Workspace){
  return workspace.windows.some(w=>hasDraft(w.data))
}
export function hasDraft(data:Content){
  return data.document?.draft!==undefined||data.launcher?.source!==undefined
}
