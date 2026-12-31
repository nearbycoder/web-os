import { useEffect, useState } from "react"
import { ArrowRight, LoaderCircle } from "lucide-react"
import type { App, TerminalApp } from "@uk/apps/types.ts"
import { appMeta, WAYLAND } from "@uk/appwindows.ts"
import { AppGlyph } from "@uk/components/icons.tsx"
import { launch, unavailable } from "@uk/launcher.ts"
import { useStore } from "@uk/store.ts"
import { useTermTabs } from "@uk/termtabs.ts"
import { wm, wm$, type WmWindow } from "@uk/wm.ts"
import { useRoute } from "../connect/route"
import { Alert, message } from "./common"
import { openApp } from "./registry"

type Program=App&TerminalApp
type Mapped=(id:string,prompt:WmWindow)=>void

// Saved desktops never specify code, arguments or installer inputs. Use
// the local App Center recipe, and only in response to an explicit click.
export function offerReopen(app:Program,mapped:Mapped){
  const id="reopen-"+app.id
  wm.open({id,meta:appMeta(app),appId:"linux",w:480,h:320,minW:275,minH:185,
    content:<Reopen app={app} id={id} mapped={mapped}/>})
  return id
}

function Reopen({app,id,mapped}:{app:Program;id:string;mapped:Mapped}){
  useRoute()
  useStore(s=>s.wayland.available)
  const log=useTermTabs(s=>s.terms.some(t=>t.n!==0&&t.name===app.id))
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const why=unavailable(app)
  useEffect(()=>{
    // The app might also be started by the Browser or Switchblade. Wait
    // for its real window instead of closing this one during installation.
    const check=()=>{
      if(!wm.get(id))return
      const real=wm.list().find(w=>w.appId===WAYLAND&&w.meta.id===app.id)
      if(real)queueMicrotask(()=>{
        const prompt=wm.get(id)
        if(!prompt||!wm.get(real.id))return
        wm.remove(id)
        mapped(real.id,prompt)
      })
    }
    const off=wm$.subscribe(check)
    check()
    return off
  },[id,app,mapped])
  async function start(){
    if(busy||why)return
    setBusy(true);setError("")
    try{await launch(app)}catch(e){setError(message(e))}finally{setBusy(false)}
  }
  return <div className="ds-app">
    <div className="ds-scroll ds-reopen">
      <section>
        <AppGlyph icon={app.icon??app.title[0]??"?"} size={40}/>
        <h2>{app.title}</h2>
        <p>{why?app.title+" "+why:log?"Waiting for the Linux window. Check the terminal for startup messages.":
          "This app was open on your last desktop. Reopen starts a new process and installs missing packages if needed."}</p>
        <Alert error={error}/>
        <div className="ds-row">
          <button className="ds-button" onClick={()=>wm.close(id)}>Dismiss</button>
          {why?<button className="ds-button" onClick={()=>openApp("packages")}>App Center</button>:
            <button className="ds-button primary" disabled={busy} onClick={()=>void start()}>
              {busy?<LoaderCircle className="ds-spin"/>:<ArrowRight/>}
              {busy?"Opening…":log?"Show terminal":"Reopen "+app.title}
            </button>}
        </div>
      </section>
    </div>
  </div>
}
