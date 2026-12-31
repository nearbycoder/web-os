import { useEffect, useRef, useState } from "react"
import { installCopy, removeCopy, offlineCopy, updateAvailable, type Progress } from "../machine/bootCache"
import { KW } from "@uk/kw.ts"

type Copy=Awaited<ReturnType<typeof offlineCopy>>
const mib=(size:number)=>Math.ceil(size/1024**2)+" MiB"
export function Offline() {
  const [copy,setCopy]=useState<Copy>()
  const [busy,setBusy]=useState(false)
  const [updateReady,setUpdateReady]=useState(false)
  const [info,setInfo]=useState<Progress>()
  const [error,setError]=useState("")
  const cancel=useRef<AbortController|null>(null)
  useEffect(()=>{
    const update=()=>{void offlineCopy().then(setCopy).catch(e=>setError(String(e)))}
    update()
    window.addEventListener("focus",update)
    return ()=>window.removeEventListener("focus",update)
  },[])
  useEffect(()=>{
    setUpdateReady(false)
    if(!copy||!navigator.onLine)return
    const ctrl=new AbortController()
    void updateAvailable(copy,ctrl.signal).then(available=>{if(!ctrl.signal.aborted)setUpdateReady(available)}).catch(()=>{})
    return ()=>ctrl.abort()
  },[copy])
  async function change(remove=false) {
    if(busy)return
    setBusy(true);setError("");setInfo(undefined)
    try{
      if(remove) {
        await removeCopy()
        setCopy(null)
        KW.ui?.toast("Offline files removed. Your Linux disks are unchanged.")
      }else{
        const ctrl=cancel.current=new AbortController()
        setCopy(await installCopy(setInfo,ctrl.signal))
        KW.ui?.toast("Offline boot is ready. The saved version will load next time.")
      }
    }catch(e){if(!cancel.current?.signal.aborted)setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false);cancel.current=null;setInfo(undefined)}
  }
  if(!isSecureContext||!navigator.serviceWorker||!globalThis.caches)
    return <p className="text-muted">Offline boot needs a secure connection and browser storage.</p>
  return <div id="dusk-offline" className="flex flex-col items-start gap-2">
    <p className="text-muted">{copy?
      "Saved "+new Date(copy.date).toLocaleDateString()+" · "+mib(copy.size)+". This browser will use the saved version until you update or remove it.":
      "Save the desktop, both kernels and installation images on this device (about 180 MiB). Package downloads and Tailscale still need a connection."}</p>
    {updateReady&&!busy&&<strong role="status">A newer desktop is available. Update this copy and reload to use it.</strong>}
    {error&&<div className="text-err" role="alert">{error}</div>}
    {busy?<div className="flex w-full items-center gap-2">
      <progress className="min-w-0 flex-1" aria-label="Saving boot files" max={info?.total} value={info?.bytes}/>
      <small>{info?mib(info.bytes)+" / "+mib(info.total):"Preparing…"}</small>
      <button className="btn btn-sm" onClick={()=>cancel.current?.abort()}>Cancel</button>
    </div>:<div className="flex flex-wrap gap-2">
      <button className="btn btn-sm" id="save-offline" disabled={copy===undefined} onClick={()=>void change()}>{copy?"Update offline copy":"Save for offline use"}</button>
      {copy&&<button className="btn btn-sm" id="remove-offline" onClick={()=>void change(true)}>Remove offline copy</button>}
    </div>}
  </div>
}
