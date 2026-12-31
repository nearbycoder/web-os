import { decodeKwsparse, gzipBlob } from "../../vendor/unkernel/js/core/kwsparse.ts"
import { OpfsDisk } from "../../vendor/unkernel/js/core/opfs-disk.ts"
import { opfsDiskDir, removeOpfsDisk, readOpfsHeader } from "../../vendor/unkernel/js/web/opfs.ts"
import { checkSuperblock, DISK_NAME, importVolume, MIB, sizeOK } from "./volume.ts"
import type { Device } from "./block.ts"

async function bank() {
  if(!navigator.storage?.getDirectory) throw Error("Storage unavailable. Use a temporary disk or a regular browser window.")
  const root=await navigator.storage.getDirectory()
  const file=await root.getFileHandle(DISK_NAME+".active",{create:true})
  const id=await (await file.getFile()).text()
  if(id&&id!=="a"&&id!=="b") throw Error("Unknown x86 disk format")
  return {file,active:DISK_NAME+"-"+(id||"a"),next:id==="b"?"a":"b"}
}
function verify(disk:OpfsDisk) {
  if(!disk.complete||!sizeOK(disk.size)||disk.identity!==DISK_NAME) throw Error("No valid x86 volume. Restore a disk backup.")
}
async function open(id:string) {
  return OpfsDisk.open(await opfsDiskDir(id),{name:id,waitMs:1800})
}
export async function openDisk(ephemeral:boolean,capacity:number,read:()=>Promise<Uint8Array>):Promise<Device> {
  if(!sizeOK(capacity*MIB)) throw Error("Unsupported x86 disk size")
  async function seed() {
    const img=decodeKwsparse(await read())
    if(img.size!==capacity*MIB||img.blockSize!==4096||img.indices[0]!==0) throw Error("Unexpected x86 image size")
    checkSuperblock(img.block(0),img.size)
    return img
  }
  if(ephemeral) {
    if(capacity!==256) throw Error("Temporary disks use 256 MiB")
    const image=await seed()
    const bytes=new Uint8Array(image.size)
    image.indices.forEach((b,i)=>bytes.set(image.block(i),b*4096))
    return {
      getSize:()=>bytes.length, flush(){}, close(){},
      read(buf,{at}) {buf.set(bytes.subarray(at,at+buf.length));return buf.length},
      write(buf,{at}) {bytes.set(buf,at);return buf.length},
    }
  }
  const {active}=await bank()
  const disk=await open(active)
  try {
    if(!disk.complete) {
      if(!disk.header&&disk.storedBytes) throw Error("Unrecognized disk header. Restore an x86 backup.")
      const image=await seed()
      await disk.format({identity:DISK_NAME,size:image.size,image})
    }
    verify(disk)
    return {
      getSize:()=>disk.size,
      async read(buffer,{at}) {await disk.read(at,[buffer]);return buffer.length},
      async write(buffer,{at}) {await disk.write(at,[buffer]);return buffer.length},
      async discard(at,size) {await disk.discard(at,size)},
      async flush(){await disk.flush()},
      close:()=>disk.detach(),
    }
  } catch(e) {disk.close();throw e}
}

export type DiskJob={type:"inspect"|"backup"}|{type:"restore";file:File}|{type:"reset";capacity:number}
export async function manageDisk(job:DiskJob) {
  const {file,active,next}=await bank()
  if(job.type==="inspect") {
    const saved=await readOpfsHeader(active,{bytes:true})
    if(saved==="in use") throw Error("Disk in use")
    return {size:saved?.header?.complete?saved.header.size/MIB:0,bytes:saved?.bytes??0}
  }
  if(job.type==="backup") {
    const disk=await open(active)
    try {
      verify(disk)
      return {size:disk.size/MIB,blob:await gzipBlob((await disk.exportParts()).parts)}
    } finally {disk.close()}
  }
  if(job.type!=="restore"&&job.type!=="reset") throw Error("Unknown disk action")
  // The old disk stays active until the new one has been fully validated,
  // written and closed. A quota error leaves a working system.
  const destination=DISK_NAME+"-"+next
  const disk=await open(destination)
  let committed=false
  try {
    let size:number
    if(job.type==="restore") size=await importVolume(job.file,disk)
    else {
      size=job.capacity
      if(!sizeOK(size*MIB)) throw Error("Unsupported x86 disk size")
      const res=await fetch("/os/blood/alpine-"+size+".disk.gz")
      if(!res.ok) throw Error("Missing installation media")
      await importVolume(await res.blob(),disk)
    }
    verify(disk)
    disk.close()
    const out=await file.createWritable()
    await out.write(next)
    await out.close()
    committed=true
    return {size}
  } finally {
    disk.close()
    await removeOpfsDisk(committed?active:destination).catch(()=>{})
  }
}
