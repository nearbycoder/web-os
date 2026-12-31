// Runs the QEMU main loop in a dedicated worker. QEMU's vCPU and I/O threads
// are nested workers. Only display bytes and input events cross to the page.
import { RingConsumer, RingProducer, waitReadable, settleWaits } from "@webpodjs/abi"
import { NetStack } from "../../vendor/unkernel/js/core/net.ts"
import { fetchRoutes } from "../../vendor/unkernel/js/core/net-fetch.ts"
import { wispBackend } from "../../vendor/unkernel/js/core/net-wisp.ts"
import { exchange } from "./exchange.ts"
import { openDisk } from "./x86disk.ts"
import { MIB, DISK_NAME } from "./volume.ts"
import { bloodMemory } from "./resources.ts"
import { request, type Device } from "./block.ts"

type Info = {id:string; kind?: string; rx:number; tx:number; message?:string}
type Module = {
  HEAPU8: Uint8Array<SharedArrayBuffer>
  FS: {mkdir(p:string):void; writeFile(p:string,data:Uint8Array):void}
  ENV: Record<string,string>
  checkMailbox?: () => void
}
type Config = {type:"boot"; network:boolean; cols:number; rows:number; servers: string[]; ephemeral:boolean; memory?:number; capacity?:number}
const files=exchange(file=>self.postMessage({type:"received",file}))
const send = (type: string, text = "") => self.postMessage({type,text})
const status = (text: string) => send("status",text)
const base = new URL("/os/blood/",self.location.href)
let disk: Device | undefined, serial: RingProducer | undefined, net: NetStack | undefined
let stopping = false, booting = false
const errorText = (e:unknown) => e instanceof Error ? e.message : String(e)
let quiet: ReturnType<typeof setInterval> | undefined

async function stop(type:string, text:string) {
  if (stopping) return
  stopping=true
  clearInterval(quiet)
  net?.close()
  net?.backend.close?.()
  try { await disk?.flush() } catch (e) { text = "Could not save the disk. " + errorText(e); type = "error" }
  try { await disk?.close() } catch {}
  await settleWaits()
  send(type,text)
  self.close()
}
const fail = (e: unknown) => { void stop("error", errorText(e)) }
self.addEventListener("unhandledrejection",e => fail(e.reason))

async function stream(file:string) {
  const response=await fetch(new URL(file,base))
  if (!response.ok || !response.body) throw Error("Missing boot media — " + file)
  if (file.endsWith(".gz") && !response.headers.get("content-encoding")) {
    return response.body.pipeThrough(new DecompressionStream("gzip"))
  }
  return response.body
}
const read = async (name:string) => new Uint8Array(await new Response(await stream(name)).arrayBuffer())

const consoleDecoder=new TextDecoder()
let tail="", readySent=false
function consoleData(data:Uint8Array) {
  self.postMessage({type:"bytes",data})
  tail=(tail+consoleDecoder.decode(data,{stream:true})).slice(-1024)
  if(!readySent&&tail.includes("\x1b]777;dusk-ready\x07")){readySent=true;send("ready")}
  if(tail.includes("\x1b]777;dusk-stop\x07")) void stop("exit","Disk synced. Powered off.")
}

async function channel(module:Module, info:Info) {
  if (info.kind==="fatal") throw Error(info.message || "QEMU error")
  if (!["console","net","disk"].includes(info.id)) return
  const memory = module.HEAPU8.buffer
  const tx = new RingConsumer(memory,info.tx)
  const rx = new RingProducer(memory,info.rx)
  if (info.id==="console") serial=rx
  if (info.id==="net" && net) {
    // Ethernet may lose a frame on backpressure. The transport handles retries.
    net.output = (frame) => { rx.tryPush(frame) }
  }
  while (!stopping) {
    const data = tx.tryPop()
    if (!data) { await waitReadable(tx); continue }
    if (info.id==="console") consoleData(data)
    if (info.id==="net") net!.send(data)
    if (info.id==="disk") {
      const reply = await request(disk!, data as Uint8Array<ArrayBuffer>, fail)
      if (!rx.tryPush(reply)) await rx.pushAsync(reply)
    }
  }
}

