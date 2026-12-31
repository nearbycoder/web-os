import { useEffect, useRef, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine, CircleStop, ArrowLeftRight, HardDrive, Play, Power, Settings2 } from "lucide-react"
import { useWindowData } from "../session/content"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import "@xterm/xterm/css/xterm.css"
import { KW } from "@uk/kw.ts"
import { wm } from "@uk/wm.ts"
import { store } from "@uk/prefs.ts"
import { bridge, closeRoute } from "../connect/route"
import { createBloodMachine, diskJob } from "../machine/blood.ts"
import { checkTransfer } from "../machine/exchange.ts"
import { HOME, childPath } from "../machine/paths.ts"
import { uploadFile, refreshFiles } from "../machine/linux.ts"
import { bloodMemory } from "../machine/resources.ts"
import { volumeLabel, volumeSizes } from "../machine/volume.ts"
import { Alert, appWindow, ask, download, formatBytes, message, notify, useUnload } from "./common"
import "./blood.css"

type Phase="starting"|"running"|"stopping"|"off"|"busy"
interface MachineControls {
  running:boolean; busy:boolean; focus:()=>void; close:()=>void
}
const encoder=new TextEncoder()
const id="app-blood"
const memoryDefault=()=> {
  const saved=Number(store("blood-ram"))
  return bloodMemory.some(s=>s===saved)?saved:KW.config.mobile?384:1024
}

const offerEvent="dusk-x86-offer"
export function openBlood(file?:File,startNow=true) {
  if(file) {
    checkTransfer(file.name,file.size)
    if(!KW.config.net)throw Error("Enable networking to exchange files with Bloody Kernel.")
  }
  if(wm.get(id)) {
    wm.focus(id)
    if(file)window.dispatchEvent(new CustomEvent(offerEvent,{detail:file}))
    return
  }
  const controls:MachineControls={running:false,busy:false,focus:()=>{},close:()=>{}}
  appWindow("blood",<Blood controls={controls} initial={file} startNow={startNow}/>,{
    w:786,h:528,minW:385,minH:265,
    onFocus:()=>controls.focus(),
    onClose:()=>{
      if(controls.busy) {notify("Wait for the disk operation to finish.");return false}
      if(!controls.running) return true
      controls.close()
      return false
    },
  })
}

