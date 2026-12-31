// Package the ext4 volumes in unkernel's portable sparse format. Large
// runs of zeroes never cross the network or occupy browser storage.
import { openSync, closeSync, readSync, fstatSync, writeSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { kwsparseHeader } from "../vendor/unkernel/js/core/kwsparse.ts"
const fd=openSync(process.argv[2],"r")
const size=fstatSync(fd).size
const chunk=Buffer.alloc(1024*1024)
const zero=Buffer.alloc(chunk.length)
const indices=[], data=[]
if(size%chunk.length) throw Error("Unaligned disk")
for(let pos=0;pos<size;pos+=chunk.length) {
  let read=0
  while(read<chunk.length) {
    const n=readSync(fd,chunk,read,chunk.length-read,pos+read)
    if(!n) throw Error("Short read")
    read+=n
  }
  if(chunk.equals(zero)) continue
  for(let i=0;i<chunk.length;i+=4096) {
    const block=chunk.subarray(i,i+4096)
    if(block.equals(zero.subarray(0,4096))) continue
    indices.push((pos+i)/4096)
    data.push(Buffer.from(block))
  }
}
closeSync(fd)
const gz=gzipSync(Buffer.concat([kwsparseHeader(size,4096,indices),...data]),{level:6})
let n=0
while(n<gz.length) n+=writeSync(1,gz,n,gz.length-n)