async function boot(cfg:Config) {
  const main = new URL("qemu-system-x86_64.js",base).href
  const factory = import(/* @vite-ignore */ main)
  const names = ["qboot.rom","bios-microvm.bin","linuxboot_dma.bin","pvh.bin","bloodykernel.gz"]
  const bootFiles = Promise.all(names.map(read))
  const memory=cfg.memory??1024
  if(!bloodMemory.some(size=>size===memory)) throw Error("Unsupported x86 memory size")
  const capacity=cfg.ephemeral?256:(cfg.capacity??1024)
  status(cfg.ephemeral?"Preparing a temporary disk":"Opening the x86 disk")
  disk = await openDisk(cfg.ephemeral,capacity,()=>{
    status("Preparing Alpine Linux")
    return read("alpine-"+capacity+".disk.gz")
  })
  const diskBytes=disk.getSize()
  self.postMessage({type:"size",size:diskBytes/MIB})
  const [module, roms] = await Promise.all([factory,bootFiles])
  const args = [
    "-M","microvm,rtc=on,isa-serial=on,acpi=off","-accel","tcg,tb-size=128","-cpu","max",
    "-smp","1","-m",memory+"M","-display","none","-monitor","none","-nodefaults","-no-user-config","-no-reboot",
    "-L","/rom","-global","virtio-mmio.force-legacy=false",
    "-chardev","webpod,id=console,size=65536","-serial","chardev:console",
    "-drive","id=root,if=none,format=raw,file.driver=webpod,file.channel=disk,file.size="+diskBytes+",file.ring-size=1048576",
    "-device","virtio-blk-device,drive=root,serial=dusk-blood",
    "-kernel","/rom/bloodykernel",
    "-append","console=ttyS0 quiet reboot=k panic=1 pci=off root=/dev/vda rw init=/sbin/dusk dusk_cols="+cfg.cols+" dusk_rows="+cfg.rows,
  ]
  if (cfg.network) {
    net = new NetStack({
      backend: files.wrap(fetchRoutes(cfg.servers.length ? wispBackend(cfg.servers) : undefined,
        { "dl-cdn.alpinelinux.org":"https://mirror.tux.si","npm.dusk.internal":"https://registry.npmjs.org","dusk.internal":files.get })),
    })
    args.push("-netdev","webpod,id=nic,channel=net,ring-size=1048576",
      "-device","virtio-net-device,netdev=nic,mac=52:54:00:12:34:56,host_mtu=1500")
  }
  status("Booting Bloody Kernel")
  const options = {
    mainScriptUrlOrBlob: main,
    INITIAL_MEMORY: (memory+384) * MIB,
    arguments:args,
    locateFile: (path:string) => new URL(path,base).href,
    print: (text:string) => send("log",text),
    printErr: (text:string) => send("log",text),
    onAbort: (reason:string) => fail(new Error("QEMU stopped. " + reason)),
    onExit: (code:number) => void stop(code?"error":"exit","Machine stopped ("+code+")"),
    onWebpodChannel: (info:Info) => void channel(options as unknown as Module,info).catch(fail),
    preRun: [(m:Module) => {
      if (m.ENV) { m.ENV.WEBPOD_JIT_THRESHOLD="4000"; m.ENV.WEBPOD_JIT_MAX_MODULES="5000" }
      m.FS.mkdir("/rom")
      names.forEach((name,i)=>m.FS.writeFile("/rom/"+name.replace(/\.gz$/,""),roms[i]!))
    }],
  }
  const machine:Module = await module.default(options)
  // Service proxied calls even if a pthread notification was coalesced.
  if(machine.checkMailbox) quiet = setInterval(()=>machine.checkMailbox?.(),20)
}

let writes=Promise.resolve()
self.onmessage=({data}:{data:Config|{type:"input";bytes:Uint8Array}|{type:"stop"|"flush"|"clear"|"hold"}|{type:"offer";file:File|null}}) => {
  if (data.type==="boot" && !booting) {
    booting=true
    if (data.ephemeral || !navigator.locks) void boot(data).catch(fail)
    else void navigator.locks.request(DISK_NAME,{ifAvailable:true},async lock=>{
      if(!lock) throw Error("The x86 disk is open in another tab. Close that machine first.")
      await boot(data)
      await new Promise<never>(()=>{}) // Held until this worker closes.
    }).catch(fail)
  }
  if (data.type==="input" && serial) {
    const target=serial
    writes=writes.then(async()=>{
      for(let pos=0;pos<data.bytes.length;pos+=1024) await target.pushAsync(data.bytes.subarray(pos,pos+1024))
    }).catch(fail)
  }
  if (data.type==="offer") files.offer(data.file)
  if (data.type==="clear"||data.type==="hold") files.setPending(data.type==="hold")
  if (data.type==="flush" && disk) {void Promise.resolve().then(()=>disk?.flush()).catch(fail)}
  if (data.type==="stop") void stop("exit","Stopped")
}
