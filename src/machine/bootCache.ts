// Keep exactly one complete version available. Staging an update is independent
// of the active cache, so a failed transfer never replaces the working copy.
const workerPath="/dusk-worker.js"
const pointer="/boot-files.json"
const stateName="dusk-boot-state-v1"
const prefix="dusk-boot-files-"
type OfflineCopy={name:string;date:number;size:number;version:string}
type FileInfo={url:string;size:number;hash:string}
export type Progress={bytes:number;total:number}

export async function registerBootWorker() {
  const sw=navigator.serviceWorker
  if(!isSecureContext||!sw) throw Error("Offline boot needs HTTPS or localhost and service workers.")
  const old=await sw.getRegistration("/")
  if(old?.active&&new URL(old.active.scriptURL).pathname!==workerPath&&
     new URL(old.active.scriptURL).pathname!=="/vm-sw.js")
    throw Error("A different app controls this origin. Use a dedicated site for Dusk.")
  const r=await sw.register(workerPath,{scope:"/",updateViaCache:"none"})
  if(r.active?.state==="activated")return
  const w=r.installing||r.waiting||r.active
  if(!w)throw Error("Could not install the desktop worker.")
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>done("The desktop worker timed out."),8500)
    function done(error?:string) {
      clearTimeout(timer)
      w!.removeEventListener("statechange",change)
      if(error)reject(Error(error))
      else resolve()
    }
    function change(){
      if(w!.state==="activated")done()
      else if(w!.state==="redundant")done("Desktop worker failed to activate.")
    }
    w.addEventListener("statechange",change)
    change()
  })
}

export async function isolatePage() {
  if(crossOriginIsolated||!isSecureContext||window!==top||!navigator.serviceWorker)return
  try{
    // One retry at most. If the browser forbids isolation, the main machine
    // can still use a single core without SharedArrayBuffer.
    if(sessionStorage.getItem("dusk.isolation"))return
    if(navigator.serviceWorker.controller?.scriptURL===location.origin+workerPath)return
    sessionStorage.setItem("dusk.isolation","attempted")
    await registerBootWorker()
    location.reload()
    await new Promise<never>(()=>{})
  }catch(e){console.warn("Could not enable shared memory",e)}
}

export async function offlineCopy():Promise<OfflineCopy|null> {
  if(!globalThis.caches)return null
  const res=await caches.match(pointer,{cacheName:stateName})
  return res?await res.json():null
}

function exclusive<T>(job:()=>Promise<T>) {
  if(!navigator.locks)return job()
  return navigator.locks.request("dusk-offline-boot",{ifAvailable:true},lock=>{
    if(!lock)throw Error("Another tab is updating the offline copy.")
    return job()
  })
}
async function clean(keep="") {
  const names=await caches.keys()
  await Promise.all(names.filter(n=>n.startsWith(prefix)&&n!==keep).map(n=>caches.delete(n)))
}
export function removeCopy() {
  return exclusive(async()=>{
    await caches.delete(stateName)
    await clean()
  })
}
// A pinned offline release can otherwise hide every subsequent deployment.
// Check only the small manifest. Never switch boot files beneath a running VM.
export function watchOfflineUpdates(notify:()=>void){
  let checking=false,shown=false
  async function check(){
    if(!navigator.onLine||checking||shown)return
    checking=true
    try{
      const copy=await offlineCopy()
      if(copy&&await updateAvailable(copy,AbortSignal.timeout(9000))&&(await offlineCopy())?.name===copy.name){
        shown=true
        window.removeEventListener("online",check)
        notify()
      }
    }catch{/* The cached desktop works without a connection. */}
    finally{checking=false}
  }
  window.addEventListener("online",check)
  window.setTimeout(check,2400)
}
export async function updateAvailable(copy:OfflineCopy,signal:AbortSignal){
  const res=await fetch(pointer,{cache:"no-store",signal,redirect:"error"})
  if(!res.ok)return false
  const {version}=await res.json()
  return typeof version==="string"&&/^[0-9a-f]{64}$/.test(version)&&version!==copy.version
}
async function verified(res:Response,f:FileInfo) {
  const data=await res.arrayBuffer()
  if(data.byteLength!==f.size)return
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),n=>n.toString(16).padStart(2,"0")).join("")
  return hash===f.hash?data:undefined
}
async function getFile(f:FileInfo,signal:AbortSignal,active?:string){
  // Reuse saved disk images only after hashing their actual bytes against
  // the new manifest. A missing or damaged entry gets a fresh download.
  if(active&&active.startsWith(prefix)&&f.url.startsWith("/os/")){
    const cached=await caches.match(f.url,{cacheName:active,ignoreVary:true}).catch(()=>undefined)
    if(cached?.ok){
      const data=await verified(cached,f).catch(()=>undefined)
      if(data)return {data,headers:new Headers(cached.headers)}
    }
  }
  const res=await fetch(f.url+"?dusk-download=1",{cache:"no-cache",signal,redirect:"error"})
  if(!res.ok)throw Error("Could not download "+f.url)
  const data=await verified(res,f)
  if(!data)throw Error("Verification failed for "+f.url+". Check that the host serves unmodified files.")
  return {data,headers:new Headers(res.headers)}
}
export function installCopy(progress:(n:Progress)=>void, signal:AbortSignal) {
  return exclusive(async()=>{
    if(import.meta.env.DEV)throw Error("Offline copies are available in production builds.")
    await registerBootWorker()
    const info=await fetch(pointer,{cache:"no-store",signal,redirect:"error"})
    if(!info.ok)throw Error("The host is missing the offline manifest.")
    const {files,version}:{files:FileInfo[];version:string}=await info.json()
    if(!Array.isArray(files)||!files.some(f=>f.url==="/index.html")||!files.every(f=>
      /^\/(?:assets\/|os\/|images\/|notices\/|index\.html$|manifest\.webmanifest$|vm-ws\.js$|licenses\.md$)/.test(f.url)&&
      !f.url.includes("..")&&new URL(f.url,location.href).origin===location.origin&&f.size>0&&/^[0-9a-f]{64}$/i.test(f.hash)
    ))throw Error("Invalid offline manifest.")
    const total=files.reduce((n,f)=>n+f.size,0)
    const name=prefix+crypto.randomUUID()
    const active=(await offlineCopy())?.name
    await clean(active)
    const cache=await caches.open(name)
    try {
      let bytes=0
      progress({bytes,total})
      for(const f of files) {
        signal.throwIfAborted()
        const {data,headers}=await getFile(f,signal,active)
        signal.throwIfAborted()
        headers.delete("content-encoding")
        headers.delete("vary")
        headers.set("content-length",String(data.byteLength))
        await cache.put(f.url,new Response(data,{headers}))
        progress({bytes:bytes+=data.byteLength,total})
      }
      signal.throwIfAborted()
      const copy:OfflineCopy={name,date:Date.now(),size:total,version}
      await (await caches.open(stateName)).put(pointer,Response.json(copy))
      await clean(name).catch(()=>{})
      return copy
    }catch(e) {
      await caches.delete(name).catch(()=>{})
      throw e
    }
  })
}
