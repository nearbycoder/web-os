import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, Copy, ExternalLink, Flame, Globe, House, Package, RefreshCw, Search, Play, SquareTerminal, Star, X } from "lucide-react"
import { useWindowData } from "../session/content"
import type { BrowserView } from "../session/model"
import { useRoute, routeLabel } from "../connect/route"
import { APPS } from "@uk/apps/index.ts"
import { launch, unavailable } from "@uk/launcher.ts"
import { openPreview } from "@uk/preview.ts"
import { store } from "@uk/prefs.ts"
import { KW } from "@uk/kw.ts"
import { openSection } from "@uk/sysapps.ts"
import { address, engines, pageLabel, search, type Engine, type Page, type Result } from "../machine/navigation.ts"
import { Pixel } from "../desktop/Pixel"
import { Alert, appWindow, ask, message, notify } from "./common"
import { openApp, report } from "./registry"
import { YouTube } from "./YouTube"
import { youtubeTarget } from "../machine/youtube"
import "./browser.css"

export function openBrowser(restore?:BrowserView) {
  appWindow("web",<Browser restore={restore}/>,{w:908,h:595,minW:334,minH:285})
}

const home:Page={kind:"home"}
const firefox=APPS.find(app=>app.id==="firefox")!
const openOutside=(url:string)=>window.open(url,"_blank","noopener,noreferrer")
const links={target:"_blank",rel:"noopener noreferrer"} as const
function readFavorites():string[] {
  try {
    const urls:unknown=JSON.parse(store("web-bookmarks")||"[]")
    if(Array.isArray(urls))return urls.filter(v=>typeof v==="string"&&address(v).kind==="site").slice(0,64)
  }catch{/* Corrupt local preferences. */}
  return []
}

function Results({page}:{page:Extract<Page,{kind:"results"}>}) {
  const [results,setResults]=useState<Result[]>()
  const [error,setError]=useState("")
  const [copied,setCopied]=useState("")
  useEffect(()=>{
    const abort=new AbortController()
    void search(page.query,page.engine,abort.signal).then(setResults).catch(e=>{
      if(!abort.signal.aborted)setError(message(e))
    })
    return ()=>abort.abort()
  },[page])
  async function copy(name:string) {
    if(!/^(?:@[a-z0-9_~.-]+\/)?[a-z0-9_~.-]+$/i.test(name))return
    await navigator.clipboard.writeText("npm install -- "+name)
    setCopied(name)
  }
  return <section className="web-results">
    <h2>{page.engine} results for “{page.query}”</h2>
    {error?<Alert error={error}/>:!results?<p role="status">Searching…</p>:results.length===0?<p>No results found. Try a different search.</p>:null}
    {results?.map(item=><article key={item.url}>
      <div className="ds-row">
        <a {...links} href={item.url}>{item.title} <ArrowUpRight/></a>
        {item.version&&<><code>v{item.version}</code><div className="ds-space"/>
          <button className="ds-button" onClick={()=>void copy(item.title).catch(report)}>
            {copied===item.title?<><Check/>Copied</>:<><Copy/>Copy install command</>}
          </button></>}
      </div>
      {item.summary.length>360?<details><summary>{item.summary.slice(0,300).trim()}…</summary><p>{item.summary}</p></details>:<p>{item.summary}</p>}
    </article>)}
    {page.engine==="Wikipedia"&&<small>Excerpts from Wikipedia contributors, licensed under <a {...links} href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Open an article for its history.</small>}
  </section>
}

function Embedded({url,firefox}:{url:string;firefox:ReactNode}){
  const frame=useRef<HTMLIFrameElement>(null)
  useEffect(()=>{
    const el=frame.current!
    // No ambient browser credentials, opener, storage access or parent navigation.
    // Do not grant allow-same-origin, even after a redirect back to the desktop.
    el.setAttribute("credentialless","")
    el.src=url
  },[url])
  return <>
    <div className="ds-bar web-frame-note">
      <span>Some sites block embedded pages. Use a device tab for sign-in or if the page is blank.</span>
      <div className="ds-row">{firefox}<a className="ds-button" {...links} href={url}>Open in tab <ExternalLink/></a></div>
    </div>
    <iframe ref={frame} title={"Embedded site · "+new URL(url).hostname} sandbox="allow-forms allow-scripts" referrerPolicy="no-referrer" />
  </>
}

