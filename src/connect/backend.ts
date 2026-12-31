import type { NetBackend,NetConnection,NetConnectionEvents } from "../../vendor/unkernel/js/core/net.ts"
import { fetchRoutes, type FetchRoute } from "../../vendor/unkernel/js/core/net-fetch.ts"

// Only a random, per-boot channel ID crosses the VM worker boundary.
// The browser end owns the opt-in destination and validates every open.
export type RouteSpec={name:string;active:boolean}
export type ClientRequest=
  |{op:"ready"}
  |{op:"open";id:string;host:string;port:number}
  |{op:"write";id:string;data:Uint8Array}
  |{op:"read";id:string;size:number}
  |{op:"abort";id:string}
export type ClientReply=
  |{op:"route";active:boolean}
  |{op:"connected"|"done"|"error";id:string}
  |{op:"data";id:string;data:Uint8Array}
  |{op:"drain";id:string;size:number}

export function routedBackend(inner:NetBackend & {hostname?:(ip:string)=>string},routes:Record<string,FetchRoute>,spec?:RouteSpec,log?:(s:string)=>void):NetBackend {
  if(!spec)return fetchRoutes(inner,routes,{log})
  let active=spec.active
  const bus=new BroadcastChannel(spec.name)
  const post=(m:ClientRequest)=>bus.postMessage(m)
  const connections=new Map<string,(reply:Exclude<ClientReply,{op:"route"}>)=>void>()
  bus.onmessage=({data}:MessageEvent<ClientReply>)=>{
    if(data.op==="route"){
      if(active===data.active)return
      active=data.active
      // Do not let a keep-alive connection reuse an old public mirror.
      backend.abortRequests()
    }else connections.get(data.id)?.(data)
  }
  post({op:"ready"})
  function open(host:string,port:number,ev:NetConnectionEvents):NetConnection {
    const id=crypto.randomUUID()
    let closed=false,paused=false,queued=0,waiting=0
    let send:Uint8Array[]=[],receive:Uint8Array[]=[]
    let ending:"done"|"error"|undefined
    const timeout=setTimeout(()=>finish("error"),30000)
    function release(){
      closed=true
      clearTimeout(timeout)
      connections.delete(id)
      send=[];receive=[]
    }
    function finish(why:"done"|"error"){
      if(closed)return
      if(receive.length){ending=why;return}
      release()
      if(why==="done")ev.onEnd()
      ev.onClose(why==="error"?new Error("Dusk Connect could not reach this destination."):null)
    }
    function pull(){
      while(!paused&&!closed&&receive.length){
        const bytes=receive.shift()!
        ev.onData(bytes)
        waiting+=bytes.length
      }
      if(waiting&&!paused&&!closed){post({op:"read",id,size:waiting});waiting=0}
      if(ending&&!receive.length)finish(ending)
    }
    function push(){
      if(closed||!send.length)return
      const bytes=new Uint8Array(send.reduce((sum,b)=>sum+b.length,0))
      let offset=0
      for(const chunk of send){bytes.set(chunk,offset);offset+=chunk.length}
      send=[]
      post({op:"write",id,data:bytes})
    }
    connections.set(id,reply=>{
      if(closed)return
      switch(reply.op){
        case "connected":clearTimeout(timeout);ev.onConnect();break
        case "drain":queued=Math.max(0,queued-reply.size);ev.onDrain();break
        case "data":receive.push(reply.data);pull();break
        case "done":case "error":finish(reply.op);break
      }
    })
    post({op:"open",id,host,port})
    return {
      write(bytes){
        if(closed)return
        queued+=bytes.length
        if(queued>4*1024*1024){post({op:"abort",id});finish("error");return}
        if(!send.length)queueMicrotask(push)
        send.push(bytes.slice())
      },
      end:push,
      destroy(){if(!closed){post({op:"abort",id});release()}},
      pause(){paused=true},
      resume(){paused=false;pull()},
      get buffered(){return queued},
    }
  }
  const wrapped:NetBackend={
    lookup:name=>inner.lookup(name),
    connect:(address,ev)=>active?open(inner.hostname?.(address.host)??address.host,address.port,ev):inner.connect(address,ev),
    udp(address,ev){
      if(!active&&inner.udp)return inner.udp(address,ev)
      ev.onClose(Error("UDP requires a Tailscale exit node."))
      return {send(){},close(){}}
    },
    close(){
      for(const [id,done] of connections){post({op:"abort",id});done({op:"error",id})}
      bus.close();inner.close?.()
    },
  }
  const backend=fetchRoutes(wrapped,routes,{log,preferTunnel:()=>active})
  return backend
}
