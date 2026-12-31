// Fallback for HTTPS hosts without COOP/COEP. The optional offline copy is
// pinned explicitly in Settings. Never cache guest files, keys, or network I/O.
"use strict"
self.addEventListener("install", event=>event.waitUntil(self.skipWaiting()))
self.addEventListener("activate", event=>event.waitUntil(self.clients.claim()))

function isolate(response) {
  if(!response.ok||response.type==="opaque")return response
  const headers=new Headers(response.headers)
  headers.set("Cross-Origin-Opener-Policy","same-origin")
  headers.set("Cross-Origin-Embedder-Policy","require-corp")
  headers.set("Cross-Origin-Resource-Policy","same-origin")
  headers.set("Referrer-Policy","no-referrer")
  headers.set("X-Frame-Options","SAMEORIGIN")
  headers.delete("Content-Encoding")
  headers.delete("Content-Length")
  return new Response(response.body,{headers,status:response.status,statusText:response.statusText})
}

async function serve(req,path) {
  let res
  try {
    const meta=await caches.match("/boot-files.json",{cacheName:"dusk-boot-state-v1"})
    if(meta) {
      const {name}=await meta.json()
      if(/^dusk-boot-files-[a-zA-Z0-9-]+$/.test(name)) {
        // A complete erofs hit is handled by the client's range fallback.
        res=await caches.match(path,{cacheName:name,ignoreVary:true})
      }
    }
  }catch{/* No Cache API access. The network can still supply an isolated boot. */}
  if(!res)res=await fetch(req)
  return path==="/index.html"||["worker","sharedworker"].includes(req.destination)||
    path.endsWith(".worker.js")?isolate(res):res
}
self.addEventListener("fetch",event=>{
  const req=event.request, url=new URL(req.url)
  if(req.method!=="GET"||url.origin!==self.location.origin)return
  const path=url.pathname==="/"?"/index.html":url.pathname
  if(!/^\/(?:(?:assets|os|images|notices)\/|(?:index\.html|manifest\.webmanifest|vm-ws\.js|licenses\.md)$)/.test(path))return
  if(path.endsWith(".br")||url.searchParams.has("dusk-download"))return
  event.respondWith(serve(req,path))
})