function Blood({controls,initial,startNow}:{controls:MachineControls;initial?:File;startNow:boolean}) {
  const [exchange,setExchange]=useState(!!initial)
  const [offer,setOffer]=useState<File|null>(initial||null)
  const [received,setReceived]=useState<File|null>(null)
  const [copying,setCopying]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const [phase,setPhase]=useState<Phase>("starting")
  const [status,setStatus]=useState("Starting the x86 machine")
  const [error,setError]=useState("")
  const [temporary,setTemporary]=useState(false)
  const [show,setShow]=useState(false)
  const [memory,setMemory]=useState(memoryDefault)
  const [capacity,setCapacity]=useState(1024)
  const [used,setUsed]=useState(0)
  const [hasDisk,setHasDisk]=useState(false)
  const host=useRef<HTMLDivElement>(null),terminal=useRef<Terminal|null>(null)
  const worker=useRef<Worker|null>(null),timer=useRef<number|undefined>(undefined)
  const input=useRef<HTMLInputElement>(null)
  useUnload(!["off"].includes(phase))
  const busy=phase==="busy"
  const active=phase!=="off"&&!busy
  useWindowData(id,{running:active&&!temporary})
  const focus=()=>{if(!KW.config.coarse) terminal.current?.focus()}
  function send(s:string) {worker.current?.postMessage({type:"input",bytes:encoder.encode(s)})}
  async function inspect() {
    try {
      const data=await diskJob({type:"inspect"})
      setUsed(data.bytes||0);setHasDisk(!!data.size)
      if(data.size) setCapacity(data.size)
    }catch{setUsed(0)}
  }
  function share(file:File|null) {
    try{
      if(file)checkTransfer(file.name,file.size)
      setOffer(file)
      worker.current?.postMessage({type:"offer",file})
      if(file){setExchange(true);setShow(false)}
    }catch(e){notify(message(e))}
  }
  function clearReceived() {
    worker.current?.postMessage({type:"clear"})
    setReceived(null)
  }
  async function toDownloads(file:File){
    setCopying(true)
    try{
      await uploadFile(childPath(HOME+"/Downloads",file.name),file,false)
      refreshFiles()
      notify(file.name+" saved in Linux Downloads")
      clearReceived()
    }catch(e){notify(message(e))}
    finally{setCopying(false)}
  }
  function finish(failed:string,status:string) {
    clearTimeout(timer.current)
    closeRoute("x86")
    worker.current?.terminate()
    worker.current=null
    controls.running=false
    setError(failed);setPhase("off");setStatus(status)
    setShow(true);setOffer(null)
    void inspect()
  }
  function start(temp=false) {
    if(worker.current||controls.busy)return
    setTemporary(temp);setError("");setShow(false)
    if(!crossOriginIsolated||typeof SharedArrayBuffer==="undefined") {
      finish("Bloody Kernel requires an isolated HTTPS page with shared memory. See Dusk Guide for hosting requirements.","Offline")
      return
    }
    const term=terminal.current!
    term.reset()
    controls.running=true
    setPhase("starting");setStatus("Starting")
    const w=worker.current=createBloodMachine()
    let errors=""
    timer.current=window.setTimeout(()=>{if(worker.current===w) setStatus("Booting · slower devices may need a minute")},30000)
    w.onerror=e=>finish(e.message||"The machine worker stopped unexpectedly","Offline")
    w.onmessage=({data})=>{
      if(worker.current!==w)return
      switch(data.type){
        case "status":setStatus(data.text);break
        case "size":if(!temp){setCapacity(data.size);setHasDisk(true)}break
        case "log":errors=(errors+data.text+"\n").slice(-1300);console.info("[blood]",data.text);break
        case "received":
          setReceived(data.file);setExchange(true);setShow(false)
          notify("File ready in Bloody Kernel → Exchange")
          break
        case "bytes":term.write(data.data);break
        case "error":finish(data.text+(errors?"\n"+errors:""),"Stopped");break
        case "exit":finish("",data.text);break
        case "ready":clearTimeout(timer.current);setPhase("running");setStatus("Running");if(wm.focused()===id)focus();break
      }
    }
    w.postMessage({type:"boot",ephemeral:temp,memory,capacity,cols:term.cols,rows:term.rows,network:KW.config.net,bridge:KW.config.net?bridge("x86"):undefined,servers:KW.config.wisp??[]})
    if(offer)w.postMessage({type:"offer",file:offer})
    if(received)w.postMessage({type:"hold"})
  }
  async function stop(close:boolean) {
    const w=worker.current
    if(!w)return
    if(!await ask(close?"Close Bloody Kernel?":"Force power off?",
      "The machine will stop immediately. Unsaved work may be lost. For a clean shutdown, cancel and type exit at the root prompt.",close?"Close machine":"Force off",true))return
    if(worker.current!==w)return
    setPhase("stopping");setStatus("Flushing disk")
    const done=()=>{if(close)wm.remove(id)}
    const wait=window.setTimeout(()=>{if(worker.current===w)finish("The machine did not finish flushing.","Stopped");done()},5000)
    w.addEventListener("message",e=>{
      if(["exit","error"].includes(e.data.type)) {
        clearTimeout(wait)
        if(e.data.type==="exit")done()
      }
    })
    w.postMessage({type:"stop"})
  }
  controls.focus=focus
  controls.close=()=>void stop(true)
  useEffect(()=>{
    const term=new Terminal({
      fontFamily:'"Geist Mono Variable", ui-monospace, monospace',
      fontSize:KW.config.mobile?12:14, convertEol:true, lineHeight:1.22,cursorBlink:true,scrollback:8000,
      theme:{background:"#131426",foreground:"#e3e2f3",cursor:"#ffaa82",magenta:"#ffa0c8",brightMagenta:"#ff9cbd",green:"#97dfbb",brightGreen:"#96e8bd",blue:"#91adff",brightBlue:"#a9bbff"},
    })
    terminal.current=term
    const fit=new FitAddon()
    term.loadAddon(fit);term.open(host.current!)
    const fitNow=()=>{if(host.current?.clientWidth&&host.current.clientHeight) fit.fit()}
    const resize=new ResizeObserver(fitNow)
    resize.observe(host.current!);fitNow()
    term.onData(send)
    term.onBinary(s=>worker.current?.postMessage({type:"input",bytes:Uint8Array.from(s,c=>c.charCodeAt(0))}))
    const flush=()=>worker.current?.postMessage({type:"flush"})
    const incoming=(event:Event)=>share((event as CustomEvent<File>).detail)
    window.addEventListener(offerEvent,incoming)
    window.addEventListener("pagehide",flush)
    controls.focus=focus
    if(startNow)start()
    else { setPhase("off");setStatus("Machine off");void inspect() }
    return ()=>{
      window.removeEventListener(offerEvent,incoming)
      window.removeEventListener("pagehide",flush);clearTimeout(timer.current)
      closeRoute("x86")
      worker.current?.terminate();worker.current=null
      resize.disconnect();term.dispose();terminal.current=null
    }
    // One worker belongs to this window's lifetime, including minimization.
  },[])
  async function manage(action:"reset"|"restore"|"backup",file?:File) {
    if(active||busy||controls.busy)return
    if(action==="restore"&&!file)return
    if(action!=="backup"&&hasDisk&&!await ask(action==="reset"?"Reinstall Bloody Kernel?":"Restore x86 disk?",
      "This replaces every file on the x86 disk. The main Linux machine is unchanged.",action==="reset"?"Reinstall":"Restore",true))return
    if(worker.current||controls.busy)return
    controls.busy=true
    setError("");setPhase("busy");setStatus(action==="backup"?"Compressing backup":"Writing disk")
    try {
      const r=await diskJob(action==="restore"?{type:"restore",file:file!}:action==="reset"?{type:"reset",capacity}:{type:"backup"})
      if(action==="backup"&&r.blob) download(r.blob,`dusk-blood-${new Date().toISOString().slice(0,10)}.kwsparse.gz`)
      else {setCapacity(r.size);setTemporary(false)}
      setStatus(action==="backup"?"Backup ready":"Ready to start")
      await inspect()
    }catch(e){setError(message(e));setStatus("Stopped")}
    finally{controls.busy=false;setPhase("off")}
  }
  return <div className="ds-app blood">
    <div className="ds-bar">
      <span className="blood-state" data-state={phase}>{status}</span>
      <span className="ds-space"/>
      {KW.config.net&&<button className="ds-button" aria-label="Exchange files" title="Exchange files" aria-pressed={exchange}
        onClick={()=>{setShow(false);setExchange(!exchange)}}><ArrowLeftRight/><span className="blood-wide">Exchange</span>{received&&" •"}</button>}
      {active?<button className="ds-button" aria-label="Force power off" title="Force power off" disabled={phase==="stopping"} onClick={()=>void stop(false)}><CircleStop/><span className="blood-wide">Force off</span></button>:
        <button className="ds-button primary" disabled={busy} onClick={()=>start()}><Play/>Start</button>}
      <button className="ds-button" aria-pressed={show} aria-label="Machine options" title="Machine options" onClick={()=>{setExchange(false);setShow(!show)}}><Settings2/></button>
    </div>
    <Alert error={error}/>
    {exchange&&<div className="blood-options blood-exchange">
      <div className="ds-row">
        <input hidden type="file" aria-label="Choose a file for Bloody Kernel" ref={fileInput} onChange={e=>{const file=e.target.files?.[0];if(file)share(file);e.target.value=""}}/>
        <button className="ds-button" onClick={()=>fileInput.current?.click()}><ArrowUpFromLine/>Offer file…</button>
        {offer?<><span>{offer.name} · {formatBytes(offer.size)}</span>
          <button className="ds-button" onClick={()=>share(null)}>Revoke</button></>:
          <span>Up to 64 MiB from this device or Files.</span>}
      </div>
      <p>Run <code>dusk-get</code> in the x86 shell to copy the offered file. Use <code>dusk-send FILE</code> to bring one back.</p>
      {received&&<div className="ds-row">
        <span>{received.name} · {formatBytes(received.size)}</span>
        <button className="ds-button primary" disabled={copying} onClick={()=>void toDownloads(received)}>Save to Linux</button>
        <button className="ds-button" onClick={()=>download(received,received.name)}>Download</button>
        <button className="ds-button" disabled={copying} onClick={clearReceived}>Clear</button>
      </div>}
    </div>}
    {show&&<div className="blood-options">
      <div className="ds-row">
        <label>Memory <select className="ds-input" value={memory} disabled={active||busy} onChange={e=>{store("blood-ram",e.target.value);setMemory(Number(e.target.value))}}>
          {bloodMemory.map(m=><option key={m} value={m}>{volumeLabel(m)}</option>)}</select></label>
        <button type="button" className="ds-button" disabled={active||busy} onClick={()=>start(true)}><Power/>Temporary boot</button>
      </div>
      {active?<p>Type <code>exit</code> at the root prompt to sync the disk and power off. Stop the machine before changing memory or managing the disk.</p>:<>
        <div className="ds-row">
          <label>Fresh disk <select className="ds-input" value={capacity} disabled={busy} onChange={e=>setCapacity(+e.target.value)}>
            {volumeSizes.map(s=><option key={s} value={s}>{volumeLabel(s)}</option>)}</select></label>
          <button className="ds-button" disabled={busy} onClick={()=>void manage("reset")}><HardDrive/>{hasDisk?"Reinstall…":"Create"}</button>
          <button className="ds-button" disabled={busy||!hasDisk} onClick={()=>void manage("backup")}><ArrowDownToLine/>Back up</button>
          <button className="ds-button" disabled={busy} onClick={()=>input.current?.click()}><ArrowUpFromLine/>Restore…</button>
          <input type="file" hidden ref={input} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void manage("restore",file)}}/>
        </div>
        <p>{used?formatBytes(used)+" stored. ":""}Start reopens the saved disk. A temporary boot gives you a fresh 256 MiB disk that vanishes on shutdown.</p>
      </>}
    </div>}
    <div className="blood-term" ref={host} aria-label="Bloody Kernel terminal" onClick={()=>terminal.current?.focus()}/>
    <footer className="ds-bar ds-foot">
      <span>x86_64</span><span>{volumeLabel(memory)} RAM</span>
      <span>{temporary?"Temporary":volumeLabel(capacity)+" ext4"}</span>
      <span className="ds-space"/><span>{KW.config.net?"Alpine · apk":"Offline"}</span>
    </footer>
  </div>
}
