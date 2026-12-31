import type { NetBackend, NetConnection, NetConnectionEvents } from "../../vendor/unkernel/js/core/net.ts"

export const maxExchange=64*1024*1024
const link="198.51.100.254"
const port=8431
const encode=new TextEncoder()

export function checkTransfer(name:string,size:number){
  if(!name||name==="."||name===".."||/[/\\\0-\x1f\x7f]/.test(name)||encode.encode(name).length>255)
    throw Error("Use a simple file name without control characters or slashes.")
  if(!Number.isSafeInteger(size)||size<0||size>maxExchange)
    throw Error("Choose a file of up to 64 MiB.")
}

// Private endpoints on one virtual NIC. Neither the HTTP offer nor the TCP
// receiver opens a listening socket. They have no access to host paths.
export function exchange(receive:(file:File)=>void) {
  let offered:File|null=null
  let pending=false
  let active:NetConnection|undefined
  function offer(file:File|null) {
    if(file)checkTransfer(file.name,file.size)
    offered=file
  }
  function get(req:Request){
    if(!offered)return new Response("No file offered.",{status:404})
    const url=new URL(req.url)
    if(url.pathname==="/name")return new Response(offered.name)
    if(url.pathname!=="/file")return new Response(null,{status:404})
    return new Response(offered,{headers:{"Content-Length":String(offered.size),"Content-Type":"application/octet-stream"}})
  }
  function accept(ev:NetConnectionEvents):NetConnection {
    let closed=false,paused=false,reply:string|undefined
    let count=0,remaining:number|undefined,filename:string|undefined
    let buffer:Uint8Array<ArrayBuffer>|undefined
    const header=new Uint8Array(255)
    const refused=pending||!!active
    const expire=setTimeout(()=>finish(false),60000)
    function release(){
      clearTimeout(expire)
      closed=true
      buffer=undefined
      if(active===conn)active=undefined
    }
    function flush(){
      if(closed||paused||!reply)return
      const line=reply
      release()
      ev.onData(encode.encode(line))
      ev.onEnd()
      ev.onClose(null)
    }
    function finish(ok:boolean){
      if(closed||reply)return
      if(ok&&buffer&&filename){
        pending=true
        receive(new File([buffer],filename,{type:"application/octet-stream"}))
      }
      buffer=undefined
      reply=ok?"OK\n":"ERR\n"
      queueMicrotask(flush)
    }
    // Protocol: decimal byte length, LF, UTF-8 filename, LF, exact raw bytes.
    function append(data:Uint8Array){
      if(closed||reply)return
      if(refused){finish(false);return}
      let offset=0
      try{
        while(offset<data.length&&!buffer){
          const byte=data[offset++]!
          if(byte!==10){
            if(count>=header.length)throw Error("Invalid header")
            header[count++]=byte
            continue
          }
          const value=new TextDecoder("utf-8",{fatal:true}).decode(header.subarray(0,count))
          count=0
          if(remaining===undefined) {
            if(!/^(0|[1-9]\d{0,7})$/.test(value))throw Error("Invalid file size")
            remaining=Number(value)
          }else{
            checkTransfer(value,remaining)
            filename=value
            buffer=new Uint8Array(remaining)
          }
        }
        if(!buffer||remaining===undefined)return
        const n=data.length-offset
        if(n>remaining)throw Error("Trailing data")
        buffer.set(data.subarray(offset),buffer.length-remaining)
        remaining-=n
        if(remaining===0)finish(true)
      }catch{finish(false)}
    }
    const conn:NetConnection={
      write:append,buffered:0,
      pause(){paused=true},resume(){paused=false;queueMicrotask(flush)},
      end(){finish(false)},destroy:release,
    }
    if(!refused)active=conn
    queueMicrotask(()=>{if(!closed)ev.onConnect()})
    return conn
  }
  function wrap(backend:NetBackend):NetBackend{
    return {
      ...backend,
      connect(addr,ev){
        return addr.host===link&&addr.port===port?accept(ev):backend.connect(addr,ev)
      },
      close(){active?.destroy();backend.close?.()},
    }
  }
  return {get,wrap,offer,setPending:(value:boolean)=>{pending=value}}
}
