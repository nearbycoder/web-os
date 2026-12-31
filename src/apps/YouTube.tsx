import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowRight, ExternalLink, Play, Search } from "lucide-react"
import { youtubeInput } from "../machine/youtube"

function Player({src}:{src:string}){
  const frame=useRef<HTMLIFrameElement>(null)
  useEffect(()=>{
    const url=new URL(src)
    if(url.origin!=="https://www.youtube-nocookie.com"||!url.pathname.startsWith("/embed/"))return
    url.searchParams.set("origin",location.origin)
    const el=frame.current!
    el.setAttribute("credentialless","")
    el.src=url.href
  },[src])
  // The official player needs its own origin for scripts. This exception is
  // restricted to a validated player address, never the general web view.
  return <iframe ref={frame} title="YouTube video player" className="web-video"
    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
    allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen
    referrerPolicy="strict-origin-when-cross-origin"/>
}

type Props={
  url:string;player:string|null;canEmbed:boolean;go:(url:string)=>void;firefox:ReactNode
  fullInDusk:boolean;openFull:(url:string)=>void;busy:boolean
}
export function YouTube({url,player,canEmbed,go,firefox,fullInDusk,openFull,busy}:Props){
  const [link,setLink]=useState("")
  const [error,setError]=useState("")
  const target=youtubeInput(link)
  const search=target?.kind==="search"
  const open=<a href={url} target="_blank" rel="noopener noreferrer" title="Open the full site in a new tab" className={"ds-button"+(fullInDusk?"":" primary")}>Open YouTube <ExternalLink/></a>
  const actions=<div className="ds-row">{fullInDusk?<>{firefox}{open}</>:<>{open}{firefox}</>}</div>
  if(player&&canEmbed)return <div className="ds-scroll web-player">
    <Player src={player}/>
    <div className="ds-bar web-frame-note">
      <span>Video unavailable or sign-in required? Open the full site.</span>
      {actions}
    </div>
  </div>
  return <div className="ds-scroll web-youtube">
    <section>
      <div className="web-video-logo"><Play fill="currentColor"/></div>
      <h2>YouTube</h2>
      <p>{!canEmbed&&player?"This browser can’t run the embedded player in Dusk. ":
        canEmbed?"Paste a video link to watch here. ":""}{fullInDusk?
        "Use Linux Firefox to browse the full site inside Dusk.":"To browse the full site inside Dusk, connect Debian to the internet and use Linux Firefox."}</p>
      {actions}
      <form onSubmit={e=>{
        e.preventDefault()
        if(!target){setError("Enter a search or a YouTube video, Short, live stream or playlist link.");return}
        if(target.kind==="video"&&canEmbed)go(target.url)
        else openFull(target.url)
      }}>
        <label htmlFor="web-video-link">{canEmbed?"Watch inside Dusk":"Find a video"}</label>
        <div className="ds-row">
          <input id="web-video-link" className="ds-input" enterKeyHint={search?"search":"go"} autoComplete="off" spellCheck={false} autoCapitalize="off" maxLength={4096}
            placeholder="Search or paste a link" value={link} onChange={e=>{setLink(e.target.value);setError("")}}/>
          <button className="ds-button" aria-label={search?"Search YouTube":canEmbed?"Load player":"Open video"} disabled={!link.trim()||busy}>
            {search?<><Search/>Search</>:<>{canEmbed?"Watch":"Open"} <ArrowRight/></>}
          </button>
        </div>
        {error?<small role="alert">{error}</small>:<small>{canEmbed?"Searches":"Searches and videos"} open {fullInDusk?"in Linux Firefox.":"in a new tab."}</small>}
      </form>
    </section>
  </div>
}
