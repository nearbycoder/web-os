import type { ReactNode } from "react"
import { Fragment, useEffect } from "react"
import { wm, type WindowSpec } from "@uk/wm.ts"
import { KW } from "@uk/kw.ts"
import { duskApps, type LocalApp } from "./registry"
import "./common.css"

// A closing window may still be drawn for its fade-out. If the icon is
// clicked again during that animation, mount the new application's state.
let generation=0
export function appWindow(id:LocalApp,content:ReactNode,options:Partial<WindowSpec>={}) {
  const key=options.id??"app-"+id
  if(wm.get(key)) { wm.focus(key); return }
  const app=duskApps.find(app=>app.id===id)!
  wm.open({id:key,meta:{id,title:app.title,glyph:app.glyph},content:<Fragment key={++generation}>{content}</Fragment>,w:780,h:515,minW:375,minH:265,...options})
}
export const message=(error:unknown)=>error instanceof Error?error.message:String(error)
export const notify=(text:string)=>KW.ui?.toast(text)
export const ask=(title:string,msg:string,ok:string,danger=false)=>
  KW.ui!.ask({title,msg,ok,danger,cancel:"Cancel"})
export function download(blob:Blob,filename:string) {
  const a=document.createElement("a")
  const url=URL.createObjectURL(blob)
  a.href=url;a.download=filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export function formatBytes(n:number) {
  const power=n>0?Math.min(4,Math.floor(Math.log(n)/Math.log(1024))):0
  return +(n/(1024**power)).toFixed(1)+" "+["B","KiB","MiB","GiB","TiB"][power]
}
export function Alert({error,retry}:{error:string;retry?:()=>void}) {
  if(!error) return null
  return <div className="ds-alert" role="alert"><span>{error}</span>{retry&&<button className="ds-button" onClick={retry}>Retry</button>}</div>
}
export function useUnload(when:boolean) {
  useEffect(()=>{
    if(!when)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener("beforeunload",warn)
    return ()=>window.removeEventListener("beforeunload",warn)
  },[when])
}
