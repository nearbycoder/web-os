import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Calculator, ChevronRight, CornerDownLeft, FileText, Folder, LoaderCircle, Plus, Puzzle, Search, X } from "lucide-react"
import { APPS } from "@uk/apps/index.ts"
import { isPageApp } from "@uk/apps/types.ts"
import { AppGlyph } from "@uk/components/icons.tsx"
import { launch, unavailable } from "@uk/launcher.ts"
import { useStore } from "@uk/store.ts"
import { KW } from "@uk/kw.ts"
import { Pixel, hasPixel } from "../desktop/Pixel"
import { useRoute } from "../connect/route"
import { HOME, parentPath } from "../machine/paths"
import { filesChanged } from "../machine/linux"
import { Alert, message, notify } from "../apps/common"
import { launcher } from "./client"
import { findHome, type Catalog, type Pack } from "./library"
import type { Command, SearchItem } from "./runtime"

type Item=SearchItem&{id:string;icon:ReactNode;label:string;run:()=>void;off?:string}
type Props={catalog:Catalog;busy:boolean;query:string;change:(s:string)=>void;plugins:()=>void;add:()=>void
  run:(p:Pack,c:Command)=>void;close:()=>void}
const apps=APPS.filter(a=>!a.hidden&&a.id!=="switchblade")
export function SearchPanel({catalog,busy,query,change,plugins,add,run,close}:Props){
  const [files,setFiles]=useState<Awaited<ReturnType<typeof findHome>>>([])
  const [visible,show]=useState<Item[]>([])
  const [selected,pick]=useState(0)
  const [error,setError]=useState("")
  const [thinking,setThinking]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const running=useStore(s=>s.state==="running")
  const wayland=useStore(s=>s.wayland.available)
  const network=useRoute()
  useEffect(()=>{
    if(!running||!KW.config.distro)return
    const controller=new AbortController()
    function scan(){
      void findHome(controller.signal).then(next=>{
        if(!controller.signal.aborted)setFiles(next)
      }).catch(()=>{/* A loading or paused guest can still use its desktop apps. */})
    }
    scan()
    window.addEventListener(filesChanged,scan)
    return ()=>{controller.abort();window.removeEventListener(filesChanged,scan)}
  },[running])
  useEffect(()=>{
    if(!KW.config.coarse){input.current?.focus();input.current?.select()}
  },[])
  const items=useMemo(()=>{
    const manage:Item={id:"plugins",title:"Manage plugins",extra:"switchblade extensions actions",label:"Switchblade",icon:<Puzzle/>,run:plugins}
    const create:Item={id:"add",title:"Add a plugin",extra:"create custom switchblade toml wasm",label:"Switchblade",icon:<Plus/>,run:add}
    const local:Item[]=[],more:Item[]=[]
    for(const app of apps){
      const page=isPageApp(app)
      const why=unavailable(app)
      const item:Item={id:app.id,title:app.title,extra:app.id+" "+app.desc,label:page?"App":"Linux",
        icon:hasPixel(app.id)?<Pixel id={app.id} size={26}/>:<AppGlyph icon={app.icon??app.title[0]??"?"} size={19}/>,
        off:why??undefined,run:()=>{if(why){notify(app.title+" "+why);return}close();void launch(app)}}
      if(page)local.push(item)
      else more.push(item)
    }
    const commands:Item[]=catalog.packs.filter(p=>p.enabled).flatMap(p=>p.manifest.commands.map(c=>({
      id:p.manifest.slug+"/"+c.name,title:c.title,extra:[c.name,p.manifest.title,...c.keywords,c.subtitle].join(" "),
      icon:<Puzzle/>,label:p.manifest.title,run:()=>run(p,c),
    })))
    const indexed:Item[]=files.map(f=>({
      id:f.path,title:f.name,file:true,extra:f.path.replace(HOME,"~"),label:f.dir?"Folder":parentPath(f.path).replace(HOME,"~"),
      icon:f.dir?<Folder/>:<FileText/>,run:()=>{
        close()
        if(f.dir)void import("../apps/Files").then(m=>m.openFiles(f.path))
        else if(/\.(?:txt|md|js|sh|json|ts|jsx|tsx|htm|html|css|toml|xml|py|rs|go|csv|yml|yaml|c|h|conf|ini|log|rb|sql|java|cpp|svg)$/i.test(f.name))
          void import("../apps/Editor").then(m=>m.openEditor(f.path,parentPath(f.path)))
        else void import("../apps/Files").then(m=>m.openFiles(parentPath(f.path)))
      },
    }))
    return [...local.slice(0,4),manage,...commands,create,...local.slice(4),...indexed,...more]
  },[catalog,files,running,wayland,network])
  useEffect(()=>{
    let stale=false
    pick(0);setError("");setThinking(true)
    const q=query.trim()
    if(!q){
      show(items.slice(0,22));setThinking(false)
      return
    }
    const timer=setTimeout(()=>{
      void launcher.call("search",{items:items.map(({title,extra,file})=>({title,extra,file})),query:q}).then(({answer,hits})=>{
        if(stale)return
        const next=hits.slice(0,42).map(i=>items[i]!)
        if(answer&&answer!==q)next.unshift({id:"calculator",title:answer,extra:q,label:"Copy result",icon:<Calculator/>,
          run:()=>void navigator.clipboard.writeText(answer).then(()=>notify("Copied "+answer)).catch(()=>notify("Clipboard access was denied."))})
        show(next);setThinking(false)
      }).catch(e=>{if(!stale){show([]);setError(message(e));setThinking(false)}})
    },35)
    return ()=>{stale=true;clearTimeout(timer)}
  },[items,query])
  const active=visible[selected]
  useEffect(()=>{list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"})},[selected])
  return <>
    <div className="sb-search">
      <Search/>
      <input id="sb-input" ref={input} value={query} maxLength={230} placeholder="Search apps, files and commands" aria-label="Search Switchblade"
        autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go"
        role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="sb-results" aria-activedescendant={active?"sb-hit-"+selected:undefined}
        onChange={e=>change(e.target.value)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==="Enter"){e.preventDefault();if(!thinking)active?.run()}
          if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();if(visible.length)pick(i=>(i+(e.key==="ArrowDown"?1:-1)+visible.length)%visible.length)}
          if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();plugins()}
        }}/>
      {(thinking||busy)?<LoaderCircle className="ds-spin"/>:query?<button aria-label="Clear search" onClick={()=>{change("");input.current?.focus()}}><X/></button>:<kbd>Esc</kbd>}
    </div>
    <Alert error={error}/>
    <div id="sb-results" className="ds-scroll sb-results" role="listbox" aria-label="Search results" ref={list}>
      <h3>{query?"Results":"Quick access"}</h3>
      {!thinking&&!visible.length&&<div className="sb-empty"><Search/><strong>No results</strong><span>Try an app, a file in Home, or a calculation like 72 / 8.</span></div>}
      {visible.map((item,i)=><button key={item.id} id={"sb-hit-"+i} role="option" aria-selected={i===selected} className="sb-row"
        title={item.off||item.extra} data-unavailable={!!item.off} data-item={item.id} tabIndex={-1}
        onPointerMove={e=>{if(e.pointerType==="mouse")pick(i)}} onMouseDown={e=>e.preventDefault()} onClick={item.run}>
        <i>{item.icon}</i><strong>{item.title}</strong><small>{item.off?"Unavailable":item.label}</small>
        {i===selected?<CornerDownLeft/>:<ChevronRight/>}
      </button>)}
    </div>
    <footer className="ds-bar sb-commands">
      <button className="ds-button plain" onClick={plugins}><Puzzle/>Plugins</button>
      <span className="ds-space"/><small className="sb-hints"><kbd>↑</kbd><kbd>↓</kbd> Select</small>
      <button className="ds-button" disabled={!active||thinking} onClick={active?.run}>{active?.id==="calculator"?"Copy":"Open"}<CornerDownLeft/></button>
    </footer>
  </>
}
