import { useEffect, useRef, useState } from "react"
import {
  AppWindow, Box, Check, ChevronDown, Command, Download, ExternalLink, Grid2X2, HardDrive,
  LoaderCircle, PackageOpen, Pin, PinOff, Play, RefreshCw, Search, Sparkles, SquareTerminal, Trash2, X,
} from "lucide-react"
import { useWindowData } from "../session/content"
import { APPS, GROUPS } from "@uk/apps/index.ts"
import { isPageApp, type App, type TerminalApp } from "@uk/apps/types.ts"
import { KW } from "@uk/kw.ts"
import { wm } from "@uk/wm.ts"
import { showWindow } from "@uk/winmenu.tsx"
import { useStore } from "@uk/store.ts"
import { appPackages, launch, unavailable } from "@uk/launcher.ts"
import { appWindow as runningApp } from "@uk/appwindows.ts"
import { AppGlyph } from "@uk/components/icons.tsx"
import { useInstalls, showInstaller, cleanLine } from "@uk/installer.ts"
import { canPin, pin, unpin, isPinned, usePins } from "@uk/pins.ts"
import { openSection } from "@uk/sysapps.ts"
import { featureIds } from "../machine/catalog.ts"
import { baseName } from "../machine/paths"
import {
  distro, installedPackages, findPackages, executables, startProgram, runPackages, runCommand,
  validPackage, type Package, type Job,
} from "../machine/software"
import { Alert, appWindow, ask, formatBytes, message, notify, useUnload } from "./common"
import "./packages.css"

const id="app-packages"
const apps=APPS.filter((a):a is App & TerminalApp=>!isPageApp(a)&&!a.hidden)
const featured=featureIds.flatMap(id=>apps.filter(a=>a.id===id))
const groups=GROUPS.filter(g=>g.id!=="system")
const buttons=[
  {id:"discover",title:"Discover",icon:Sparkles},
  {id:"all",title:"All apps",icon:Grid2X2},
  {id:"installed",title:"Installed",icon:Check},
  {id:"packages",title:"Packages",icon:Box},
  {id:"run",title:"Run",icon:SquareTerminal},
]
const groupName=(id:string)=>groups.find(g=>g.id===id)?.title??"Linux"
const isInstalled=(d:TerminalApp,set:Set<string>)=>{
  const names=appPackages(d)
  return names.length>0&&names.every(n=>set.has(n))
}
interface Guard {busy:boolean}

export function openPackages(section?:string,search="") {
  if(wm.get(id)) {
    wm.focus(id)
    if(section)window.dispatchEvent(new CustomEvent("dusk-packages",{detail:section}))
    return
  }
  const guard:Guard={busy:false}
  appWindow("packages",<Packages guard={guard} initial={section} search={search}/>,{
    w:893,h:596,minW:380,
    onClose:()=>{
      if(guard.busy){wm.minimize(id);notify("Package manager is still working.");return false}
    },
  })
}

