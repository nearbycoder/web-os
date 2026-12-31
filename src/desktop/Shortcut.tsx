import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Box, Check, Download, FilePlus2, Folder, HardDrive, Network,
  Palette, Pencil, Pin, PinOff, RotateCcw, Settings2, SquareTerminal } from "lucide-react"
import { APPS } from "@uk/apps/index.ts"
import { Menu, type MenuEntry } from "@uk/components/Menu.tsx"
import { useLongPress } from "@uk/hooks.ts"
import { command } from "@uk/keys.ts"
import { canPin, isPinned, pin, unpin, usePins } from "@uk/pins.ts"
import { store } from "@uk/prefs.ts"
import { openSection } from "@uk/sysapps.ts"
import { newTerminalWindow } from "@uk/terminals.ts"
import { openApp, report } from "../apps/registry"
import { markChanged } from "../session/content"
import { Pixel } from "./Pixel"
import { menuPins } from "../switchblade/menus"

type Props={id:string;label:string;running:boolean;open:()=>void}
const folder=(dir:string)=>()=>void import("../apps/Files").then(m=>m.openFiles("/home/user"+dir)).catch(report)
const packages=(section:string)=>()=>void import("../apps/Packages").then(m=>m.openPackages(section)).catch(report)
function extras(id:string,running:boolean):MenuEntry[]{
  const storage={label:"Storage & backups",icon:<HardDrive/>,run:()=>openSection("storage")}
  const network={label:"Network settings",icon:<Network/>,run:()=>openSection("network")}
  const file={label:"New document",icon:<FilePlus2/>,run:()=>openApp("editor"),disabled:!running}
  const terminal={label:"New terminal window",icon:<SquareTerminal/>,run:newTerminalWindow,disabled:!running}
  switch(id){
    case "files":return [
      {label:"Downloads",icon:<Download/>,run:folder("/Downloads"),disabled:!running},
      {label:"Projects",icon:<Folder/>,run:folder("/Projects"),disabled:!running},
      {label:"Open terminal here",icon:<SquareTerminal/>,run:()=>void import("../machine/linux").then(m=>m.terminalAt()).catch(report),disabled:!running},
      file,storage,
    ]
    case "web":return [
      {label:"Preview guest server",icon:<ArrowUpRight/>,run:()=>command("preview").run(),disabled:!running},
      {label:"Remote Access",icon:<Network/>,run:()=>openApp("access")},network,
    ]
    case "packages":return [
      {label:"Installed apps",icon:<Check/>,run:packages("installed")},
      {label:"Manage packages",icon:<Box/>,run:packages("packages")},
      {label:"Run a program",icon:<SquareTerminal/>,run:packages("run")},
    ]
    case "welcome":return [{label:"Show in Files",icon:<Folder/>,run:folder(""),disabled:!running},file]
    case "terminal":return [terminal,{label:"Keyboard shortcuts",icon:<Settings2/>,run:()=>openSection("keys")}]
    case "editor":return [file,{label:"Documents",icon:<Folder/>,run:folder("/Documents"),disabled:!running}]
    case "access":return [network,terminal]
    case "settings":return [{label:"Wallpaper & themes",icon:<Palette/>,run:()=>openSection("desktop")},network,storage]
    case "blood":return [{label:"Linux files",icon:<Folder/>,run:()=>openApp("files")},storage]
    case "system":return [{label:"Kernel log",icon:<SquareTerminal/>,run:()=>openSection("log")},storage]
    case "switchblade":return [
      {label:"Manage plugins",icon:<Box/>,run:()=>void import("../apps/Switchblade").then(m=>m.openSwitchblade({page:"plugins"})).catch(report)},
      {label:"Add a plugin",icon:<FilePlus2/>,run:()=>void import("../apps/Switchblade").then(m=>m.openSwitchblade({page:"add"})).catch(report)},
    ]
    case "guide":return [{label:"Keyboard shortcuts",icon:<Settings2/>,run:()=>openSection("keys")}]
    case "install":return [storage]
    default:return []
  }
}

