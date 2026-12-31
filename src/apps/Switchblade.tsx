import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ExternalLink, Puzzle, SquareTerminal } from "lucide-react"
import { KW } from "@uk/kw.ts"
import { wm, wm$ } from "@uk/wm.ts"
import { useStore } from "@uk/store.ts"
import { useWindowData } from "../session/content"
import type { LauncherView } from "../session/model"
import { guest } from "../machine/linux"
import { launcher } from "../switchblade/client"
import { loadPacks, type Catalog, type Pack } from "../switchblade/library"
import { webURL, type Command, type Source } from "../switchblade/runtime"
import type { PinnedCommand } from "../switchblade/menus"
import { PluginPanel } from "../switchblade/PluginPanel"
import { EditPlugin, Plugins, example } from "../switchblade/Plugins"
import { SearchPanel } from "../switchblade/Search"
import { Alert, appWindow, ask, message, notify } from "./common"
import "./switchblade.css"

type Launch={page:"restore";view:LauncherView}|{page:"search";query?:string}|{page:"plugins"|"add"}|{page:"command";pin:PinnedCommand}
type Selection={pack:Pack;command:Command}
type Panel="search"|"plugins"|"edit"|"argument"|"run"
const id="app-switchblade",navigate="dusk-switchblade"
const focus=()=>{const input=document.getElementById("sb-input");if(input&&!KW.config.coarse)input.focus()}
const close=()=>wm.close(id)
export function openSwitchblade(start:Launch={page:"search"}){
  if(wm.get(id)){
    wm.focus(id)
    window.dispatchEvent(new CustomEvent(navigate,{detail:start}))
    return
  }
  const {area}=wm$.get()
  const protect={dirty:false}
  appWindow("switchblade",<Switchblade start={start} protect={protect}/>,{
    w:666,h:476,minW:324,minH:258,x:Math.max(0,(area.w-666)/2),y:Math.max(0,(area.h-476)*.34),
    onFocus:()=>requestAnimationFrame(focus),
    onClose:()=>{
      if(!protect.dirty)return true
      void ask("Discard this plugin draft?","Your uninstalled changes will be discarded.","Discard",true).then(ok=>{if(ok&&wm.get(id))wm.remove(id)})
      return false
    },
  })
}
export function toggleSwitchblade(){
  if(wm.focused()===id)close()
  else openSwitchblade()
}

