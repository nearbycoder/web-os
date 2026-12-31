import { useEffect, useRef, useState } from "react"
import { installDesktop, useInstalled } from "./display"
import { Shortcut } from "./Shortcut"
import { openApp, report } from "../apps/registry"
import { useTheme } from "@uk/themes/index.ts"
import { useStore } from "@uk/store.ts"
import { KW } from "@uk/kw.ts"
import { selectTerminal } from "@uk/terminals.ts"
import { openSettings, openSection, showSystem } from "@uk/sysapps.ts"
import { useWm, wm } from "@uk/wm.ts"

function HomeClock(){
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{
    const id=window.setInterval(()=>setNow(new Date()),5000)
    return ()=>clearInterval(id)
  },[])
  return <div className="dusk-home-clock">
    <strong>{new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"}).formatToParts(now).map((p,i)=>
      p.type==="dayPeriod"?<small key={i}>{p.value}</small>:p.type==="literal"?p.value.trim():p.value)}</strong>
    <span>{now.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"})}</span>
  </div>
}

export function Shortcuts() {
  const theme=useTheme()
  const installed=useInstalled()
  const running=useStore(s=>s.state==="running")
  const compact=useWm(s=>s.compact)
  const focused=useWm(s=>s.focused)
  const initial=useRef(true)
  // Present a touch desktop after the first successful boot. Never interrupt
  // an app the visitor has already opened, a resumed session or a command URL.
  useEffect(()=>{
    if(!initial.current||!running)return
    initial.current=false
    if(theme.id==="dusk"&&compact&&wm.focused()==="terminal-1"&&
       ![...new URLSearchParams(location.search).keys()].some(k=>/^(cmd|command|run|app|resume|exec|showcase)$/.test(k))){
      wm.minimize("terminal-1")
    }
  },[running,compact,theme.id,initial])
  if(theme.id!=="dusk") return null
  function openWelcome() {
    if(!running || !KW.config.distro) return openApp("guide")
    void import("../apps/Editor").then(m=>m.openEditor("/home/user/Welcome.txt")).catch(report)
  }
  const items:[string,string,()=>void][]=compact?[
    ["files","Files",()=>openApp("files")],["web","Browser",()=>openApp("web")],["packages","App Center",()=>openApp("packages")],
    ["terminal","Terminal",()=>selectTerminal(0)],["editor","Text Editor",()=>openApp("editor")],["blood","Bloody Kernel",()=>openApp("blood")],
    ["access","Remote Access",()=>openApp("access")],["system","System",showSystem],["settings","Settings",openSettings],
    ["switchblade","Switchblade",()=>openApp("switchblade")],["welcome","Welcome.txt",openWelcome],installed?["install","Storage",()=>openSection("storage")]:["install","Install Dusk",()=>void installDesktop()],
  ]:[
    ["files","Home",()=>openApp("files")],["packages","App Center",()=>openApp("packages")],
    ["blood","Bloody Kernel",()=>openApp("blood")],["web","Browser",()=>openApp("web")],["switchblade","Switchblade",()=>openApp("switchblade")],["welcome","Welcome.txt",openWelcome],
  ]
  return <nav id="dusk-shortcuts" aria-label="Desktop shortcuts" inert={compact&&!!focused}>
    {compact&&<HomeClock/>}
    {items.map(([id,label,open])=><Shortcut key={id} id={id} label={label} open={open} running={running}/>)}
  </nav>
}
