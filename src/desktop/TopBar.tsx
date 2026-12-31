import { useEffect, useState } from "react"
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Columns2, Command,
  Cpu, FileText, Folder, Fullscreen, Minimize, Download, Globe, HardDrive, Keyboard, Monitor, Moon, Network, Package,
  PanelTop, PlusSquare, RefreshCw, Search, Settings2, SlidersHorizontal, SquareTerminal, Volume2,
  VolumeX, Wifi, WifiOff, House,
} from "lucide-react"
import { KW } from "@uk/kw.ts"
import { command } from "@uk/keys.ts"
import { BarMenu } from "@uk/components/TopBar.tsx"
import { BootSlot } from "@uk/components/BootIndicator.tsx"
import { BarPopover, ControlCenter, type PopoverProps } from "@uk/components/ControlCenter.tsx"
import { NetworkPanel } from "@uk/components/applets/Network.tsx"
import { MediaPanel } from "@uk/components/applets/Media.tsx"
import type { MenuEntry } from "@uk/components/Menu.tsx"
import { windowItems, showWindow } from "@uk/winmenu.tsx"
import { useStore } from "@uk/store.ts"
import { useMedia } from "@uk/media.ts"
import { wm, useWm } from "@uk/wm.ts"
import { openSection, openSettings, showSystem } from "@uk/sysapps.ts"
import { newTerminalWindow } from "@uk/terminals.ts"
import { toggleLauncher } from "@uk/launcher.ts"
import { installDesktop, useFullScreen, useInstalled } from "./display"
import { openApp } from "../apps/registry"
import { useCompact } from "@uk/components/Workspace.tsx"

