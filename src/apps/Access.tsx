import { useEffect, useState } from "react"
import { ArrowUpRight, Copy, KeyRound, LoaderCircle, Monitor, Network, Play, Settings2, Square, Terminal } from "lucide-react"
import { useStore, isHeld } from "@uk/store.ts"
import { KW } from "@uk/kw.ts"
import { wm } from "@uk/wm.ts"
import { openTailscaleSettings } from "@uk/components/TailscalePanel.tsx"
import { exitCandidate, exitShort, exitValue, forgetDevice, openLogin, setExitNode, signInTailscale, tailscaleLine, tailscaleWord } from "@uk/tailscale.ts"
import { ConnectPanel } from "../connect/ConnectPanel"
import { useRoute, routeLabel } from "../connect/route"
import { distro, runPackages } from "../machine/software"
import { shell } from "../machine/linux"
import { publicKey, readService, sshStart, sshStatus, sshStop, tailnetAddress } from "../machine/remote"
import { Alert, appWindow, message, notify, useUnload } from "./common"
import "./access.css"

const id="app-access"
type Guard={busy:boolean}
export function openAccess() {
  if(wm.get(id)){wm.focus(id);return}
  const guard={busy:false}
  appWindow("access",<Access guard={guard}/>,{
    w:638,h:564,minW:340,
    onClose:()=>{if(guard.busy){wm.minimize(id);notify("SSH setup is still working.");return false}},
  })
}
function CopyLine({text,label}:{text:string;label:string}) {
  return <div className="access-copy ds-row">
    <code>{text}</code>
    <button className="ds-button plain" type="button" onClick={async()=>{
      try{await navigator.clipboard.writeText(text);notify("Copied to clipboard")}
      catch{notify("Clipboard unavailable. Select the text to copy it.")}
    }} aria-label={"Copy "+label} title={"Copy "+label}><Copy/></button>
  </div>
}

