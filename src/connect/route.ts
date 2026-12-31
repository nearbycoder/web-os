import { useSyncExternalStore } from "react"
import { KW } from "@uk/kw.ts"
import { store } from "@uk/prefs.ts"
import { ui$ } from "@uk/store.ts"
import { savedExitNode } from "@uk/tailscale.ts"
import { local, knownPeer, streamPath, tunnel, type Peer } from "./peer.ts"
import type { ClientRequest, ClientReply, RouteSpec } from "./backend.ts"

type Preference={mode:"local"|"browser"}|{mode:"peer";peer:Peer}
type Route=Preference|{mode:"exit"}
type Target="main"|"x86"
const active=new Set<(mode:Route)=>void>()
let preference:Preference={mode:"browser"}
let selected:Route=preference
let started=false
function start(){
  if(started)return
  started=true
  try{
    const saved=JSON.parse(store("internet")||"null")
    if(saved?.mode==="local"||saved?.mode==="peer"&&saved.peer?.name)preference=saved
  }catch{/* No preference. */}
  selected=preference
  if(KW.config.tailscale&&savedExitNode(KW.config.tsServer))selected={mode:"exit"}
  ui$().subscribe(refreshRoute)
  window.addEventListener("dusk-ts-forget",()=>{if(preference.mode==="peer")chooseRoute({mode:"browser"})})
}
function refreshRoute(){
  const exit=!!ui$().get().tailscale.exitNode||!!(KW.config.tailscale&&savedExitNode(KW.config.tsServer))
  if(exit&&selected.mode==="exit")return
  const next:Route=exit?{mode:"exit"}:preference
  if(selected===next)return
  selected=next
  active.forEach(fn=>fn(next))
}
export function chooseRoute(choice:Preference){
  start()
  preference=choice
  store("internet",JSON.stringify(choice))
  refreshRoute()
}
export function route(){start();return selected}
export function routeChange(fn:(mode:Route)=>void){
  start()
  active.add(fn)
  return ()=>{active.delete(fn)}
}
export function useRoute(){return useSyncExternalStore(routeChange,route)}
export function routeLabel(r:Route){
  return !KW.config.net?"Network off":r.mode==="exit"?"Tailscale exit node":r.mode==="peer"?"Tailscale · "+r.peer.name.split(".")[0]:
    r.mode==="local"?"This computer":KW.config.wisp?.length?"Custom proxy":"Browser package mirrors"
}

export function probeLocal(){
  return new Promise<void>((resolve,reject)=>{
    const ws=new WebSocket(local+"/v1/ready")
    const failed=()=>{clearTimeout(timer);ws.close();reject(Error("Start Dusk Connect on this computer, allow local network access if asked, then try again."))}
    const timer=setTimeout(failed,5000)
    ws.onerror=failed
    ws.onmessage=e=>{
      if(e.data!=="dusk-connect/1"){failed();return}
      clearTimeout(timer)
      ws.close()
      resolve()
    }
  })
}

interface Flow{write:(data:Uint8Array)=>void;close:()=>void;drain:(n:number)=>void}
// The loopback helper uses one WebSocket per TCP connection. A tailnet
// connection uses the guest's TCP stack and existing encrypted tunnel.
function socket(mode:Route,host:string,port:number,id:string,post:(r:ClientReply)=>void,onEnd:()=>void):Flow{
  let ended=false,pending=0,outstanding=0
  let release:(()=>void)|undefined
  const abort=new AbortController()
  let teardown=()=>{}
  let send:((buf:Uint8Array)=>Promise<void>)|undefined
  let writes=Promise.resolve()
  const deadline=window.setTimeout(()=>finish(true),24000)
  function finish(error:boolean){
    if(ended)return
    ended=true;clearTimeout(deadline)
    release?.()
    abort.abort()
    teardown()
    onEnd()
    post({op:error?"error":"done",id})
  }
  function received(data:Uint8Array){
    if(ended||!data.length)return
    outstanding+=data.length
    if(outstanding>16<<20){finish(true);return}
    post({op:"data",data,id})
  }
  function opened(){
    clearTimeout(deadline)
    post({op:"connected",id})
  }
  async function run(){
    const path=streamPath(host,port)
    if(mode.mode==="local"){
      const ws=new WebSocket(local+path)
      ws.binaryType="arraybuffer"
      teardown=()=>ws.close()
      send=async bytes=>{
        if(ws.readyState!==WebSocket.OPEN)throw Error("Disconnected")
        ws.send(bytes.slice())
        while(ws.bufferedAmount>256*1024&&!ended)await new Promise(r=>setTimeout(r,10))
      }
      ws.onopen=opened
      ws.onmessage=e=>received(new Uint8Array(e.data))
      ws.onclose=()=>finish(false)
      ws.onerror=()=>finish(true)
    }else if(mode.mode==="peer"||mode.mode==="exit"){
      if(mode.mode==="peer"&&!knownPeer(mode.peer))throw Error("Unavailable peer")
      const t=await tunnel(mode.mode==="peer"?mode.peer:undefined,host,port,abort.signal)
      if(ended){t.close();return}
      teardown=t.close
      send=bytes=>t.writer.write(bytes)
      opened()
      received(t.initial)
      while(!ended){
        if(outstanding>512*1024)await new Promise<void>(ok=>{release=ok})
        if(ended)break
        const result=await t.reader.read()
        if(result.done){finish(false);break}
        received(result.value)
      }
    }else throw Error("Network unavailable")
  }
  void run().catch(()=>finish(true))
  return {
    close:()=>finish(true),
    drain(n){outstanding=Math.max(0,outstanding-n);if(outstanding<=512*1024){release?.();release=undefined}},
    write(buf){
      if(ended)return
      pending+=buf.length
      if(!send||pending>4<<20){finish(true);return}
      writes=writes.then(async()=>{
        if(ended)return
        await send!(buf)
        pending-=buf.length
        post({op:"drain",size:buf.length,id})
      }).catch(()=>finish(true))
    },
  }
}

const routes=new Map<Target,()=>void>()
export function closeRoute(target:Target){routes.get(target)?.();routes.delete(target)}
export function bridge(target:Target):RouteSpec|undefined {
  closeRoute(target)
  if(typeof BroadcastChannel!=="function")return
  const bus=new BroadcastChannel("dusk-net-"+crypto.randomUUID())
  const connections=new Map<string,Flow>()
  const post=(reply:ClientReply)=>bus.postMessage(reply)
  const enabled=()=>route().mode!=="browser"
  const reset=()=>{
    for(const c of connections.values())c.close()
    post({op:"route",active:enabled()})
  }
  const unsub=routeChange(reset)
  bus.onmessage=({data:m}:MessageEvent<ClientRequest>)=>{
    if(m.op==="ready"){post({op:"route",active:enabled()});return}
    const flow=connections.get(m.id)
    switch(m.op){
      case "open":
        if(flow||connections.size>=32||!enabled()||target==="main"&&route().mode==="exit"){
          post({op:"error",id:m.id})
          return
        }
        connections.set(m.id,socket(route(),m.host,m.port,m.id,post,()=>connections.delete(m.id)))
        break
      case "abort":flow?.close();break
      case "write":flow?.write(m.data);break
      case "read":flow?.drain(m.size);break
    }
  }
  routes.set(target,()=>{unsub();reset();bus.close()})
  return {name:bus.name,active:enabled()}
}
