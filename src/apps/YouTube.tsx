import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowRight, ExternalLink, Play } from "lucide-react"
import { address } from "../machine/navigation"
import { youtubeTarget } from "../machine/youtube"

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

export function YouTube({url,player,canEmbed,go,firefox}:{url:string;player:string|null;canEmbed:boolean;go:(url:string)=>void;firefox:ReactNode}){
  const [link,setLink]=useState("")
  const [error,setError]=useState("")
  const open=<a href={url} target="_blank" rel="noopener noreferrer" className="ds-button primary">Open YouTube <ExternalLink/></a>
  if(player&&canEmbed)return <div className="ds-scroll web-player">
    <Player src={player}/>
    <div className="ds-bar web-frame-note">
      <span>Video unavailable or sign-in required? Open the full site.</span>
      <div className="ds-row">{firefox}{open}</div>
    </div>
  </div>
  return <div className="ds-scroll web-youtube">
    <section>
      <div className="web-video-logo"><Play fill="currentColor"/></div>
      <h2>YouTube</h2>
      <p>{player?"This browser can’t run the embedded player in Dusk.":"YouTube only lets other sites embed videos and playlists. Open the full site to browse, search or sign in."}</p>
      <div className="ds-row">{open}{firefox}</div>
      {canEmbed&&<form onSubmit={e=>{
        e.preventDefault()
        try{
          const p=address(link)
          if(p.kind==="site"&&youtubeTarget(p.url)?.player){go(p.url);return}
        }catch{/* Show one useful error below. */}
        setError("Paste a YouTube video, Short, live stream or playlist link.")
      }}>
        <label htmlFor="web-video-link">Watch inside Dusk</label>
        <div className="ds-row">
          <input id="web-video-link" className="ds-input" inputMode="url" autoComplete="off" spellCheck={false} autoCapitalize="off"
            placeholder="Paste a YouTube video or playlist link" value={link} onChange={e=>{setLink(e.target.value);setError("")}}/>
          <button className="ds-button" aria-label="Load player" disabled={!link.trim()}>Watch <ArrowRight/></button>
        </div>
        {error&&<small role="alert">{error}</small>}
      </form>}
    </section>
  </div>
}