function Switchblade({start,protect}:{start:Launch;protect:{dirty:boolean}}){
  const [panel,show]=useState<Panel>("search")
  const [catalog,setCatalog]=useState<Catalog>({packs:[],issues:[]})
  const [revision,refresh]=useState(0)
  const [busy,setBusy]=useState(true)
  const [query,changeQuery]=useState("")
  const [error,setError]=useState("")
  const [source,editSource]=useState<Source>({manifest:example})
  const [editing,editPack]=useState<Pack>()
  const [selected,select]=useState<Selection>()
  const [arg,setArg]=useState("")
  const [target,setTarget]=useState<Command>()
  const [entry,request]=useState<Launch|undefined>(start)
  const running=useStore(s=>s.state==="running")
  const serial=useRef(0)
  function load(){refresh(r=>r+1)}
  function set(next:Panel){serial.current++;show(next);setError("")}
  function back(){set("search");requestAnimationFrame(focus)}
  function manage(){set("plugins")}
  function edit(pack?:Pack){editPack(pack);editSource(pack?.source??{manifest:example});set("edit")}
  protect.dirty=panel==="edit"&&(source.manifest!==(editing?.source.manifest??example)||source.wasm!==editing?.source.wasm)
  // An interrupted action always returns to the search page. Never recover
  // a running command, a permission prompt, or an imported module's bytes.
  const saved:LauncherView=entry?.page==="restore"?entry.view:{
    page:panel==="plugins"||panel==="edit"?panel:"search",query,
  }
  if(panel==="edit"&&entry?.page!=="restore"){
    saved.editing=editing?.digest
    if(protect.dirty)saved.source=source.manifest
    if(source.wasm!==editing?.source.wasm)saved.module=source.wasm?"pick":"removed"
  }
  useWindowData(id,{launcher:saved})
  function navigateBack(){
    if(panel==="search")close()
    else if(panel==="edit"){
      if(protect.dirty)void ask("Discard your changes?","Go back without installing this plugin.","Discard",true).then(ok=>{if(ok)manage()})
      else manage()
    }else back()
  }
  useEffect(()=>{
    function incoming(e:Event){
      if(protect.dirty){notify("Finish editing your plugin before switching views.");return}
      request((e as CustomEvent<Launch>).detail)
    }
    window.addEventListener(navigate,incoming)
    return ()=>window.removeEventListener(navigate,incoming)
  },[protect])
  useEffect(()=>{
    let stale=false
    setBusy(true)
    void loadPacks().then(value=>{if(!stale)setCatalog(value)})
      .catch(e=>{if(!stale)setError(message(e))})
      .finally(()=>{if(!stale)setBusy(false)})
    return ()=>{stale=true}
  },[revision,running])
  function run(pack:Pack,command:Command){
    if(!pack.enabled)return
    setArg("");select({pack,command});setTarget(undefined)
    if(command.placeholder)set("argument")
    else void prepare(pack,command,"")
  }
  useEffect(()=>{
    if(!entry)return
    if(entry.page==="restore"){
      const v=entry.view
      if(v.editing&&busy)return
      changeQuery(v.query??"")
      if(v.page==="edit"){
        const p=v.editing?catalog.packs.find(p=>!p.bundled&&p.digest===v.editing):undefined
        if(v.editing&&!p&&v.source===undefined){
          manage();setError("This plugin changed in Linux. Review the current version.")
        }else{
          edit(p)
          editSource({manifest:v.source??p?.source.manifest??example,wasm:v.module?undefined:p?.source.wasm})
          if(v.editing&&!p)setError("The installed plugin changed. Your manifest is open as a new draft.")
          else if(v.module==="pick")setError("Your manifest was recovered. Choose the .wasm file again to include it.")
        }
      }else if(v.page==="plugins")manage()
      else back()
    }else if(entry.page==="command"){
      if(busy)return
      const {pin}=entry
      const p=catalog.packs.find(p=>p.enabled&&p.manifest.slug===pin.slug&&p.digest===pin.digest)
      const c=p?.manifest.commands.find(c=>c.name===pin.command)
      if(p&&c)run(p,c)
      else{manage();setError("Review this plugin. It has changed or is disabled.")}
    }else if(entry.page==="plugins")manage()
    else if(entry.page==="add")edit()
    else if(entry.page==="search"){changeQuery(entry.query??"");back()}
    request(undefined)
  },[entry,busy,catalog])
  async function prepare(pack:Pack,command:Command,value:string){
    setError("")
    const token=++serial.current
    try{
      if(!pack.enabled)throw Error("Enable this plugin first.")
      if(command.placeholder&&!command.optional&&!value.trim())throw Error("Enter "+command.placeholder+".")
      const m=await launcher.call("describe",{source:pack.source,arg:value})
      if(token!==serial.current)return
      const c=m.commands.find(c=>c.name===command.name)
      if(!c)throw Error("Command is missing.")
      setArg(value);setTarget(c);set("run")
    }catch(e){if(token===serial.current)setError(message(e))}
  }
  async function launchCommand(c:Command){
    try{
      if(!KW.windows||!c.argv.length)throw Error("Wait for the Linux terminal to start.")
      await guest()
      // Forward one argv vector, even for whitespace and shell punctuation.
      await KW.windows.open({window:"new",name:"Switchblade",file:"/bin/sh",args:["-lc",String.raw`
cd "$HOME" || exit 1
"$@"
code=$?
printf '\n[Command exited with status %s]\n' "$code"
exec "$SHELL" -i`,"switchblade",...c.argv]})
      close()
    }catch(e){setError(message(e))}
  }
  return <div className="ds-app sb" onKeyDown={e=>{
    if(e.key==="Escape"&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();navigateBack()}
  }}>
    <Alert error={error}/>
    {panel==="search"&&<SearchPanel catalog={catalog} busy={busy} query={query} change={changeQuery} plugins={manage} add={()=>edit()} run={run} close={close}/>}
    {panel==="plugins"&&<Plugins catalog={catalog} busy={busy} back={back} refresh={load} edit={edit} run={run}/>}
    {panel==="edit"&&<EditPlugin pack={editing} source={source} change={s=>{setError("");editSource(s)}} back={navigateBack} done={()=>{load();manage()}}/>}
    {panel==="argument"&&selected&&<form className="sb-prompt" onSubmit={e=>{e.preventDefault();void prepare(selected.pack,selected.command,arg)}}>
      <Puzzle/><h2>{selected.command.title}</h2>
      <label htmlFor="sb-arg">{selected.command.placeholder}{selected.command.optional?" (optional)":""}</label>
      <input id="sb-arg" className="ds-input" autoComplete="off" spellCheck="false" autoFocus maxLength={230} value={arg} onChange={e=>setArg(e.target.value)}/>
      <div className="ds-row"><button type="button" className="ds-button" onClick={back}>Back</button>
        <button className="ds-button primary" disabled={!arg.trim()&&!selected.command.optional}>Continue</button></div>
    </form>}
    {panel==="run"&&selected&&target&&(target.mode?
      <PluginPanel key={selected.pack.digest+target.name} pack={selected.pack} command={target} arg={arg} back={back}/>:
      <div className="ds-scroll sb-prompt">
        {target.url?<ExternalLink/>:<SquareTerminal/>}
        <h2>{target.title}</h2>
        <p>{selected.pack.manifest.title} wants to {target.url?"open this link in a device tab.":"run a program as your Linux user. Only run commands you trust."}</p>
        <pre>{target.url??target.argv.map(v=>JSON.stringify(v)).join(" ")}</pre>
        <div className="ds-row">
          <button className="ds-button" onClick={back}><ArrowLeft/>Back</button>
          {target.url?<a className="ds-button primary" target="_blank" rel="noopener noreferrer" href={webURL(target.url)}>Open link <ExternalLink/></a>:
            <button className="ds-button primary" onClick={()=>void launchCommand(target)}>Run in Linux</button>}
        </div>
      </div>)}
  </div>
}