function Browser({restore}:{restore?:BrowserView}) {
  const [history,setHistory]=useState<Page[]>(restore?.pages||[home])
  const [index,setIndex]=useState(restore?.index??0)
  const page=history[index]!
  const [input,setInput]=useState(pageLabel(page))
  const [engine,setEngine]=useState<Engine>(restore?.engine??"Web")
  const first=Math.max(index-19,0)
  useWindowData("app-web",{browser:{pages:history.slice(first,first+24),index:index-first,engine}})
  const [marks,setMarks]=useState(readFavorites)
  const [error,setError]=useState("")
  const [revision,reload]=useState(0)
  const locationField=useRef<HTMLInputElement>(null)
  const net=useRoute()
  const network=KW.config.net&&(net.mode!=="browser"||!!KW.config.wisp?.length)
  const [preferFirefox,setPreferFirefox]=useState(()=>store("web-firefox")==="on")
  const useFirefox=preferFirefox&&KW.config.guest==="debian"
  const [running,setRunning]=useState(false)
  const canEmbed="credentialless" in HTMLIFrameElement.prototype
  const fullInDusk=network&&KW.config.guest==="debian"
  const active=page.kind==="site"?page.url:null
  const video=active?youtubeTarget(active):null
  const saved=active&&marks.includes(active)
  const update=(p:Page)=>{
    setInput(pageLabel(p))
    setEngine(p.kind==="results"?p.engine:"Web")
    setError("")
  }
  function go(p:Page) {
    const yt=p.kind==="site"?youtubeTarget(p.url):null
    const inBrowser=yt&&(!network||canEmbed&&yt.player)
    if (useFirefox&&!inBrowser&&(p.kind==="site"||p.kind==="external")) {
      if(!network){setError("Linux Firefox needs a network route. Open Remote Access or turn off Open full sites in Linux Firefox.");return}
      if(!running)void startFirefox(p.url).catch(report)
      return
    }
    if (p.kind==="external") { openOutside(p.url);return }
    if (p.kind==="guest") {
      if(!openPreview(p.port,p.path)) setError("Guest Preview is unavailable. Start Linux and check the port.")
      return
    }
    if (p.kind==="site" && !yt && (new URL(p.url).origin===location.origin||!canEmbed||!p.url.startsWith("https:"))) {
      openOutside(p.url)
      return
    }
    const next=[...history.slice(0,index+1),p].slice(-80)
    setHistory(next)
    setIndex(next.length-1)
    update(p)
    reload(v=>v+1)
  }
  function move(to:number){
    setIndex(to)
    update(history[to]!)
  }
  function save(url:string) {
    if(!marks.includes(url)&&marks.length>=64){setError("Remove a bookmark before adding another.");return}
    const changed=marks.includes(url)?marks.filter(u=>u!==url):[url,...marks]
    store("web-bookmarks",JSON.stringify(changed))
    setMarks(changed)
  }
  function submit(){
    setError("")
    try{go(address(input,engine))}catch(e){setError(message(e))}
  }
  function pick(e:Engine){
    setEngine(e)
    locationField.current?.focus()
    locationField.current?.select()
  }
  async function startFirefox(url?:string) {
    if(running)return
    setRunning(true)
    try{await prepareFirefox(url)}finally{setRunning(false)}
  }
  async function prepareFirefox(url?:string) {
    const unavailableReason=unavailable(firefox)
    if(unavailableReason) {
      if(await ask("Firefox in Linux","Firefox "+unavailableReason,KW.config.guest==="alpine"?"Distributions":"Settings"))
        openSection(KW.config.guest==="alpine"?"distro":"boot")
      return
    }
    const vm=KW.ready&&await KW.ready()
    const installed=vm&&(await vm.exec("sh",["-c","command -v firefox-esr"])).exitCode===0
    if(!installed){
      const ok=await ask("Firefox for Debian","The first launch installs Firefox ESR and its dependencies in Linux. Allow several minutes and at least 2 GiB of guest RAM. "+
        (network?"Firefox will use "+routeLabel(net)+".":"To load external sites, connect to Dusk Connect or an exit node in Remote Access."),"Start Firefox")
      if(!ok)return
    }
    await launch(firefox,url)
  }
  function openFull(url:string){
    if(!fullInDusk){openOutside(url);return}
    if(!running)void startFirefox(url).catch(report)
  }
  const firefoxButton=KW.config.guest==="alpine"
    ?<button className="ds-button" onClick={()=>openSection("distro")}><Flame/>Debian for Firefox</button>
    :network&&active
    ?<button className={"ds-button"+(video&&fullInDusk?" primary":"")} disabled={running} onClick={()=>void startFirefox(active).catch(report)}><Flame/>{running?"Starting Firefox…":"Open in Linux Firefox"}</button>
    :<button className="ds-button" title="Connect Linux to the internet for full sites in Firefox" onClick={()=>openApp("access")}><Flame/>Set up Linux internet</button>
  return <div className="ds-app web-app" onKeyDown={e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="l"){e.preventDefault();pick(engine)}
  }}>
    <form className="ds-bar web-nav" onSubmit={e=>{e.preventDefault();submit()}}>
      <button type="button" aria-label="Back" title="Back" disabled={!index} onClick={()=>move(index-1)}><ArrowLeft/></button>
      <button type="button" aria-label="Forward" title="Forward" disabled={index===history.length-1} onClick={()=>move(index+1)}><ArrowRight/></button>
      <button type="button" aria-label="Reload" title="Reload" className="web-reload" onClick={()=>{update(page);reload(v=>v+1)}}><RefreshCw/></button>
      <button type="button" aria-label="Start page" title="Start page" onClick={()=>go(home)}><House/></button>
      <div className="web-addr">
        <input ref={locationField} aria-label="Address or search" type="text" enterKeyHint="go" spellCheck={false} autoCapitalize="off" autoComplete="off"
          value={input} onChange={e=>setInput(e.target.value)}
          onFocus={e=>e.currentTarget.select()} onKeyDown={e=>{if(e.key==="Escape")update(page)}}
          placeholder={engine==="Web"?"Search or enter an address":"Search "+engine}/>
        {active&&<button type="button" aria-label={saved?"Remove bookmark":"Bookmark this site"} title={saved?"Remove bookmark":"Bookmark this site"}
          onClick={()=>save(active)}><Star fill={saved?"currentColor":"none"}/></button>}
        <button aria-label="Go" title="Go"><ArrowRight/></button>
      </div>
    </form>
    <Alert error={error}/>
    {active&&video?<YouTube key={index+"-"+revision} url={active} player={video.player} canEmbed={canEmbed}
      go={url=>go({kind:"site",url})} firefox={firefoxButton} fullInDusk={fullInDusk} openFull={openFull} busy={running}/>:
    active&&canEmbed?<Embedded url={active} key={revision} firefox={firefoxButton}/>:
    active?<div className="ds-bar web-frame-note"><a href={active} className="ds-button" {...links}>Open in tab <ExternalLink/></a>{firefoxButton}</div>:<div className="ds-scroll web-scroll" key={index+"-"+revision}>
      {page.kind==="results"?<Results page={page}/>:<>
        <div className="web-start">
          <div className="web-mast"><Pixel id="web" size={52}/><h1>Browser</h1></div>
          <div className="web-engines">{engines.map(e=><button key={e} aria-pressed={engine===e} onClick={()=>pick(e)}>{e}</button>)}</div>
          <form onSubmit={e=>{e.preventDefault();submit()}}>
            <Search/>
            <input aria-label={"Search "+engine} value={input} onChange={e=>setInput(e.target.value)} placeholder={engine==="Web"?"Search the web or enter a URL":"Search "+engine}
              spellCheck={false} autoCapitalize="off" autoComplete="off" enterKeyHint="go" />
            <button aria-label="Search" title="Search">{engine==="Web"?<ArrowUpRight/>:<ArrowRight/>}</button>
          </form>
          <p>{engine==="Web"?(useFirefox?"Searches and full sites open in Linux Firefox. ":"Web searches open in your device’s browser. ")+(canEmbed?"Paste a YouTube video link to watch here, or enter localhost:3000.":"Enter localhost:3000 for a Linux server."):
            engine==="npm"?"Find public packages and copy install commands for Terminal.":"Read article introductions without leaving Dusk."}</p>
        </div>
        <div className="web-grid">
          <button onClick={()=>go({kind:"results",query:"Linux",engine:"Wikipedia"})}><BookOpen/>Wikipedia</button>
          <button onClick={()=>go({kind:"results",query:"vite",engine:"npm"})}><Package/>npm packages</button>
          <button onClick={()=>go({kind:"site",url:"https://youtube.com/"})}><Play fill="currentColor"/>YouTube</button>
          <button onClick={()=>{if(!openPreview())notify("Guest Preview is unavailable.")}}><SquareTerminal/>Guest Preview</button>
          <button disabled={running} title="Install or start Firefox ESR inside Debian" onClick={()=>void startFirefox().catch(report)}><Flame/>Linux Firefox</button>
        </div>
        {KW.config.guest==="debian"&&(network||preferFirefox)&&<label className="web-preference">
          <input type="checkbox" checked={preferFirefox} onChange={e=>{const on=e.currentTarget.checked;setPreferFirefox(on);store("web-firefox",on?"on":"off")}}/>
          Open full sites in Linux Firefox
        </label>}
        {marks.length>0&&<section className="web-marks"><h2>Bookmarks</h2>
          {marks.map(url=><div className="ds-row" key={url}>
            <button title={url} onClick={()=>go({kind:"site",url})}><Globe/>{url}</button>
            <a title="Open in tab" aria-label="Open in tab" {...links} href={url}><ExternalLink/></a>
            <button aria-label="Remove bookmark" title="Remove bookmark" onClick={()=>save(url)}><X/></button>
          </div>)}
        </section>}
      </>}
    </div>}
    <footer className="ds-bar ds-foot"><span>{network?"Linux · "+routeLabel(net):"Device browser · public packages"}</span><div className="ds-space"/>
      <button type="button" onClick={()=>openApp("access")}>Remote Access</button><button type="button" onClick={()=>openSection("network")}>Network settings</button>
    </footer>
  </div>
}
