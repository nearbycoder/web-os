import type { KernelHandle } from "@uk/sdk.ts"
import { KW } from "@uk/kw.ts"
import { ui$ } from "@uk/store.ts"
import { tailnetAddress } from "../machine/remote.ts"

export type Peer={address:string;id:number;name:string;stable?:string}
export const port=43127
export const local="ws://127.0.0.1:"+port
export const encode=new TextEncoder()

// A binary, unprivileged pipe to a TCP socket in the running ARM guest.
// No command interpolation or privilege escalation. Both the host and port
// are validated before being passed as separate arguments.
const sockets=String.raw`if [ -x /bin/busybox ]; then exec /bin/busybox nc "$1" "$2"; fi
exec /bin/bash --norc --noprofile -c '
  exec 3<>"/dev/tcp/$1/$2" || exit 1
  exec 4<&0
  cat <&4 >&3 &
  tx=$!
  trap "kill $tx 2>/dev/null || :" EXIT
  cat <&3
' dusk "$1" "$2"`

export function knownPeer(value:unknown):Peer|undefined{
  if(!value||typeof value!=="object")return
  const p=value as Peer
  if(typeof p.address!=="string"||!tailnetAddress(p.address)||typeof p.name!=="string"||!Number.isSafeInteger(p.id))return
  const state=ui$().get().tailscale
  if(state.state!=="running")return
  const info=state.devices.find(n=>n.id===p.id&&n.address===p.address&&n.name===p.name)
  const map=(KW.vm as KernelHandle|undefined)?.tailscale?.netmap
  const node=map?.peers.find(n=>n.ID===p.id)
  if(!info||!map?.self.User||!node||node.Sharer||node.Tags?.length||node.Expired||
    node.User!==map.self.User||!node.Addresses.includes(p.address+"/32")||p.stable&&p.stable!==node.StableID)return
  return {id:p.id,address:p.address,name:p.name,stable:node.StableID}
}
export function streamPath(host:string,port:number){
  if(!/^[a-z0-9_.-]{1,253}$/i.test(host)||![80,443].includes(port))throw Error("Only web ports 80 and 443 are available.")
  return "/v1/stream?host="+encodeURIComponent(host)+"&port="+port
}
async function pipe(host:string,port:number,signal:AbortSignal){
  if(!KW.ready||!KW.config.distro||KW.config.root)throw Error("Start Debian or Alpine first.")
  const vm=await KW.ready()
  signal.throwIfAborted()
  const p=await vm.spawn("/bin/sh",["-c",sockets,"dusk",host,String(port)],{pty:false,signal})
  const input=p.stdout.getReader(),writer=p.stdin.getWriter()
  // A multicore guest can miss a pipe wake-up during a fast transfer. If
  // the receiver stops making progress, wake kwtty's poll with its empty
  // DATA frame. No heartbeat bytes enter the TCP stream. Stop after three
  // probes on quiet connections until the next read or write.
  let timer=0,last=0,probes=0,closed=false
  function activity(){
    if(closed||KW.config.cpus<2)return
    last=performance.now()
    probes=0
    if(!timer)timer=window.setTimeout(check,250)
  }
  function check(){
    timer=0
    if(closed||signal.aborted)return
    if(performance.now()-last>=200){
      if((writer.desiredSize??0)>0)void writer.write(new Uint8Array(0)).catch(()=>{})
      if(++probes===3)return
    }
    timer=window.setTimeout(check,250)
  }
  function close(){
    if(closed)return
    closed=true
    clearTimeout(timer)
    signal.removeEventListener("abort",close)
    void p.close().catch(()=>{})
  }
  signal.addEventListener("abort",close,{once:true})
  if(signal.aborted){close();signal.throwIfAborted()}
  void p.stderr.cancel().catch(()=>{})
  return {
    reader:{async read(){
      const next=await input.read()
      if(next.done)close()
      else activity()
      return next
    }},
    writer:{write(data:Uint8Array){activity();return writer.write(data)}},
    close,
  }
}
type Pipe=Awaited<ReturnType<typeof pipe>>
async function header(p:Pipe,expected:number){
  let buffered=new Uint8Array(0)
  while(buffered.length<16384){
    const {done,value}=await p.reader.read()
    if(done)break
    const raw=new Uint8Array(buffered.length+value.length)
    raw.set(buffered);raw.set(value,buffered.length)
    for(let i=Math.max(0,buffered.length-3);i<=raw.length-4;i++){
      if(raw[i]!==13||raw[i+1]!==10||raw[i+2]!==13||raw[i+3]!==10)continue
      const status=Number(new TextDecoder().decode(raw.subarray(0,16)).split(" ")[1])
      if(status===403)throw Error("Sign in to Tailscale with the same account as this computer.")
      if(status!==expected)throw Error("Dusk Connect returned HTTP "+status+".")
      const headers=new TextDecoder().decode(raw.subarray(0,i))
      const length=Number(headers.match(/\r\ncontent-length: *(\d+)/i)?.[1]??-1)
      return {payload:raw.slice(i+4),length}
    }
    buffered=raw
  }
  throw Error("Cannot reach Dusk Connect. Check that it is running on your chosen computer.")
}
export async function tunnel(peer:Peer|undefined,host:string,dest:number,signal:AbortSignal){
  const path=streamPath(host,dest)
  if(!peer){
    // The other machine may borrow an explicitly selected exit for packages.
    // No general access to the main guest, private peers or local services.
    if(!ui$().get().tailscale.exitNode?.usable||!["registry.npmjs.org","dl-cdn.alpinelinux.org","nodejs.org"].includes(host))throw Error("Exit unavailable")
    return {...await pipe(host,dest,signal),initial:new Uint8Array(0)}
  }
  if(!knownPeer(peer))throw Error("Your selected Tailscale computer is unavailable.")
  const p=await pipe(peer.address,port,signal)
  try{
    await p.writer.write(encode.encode(`GET ${path} HTTP/1.1\r\nHost: ${peer.address}:${port}\r\nX-Dusk-Client: 1\r\nConnection: Upgrade\r\nUpgrade: dusk-stream\r\n\r\n`))
    return {...p,initial:(await header(p,101)).payload}
  }catch(e){p.close();throw e}
}