function Access({guard}:{guard:Guard}) {
  const v=useStore(s=>s.tailscale)
  const running=useStore(s=>s.state==="running"&&!isHeld(s))
  const [service,setService]=useState<ReturnType<typeof readService>>()
  const [key,setKey]=useState("")
  const [error,setError]=useState("")
  const [work,setWork]=useState("")
  const [log,setLog]=useState("")
  const ip=v.state==="running"?v.addresses.find(tailnetAddress):undefined
  const available=running&&!!KW.config.distro&&!KW.config.root
  const net=useRoute()
  const exit=v.exitNode?.selected||""
  const choice=exitCandidate(v,exit)
  const busy=!!work
  guard.busy=busy
  useUnload(busy)

  useEffect(()=>{
    if(!available||busy)return
    let cancelled=false
    shell(sshStatus).then(text=>{if(!cancelled)setService(readService(text))})
      .catch(e=>{if(!cancelled){setError(message(e));setService(null)}})
    return ()=>{cancelled=true}
  },[available,busy,ip])

  async function changeServer(stop:boolean) {
    if(guard.busy)return
    guard.busy=true
    setError("");setLog("")
    try {
      if(stop){
        setWork("Stopping SSH")
        await shell(sshStop)
        setService(null)
        notify("SSH stopped")
      }else{
        if(!ip)throw Error("Connect the Linux guest to Tailscale first.")
        const pub=publicKey(key)
        setWork("Installing SSH and SFTP")
        const programs=[distro()==="Alpine"?"dropbear":"dropbear-bin","openssh-sftp-server"]
        await runPackages("install",programs,s=>setLog(old=>(old+s).slice(-2500)))
        setWork("Starting SSH")
        const info=readService(await shell(sshStart,[ip],pub+"\n"))
        if(!info)throw Error("No SSH address returned. Check your Tailscale connection.")
        setService(info);setKey("")
        notify("SSH started on the guest’s Tailscale address")
      }
      setLog("")
    }catch(e){setError(message(e))}
    finally{guard.busy=false;setWork("")}
  }

  return <div className="ds-app access-app">
    <div className="ds-scroll">
      <section>
        <header><Network/>Tailscale<span className="ds-space"/><span className="access-state" data-live={!!ip}>{tailscaleWord(v)}</span></header>
        {ip?<div className="ds-row access-address"><b>{v.name}</b><code>{ip}</code><span className="ds-space"/>{v.online} of {v.peers} peers online</div>:
          v.state==="off"?<p>Connect Linux to your own tailnet. Each device signs in separately. Your tailnet’s access rules apply to this guest.</p>:<p>{tailscaleLine(v)}</p>}
        <div className="ds-row">
          {v.state==="off"&&KW.config.net&&<button id="dusk-ts-sign-in" className="ds-button primary" disabled={!running} onClick={signInTailscale}><Network/>{v.saved?"Reconnect to Tailscale":"Sign in with Tailscale"}</button>}
          {v.authURL&&<button id="dusk-ts-login" className="ds-button primary" onClick={()=>openLogin(v.authURL!)}>Continue to Tailscale <ArrowUpRight/></button>}
          <button className="ds-button" onClick={openTailscaleSettings}><Settings2/> Network settings</button>
          {(v.saved||v.authURL)&&<button className="ds-button plain" onClick={()=>void forgetDevice()}>{ip?"Log out":"Forget device"}</button>}
        </div>
        {!KW.config.net&&<small>Enable networking in Settings before signing in.</small>}
        {ip&&<>
          <label htmlFor="dusk-ts-exit">Tailscale exit node</label>
          <select className="ds-input" id="dusk-ts-exit" value={choice?exitValue(choice):exit} onChange={e=>setExitNode(e.target.value)}>
            <option value="">{exit?"Use default route":routeLabel(net)}</option>
            {exit&&!choice&&<option value={exit}>{exit} · unavailable</option>}
            {v.exitNodes.map(n=><option key={n.id} value={exitValue(n)} disabled={n.online===false}>{exitShort(n)} · Tailscale exit node{n.online===false?" (offline)":""}</option>)}
          </select>
          <small>{v.exitNode?v.exitNode.usable?"Linux sends internet traffic, DNS, apt, apk and npm through this exit node.":"Internet traffic is blocked until this exit node is available. Choose another route to reconnect.":
            v.exitNodes.length?"Select a trusted exit node to route Linux apps and packages through your tailnet.":"No exit nodes advertised. Private services use your tailnet. Package downloads still use the selected route."}</small>
        </>}
      </section>
      <ConnectPanel/>
      <section>
        <header><Terminal/>SSH &amp; file transfer<span className="ds-space"/><span className="access-state" data-live={!!service&&available&&service.ip===ip}>{service?"Started":"Off"}</span></header>
        {!available?<p>Start the standard Debian or Alpine machine for SSH.</p>:service?<>
          <p>Run this on another device. Verify the host fingerprint on the first connection. SFTP and SCP use the same host and port.</p>
          <CopyLine text={"ssh -p 2222 user@"+service.ip} label="SSH command"/>
          {service.fingerprint&&<small className="ds-selectable">Host key · {service.fingerprint}</small>}
          {service.ip!==ip&&<p>The listener is bound to the previous address. Reconnect the guest or stop SSH and set it up again.</p>}
          <button className="ds-button danger" disabled={busy} onClick={()=>void changeServer(true)}><Square/> Stop SSH</button>
        </>:!ip?<p>Connect the guest to Tailscale first. You can then allow one Ed25519 public key for private shell and SFTP access.</p>:
          <form onSubmit={e=>{e.preventDefault();void changeServer(false)}}>
            <p>Paste the public key from your other device. This key grants full control inside Linux, including <code>sudo</code>.</p>
            <label htmlFor="guest-pubkey"><KeyRound/> Ed25519 public key</label>
            <textarea id="guest-pubkey" className="ds-input" rows={2} value={key} maxLength={1024} spellCheck={false} autoComplete="off" disabled={busy}
              placeholder="ssh-ed25519 AAAA…" onChange={e=>setKey(e.currentTarget.value)}/>
            <small>Use <code>~/.ssh/id_ed25519.pub</code>. Keep the private key on your other device.</small>
            <button className="ds-button primary" disabled={busy||service===undefined||!key.trim()} type="submit"><Play/>Start SSH</button>
            <small>Installs Dropbear and SFTP. Listens only on {ip} port 2222. Passwords, root login and port forwarding are disabled.</small>
          </form>}
        {busy&&<div className="ds-row"><LoaderCircle className="ds-spin"/>{work}…</div>}
        <Alert error={error}/>
        {log&&(busy||error)&&<pre className="ds-scroll">{log}</pre>}
      </section>
      <section>
        <header><Monitor/>Desktop address</header>
        <p>Open Dusk on another device. Each device supplies its own processor, memory and Linux disk.</p>
        <CopyLine text={location.origin+"/"} label="desktop address"/>
        {["localhost","127.0.0.1","[::1]"].includes(location.hostname)&&
          <small>This address only works on the current device. Use Tailscale Serve to give the site a private HTTPS address.</small>}
      </section>
      <section><header>Guest web services</header>
        <p>Bind a Linux service to <code>{ip||"the guest’s 100.x address"}</code> and use its address and port on a permitted peer. Limit who can reach it with your tailnet policy.</p>
        <small>Remote Access covers the main Linux machine. Bloody Kernel runs separately.</small>
      </section>
    </div>
  </div>
}
