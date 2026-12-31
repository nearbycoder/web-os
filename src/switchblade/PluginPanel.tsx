import { useEffect, useRef, useState } from "react"
import { ArrowLeft, Check, Copy, LoaderCircle, RefreshCw } from "lucide-react"
import { Alert, ask, message, notify } from "../apps/common"
import { SwitchbladeClient } from "./client"
import { readStore, writeStore, type Pack } from "./library"
import type { Action, Command, PluginAction, View } from "./runtime"

export function CopyValue({value}:{value:string}){
  const [done,setDone]=useState(false)
  useEffect(()=>setDone(false),[value])
  async function copy(){
    try{await navigator.clipboard.writeText(value);setDone(true)}
    catch{notify("Clipboard access is unavailable. Select the text and copy it manually.")}
  }
  return <div className="sb-copy"><pre>{value}</pre>
    <button type="button" className="ds-button" onClick={()=>void copy()}>{done?<><Check/>Copied</>:<><Copy/>Copy</>}</button>
  </div>
}

export function PluginPanel({pack,command,arg,back}:{pack:Pack;command:Command;arg:string;back:()=>void}){
  const [result,setResult]=useState<View>()
  const [text,setText]=useState(command.mode==="inline"?command.keywords[0]??pack.manifest.slug:"")
  const [error,setError]=useState("")
  const [busy,setBusy]=useState(true)
  const [selected,pick]=useState(0)
  const [clip,setClip]=useState<string>()
  const latest=useRef("")
  const client=useRef<SwitchbladeClient|null>(null)
  async function receive(api:SwitchbladeClient,out:View,gesture:boolean){
    if(api!==client.current)return
    if(out.store!==undefined)await writeStore(pack,out.store)
    if(api!==client.current)return
    // Plugins cannot paste into the focused app. Even a requested clipboard
    // write is just text until the user chooses the host's Copy button.
    if(out.copy!==undefined&&pack.manifest.permissions.includes("clipboard.write")&&gesture)setClip(out.copy)
    if(out.close&&out.copy===undefined&&!out.toast){back();return}
    setResult(out)
  }
  useEffect(()=>{
    const api=new SwitchbladeClient()
    client.current=api
    void (async()=>{
      const store=await readStore(pack)
      if(client.current!==api)return
      const first=await api.call("start",{source:pack.source,name:command.name,arg,store})
      await receive(api,first,true)
    })().catch(e=>{if(client.current===api)setError(message(e))})
      .finally(()=>{if(client.current===api)setBusy(false)})
    return ()=>{client.current=null;api.close()}
  },[pack,command,arg])
  async function send(event:Action){
    const api=client.current
    if(!api||busy)return
    setError("");setBusy(true)
    try{await receive(api,await api.call("update",event),event.kind==="action"||event.kind==="refresh")}
    catch(e){setError(message(e))}finally{setBusy(false)}
  }
  const search=result&&["list","grid","inline"].includes(result.kind)
  useEffect(()=>{
    if(busy||!search||result.hostFilter||text===latest.current)return
    const id=setTimeout(()=>{latest.current=text;void send({kind:"query",value:text})},120)
    return ()=>clearTimeout(id)
  },[text,search,result,busy])
  async function action(a:PluginAction,item?:string){
    if(!a||busy)return
    if((a.confirm||a.danger)&&!await ask(a.title,a.confirm||"Perform this plugin action?",a.title,a.danger))return
    await send({kind:"action",id:a.id,value:item||""})
  }
  const rows=(result?.rows??[]).filter(r=>!result?.hostFilter||!text||[r.title,r.subtitle,r.accessory,...r.keywords].join(" ").toLowerCase().includes(text.toLowerCase()))
  const active=rows[Math.min(selected,rows.length-1)]
  const available=[...active?.actions??[],...result?.actions??[]].filter((a,i,items)=>items.findIndex(b=>b.id===a.id)===i)
  useEffect(()=>{document.getElementById("sb-live-active")?.scrollIntoView({block:"nearest"})},[selected])
  return <>
    <div className="ds-bar sb-bar">
      <button className="ds-button plain" aria-label="Back to search" onClick={back}><ArrowLeft/></button>
      <strong>{command.title}</strong><span className="ds-space"/>
      {busy?<LoaderCircle className="ds-spin"/>:result&&result.kind!=="none"&&<button className="ds-button plain" aria-label="Refresh plugin" onClick={()=>void send({kind:"refresh"})}><RefreshCw/></button>}
    </div>
    {search&&<div className="sb-filter">
      <input className="ds-input" autoFocus value={text} placeholder={result.title||"Search…"} aria-label="Filter plugin results" maxLength={240}
        onChange={e=>{setText(e.target.value);pick(0)}} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==="ArrowDown"||e.key==="ArrowUp"){
            e.preventDefault()
            pick(Math.max(0,Math.min(rows.length-1,selected+(e.key==="ArrowDown"?1:-1))))
          }
          if(e.key==="Enter"&&available[0]){e.preventDefault();void action(available[0],active?.id)}
        }}/>
    </div>}
    <div className="ds-scroll sb-live">
      <Alert error={error||result?.error||""}/>
      {busy&&!result&&<p role="status">Starting {pack.manifest.title}…</p>}
      {result?.toast&&!clip&&<p>{result.toast}</p>}
      {result?.kind==="detail"&&<><h2>{result.title}</h2><pre>{result.text}</pre></>}
      {result?.kind==="none"&&!result.toast&&clip===undefined&&<p>Command finished.</p>}
      {search&&!busy&&!rows.length&&<p>{result.empty||"No matching results."} {result.message}</p>}
      <div className={result?.kind==="grid"?"sb-grid":""}>
        {rows.map((r,i)=><div key={i}>
          {r.section&&rows[i-1]?.section!==r.section&&<h3>{r.section}</h3>}
          <button id={active===r?"sb-live-active":undefined} className="sb-row" aria-pressed={active===r}
            onClick={()=>{pick(i);if(!r.actions.length)void send({kind:"select",id:r.id})}}
            onDoubleClick={()=>{if(r.actions[0])void action(r.actions[0],r.id)}}>
            <span><strong>{r.title}</strong><small>{r.subtitle}</small></span><small>{r.accessory}</small>
          </button>
        </div>)}
      </div>
      {active?.detail&&<pre>{active.detail}</pre>}
    </div>
    {clip!==undefined&&<CopyValue value={clip}/>}
    <footer className="ds-bar sb-commands">
      {available.length?available.map(a=><button key={a.id} type="button" className={"ds-button "+(a.danger?"danger":"")} disabled={busy}
        title={/paste|copy/i.test(a.title)?"Show text for you to copy":a.title} onClick={()=>void action(a,active?.id)}>{a.title}</button>):
        <small>{pack.manifest.title} · WebAssembly</small>}
      <span className="ds-space"/><button className="ds-button primary" onClick={back}>Done</button>
    </footer>
  </>
}