// HTTP/1.0 with close framing, no redirects, proxy variables or persistent
// credentials. The traffic goes through the guest's Tailscale interface.
export async function request(peer:Peer,action:"ready"|"session",body?:string):Promise<Record<string,unknown>>{
  if(!knownPeer(peer))throw Error("The selected computer is unavailable on this tailnet.")
  const distro=KW.config.guest
  if(!["debian","alpine"].includes(distro))throw Error("Start Debian or Alpine.")
  const data=body===undefined?null:encode.encode(body)
  if(data&&data.length>4<<20)throw Error("Session is over 4 MiB. Keep large documents on your own disk or turn off draft sharing.")
  const abort=new AbortController()
  const timer=window.setTimeout(()=>abort.abort(),data?40000:15000)
  let p:Pipe|undefined
  try{
    p=await pipe(peer.address,port,abort.signal)
    const path=action==="session"?"/v1/session/"+distro:"/v1/ready"
    const req=`${data?"POST":"GET"} ${path} HTTP/1.0\r\nHost: ${peer.address}:${port}\r\nX-Dusk-Client: 1\r\nConnection: close\r\n`
    await p.writer.write(encode.encode(req+(data?"Content-Type: application/json\r\nContent-Length: "+data.length+"\r\n":"")+"\r\n"))
    if(data)await p.writer.write(data)
    const {payload:first,length}=await header(p,200)
    let size=first.length
    const parts:BlobPart[]=[first]
    while(length<0||size<length){
      const {value,done}=await p.reader.read()
      if(done)break
      size+=value.length
      if(size>5<<20)throw Error("The response exceeded the desktop size limit.")
      parts.push(value.slice())
    }
    if(length>=0&&size!==length)throw Error("The desktop transfer was interrupted.")
    const result=JSON.parse(await new Blob(parts).text())
    if(!result||typeof result!=="object")throw Error("Unexpected server response")
    return result
  }catch(e){
    if(abort.signal.aborted)throw Error("Dusk Connect timed out. Check your tailnet and try again.")
    throw e
  }finally{
    clearTimeout(timer)
    p?.close()
  }
}

export async function verifyPeer(peer:Peer){
  const result=await request(peer,"ready")
  if(result.service!=="dusk-connect"||result.version!==1||typeof result.id!=="string")throw Error("This device does not support Dusk Connect.")
  const id=knownPeer(peer)?.stable
  if(id&&id!==result.id)throw Error("The companion identity does not match this Tailscale device.")
  return result.id
}