function Packages({guard,initial,search:initialQuery}:{guard:Guard;initial?:string;search:string}) {
  const [section,setSection]=useState(initial||"discover")
  useEffect(()=>{
    function navigate(e:Event){
      const target=(e as CustomEvent).detail
      if(buttons.some(button=>button.id===target))switchTo(target)
    }
    window.addEventListener("dusk-packages",navigate)
    return ()=>window.removeEventListener("dusk-packages",navigate)
  },[])
  const [query,setQuery]=useState(initialQuery)
  useWindowData(id,{section,query})
  const [installed,setInstalled]=useState(new Set<string>())
  const [error,setError]=useState("")
  const [working,setWorking]=useState("")
  const [results,setResults]=useState<Package[]|null>(null)
  const [pkg,setPackage]=useState("")
  const [bins,setBins]=useState<string[]>([])
  const [command,setCommand]=useState("")
  const [log,setLog]=useState("")
  const [showLog,setShowLog]=useState(true)
  const [showAll,setShowAll]=useState(false)
  const [details,setDetails]=useState("")
  const [port,setPort]=useState("8000")
  const output=useRef<HTMLPreElement>(null)
  const pane=useRef<HTMLDivElement>(null)
  const versions=useRef(0)
  const disk=useStore(s=>s.disk)
  const exitNode=useStore(s=>s.tailscale.exitNode?.usable)
  const state=useStore(s=>s.state)
  const installs=useInstalls()
  const active=Object.keys(installs).sort().join(",")
  usePins()
  useUnload(!!working)
  const inPackages=section==="packages"
  const isRun=section==="run"
  const manual=section==="installed"&&showAll
  const filter=query.trim().toLowerCase()
  const wantsAll=section==="all"||!!filter
  const pool=section==="installed"?
    apps.filter(a=>isInstalled(a,installed)):section==="discover"&&!filter?featured:
      wantsAll?apps:apps.filter(a=>a.group===section)
  const shown=pool.filter(a=>{
    if(section==="discover"&&!filter&&unavailable(a))return false
    return [a.title,a.id,a.desc,...appPackages(a)].some(s=>s.toLowerCase().includes(filter))
  }).sort((a,b)=>Number(!!unavailable(a))-Number(!!unavailable(b)))
  const title=buttons.find(b=>b.id===section)?.title??groupName(section)

  async function refresh(){
    const seq=++versions.current
    try{
      const result=await installedPackages()
      if(versions.current===seq) setInstalled(result)
    }catch(e){setError(message(e))}
  }
  useEffect(()=>{
    if(state==="running") void refresh()
  },[active,state])
  useEffect(()=>{if(output.current)output.current.scrollTop=output.current.scrollHeight},[log,showLog])

  function switchTo(page:string,term="") {
    setSection(page);setQuery(term);setPackage("");setResults(null);setError("");setDetails("")
    if(pane.current)pane.current.scrollTop=0
    if(page==="installed") {setShowAll(false);void refresh()}
  }
  async function inspect(name:string) {
    setPackage(name);setBins([])
    try {setBins(await executables(name))}catch(e){setError(message(e))}
  }
  async function manage(job:Job,names:string[]) {
    if(guard.busy)return
    if(job==="remove"&&!await ask("Review removal in Terminal?",`${names[0]} may be used by other apps. Review the package manager’s list before you confirm the removal.`,"Review"))return
    guard.busy=true
    setError("");setWorking(job==="install"?"Installing "+names.join(" "):job==="remove"?"Opening Terminal":"Updating package lists")
    setLog("");setShowLog(true)
    try {
      await runPackages(job,names,chunk=>setLog(old=>(old+chunk).slice(-30000)))
      if(job==="install") {notify("Installed "+names.join(", "));if(names.length===1)await inspect(names[0]!)}
      if(job==="update")notify("Package lists updated")
      await refresh()
    }catch(e){setError(message(e))}
    finally {guard.busy=false;setWorking("")}
  }
  async function search() {
    if(!filter||working)return
    setWorking("Searching "+distro());setError("");setPackage("");setResults(null)
    try{setResults(await findPackages(filter))}catch(e){setError(message(e))}
    finally{setWorking("")}
  }
  function start(app:App&TerminalApp) {
    const inst=installs[app.id]
    if(inst){showInstaller(app.id);return}
    const win=runningApp(app)
    if(win){showWindow(win.id);return}
    void launch(app).then(refresh).catch(e=>setError(message(e)))
  }
  function detailsFor(name:string) {
    return <div className="pkg-binaries">
      {!!bins.length?<><span>Launch in Linux</span><div className="ds-row">{bins.slice(0,20).map(exe=><button key={exe} title={exe} className="ds-button" onClick={()=>void startProgram(exe).catch(e=>setError(message(e)))}><Play/>{baseName(exe)}</button>)}</div></>:
        <span>No executable found in the package’s bin directories.</span>}
      <button className="ds-button plain danger" disabled={!!working} onClick={()=>void manage("remove",[name])}><Trash2/>Remove…</button>
    </div>
  }
  function row({name,description}:Package) {
    return <div className="pkg-row" key={name}>
      <div className="ds-row">
        <Box/>
        <div className="ds-space"><strong>{name}</strong><p>{description}</p></div>
        {installed.has(name)?
          <button className="ds-button" onClick={()=>pkg===name?setPackage(""):void inspect(name)}>Installed <ChevronDown/></button>:
          <button className="ds-button primary" disabled={!!working} onClick={()=>void manage("install",[name])}><Download/>Install</button>}
      </div>
      {pkg===name&&detailsFor(name)}
    </div>
  }
  function card(app:App&TerminalApp) {
    const why=unavailable(app),ready=isInstalled(app,installed)
    const inst=installs[app.id],names=appPackages(app),pinned=isPinned({app})
    const button=why?"Details":inst?.state==="failed"?"Review":inst?"Installing…":ready||!names.length?"Open":"Install & run"
    return <article key={app.id} className="ds-recipe" data-entry={app.id}>
      <div className="pkg-tile" style={{background:`linear-gradient(135deg, ${app.colors?.[0]||"#886acc"},${app.colors?.[1]||"#332f58"})`}}>
        <AppGlyph size={26} icon={app.icon||app.title.slice(0,1)}/>
      </div>
      <div className="pkg-info">
        <h3>{app.title}</h3>
        <p title={app.desc}>{app.desc}</p>
        <div className="ds-row">
          <button className={"ds-button "+(!why&&!ready&&!inst&&names.length?"primary":"")} disabled={!!working||state!=="running"}
            onClick={()=>why?setDetails(app.id):start(app)}>{inst?.state==="running"?<LoaderCircle className="ds-spin"/>:null}{button}</button>
          {canPin(app)&&<button className="ds-button plain" title={pinned?"Remove from Dock":"Pin to Dock"} aria-label={pinned?"Remove from Dock":"Pin to Dock"}
            onClick={()=>pinned?unpin({app}):pin({app})}>{pinned?<PinOff/>:<Pin/>}</button>}
          {!why&&<button className="ds-button plain" title="Package details" aria-label="Package details" onClick={()=>setDetails(details===app.id?"":app.id)}><ChevronDown/></button>}
        </div>
        {details===app.id&&<div className="pkg-details">
          {why&&<p>{why}</p>}
          {names.length>0&&<p>{names.join(", ")}</p>}
          {why&&<button className="ds-button plain" onClick={()=>openSection(why.includes("runs on")?"distro":"network")}>Settings <ExternalLink/></button>}
          {!why&&!!names.length&&!ready&&<button className="ds-button" disabled={!!working} onClick={()=>void manage("install",names)}>Install only</button>}
          {ready&&names.length>0&&<button className="ds-button" onClick={()=>{switchTo("installed",names[0]);setShowAll(true);void inspect(names[0]!)}}>Manage package</button>}
        </div>}
      </div>
    </article>
  }
  const packageRows=manual?[...installed].sort().filter(name=>name.toLowerCase().includes(filter))
    .map(name=>({name,description:""})):results
  return <div className="ds-app packages-app">
    <div className="ds-split">
      <aside className="ds-side ds-scroll">
        {buttons.map(({id:tab,title,icon:Icon})=><button key={tab} title={title} aria-label={title} aria-current={section===tab?"page":undefined} onClick={()=>switchTo(tab)}><Icon/><span>{title}</span></button>)}
        <div className="pkg-groups"><h3>Categories</h3>
          {groups.map(g=><button key={g.id} aria-current={section===g.id?"page":undefined} onClick={()=>switchTo(g.id)}>
            <AppGlyph size={15} icon={g.icon??g.title[0]!}/><span>{g.title}</span>
          </button>)}
        </div>
      </aside>
      <div className="pkg-main">
        <div className="ds-bar">
          {!isRun?<form className="ds-space ds-row" onSubmit={e=>{e.preventDefault();if(inPackages)void search();else if(shown.length===1&&!unavailable(shown[0]!))start(shown[0]!)}}>
            <Search/>
            <input value={query} autoCapitalize="none" autoComplete="off" className="ds-space" aria-label={inPackages?"Find a package":"Search apps"} placeholder={inPackages?"Package name, e.g. nano":manual?"Filter installed packages":"Search apps and tools"} onChange={e=>{setQuery(e.target.value);setResults(null);setPackage("")}}/>
            {query&&<button type="button" title="Clear" onClick={()=>{setQuery("");setResults(null)}}><X/></button>}
            {inPackages&&<button className="ds-button primary" disabled={!filter||!!working}>Search</button>}
          </form>:<strong>Run in Linux</strong>}
          {!inPackages&&!isRun&&<button className="ds-button plain" onClick={()=>switchTo("packages",query)}><PackageOpen/><span className="ds-wide">Find packages</span></button>}
          {inPackages&&<button className="ds-button plain" title="Update package lists" aria-label="Update package lists" onClick={()=>void manage("update",[])} disabled={!!working}><RefreshCw/></button>}
        </div>
        <Alert error={error} />
        <div ref={pane} className="ds-scroll pkg-content">
          <div className="pkg-heading">
            <h2>{title}</h2>
            {section==="installed"?<div className="ds-row">
              <button className="ds-button" aria-pressed={!showAll} onClick={()=>{setQuery("");setShowAll(false)}}>Apps</button>
              <button className="ds-button" aria-pressed={showAll} onClick={()=>{setQuery("");setShowAll(true)}}>Packages ({installed.size})</button>
              <button className="ds-button plain" title="Refresh" onClick={()=>void refresh()}><RefreshCw/></button>
            </div>:<span>{distro()} · ARM64</span>}
          </div>
          {section==="discover"&&!query&&<p className="pkg-lead">Linux apps for this machine. Installs use {distro()==="Debian"?"APT":"APK"} and stay on the guest disk.</p>}
          {isRun?<div className="pkg-run">
            <label htmlFor="ds-run-command"><Command/>Command</label>
            <form className="ds-row" onSubmit={e=>{e.preventDefault();if(command.trim())void runCommand(command).catch(e=>setError(message(e)))}}>
              <input id="ds-run-command" className="ds-input ds-space" autoCapitalize="none" autoFocus placeholder="htop" value={command} onChange={e=>setCommand(e.target.value)}/>
              <button className="ds-button primary" disabled={!command.trim()}><Play/>Run</button>
            </form>
            <p>Runs as your Linux user in a new terminal. Wayland programs open their own windows.</p>
            <label htmlFor="ds-preview-port"><AppWindow/>Web server in Linux</label>
            <form className="ds-row" onSubmit={e=>{e.preventDefault();KW.preview?.open(Number(port))}}>
              <input id="ds-preview-port" className="ds-input" type="number" required min="1" max="65535" value={port} onChange={e=>setPort(e.target.value)}/>
              <button className="ds-button"><ExternalLink/>Open port</button>
            </form>
            <p>Start a web server in the main guest, then preview its port here.</p>
          </div>:inPackages||manual?<div className="pkg-list">
            {inPackages&&<p className="pkg-lead">Search the {distro()} repositories or type the exact package name to install directly.</p>}
            {inPackages&&validPackage(filter)&&!results&&row({name:filter,description:"Exact package name"})}
            {inPackages&&!filter&&["jq","nano","git","python3","nodejs","tmux","htop"].map(name=>row({name,description:""}))}
            {packageRows?.map(row)}
            {packageRows?.length===0&&<p className="ds-empty">No packages found.</p>}
          </div>:<>
            <div className="ds-recipe-grid">{shown.map(card)}</div>
            {shown.length===0&&<div className="ds-empty">No matching apps.</div>}
            {filter&&<button className="ds-button pkg-searchmore" onClick={()=>switchTo("packages",query)}><Search/>Search {distro()} packages</button>}
          </>}
        </div>
        {(working||log)&&<div className="pkg-job">
          <button onClick={()=>setShowLog(!showLog)}>{working?<LoaderCircle className="ds-spin"/>:error?<Box/>:<Check/>}
            <span className="ds-space">{working||"Package log"}</span><ChevronDown/></button>
          {showLog&&log&&<pre className="ds-scroll" ref={output}>{log.split("\n").map(cleanLine).join("\n")}</pre>}
        </div>}
        <footer className="ds-bar ds-foot">
          <HardDrive/><span>{disk?formatBytes(disk.size)+(disk.saved?" · saved locally":" · temporary"):"Temporary"}</span>
          <span className="ds-space"/>
          <button onClick={()=>openSection("network")}>{!KW.config.net?"Network off":exitNode?"Tailscale exit node":KW.config.wisp?.length?"Wisp proxy":"Package mirrors"}</button>
        </footer>
      </div>
    </div>
  </div>
}
