import { KWSPARSE_MAGIC } from "../../vendor/unkernel/js/core/kwsparse.ts"
export const MIB=1024**2
export const DISK_NAME="dusk-blood-v1"
export const volumeSizes=[256,1024,4096,16384,65536]
export const sizeOK=(n:number)=>volumeSizes.includes(n/MIB)
export const volumeLabel=(n:number)=>n>=1024?n/1024+" GiB":n+" MiB"

const blockSize=4096
export function checkSuperblock(block:Uint8Array,size:number) {
  const sb=new DataView(block.buffer,block.byteOffset,block.byteLength)
  if(block.length!==blockSize || !sizeOK(size) || sb.getUint16(1080,true)!==0xef53 ||
    sb.getUint32(1048,true)!==2 || sb.getUint32(1028,true)*4096!==size ||
    new TextDecoder().decode(block.subarray(1144,1153))!=="DuskBlood")
    throw Error("Choose a Dusk Bloody Kernel disk backup")
}

interface RestoreTarget {
  beginFormat(options:{identity:string;size:number}):Promise<void>
  putBlocks(blocks:Iterable<[number,Uint8Array]>):Promise<void>
  completeFormat():Promise<void>
}

// Stream even a completely full backup into an inactive OPFS disk. A single
// import uses at most the index, one batch of data and the decoder buffers.
export async function importVolume(file:Blob,target:RestoreTarget) {
  const first=new Uint8Array(await file.slice(0,2).arrayBuffer())
  const stream=first[0]===0x1f&&first[1]===0x8b?
    file.stream().pipeThrough(new DecompressionStream("gzip")):file.stream()
  const reader=stream.getReader()
  let rest:Uint8Array=new Uint8Array()
  async function exact(count:number) {
    const out=new Uint8Array(count)
    let p=0
    while(p<count) {
      if(!rest.length) {
        const next=await reader.read()
        if(next.done) throw Error("Truncated x86 disk backup")
        rest=next.value
      }
      const n=Math.min(rest.length,count-p)
      out.set(rest.subarray(0,n),p)
      rest=rest.subarray(n)
      p+=n
    }
    return out
  }
  try {
    const header=await exact(24)
    const view=new DataView(header.buffer)
    const size=Number(view.getBigUint64(8,true)),count=view.getUint32(20,true)
    if(new TextDecoder().decode(header.subarray(0,8))!==KWSPARSE_MAGIC||!sizeOK(size)||
      view.getUint32(16,true)!==blockSize||!count||count>size/blockSize) throw Error("Invalid x86 backup format")
    const index=new DataView((await exact(count*8)).buffer)
    let previous=-1
    for(let i=0;i<count;i++) {
      const b=Number(index.getBigUint64(i*8,true))
      if(b<=previous||(b+1)*blockSize>size||(!i&&b!==0)) throw Error("Invalid disk block index")
      previous=b
    }
    for(let i=0;i<count;i+=256) {
      const n=Math.min(256,count-i)
      const bytes=await exact(n*blockSize)
      if(!i) {
        checkSuperblock(bytes.subarray(0,blockSize),size)
        await target.beginFormat({identity:DISK_NAME,size})
      }
      const entries:[number,Uint8Array][]=[]
      for(let j=0;j<n;j++) entries.push([Number(index.getBigUint64((i+j)*8,true)),bytes.subarray(j*blockSize,(j+1)*blockSize)])
      await target.putBlocks(entries)
    }
    if(rest.length||!(await reader.read()).done) throw Error("Unexpected data after backup")
    await target.completeFormat()
    return size/MIB
  } finally {await reader.cancel().catch(()=>{})}
}
