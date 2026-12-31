import { useState } from "react"
import { ArrowUpRight, CircleCheck, Cloud, Download, Laptop, LoaderCircle, Unplug, RefreshCw } from "lucide-react"
import { KW } from "@uk/kw.ts"
import { useStore } from "@uk/store.ts"
import { setExitNode } from "@uk/tailscale.ts"
import { openSection } from "@uk/sysapps.ts"
import { Alert, message } from "../apps/common"
import { knownPeer, verifyPeer, type Peer } from "./peer"
import { chooseRoute, probeLocal, routeLabel, useRoute } from "./route"
import { connectSession, decide, disconnectSession, remoteSummary, syncNow, useSyncStatus } from "./session"

const release="https://github.com/nearbycoder/web-os/releases/download/connect-v1.0.0/"
const help="https://github.com/nearbycoder/web-os/blob/main/connect/README.md"
const outside={target:"_blank",rel:"noopener noreferrer"} as const
const handheld=()=>/Android|iPad|iPhone|iPod/i.test(navigator.userAgent)||navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1
function Downloads(){
  const platform=/Win/i.test(navigator.platform)?"windows":/Mac/i.test(navigator.platform)?"darwin":"linux"
  const cpu=/ARM64|aarch64/i.test(navigator.userAgent)||platform==="darwin"?"arm64":"amd64"
  const [build,setBuild]=useState(platform+"-"+cpu)
  return <details className="connect-downloads">
    <summary>Get Dusk Connect</summary>
    <p>Download and unzip on a computer you control. Launch Dusk Connect for this computer only, or run <b>Start with Tailscale</b> to share with your own devices. Leave it running.</p>
    <div className="ds-row">
      <select className="ds-input" aria-label="Computer type" value={build} onChange={e=>setBuild(e.target.value)}>
        <option value="windows-amd64">Windows · x64</option><option value="windows-arm64">Windows · ARM64</option>
        <option value="darwin-arm64">Mac · Apple silicon</option><option value="darwin-amd64">Mac · Intel</option>
        <option value="linux-amd64">Linux · x64</option><option value="linux-arm64">Linux · ARM64</option>
      </select>
      <a className="ds-button" href={release+"dusk-connect-"+build+".zip"} {...outside}><Download/>Download ZIP</a>
    </div>
    <small>These builds are unsigned. Review the <a href={help} {...outside}>source and setup instructions <ArrowUpRight/></a> before running.</small>
  </details>
}

export function ConnectPanel(){
  const ts=useStore(s=>s.tailscale)
  const sync=useSyncStatus()
  const network=useRoute()
  const [target,setTarget]=useState("")
  const [drafts,setDrafts]=useState(sync.account?.drafts??false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const available=useStore(s=>s.state==="running")&&!!KW.config.distro&&!KW.config.root
  const own:Peer[]=ts.devices.flatMap(p=>{const me=knownPeer(p);return me?[me]:[]})
  const chosen=own.find(p=>String(p.id)===target)??own.find(p=>p.id===sync.account?.peer.id)??
    own.find(p=>p.name.split(".")[0]===location.hostname.split(".")[0])??(own.length===1?own[0]:undefined)
  const other=remoteSummary()
  async function action(f:()=>Promise<void>){
    if(busy)return
    setBusy(true);setError("")
    try{await f()}catch(e){setError(message(e))}finally{setBusy(false)}
  }
  async function connect(){
    if(!chosen)return
    await verifyPeer(chosen)
    if(!ts.exitNode)chooseRoute({mode:"peer",peer:chosen})
    await connectSession(chosen,drafts)
  }
  async function local(){
    await probeLocal()
    chooseRoute({mode:"local"})
  }
  const connected=!!chosen&&sync.account?.peer.id===chosen.id
  const configured=connected&&sync.account?.drafts===drafts&&(network.mode==="exit"||network.mode==="peer"&&network.peer.id===chosen?.id)
  return <section className="connect-panel">
    <header><Cloud/>Internet &amp; desktop sync<span className="ds-space"/>{busy&&<LoaderCircle className="ds-spin"/>}</header>
    <div id="dusk-connect-status" data-mode={network.mode}>
      <CircleCheck/><span>Linux apps and packages</span><b>{routeLabel(network)}</b>
    </div>
    {ts.state==="running"?<>
      <p>Choose your computer running Dusk Connect. Your devices can share a desktop layout through Tailscale. Each keeps its own Linux disk, installed apps and logins.</p>
      <label htmlFor="dusk-connect-peer">Your Tailscale computer</label>
      <select id="dusk-connect-peer" className="ds-input" value={chosen?.id??""} onChange={e=>setTarget(e.target.value)}>
        <option value="" disabled>{own.length?"Choose a device…":"No other personal devices found"}</option>
        {own.map(p=><option key={p.id} value={p.id}>{p.name.split(".")[0]} · {p.address}{ts.devices.find(n=>n.id===p.id)?.online===false?" · offline":""}</option>)}
      </select>
      <label className="connect-include"><input type="checkbox" checked={drafts} onChange={e=>setDrafts(e.currentTarget.checked)}/>Include unsaved text drafts</label>
      <div className="ds-row">
        {!configured&&<button type="button" className="ds-button primary" id="dusk-connect-peer-go" disabled={!available||busy||!chosen} onClick={()=>void action(connect)}>{ts.exitNode?"Sync desktop":connected?"Apply settings":"Use for internet & sync"}</button>}
        {sync.account&&<>
          <button className="ds-button" disabled={busy||!!other} onClick={()=>void action(()=>syncNow(true))}><RefreshCw/>Sync now</button>
          <button className="ds-button plain" disabled={busy} onClick={disconnectSession}>Stop sync</button>
        </>}
      </div>
    </>:<p>{handheld()?"Sign in above to use a computer running Dusk Connect on your Tailscale network.":"Use Dusk Connect on this computer for guest web access, or sign in above to share a desktop and web access over your tailnet."}</p>}
    {sync.account&&<div className="dusk-sync-note" data-phase={sync.phase} role="status">
      <strong>{sync.account.peer.name.split(".")[0]}{sync.last?" · "+new Date(sync.last).toLocaleTimeString():""}</strong> {sync.message}
      {other&&<>
        <p>{other.windows} windows · {other.time}</p>
        <div className="ds-row">
          <button className="ds-button primary" disabled={busy} onClick={()=>void action(()=>decide(true))}>Open tailnet desktop</button>
          <button className="ds-button" disabled={busy} onClick={()=>void action(()=>decide(false))}>Keep this desktop</button>
        </div>
      </>}
    </div>}
    {network.mode!=="browser"&&<small>{network.mode==="exit"?"The main Linux guest uses the selected exit node.":"Dusk Connect carries HTTP and HTTPS to public sites."} If the selected route goes offline, downloads pause until you reconnect or switch routes.</small>}
    <div className="ds-row">
      {!handheld()&&network.mode==="browser"&&<button className="ds-button" id="dusk-connect-local" disabled={busy||!KW.config.net} onClick={()=>void action(local)}><Laptop/>Use this computer</button>}
      {network.mode!=="browser"&&<button className="ds-button" disabled={busy} onClick={()=>{chooseRoute({mode:"browser"});if(ts.exitNode)setExitNode("")}}><Unplug/>Use {KW.config.wisp?.length?"default proxy":"browser mirrors"}</button>}
      <button className="ds-button plain" onClick={()=>openSection("session")}>Recovery settings</button>
    </div>
    <Alert error={error}/>
    <Downloads/>
  </section>
}