export function Shortcut({id,label,open,running}:Props){
  const key="shortcut-"+id
  const [custom,setCustom]=useState(()=>store(key)||"")
  useEffect(()=>{
    const updated=()=>setCustom(store(key)||"")
    window.addEventListener("dusk-shortcut-sync",updated)
    return ()=>window.removeEventListener("dusk-shortcut-sync",updated)
  },[key])
  const name=custom||label
  const [editing,setEditing]=useState(false)
  const [at,setAt]=useState<DOMRect|null>(null)
  const button=useRef<HTMLButtonElement>(null)
  const cancelled=useRef(false)
  const show=(x:number,y:number)=>setAt(new DOMRect(x,y,1,1))
  const long=useLongPress(({x,y})=>show(x,y))
  usePins()
  const app=APPS.find(app=>app.id===id)
  const target=canPin(app)?{app}:null
  function rename(name:string){
    const value=name.trim().slice(0,36)
    store(key,value===label?"":value)
    setCustom(value===label?"":value)
    markChanged()
    setEditing(false)
    requestAnimationFrame(()=>button.current?.focus({preventScroll:true}))
  }
  function edit(){cancelled.current=false;setEditing(true)}
  function actions():MenuEntry[] {
    const items:MenuEntry[]=[
      {label:"Open",icon:<ArrowUpRight/>,run:open},
      ...extras(id,running),null,
    ]
    const commands=menuPins().filter(p=>p.target===id)
    for(const pin of commands)items.push({label:pin.title,icon:<Pixel id="switchblade" size={16}/>,disabled:!running,
      run:()=>void import("../apps/Switchblade").then(m=>m.openSwitchblade({page:"command",pin})).catch(report)})
    if(commands.length)items.push(null)
    if(target)items.push(isPinned(target)?
      {label:"Remove from Dock",icon:<PinOff/>,run:()=>unpin(target)}:
      {label:"Keep in Dock",icon:<Pin/>,run:()=>pin(target)})
    items.push({label:"Rename shortcut",icon:<Pencil/>,keys:"F2",run:edit})
    if(custom)items.push({label:"Reset name",icon:<RotateCcw/>,run:()=>rename("")})
    return items
  }
  if(editing)return <div className="shortcut-rename"><Pixel id={id}/>
    <input aria-label="Shortcut name" autoFocus defaultValue={name} maxLength={36} onFocus={e=>e.currentTarget.select()}
      onBlur={e=>rename(cancelled.current?custom:e.currentTarget.value)} onKeyDown={e=>{
        e.stopPropagation()
        if(e.nativeEvent.isComposing)return
        if(e.key==="Escape"||e.key==="Enter"){e.preventDefault();cancelled.current=e.key==="Escape";e.currentTarget.blur()}
      }}/>
  </div>
  return <>
    <button ref={button} type="button" data-shortcut={id} aria-haspopup="menu" aria-expanded={!!at} {...long.handlers}
      onClick={()=>{if(!long.consumed()&&!at)open()}}
      onContextMenu={e=>{
        e.preventDefault();e.stopPropagation()
        if(long.context())return
        if(!e.clientX&&!e.clientY)setAt(e.currentTarget.getBoundingClientRect())
        else show(e.clientX,e.clientY)
      }}
      onKeyDown={e=>{
        if(e.key==="ContextMenu"||e.shiftKey&&e.key==="F10"){
          e.preventDefault();e.stopPropagation()
          const rect=e.currentTarget.getBoundingClientRect()
          show(rect.left+rect.width/2,rect.bottom)
        }else if(e.key==="F2"){e.preventDefault();e.stopPropagation();edit()}
      }}><Pixel id={id}/><span>{name}</span></button>
    {at&&<Menu id="dusk-shortcut-menu" items={actions()} label={name} header={name} anchor={at} point onClose={how=>{
      setAt(null)
      if(how==="key")button.current?.focus({preventScroll:true})
    }}/>}
  </>
}
