import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Check, ChevronRight, Code2, Download, File, FileCode, FilePlus2, FileText,
  Folder, FolderPlus, HardDrive, Home, Image, LayoutGrid, Link2, List, Pencil, Play, RefreshCw,
  Search, SquareTerminal, Trash2, Upload, X,
} from "lucide-react"
import { useWindowData } from "../session/content"
import type { Folder as FolderView } from "../session/model"
import { checkTransfer } from "../machine/exchange.ts"
import { wm } from "@uk/wm.ts"
import { Menu, type MenuEntry } from "@uk/components/Menu.tsx"
import { Pixel } from "../desktop/Pixel"
import { childPath, HOME, parentPath, resolvePath, TRASH, validateName, type FileEntry } from "../machine/paths"
import { exists, filesChanged, flushChanges, listFiles, readFile, shell, terminalAt, uploadFile } from "../machine/linux"
import { Alert, appWindow, ask, download, formatBytes, message, notify } from "./common"
import { openEditor } from "./Editor"
import "./files.css"

const id="app-files"
const navigate="dusk-navigate"
export function openFiles(path?:string,restore?:FolderView) {
  if(wm.get(id)) {
    wm.focus(id)
    if(path) window.dispatchEvent(new CustomEvent(navigate,{detail:path}))
    return
  }
  appWindow("files",<Files initial={path||HOME} restore={restore}/>,{w:831,h:528})
}
const places=[
  {label:"Home",path:HOME,icon:Home},
  {label:"Documents",path:HOME+"/Documents",icon:FileText},
  {label:"Downloads",path:HOME+"/Downloads",icon:Download},
  {label:"Projects",path:HOME+"/Projects",icon:Code2},
  {label:"Pictures",path:HOME+"/Pictures",icon:Image},
  {label:"Trash",path:TRASH,icon:Trash2},
  {label:"File system",path:"/",icon:HardDrive},
  {label:"Data disk",path:"/data",icon:HardDrive},
]
type Action="Rename"|"New folder"|"New file"
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"})
const dateFmt=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})
function runnable(f:FileEntry) {return f.regular&&!f.dir&&(f.executable||/\.(py|m?js|sh)$/.test(f.name))}
function kind(f:FileEntry) {
  if(f.dir)return "Folder"
  if(f.link)return "Link"
  if(runnable(f))return "Program"
  return f.name.includes(".")?f.name.split(".").pop()!.toUpperCase().slice(0,10):"File"
}
function glyph(f:FileEntry,grid:boolean) {
  if(f.dir)return grid?<Pixel id="files" size={49}/>:<Folder className="folder-icon"/>
  if(f.link)return <Link2/>
  if(runnable(f)||/\.(css|ts|tsx|html|c|go|rs|json|md|toml)$/i.test(f.name))return <FileCode className="code-icon"/>
  if(/\.(png|webp|gif|jpg|jpeg|avif)$/i.test(f.name))return <Image className="image-icon"/>
  if(/README|\.txt$/i.test(f.name))return grid?<Pixel id="welcome" size={47}/>:<FileText/>
  return <File/>
}
function Files({initial,restore}:{initial:string;restore?:FolderView}) {
  const [path,setPath]=useState(initial)
  const [entries,setEntries]=useState<FileEntry[]>([])
  const [selected,setSelected]=useState<string|null>(null)
  const [grid,setGrid]=useState(restore?.grid??true)
  const [hidden,setHidden]=useState(restore?.hidden??false)
  const [search,setSearch]=useState(false)
  const [query,setQuery]=useState("")
  const [editingPath,setEditingPath]=useState(false)
  const [error,setError]=useState("")
  const [busy,setBusy]=useState("")
  const [loading,setLoading]=useState(false)
  const [action,setAction]=useState<{type:Action;name:string;file?:FileEntry}|null>(null)
  const [context,setContext]=useState<{file:FileEntry;at:DOMRect}|null>(null)
  const [dragging,setDragging]=useState(false)
  const [image,setImage]=useState<{url:string;name:string}|null>(null)
  const [history,setHistory]=useState({dirs:[initial],index:0})
  const [sort,setSort]=useState<"name"|"size"|"modified">(restore?.sort??"name")
  useWindowData(id,{folder:{path,hidden,sort,grid}})
  const count=useRef(0)
  const upload=useRef<HTMLInputElement>(null)
  const view=useRef<HTMLDivElement>(null)
  const visible=useMemo(()=>entries.filter(f=>(hidden||!f.name.startsWith("."))&&f.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>
    Number(b.dir)-Number(a.dir)||(sort==="name"?collator.compare(a.name,b.name):b[sort]-a[sort])),[entries,query,hidden,sort])
  const choice=visible.find(f=>f.name===selected)

  async function go(to:string,index?:number,refresh=false) {
    const seq=++count.current
    setLoading(true);setError("");setContext(null)
    try {
      if(to===TRASH)await shell('mkdir -p "$1"',[TRASH])
      const {root,files}=await listFiles(to)
      if(seq!==count.current)return
      setEntries(files);setPath(root)
      if(!refresh) {
        setSelected(null);setQuery("");setSearch(false);setAction(null);setEditingPath(false);setImage(null)
        setHistory(h=>{
          if(index!==undefined)return {...h,index}
          if(h.dirs[h.index]===root)return h
          const dirs=[...h.dirs.slice(0,h.index+1),root].slice(-50)
          return {dirs,index:dirs.length-1}
        })
        view.current?.scrollTo(0,0)
      }
    }catch(e) {
      if(seq===count.current)setError(message(e))
    }finally {if(seq===count.current)setLoading(false)}
  }
  const refresh=()=>void go(path,undefined,true)
  useEffect(()=>{void go(initial)},[initial])
  useEffect(()=>{
    const onNav=(e:Event)=>void go((e as CustomEvent<string>).detail)
    window.addEventListener(navigate,onNav)
    window.addEventListener(filesChanged,refresh)
    return ()=>{window.removeEventListener(navigate,onNav);window.removeEventListener(filesChanged,refresh)}
  },[path])
  useEffect(()=>()=>{if(image)URL.revokeObjectURL(image.url)},[image])

  async function perform(label:string,task:()=>Promise<void>,reload=false) {
    if(busy||loading)return
    setBusy(label);setError("")
    try{await task();if(reload){await flushChanges();refresh()}}
    catch(e){setError(message(e))}
    finally{setBusy("")}
  }
  function open(f:FileEntry) {
    if(f.dir) {void go(f.path);return}
    if(/\.(png|webp|gif|jpg|jpeg|avif)$/i.test(f.name)&&f.regular) {
      void perform("Opening image…",async()=>{
        if(f.size>64*1024*1024)throw Error("Download images larger than 64 MiB to view them locally.")
        const blob=await readFile(f)
        setImage({name:f.name,url:URL.createObjectURL(blob)})
      })
    }else if(f.regular||f.link) openEditor(f.path)
    else setError("Select a regular file or folder.")
  }
  function historyMove(by:number) {
    const index=history.index+by
    if(history.dirs[index])void go(history.dirs[index],index)
  }
  async function sendFiles(files:File[]) {
    if(!files.length)return
    if(loading){notify("Wait for the folder to open.");return}
    await perform("Uploading…",async()=>{
      let total=0
      for(const f of files) {
        const to=childPath(path,validateName(f.name)),replace=await exists(to)
        if(replace&&!await ask("Replace file?",to+" already exists.","Replace",true))continue
        await uploadFile(to,f,replace)
        total++;setSelected(f.name)
      }
      if(total)notify(`Uploaded ${total} file${total===1?"":"s"}`)
    },true)
  }
  function downloadFile(f:FileEntry) {
    void perform("Downloading…",async()=>download(await readFile(f),f.name))
  }
  function start(type:Action,f?:FileEntry) {
    setAction({type,name:f?.name||"",file:f})
    setError("")
  }
  async function apply() {
    if(!action)return
    await perform("Saving…",async()=>{
      const {type,file}=action
      const name=validateName(action.name),to=childPath(path,name)
      if(file&&file.path===to){setAction(null);return}
      if(await exists(to))throw Error("A file with that name already exists.")
      if(type==="New folder")await shell('mkdir "$1"',[to])
      else if(type==="New file") {
        await shell('set -C; : >"$1"',[to])
        openEditor(to)
      }else if(file)await shell('mv -nT "$1" "$2" && [ ! -e "$1" ] && [ ! -L "$1" ]',[file.path,to])
      setAction(null);setSelected(name)
    },true)
  }
  function remove(f:FileEntry) {
    void perform("Moving…",async()=>{
      if(path===TRASH||path.startsWith(TRASH+"/")) {
        if(!await ask("Delete permanently?",`Delete ${f.name}${f.dir?" and all its contents":""}? This cannot be undone.`,"Delete",true))return
        await shell('rm -rf "$1"',[f.path])
      }else {
        if(!await ask("Move to Trash?",f.name+" can be recovered from Trash.","Move to Trash"))return
        await shell(`set -eu
mkdir -p "$2"
target="$2/$3"
i=0
while [ -e "$target" ] || [ -L "$target" ];do i=$((i+1));target="$2/$i-$3";done
mv "$1" "$target"`,[f.path,TRASH,f.name])
      }
      setSelected(null)
    },true)
  }
  function recover(f:FileEntry) {
    void perform("Restoring…",async()=>{
      const home=childPath(HOME,f.name)
      if(await exists(home))throw Error("Rename this item before restoring it. Home already has this name.")
      await shell('mv "$1" "$2"',[f.path,home]);notify("Restored to Home")
    },true)
  }
  function run(f:FileEntry) {
    void perform("Opening…",async()=>{
      if(await ask("Run program?","Run "+f.name+" in Linux as your user. Only run programs you trust.","Run"))await terminalAt(path,f.path)
    })
  }
  const openTerm=(dir=path)=>void perform("Opening…",()=>terminalAt(dir))
  function actions(f:FileEntry):MenuEntry[] {
    const items:MenuEntry[]=[{label:f.dir?"Open folder":"Open",icon:f.dir?<Folder/>:<FileText/>,run:()=>open(f)}]
    if(f.dir)items.push({label:"Open terminal here",icon:<SquareTerminal/>,run:()=>openTerm(f.path)})
    if(runnable(f))items.push({label:"Run in Terminal…",icon:<Play/>,run:()=>run(f)})
    if(f.regular)items.push(
      {label:"Download",icon:<Download/>,run:()=>downloadFile(f)},
      {label:"Send to Bloody Kernel",icon:<ArrowLeftRight/>,run:()=>void perform("Preparing file…",async()=>{
        checkTransfer(f.name,f.size)
        const file=new globalThis.File([await readFile(f)],f.name)
        const {openBlood}=await import("./Blood")
        openBlood(file)
      })},
    )
    if(path===TRASH)items.push({label:"Restore to Home",icon:<Home/>,run:()=>recover(f)})
    items.push(null,{label:"Rename",icon:<Pencil/>,run:()=>start("Rename",f)},
      {label:path.startsWith(TRASH)?"Delete permanently…":"Move to Trash…",icon:<Trash2/>,run:()=>remove(f)})
    return items
  }
  const crumbs=path===HOME||path.startsWith(HOME+"/")?["Home",...path.slice(HOME.length).split("/").filter(Boolean)]:["/",...path.slice(1).split("/").filter(Boolean)]
  function shortcut(e:React.KeyboardEvent) {
    if((e.target as Element).closest("input,select"))return
    if(e.key==="Enter"&&choice&&e.currentTarget===e.target)open(choice)
    if(e.key==="Escape"){setSelected(null);setImage(null);setAction(null);setQuery("");setSearch(false)}
    if(e.key==="F2"&&choice) {e.preventDefault();start("Rename",choice)}
    if(e.key==="Delete"&&choice)remove(choice)
    if(e.key==="Backspace"&&path!=="/") {e.preventDefault();void go(parentPath(path))}
    if((e.ctrlKey||e.metaKey)&&e.key==="f"){e.preventDefault();setSearch(true)}
    if((e.ctrlKey||e.metaKey)&&e.key==="h"){e.preventDefault();setHidden(!hidden)}
  }
  return <div className="ds-app files-app" onKeyDown={shortcut}
    onDragOver={e=>{if(e.dataTransfer.types.includes("Files")){e.stopPropagation();e.preventDefault();setDragging(true)}}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDragging(false)}}
    onDrop={e=>{e.preventDefault();e.stopPropagation();setDragging(false);void sendFiles([...e.dataTransfer.files])}}>
    <div className="ds-bar">
      <button className="ds-button plain" title="Back" aria-label="Back" disabled={history.index<=0} onClick={()=>historyMove(-1)}><ArrowLeft/></button>
      <button className="ds-button plain ds-wide" title="Forward" aria-label="Forward" disabled={history.index>=history.dirs.length-1} onClick={()=>historyMove(1)}><ArrowRight/></button>
      <button className="ds-button plain" title="Up" aria-label="Parent folder" disabled={path==="/"} onClick={()=>void go(parentPath(path))}><ArrowUp/></button>
      {editingPath?<form className="ds-space" onSubmit={e=>{e.preventDefault();void go(resolvePath(new FormData(e.currentTarget).get("path") as string,path))}}>
        <input className="ds-input" name="path" autoFocus aria-label="Folder path" defaultValue={path} onFocus={e=>e.target.select()} onBlur={()=>setEditingPath(false)} onKeyDown={e=>{if(e.key==="Escape")setEditingPath(false)}}/>
      </form>:<div className="ds-crumbs ds-space" title={path} onClick={()=>setEditingPath(true)}>
        {crumbs.map((name,i)=><button key={i} className="ds-ellip" onClick={e=>{e.stopPropagation();if(i===crumbs.length-1)setEditingPath(true);else void go(resolvePath(crumbs.slice(1,i+1).join("/"),crumbs[0]==="Home"?HOME:"/"))}}>
          {i>0&&<ChevronRight/>}{name}
        </button>)}
      </div>}
      <button className="ds-button plain" title="Refresh" aria-label="Refresh" onClick={refresh}><RefreshCw className={loading?"ds-spin":""}/></button>
      <button className="ds-button plain" title="Search folder" aria-label="Search folder" aria-pressed={search} onClick={()=>{setSearch(!search);setQuery("")}}><Search/></button>
      <button className="ds-button plain" title={grid?"List view":"Grid view"} aria-label={grid?"List view":"Grid view"} onClick={()=>setGrid(!grid)}>{grid?<List/>:<LayoutGrid/>}</button>
    </div>
    <div className="ds-split">
      <aside className="ds-side ds-scroll">
        <h3>Places</h3>
        {places.map(({label,path:p,icon:Icon})=><button title={label} aria-label={label} key={p} aria-current={path===p?"location":undefined} onClick={()=>void go(p)}><Icon/><span>{label}</span></button>)}
        <hr/>
        <button title="Open terminal here" aria-label="Open terminal here" onClick={()=>openTerm()}><SquareTerminal/><span>Terminal here</span></button>
      </aside>
      <div className="ds-file-view">
        <div className="ds-bar ds-file-tools">
          <button className="ds-button" disabled={loading} title="New folder" aria-label="New folder" onClick={()=>start("New folder")}><FolderPlus/><span className="ds-wide">New folder</span></button>
          <button className="ds-button" disabled={loading} title="New file" aria-label="New file" onClick={()=>start("New file")}><FilePlus2/><span className="ds-wide">New file</span></button>
          <button className="ds-button" title="Upload" aria-label="Upload" disabled={!!busy||loading} onClick={()=>upload.current?.click()}><Upload/><span className="ds-wide">Upload</span></button>
          <input ref={upload} type="file" multiple hidden onChange={e=>{void sendFiles([...(e.target.files||[])]);e.target.value=""}}/>
          <div className="ds-space"/>
          {choice&&<>
            <button className="ds-button plain" title="Open" aria-label="Open" onClick={()=>open(choice)}>{choice.dir?<Folder/>:<FileText/>}</button>
            {runnable(choice)&&<button className="ds-button plain" aria-label="Run" title="Run" onClick={()=>run(choice)}><Play/></button>}
            {choice.regular&&<button className="ds-button plain" aria-label="Download" title="Download" onClick={()=>downloadFile(choice)}><Download/></button>}
            <button className="ds-button plain" aria-label="Rename" title="Rename" onClick={()=>start("Rename",choice)}><Pencil/></button>
            {path===TRASH&&<button className="ds-button plain" aria-label="Restore to Home" title="Restore to Home" onClick={()=>recover(choice)}><Home/></button>}
            <button className="ds-button plain danger" aria-label="Trash selected item" title="Move to Trash" onClick={()=>remove(choice)}><Trash2/></button>
          </>}
        </div>
        {search&&<div className="ds-bar"><input className="ds-input ds-space" aria-label="Search in this folder" autoFocus placeholder="Search in this folder" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Escape"){setSearch(false);setQuery("")}}}/></div>}
        {action&&<form className="ds-bar" onSubmit={e=>{e.preventDefault();void apply()}}>
          <input className="ds-input ds-space" autoFocus value={action.name} aria-label={action.type+" name"} onChange={e=>setAction({...action,name:e.target.value})}
            onFocus={e=>e.target.select()} onKeyDown={e=>{if(e.key==="Escape")setAction(null)}} placeholder={action.type+" name"}/>
          <button className="ds-button primary" disabled={!action.name||!!busy} aria-label={action.type==="Rename"?"Confirm rename":"Create"}><Check/>{action.type==="Rename"?"Rename":"Create"}</button>
          <button type="button" className="ds-button plain" aria-label="Cancel" onClick={()=>setAction(null)}><X/></button>
        </form>}
        <Alert error={error} retry={refresh}/>
        <div ref={view} className="ds-scroll ds-file-scroll" onClick={e=>{if(e.target===e.currentTarget)setSelected(null)}}>
          {image?<div className="ds-image-view"><button className="ds-button" onClick={()=>setImage(null)}><ArrowLeft/>{image.name}</button><img alt={image.name} src={image.url}/></div>:
            <div className={grid?"ds-file-grid":"ds-file-list"} onClick={e=>{if(e.target===e.currentTarget)setSelected(null)}}>
              {!grid&&<div className="ds-file-heading"><button onClick={()=>setSort("name")}>Name</button><button onClick={()=>setSort("size")}>Size</button><button onClick={()=>setSort("modified")}>Modified</button></div>}
              {visible.map(f=><button key={f.path} type="button" className="ds-file" title={f.name} aria-label={f.name} aria-pressed={selected===f.name}
                onClick={()=>{setSelected(f.name);if(matchMedia("(pointer: coarse)").matches&&selected===f.name)open(f)}}
                onDoubleClick={()=>open(f)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();open(f)}}}
                onContextMenu={e=>{e.preventDefault();setSelected(f.name);setContext({file:f,at:new DOMRect(e.clientX,e.clientY,1,1)})}}>
                <span className="ds-filename">{glyph(f,grid)}<span>{f.name}</span></span>
                {!grid&&<><small>{f.dir?"—":formatBytes(f.size)}</small><small>{Number.isFinite(f.modified)?dateFmt.format(f.modified):"—"}</small></>}
              </button>)}
              {!visible.length&&<div className="ds-empty">{loading?"Reading files…":query?"No matches":"Empty folder"}</div>}
            </div>}
        </div>
      </div>
    </div>
    <div className="ds-bar ds-foot">
      <span className="ds-ellip ds-space">{busy|| (choice?kind(choice)+"  ·  "+choice.name+(choice.dir?"":"  ·  "+formatBytes(choice.size)):visible.length+" item"+(visible.length===1?"":"s")+"  ·  "+path)}</span>
      <label><input type="checkbox" checked={hidden} onChange={e=>setHidden(e.target.checked)}/> Show hidden</label>
    </div>
    {dragging&&<div className="ds-upload-hint"><Upload/>Upload to {path}</div>}
    {context&&<Menu items={actions(context.file)} label={context.file.name} anchor={context.at} point onClose={()=>setContext(null)}/>}
  </div>
}
