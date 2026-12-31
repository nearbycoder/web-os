import { useSyncExternalStore } from "react"
import { allowLeave } from "@uk/autosuspend.ts"
import { initSync, disconnectSession } from "../connect/session.ts"
import { KW } from "@uk/kw.ts"
import { wm, wm$, desktop, type WmWindow } from "@uk/wm.ts"
import { apps$, openSection, SECTION_APP } from "@uk/sysapps.ts"
import { isStopped, ui$, type Tab } from "@uk/store.ts"
import { CONSOLE_WIN, findTerm, termTabs$, termWindow } from "@uk/termtabs.ts"
import { APPS } from "@uk/apps/index.ts"
import { isPageApp } from "@uk/apps/types.ts"
import { WAYLAND } from "@uk/appwindows.ts"
import { browserNav, openPreview, PREVIEW_WIN } from "@uk/preview.ts"
import { store } from "@uk/prefs.ts"
import { content, changed } from "./content.ts"
import { watchOfflineUpdates } from "../machine/bootCache.ts"
import { clearCache, readCache, writeCache } from "./cache.ts"
import { hasDraft, kinds, MAX_DESKTOP, MAX_WINDOWS, type Content, type Kind, type SavedWindow, type Workspace } from "./model.ts"

const statusEvent="dusk-recovery-status"
export const sessionEvent="dusk-workspace-saved"
const listeners=new EventTarget()
let status={
  enabled:store("restore-desktop")!=="off",
  ready:false,place:"" as ""|"device"|"tab"|"none"|"temporary",
  updated:0,windows:0,
}
function set(next:Partial<typeof status>){
  status={...status,...next}
  listeners.dispatchEvent(new Event(statusEvent))
}
function subscribe(update:()=>void) {
  listeners.addEventListener(statusEvent,update)
  return ()=>listeners.removeEventListener(statusEvent,update)
}
export function useRecovery(){return useSyncExternalStore(subscribe,()=>status)}
let timer=0
let suspended=false
let previous=""
let version=0
let writing=0
let current:Workspace|null=null
const guest=()=>KW.config.guest
const persist=()=>!!ui$().get().disk?.saved&&!KW.config.root&&!!KW.config.distro
export function currentWorkspace(){return current}

function frameOf(w:WmWindow){
  const {x,y,w:width,h,snap,minimized:min,maximized:max}=w
  return {x,y,w:width,h,min,max,snap}
}

function capture(w:WmWindow,programs:Map<string,string>):SavedWindow|null {
  let app=w.appId as Kind
  let data:Content=content.get(w.id)??{}
  const term=termWindow(w.id)
  if(term){
    // A live graphical app owns its launcher log tab. Reopen that tab only
    // when the user restarts the app, so reloads don't accumulate shells.
    const tabs=term.tabs.filter(n=>!n||!programs.has(findTerm(n)?.name??""))
    if(!tabs.length)return null
    app="terminal"
    data={tabs:tabs.length,tab:Math.max(0,tabs.indexOf(term.active)),console:w.id===CONSOLE_WIN}
  }else if(w.appId===WAYLAND||app==="linux"){
    if(programs.get(w.meta.id)!==w.id)return null
    app="linux"
    data={program:w.meta.id}
  }else if(w.id===PREVIEW_WIN){
    const nav=browserNav(w.id)
    app="browser"
    data={port:nav?.port,path:nav?.path}
  }else if(app==="settings"||app==="system"){
    data={section:apps$.get()[app]}
  }else if(!kinds.includes(app))return null
  return {app,data,frame:frameOf(w)}
}

function snapshot(){
  const {order}=wm$.get()
  // One launch per recognized App Center application. Window titles can
  // contain file paths or URLs. Keep only the catalog ID and geometry.
  const programs=new Map<string,string>()
  for(const id of order){
    const w=wm.get(id)
    if(w?.appId==="linux")programs.set(w.meta.id,id)
    if(w?.appId!==WAYLAND)continue
    if(!termTabs$.get().terms.some(t=>t.n!==0&&t.name===w.meta.id))continue
    if(APPS.some(a=>a.id===w.meta.id&&!a.hidden&&!isPageApp(a)&&a.needs?.wayland))programs.set(w.meta.id,id)
  }
  const windows=order.flatMap(id=>{
    const w=wm.get(id)
    const win=w&&capture(w,programs)
    return win?[win]:[]
  }).slice(-MAX_WINDOWS)
  const pins=desktop.pins.state$.get().ids.slice()
  const names=Object.fromEntries([...kinds,"welcome","install"].flatMap(id=>{
    const name=store("shortcut-"+id)
    return name?[[id,name]]:[]
  }))
  return {version:1 as const,guest:guest(),windows,pins,names}
}