function Calendar(props:PopoverProps) {
  const [offset,setOffset]=useState(0)
  const now=new Date(),visible=new Date(now.getFullYear(),now.getMonth()+offset,1)
  const count=new Date(visible.getFullYear(),visible.getMonth()+1,0).getDate()
  return <BarPopover {...props} id="dusk-calendar" label="Calendar" width={280}>{()=> <div className="dusk-calendar">
    <header>
      <button aria-label="Previous month" onClick={()=>setOffset(offset-1)}><ChevronLeft size={17}/></button>
      <button onClick={()=>setOffset(0)} title="Today">{visible.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</button>
      <button aria-label="Next month" onClick={()=>setOffset(offset+1)}><ChevronRight size={17}/></button>
    </header>
    <div>{["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><b key={d}>{d}</b>)}
    {Array.from({length:count+visible.getDay()},(_,i)=>{
      const day=i-visible.getDay()+1
      return <span key={i} aria-current={!offset&&day===now.getDate()?"date":undefined}>{day>0?day:""}</span>
    })}</div>
  </div>}</BarPopover>
}

function Tailnet({online}:{online:boolean}) {
  return <svg viewBox="0 0 18 18" width="18" height="18" fill="currentcolor" aria-hidden>
    {Array.from({length:9},(_,i)=><circle key={i} cx={3+(i%3)*6} cy={3+Math.floor(i/3)*6} r="2.1"
      opacity={i>=3&&i<6||i===7?1:.4} fill={online&&i===7?"#7effcb":"currentColor"}/>)}
  </svg>
}
const popovers={media:MediaPanel,net:NetworkPanel,status:ControlCenter,clock:Calendar}
type Pop=keyof typeof popovers

export function TopBar() {
  const compact=useCompact(), media=useMedia()
  const windows=useWm(s=>s.windows)
  const win=useWm(s=>s.windows.find(w=>w.id===s.focused))
  const errors=useStore(s=>s.errors.length),running=useStore(s=>s.state==="running")
  const tailscale=useStore(s=>s.tailscale)
  const [now,setNow]=useState(()=>new Date())
  const [pop,setPop]=useState<{name:Pop;kb:boolean}|null>(null)
  const [online,setOnline]=useState(navigator.onLine)
  useEffect(()=>{
    const t=setInterval(()=>setNow(new Date()),5000)
    function changed(){setOnline(navigator.onLine)}
    window.addEventListener("online",changed)
    window.addEventListener("offline",changed)
    return ()=>{clearInterval(t);window.removeEventListener("online",changed);window.removeEventListener("offline",changed)}
  },[])
  const Panel=pop&&popovers[pop.name]
  function control(name:Pop,label:string) {
    return {id:"tb-"+name,title:label,"aria-label":label,"aria-expanded":pop?.name===name,
      onClick:(e:React.MouseEvent)=>setPop(pop?.name===name?null:{name,kb:!e.detail}),
      "data-pop":name,className:"tb-btn"}
  }
  function menu(id:string,title:string,items:()=>MenuEntry[],content?:React.ReactNode) {
    return <BarMenu id={"dusk-menu-"+id} menuId={"dusk-dropdown-"+id} label={title} items={items}
      className={"dusk-menu dusk-menu-"+id}>{content||title}</BarMenu>
  }
  const full=useFullScreen()
  const installed=useInstalled()
  const clock=now.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})
  return <header id="topbar" aria-label="Menu bar" onMouseDown={e=>e.preventDefault()}>
    <nav className="tb-left" aria-label="Desktop menus">
      {menu("home","Dusk OS",()=>[
        {label:"Dusk Guide",icon:<BookOpen/>,run:()=>openApp("guide")},
        installed?{label:"Offline storage",icon:<HardDrive/>,run:()=>openSection("storage")}:{label:"Install on this device…",icon:<Download/>,run:()=>void installDesktop()},
        {label:"System information",icon:<Cpu/>,run:showSystem},
        null,
        {label:"Switchblade",icon:<Search/>,keys:"Alt Space",run:()=>openApp("switchblade")},
        {label:"Applications",icon:<Command/>,run:toggleLauncher},
        {label:"Settings",icon:<Settings2/>,run:openSettings},
        {label:"Remote Access",icon:<Network/>,run:()=>openApp("access")},
        null,
        {label:"Change Linux distribution…",icon:<HardDrive/>,run:()=>openSection("distro")},
        {label:"Open Bloody Kernel",icon:<SquareTerminal/>,run:()=>openApp("blood")},
        null,
        {label:"Desktop recovery",icon:<Monitor/>,run:()=>openSection("session")},
        {label:"Suspend Linux",icon:<Moon/>,disabled:!running,run:()=>KW.ui?.suspend()},
        {label:"Restart Linux…",icon:<RefreshCw/>,run:()=>KW.ui?.confirmReboot()},
      ],<><img alt="" width={24} height={24} src="/images/dusk.svg"/><strong>Dusk OS</strong></>)}
      <BootSlot>
        {win?menu("active",win.meta.title,()=>windowItems(win.id)??[]):menu("active","Desktop",()=>[
          {label:"Desktop settings",icon:<Monitor/>,run:()=>openSection("desktop")},
          {label:"Open files",icon:<Folder/>,run:()=>openApp("files")},
        ])}
      </BootSlot>
      {menu("file","File",()=>[
        {label:"New terminal",icon:<PlusSquare/>,run:newTerminalWindow,disabled:!running},
        {label:"New document",icon:<FileText/>,run:()=>openApp("editor"),disabled:!running},
        {label:"Browser",icon:<Globe/>,run:()=>openApp("web")},
        {label:"Open Files",icon:<Folder/>,run:()=>openApp("files")},
        {label:"App Center",icon:<Package/>,run:()=>openApp("packages")},
        null,
        {label:"Disk backups…",icon:<HardDrive/>,run:()=>openSection("storage")},
      ])}
      {menu("view","View",()=>[
        {label:"Applications",icon:<Command/>,run:toggleLauncher},
        {label:"Preview a guest server",icon:<Globe/>,run:()=>command("preview").run()},
        {label:"Display and sound",icon:<Monitor/>,run:()=>openSection("display")},
        {label:"Wallpaper and themes",icon:<PanelTop/>,run:()=>openSection("desktop")},
        null,
        {label:full.label,icon:<Fullscreen/>,run:()=>void full.toggle()},
      ])}
      {menu("window","Window",()=>[
        ...(win&&!compact?[
          {label:"Tile left",icon:<ArrowLeft/>,run:()=>command("snap-left").run()},
          {label:"Tile right",icon:<ArrowRight/>,run:()=>command("snap-right").run()},
          {label:win.maximized?"Restore size":"Maximize",icon:<Columns2/>,run:()=>wm.maximize(win.id),disabled:win.resizable===false},null,
        ]:[]),
        {label:"Show desktop",run:()=>windows.forEach(w=>wm.minimize(w.id)),disabled:!win},
        ...(windows.length?[null]:[]),
        ...windows.map(w=>({label:w.meta.title===w.title?w.title:w.meta.title+" — "+w.title,icon:w.id===win?.id?<Check/>:null,run:()=>showWindow(w.id)})),
      ])}
      {menu("help","Help",()=>[
        {label:"Dusk Guide",icon:<BookOpen/>,run:()=>openApp("guide")},
        {label:"Keyboard shortcuts",icon:<Keyboard/>,run:()=>openSection("keys")},
        {label:"Kernel log",icon:<SquareTerminal/>,run:()=>openSection("log")},
        {label:"About unkernel",icon:<Cpu/>,run:()=>openSection("about")},
      ])}
    </nav>
    <nav className="tb-right" aria-label="Status">
      {!!errors&&<button title="View errors" aria-label="View errors" className="tb-btn" onClick={()=>openSection("errors")}><AlertCircle size={16} color="#ff918a"/></button>}
      {compact&&win&&<button className="tb-btn" id="dusk-home" aria-label="Show desktop" title="Show desktop" onClick={()=>windows.forEach(w=>wm.minimize(w.id))}><House size={17}/></button>}
      {!installed&&!compact&&<button className="tb-btn" id="dusk-install" title="Install on this device" aria-label="Install Dusk OS" onClick={()=>void installDesktop()}><Download size={14}/> Install</button>}
      <button className="tb-btn" id="dusk-full" title={full.label} aria-label={full.label} aria-pressed={full.active} onClick={()=>void full.toggle()}>{full.active?<Minimize size={17}/>:<Fullscreen size={17}/>}</button>
      <button className="tb-btn" id="dusk-find" title="Switchblade · Alt Space" aria-label="Open Switchblade" onClick={()=>openApp("switchblade")}><Search size={16}/></button>
      <button id="tb-tailnet" className="tb-btn" title="Remote Access and Tailscale" aria-label="Remote Access and Tailscale" onClick={()=>openApp("access")}><Tailnet online={tailscale.state==="running"}/></button>
      <button {...control("net","Network")}>{online&&KW.config.net?<Wifi size={17}/>:<WifiOff size={17}/>}</button>
      <button {...control("media","Sound, microphone and camera")}>{!media.muted&&media.sound?<Volume2 size={17}/>:<VolumeX size={17}/>}</button>
      <button {...control("status","Control Center")}><SlidersHorizontal size={16}/></button>
      <button {...control("clock","Calendar")}><span className="dusk-date">{now.toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})}</span><span>{clock}</span></button>
    </nav>
    {pop&&Panel&&<Panel key={pop.name} anchorId={"tb-"+pop.name} inside={t=>!!(t as Element|null)?.closest?.("[data-pop]")} kb={pop.kb}
      onClose={how=>{if(how==="key"&&pop.kb)document.getElementById("tb-"+pop.name)?.focus();setPop(null)}}/>}
  </header>
}
