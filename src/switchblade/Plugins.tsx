import { useState } from "react"
import { ArrowLeft, Check, ChevronRight, Code2, ExternalLink, FileUp, FolderOpen, Plus, Puzzle, RefreshCw, Trash2 } from "lucide-react"
import { Alert, ask, message, notify, useUnload } from "../apps/common"
import { report } from "../apps/registry"
import { extensions } from "./image"
import { inspect, install, remove, setEnabled, type Catalog, type Pack } from "./library"
import { forgetPins, menuPins, setMenu, shortcuts } from "./menus"
import { MAX_MANIFEST, MAX_MODULE, type Command, type Source, version } from "./runtime"

export const example=`schema = 1
slug = "my-tools"
title = "My tools"

[[commands]]
name = "kernel"
title = "Show Linux version"
argv = ["uname", "-a"]

[[commands]]
name = "wiki"
title = "Look up on Wikipedia"
url = "https://en.wikipedia.org/wiki/Special:Search?search={arg}"
arg = "Search term"
`
const permissionNames:Record<string,string>={"clipboard.write":"Text output","notify":"Messages",store:"Local plugin storage"}
function capabilities(pack:Pack){
  const m=pack.manifest
  const caps=m.permissions.map(s=>permissionNames[s]||s)
  if(m.commands.some(c=>c.url))caps.push("Open links")
  if(m.commands.some(c=>c.argv.length))caps.push("Run Linux programs")
  return caps.join(" · ")||"No extra permissions"
}
function summary(c:Command){return c.url||c.argv.map(x=>JSON.stringify(x)).join(" ")||"WebAssembly · "+c.mode}
const about="https://github.com/nearbycoder/web-os/blob/main/docs/SWITCHBLADE.md"
export function Plugins({catalog,busy,back,refresh,edit,run}:{
  catalog:Catalog;busy:boolean;back:()=>void;refresh:()=>void;edit:(pack?:Pack)=>void;run:(p:Pack,c:Command)=>void
}){
  const [selected,select]=useState("")
  const [pins,updatePins]=useState(menuPins)
  const [error,setError]=useState("")
  async function toggle(p:Pack){
    setError("")
    try{
      if(!p.enabled&&!p.bundled&&!await ask("Enable "+p.manifest.title+"?",capabilities(p)+". Check the manifest and only enable plugins you trust.","Enable"))return
      setEnabled(p,!p.enabled)
      if(p.enabled){forgetPins(p.manifest.slug);updatePins(menuPins())}
      refresh()
    }catch(e){setError(message(e))}
  }
  async function drop(p:Pack){
    if(!await ask("Remove "+p.manifest.title+"?","The plugin folder will move to ~/.local/share/switchblade/dusk/removed. Its commands and icon shortcuts will be disabled.","Remove",true))return
    try{await remove(p);forgetPins(p.manifest.slug);select("");refresh()}catch(e){setError(message(e))}
  }
  return <>
    <div className="ds-bar sb-bar">
      <button className="ds-button plain" aria-label="Back to search" onClick={back}><ArrowLeft/></button>
      <strong>Plugins</strong><span className="ds-space"/>
      <button className="ds-button plain" disabled={busy} title="Refresh plugins" aria-label="Refresh plugins" onClick={refresh}><RefreshCw className={busy?"ds-spin":""}/></button>
      <button className="ds-button primary" onClick={()=>edit()}><Plus/>Add plugin</button>
    </div>
    <div className="ds-scroll sb-plugins">
      <p>Click a plugin to see its commands and add them to desktop right-click menus. Changes stay on this device.</p>
      <Alert error={error}/>
      {catalog.packs.map(p=>{
        const m=p.manifest
        const expanded=selected===m.slug
        return <section className="sb-pack" key={m.slug}>
          <header>
            <button aria-expanded={expanded} onClick={()=>select(expanded?"":m.slug)}><Puzzle/>
              <span><strong>{m.title}</strong><small>{m.commands.length} {m.commands.length===1?"command":"commands"} · {p.bundled?"Included":"Custom"}</small></span>
              <ChevronRight className={expanded?"open":""}/>
            </button>
            <button className="ds-button" aria-pressed={p.enabled} disabled={busy} onClick={()=>void toggle(p)}>{p.enabled?<><Check/>Enabled</>:"Enable"}</button>
          </header>
          {expanded&&<div className="sb-pack-detail">
            <p>{capabilities(p)}</p>
            {m.commands.map(c=><div key={c.name} className="sb-cmd">
              <button title={summary(c)} disabled={!p.enabled} onClick={()=>run(p,c)}>{c.title}</button>
              <label>Icon menu
                <select className="ds-input" aria-label={"Icon menu for "+c.title} disabled={!p.enabled}
                  value={pins.find(a=>a.slug===m.slug&&a.command===c.name&&a.digest===p.digest)?.target||""}
                  onChange={e=>{try{setMenu(p,c,e.target.value);updatePins(menuPins());setError("")}catch(e){setError(message(e))}}}>
                  <option value="">None</option>
                  {Object.entries(shortcuts).map(([k,v])=><option value={k} key={k}>{v}</option>)}
                </select>
              </label>
            </div>)}
            <details><summary>View manifest</summary><pre>{p.source.manifest}</pre></details>
            {!p.bundled&&<div className="ds-row">
              <button className="ds-button" onClick={()=>edit(p)}><Code2/>Edit</button>
              <button className="ds-button danger" onClick={()=>void drop(p)}><Trash2/>Remove</button>
            </div>}
          </div>}
        </section>
      })}
      {catalog.issues.map(i=><Alert key={i.slug} error={i.slug+" · "+i.message}/>)}
      <div className="ds-row">
        <button className="ds-button" onClick={()=>void import("../apps/Files").then(m=>m.openFiles(extensions)).catch(report)}><FolderOpen/>Extensions folder</button>
        <a className="ds-button plain" href={about} target="_blank" rel="noopener noreferrer">Plugin guide <ExternalLink/></a>
      </div>
      <small>Switchblade {version} · Dusk WebAssembly port</small>
    </div>
  </>
}
export function EditPlugin({pack,source,change,back,done}:{
  pack?:Pack;source:Source;change:(value:Source)=>void;back:()=>void;done:()=>void
}){
  const [review,show]=useState<Pack>()
  const [error,setError]=useState("")
  const [busy,setBusy]=useState(false)
  const [filename,setFilename]=useState(pack?.manifest.wasm||"")
  useUnload(busy||source.manifest!==(pack?.source.manifest??example)||source.wasm!==pack?.source.wasm)
  function update(s:Source){change(s);show(undefined);setError("")}
  async function choose(files:File[]){
    setBusy(true)
    try{
      let {manifest,wasm}=source
      let name=filename
      for(const file of files){
        if(file.name.endsWith(".wasm")&&file.size<=MAX_MODULE){wasm=new Uint8Array(await file.arrayBuffer());name=file.name}
        else if(file.name.endsWith(".toml")&&file.size<=MAX_MANIFEST)manifest=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer())
        else throw Error("Select a TOML manifest up to 64 KiB and optionally a .wasm file up to 1 MiB.")
      }
      setFilename(name);update({manifest,wasm})
    }catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  async function submit(){
    setBusy(true);setError("")
    try{
      if(!review){show(await inspect(source));return}
      await install(review,pack);forgetPins(review.manifest.slug)
      notify(review.manifest.title+(pack?" updated.":" installed."));done()
    }catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  return <>
    <div className="ds-bar sb-bar">
      <button className="ds-button plain" aria-label="Back to plugins" disabled={busy} onClick={back}><ArrowLeft/></button>
      <strong>{pack?"Edit plugin":"Add plugin"}</strong><span className="ds-space"/>
      <label className="ds-button sb-import"><FileUp/>Choose files
        <input type="file" aria-label="Choose plugin files" multiple accept=".toml,.wasm" disabled={busy}
          onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";if(files.length)void choose(files)}}/>
      </label>
    </div>
    <div className="ds-scroll sb-edit">
      {review?<section className="sb-review">
        <h2>{review.manifest.title}</h2>
        <p>{capabilities(review)}</p>
        {review.manifest.commands.map(c=><div key={c.name}><strong>{c.title}</strong><code>{summary(c)}</code></div>)}
        <p>Only install code you trust. Programs run as your Linux user after confirmation. WebAssembly plugins run in a separate interpreter.</p>
        <details><summary>View manifest</summary><pre>{review.source.manifest}</pre></details>
      </section>:<>
        <p>Paste a Switchblade manifest, edit the sample, or choose <code>switchblade.toml</code> and its optional <code>.wasm</code> file together.</p>
        <textarea maxLength={MAX_MANIFEST} value={source.manifest} onChange={e=>update({...source,manifest:e.target.value})} disabled={busy}
          aria-label="Plugin manifest" autoCapitalize="off" spellCheck={false} autoComplete="off"/>
        {source.wasm&&<div className="ds-row"><code>{filename} · {Math.ceil(source.wasm.length/1024)} KiB</code>
          <button className="ds-button plain" onClick={()=>{update({manifest:source.manifest});setFilename("")}}>Remove file</button></div>}
      </>}
      <Alert error={error}/>
    </div>
    <footer className="ds-bar sb-commands">
      {review?<button className="ds-button" disabled={busy} onClick={()=>show(undefined)}>Edit manifest</button>:
        <a className="ds-button plain" href={about} target="_blank" rel="noopener noreferrer">Plugin guide <ExternalLink/></a>}
      <span className="ds-space"/><button disabled={busy||!source.manifest.trim()} className="ds-button primary" onClick={()=>void submit()}>
        {busy?"Checking…":review?pack?"Update & enable":"Install & enable":"Review plugin"}
      </button>
    </footer>
  </>
}