function noteFailure(place:"none"|"tab"){
  if(status.place===place)return
  KW.ui?.toast(place==="tab"?"Desktop saved for this tab only. Check Storage before closing.":"Desktop recovery could not save your latest changes. Check site storage.",{action:"Storage",run:()=>openSection("storage"),ms:15000})
}
export async function saveWorkspace(){
  clearTimeout(timer)
  if(!status.ready||!status.enabled||suspended||!persist()||isStopped(ui$().get()))return
  const capture=snapshot()
  if(!capture.windows.length)return
  const raw=JSON.stringify(capture)
  if(raw===previous)return
  if(raw.length>MAX_DESKTOP-64){noteFailure("none");set({place:"none"});return}
  const updated=Math.max(Date.now(),version+1)
  version=updated
  previous=raw
  current={...capture,updated}
  const n=++writing
  const pending=writeCache(guest(),JSON.stringify(current))
  window.dispatchEvent(new Event(sessionEvent))
  const place=await pending
  if(n!==writing)return
  if(place!=="device")noteFailure(place)
  if(place==="none")previous=""
  set({updated,place,windows:capture.windows.length})
}
function schedule(){
  if(!status.ready||suspended||!status.enabled)return
  clearTimeout(timer)
  timer=window.setTimeout(()=>void saveWorkspace(),100)
}
export async function setRecovery(enabled:boolean){
  store("restore-desktop",enabled?"on":"off")
  set({enabled})
  if(enabled){previous="";await saveWorkspace()}
  else{
    disconnectSession()
    for(const guest of ["debian","alpine"])store("session-peer-"+guest,"")
    writing++
    current=null
    clearTimeout(timer)
    await clearCache(guest())
    set({place:"",updated:0,windows:0})
  }
}
export async function resetRecovery(){
  disconnectSession()
  for(const guest of ["debian","alpine"])store("session-peer-"+guest,"")
  suspended=true
  writing++
  clearTimeout(timer)
  await Promise.all(["debian","alpine"].map(clearCache))
}

async function terminal(d:Content,resumed:boolean,index:number){
  const terms=KW.windows
  if(!terms)return
  if(resumed){
    const resumedWindow=termTabs$.get().windows[index]
    return d.console?CONSOLE_WIN:resumedWindow?.id
  }
  let id=d.console?CONSOLE_WIN:undefined
  let open=d.tabs??1
  if(id)open-=termWindow(id)?.tabs.length??1
  // A fresh login shell for every previous tab. Never replay a command,
  // installer, ssh invocation or clipboard contents from a saved session.
  while(open-->0){
    const info=await terms.open({window:id||"new",select:false})
    id=info.window
  }
  const win=id&&termWindow(id)
  if(win)terms.select(win.tabs[d.tab??0]??win.active)
  return id
}
async function reopen(w:SavedWindow,resumed:boolean,termIndex:number){
  const d=w.data
  switch(w.app){
    case "terminal":return terminal(d,resumed,termIndex)
    case "linux":{
      const app=APPS.find(a=>a.id===d.program&&!a.hidden)
      if(!app||isPageApp(app)||!app.needs?.wayland)return
      if(resumed&&termTabs$.get().terms.some(t=>t.name===app.id))return
      const {offerReopen}=await import("../apps/LinuxRecovery")
      return offerReopen(app,(real,prompt)=>arrange(real,{...w,frame:frameOf(prompt)}))
    }
    case "files":(await import("../apps/Files")).openFiles(d.folder?.path,d.folder);break
    case "editor":return (await import("../apps/Editor")).openEditor(d.document?.path,d.document?.folder,d.document)
    case "web":(await import("../apps/Browser")).openBrowser(d.browser);break
    case "packages":(await import("../apps/Packages")).openPackages(d.section,d.query);break
    case "access":(await import("../apps/Access")).openAccess();break
    case "switchblade":(await import("../apps/Switchblade")).openSwitchblade(d.launcher?{page:"restore",view:d.launcher}:undefined);break
    case "guide":(await import("../apps/Guide")).openGuide(d.topic);break
    case "blood":(await import("../apps/Blood")).openBlood(undefined,!!d.running);break
    case "browser":
      if(!resumed&&d.port)openPreview(d.port,d.path)
      return PREVIEW_WIN
    case "settings":case "system":{
      const tab=d.section as Tab
      openSection(Object.hasOwn(SECTION_APP,tab)&&SECTION_APP[tab]===w.app?tab:w.app==="settings"?"boot":"status")
      break
    }
    default:return
  }
  return "app-"+w.app
}

function arrange(id:string,window:SavedWindow){
  if(!wm.get(id))return
  const f=window.frame
  const {area,compact}=wm$.get()
  if(!compact&&area.w&&area.h){
    wm.maximize(id,false)
    wm.resize(id,{w:f.w,h:f.h})
    const {w,h}=wm.get(id)!
    wm.move(id,Math.min(f.x,Math.max(0,area.w-w)),Math.min(f.y,Math.max(0,area.h-h)))
    if(f.snap)wm.snap(id,f.snap)
    else if(f.max)wm.maximize(id,true)
  }
  wm.focus(id)
  if(f.min)wm.minimize(id)
}
async function restore(saved:Workspace,resumed:boolean){
  let failed=0,termIndex=0
  const front=wm.focused()
  for(const win of saved.windows) {
    try {
      const id=await reopen(win,resumed,win.app==="terminal"?termIndex++:0)
      if(id)arrange(id,win)
    } catch { failed++ }
  }
  if(front&&front!==CONSOLE_WIN&&wm.get(front))wm.focus(front)
  if(failed)KW.ui?.toast("Some apps could not reopen. Your disk and other windows are available.")
}

function preferences(saved:Workspace){
  if(saved.pins){
    store("pins",JSON.stringify(saved.pins))
    window.dispatchEvent(new StorageEvent("storage",{key:"kw.pins"}))
  }
  if(saved.names){
    for(const id of [...kinds,"welcome","install"])store("shortcut-"+id,saved.names[id]||"")
    window.dispatchEvent(new Event("dusk-shortcut-sync"))
  }
}
export async function replaceWorkspace(w:Workspace,before:()=>void){
  if(!status.enabled||!status.ready||!persist())throw Error("The desktop cannot be restored on this disk.")
  // Never allow a remote restore to throw away a dirty local document.
  if([...content.values()].some(hasDraft))throw Error("Save or close your local drafts before opening the tailnet desktop.")
  if(wm.get("app-blood")&&content.get("app-blood")?.running)throw Error("Stop Bloody Kernel before changing desktops.")
  if(await KW.beforeReboot?.()===false)throw Error("Linux could not finish its disk save.")
  suspended=true
  clearTimeout(timer)
  const result=await writeCache(guest(),JSON.stringify({...w,updated:Math.max(Date.now(),version+1)}))
  if(result==="none"){suspended=false;throw Error("Clear space for desktop recovery first.")}
  before()
  preferences(w)
  allowLeave()
  location.reload()
}
export async function startWorkspace(resumed:boolean){
  watchOfflineUpdates(()=>KW.ui?.toast("An update is available for your offline desktop.",{
    action:"Review update",run:()=>openSection("storage"),ms:15000,
  }))
  if(!persist()){
    set({ready:true,place:"temporary"})
    if(KW.config.distro&&!KW.config.root)KW.ui?.toast("Temporary desktop. If this disk is open in another tab, close that tab and reload before working.",{action:"Storage",run:()=>openSection("storage"),ms:20000})
    return
  }
  const cache=status.enabled?await readCache(guest()):null
  const remote=await initSync(cache,resumed)
  if(status.enabled){
    const saved=remote||cache
    if(remote)preferences(remote)
    if(saved){
      version=saved.updated
      await restore(saved,resumed)
    }
  }
  // Sync after interactive commands too. pagehide alone can be too late
  // for the worker to flush the guest filesystem before a quick reload.
  let flush=0
  window.addEventListener("keydown",e=>{
    if(e.key!=="Enter"||!termWindow(wm.focused()))return
    clearTimeout(flush)
    flush=window.setTimeout(()=>void KW.sync?.().catch(()=>{}),220)
  },true)
  wm$.subscribe(schedule)
  termTabs$.subscribe(schedule)
  apps$.subscribe(schedule)
  desktop.pins.state$.subscribe(schedule)
  window.addEventListener(changed,schedule)
  window.addEventListener("pagehide",()=>void saveWorkspace())
  document.addEventListener("visibilitychange",()=>{if(document.hidden)void saveWorkspace()})
  set({ready:true})
  schedule()
}
