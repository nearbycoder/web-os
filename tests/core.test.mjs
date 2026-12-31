import assert from "node:assert/strict"
import test from "node:test"
import { gzipSync } from "node:zlib"
import { generateKeyPairSync } from "node:crypto"
import { youtubeInput, youtubeTarget } from "../src/machine/youtube.ts"
import { address } from "../src/machine/navigation.ts"
import { resolvePath, parseListing, validateName, HOME } from "../src/machine/paths.ts"
import { publicKey, tailnetAddress } from "../src/machine/remote.ts"
import { checkTransfer, exchange, maxExchange } from "../src/machine/exchange.ts"
import { request, MAX_TRANSFER } from "../src/machine/block.ts"
import { fixedMemory, diskGiB, maxVirtualDisk, memoryForDevice, GiB } from "../src/machine/resources.ts"
import { importVolume, MIB } from "../src/machine/volume.ts"
import { kwsparseHeader } from "../vendor/unkernel/js/core/kwsparse.ts"

test("RAM defaults and requested capacities fit the Wasm32 guests",()=>{
  assert.equal(fixedMemory("8192"),"4096")
  assert.equal(fixedMemory("256"),"256")
  assert.equal(fixedMemory("0x100"),null)
  assert.equal(memoryForDevice(2048,16,false),4096)
  assert.equal(memoryForDevice(256,16,true),256)
  assert.equal(memoryForDevice(2048,undefined,false),2048)
  assert.equal(diskGiB(null,true),4)
  assert.equal(diskGiB(null,false),8)
  assert.equal(diskGiB("777",false),777)
  assert.equal(diskGiB("1025",true),4)
  assert.equal(maxVirtualDisk({quota:10*GiB,usage:0},0,4,"Chrome/142"),1024)
  assert.equal(maxVirtualDisk({quota:12*GiB,usage:3*GiB},GiB,4,"Firefox"),10)
  assert.equal(maxVirtualDisk({quota:4*GiB},0,16,"Firefox"),16)
})

test("unusual guest filenames have a lossless representation",()=>{
  assert.equal(resolvePath("../../..","/tmp/foo"),"/")
  assert.equal(resolvePath("~/a/../a file"),HOME+"/a file")
  assert.equal(validateName("quote '\t你好\n$HOME"),"quote '\t你好\n$HOME")
  for(const bad of ["..",".","","x/y","x\0z","é".repeat(128)])assert.throws(()=>validateName(bad))
  const records=parseListing("/test\0\0sother\0fhi\n -x\0\0a1ff 20 12\n81ed 16 20\n")
  assert.equal(records.length,2)
  assert(records[0].dir&&records[0].link)
  assert.equal(records[1].path,"/test/hi\n -x")
  assert.equal(records[1].size,16)
  assert(records[1].regular&&records[1].executable)
  assert.deepEqual(parseListing("/empty\0\0\0\0"),[])
})

test("address field separates explicit navigation, search and guest ports",()=>{
  assert.deepEqual(address("localhost:8080/a?q=ok#p"),{kind:"guest",port:8080,path:"/a?q=ok#p"})
  assert.equal(address("http://127.0.0.1:8081").port,8081)
  assert.equal(address("example.org:8080/test").url,"https://example.org:8080/test")
  assert.equal(address("localhost").port,80)
  assert.equal(address("react","npm").engine,"npm")
  assert.equal(address("a b&c").url,"https://www.google.com/search?q=a%20b%26c")
  for(const input of ["javascript:alert(0)","data:text/html,hi","ftp://example.org","file:///etc/passwd","http://user@example.org","localhost:65536","localhost:0"])
    assert.throws(()=>address(input))
})

test("SSH accepts only one plain Ed25519 public key and a Tailscale IPv4 address",()=>{
  const {publicKey:key}=generateKeyPairSync("ed25519")
  const raw=key.export({format:"der",type:"spki"}).subarray(-32)
  const blob=Buffer.concat([Buffer.from("\0\0\0\x0bssh-ed25519\0\0\0\x20"),raw])
  const line="ssh-ed25519 "+blob.toString("base64")
  assert.equal(publicKey(line+" user@machine"),line)
  for(const bad of ["","ssh-rsa "+line,"command=true "+line,line+"\n"+line,"ssh-ed25519 "+"A".repeat(68)])
    assert.throws(()=>publicKey(bad))
  for(const ip of ["100.64.0.1","100.127.255.255"])assert(tailnetAddress(ip))
  for(const ip of ["127.0.0.1","100.128.1.1","100.63.1.1","100.64.1.256","100.64.1.1\n"])assert(!tailnetAddress(ip))
})

test("disk requests reject invalid lengths, operations, offsets and short writes",async()=>{
  const data=new Uint8Array(2*MIB)
  let flushes=0,errors=0
  const disk={
    read(out,{at}){out.set(data.subarray(at,at+out.length));return out.length},
    write(input,{at}){data.set(input,at);return input.length},
    flush(){flushes++},getSize:()=>data.length,
  }
  async function call(op,len=0,sector=0n,content=new Uint8Array()){
    const msg=new Uint8Array(24+content.length)
    const view=new DataView(msg.buffer)
    view.setUint32(0,68,true)
    view.setUint8(4,op)
    view.setBigUint64(8,sector,true)
    view.setUint32(16,len,true)
    msg.set(content,24)
    const reply=await request(disk,msg,()=>errors++)
    assert.equal(reply[0],68)
    return reply
  }
  const buf=new Uint8Array(512).fill(234)
  assert.equal((await call(1,512,1n,buf))[4],0)
  assert.deepEqual((await call(0,512,1n)).subarray(12),buf)
  assert.equal((await call(13,1,1n))[4],0)
  assert(data.every(v=>v===0))
  await call(4)
  assert.equal(flushes,1)
  for(const args of [[1,512],[0,1023],[0,MAX_TRANSFER+512],[0,512,2n**63n],[0,1024,4095n],[1,1024,3n,buf]])
    assert.equal((await call(...args))[4],1)
  assert.equal((await call(6))[4],2)
  disk.write=()=>0
  assert.equal((await call(1,512,0n,buf))[4],1)
  assert.equal(errors,1)
})

test("volume restore commits only a complete, verified sparse disk",async()=>{
  const size=256*MIB
  const header=kwsparseHeader(size,4096,[0,2])
  const block=new Uint8Array(4096)
  const view=new DataView(block.buffer)
  view.setUint16(1080,0xef53,true)
  view.setUint32(1048,2,true)
  view.setUint32(1028,size/4096,true)
  block.set(new TextEncoder().encode("DuskBlood"),1144)
  const good=Buffer.concat([header,block,new Uint8Array(4096)])
  let commits=0
  const target={async beginFormat(o){assert.equal(o.size,size)},async putBlocks(b){assert.equal(b.length,2)},async completeFormat(){commits++}}
  for(const raw of [good,gzipSync(good)])assert.equal(await importVolume(new Blob([raw]),target),256)
  const corrupt=Buffer.from(good)
  corrupt[header.length+1080]=0
  const badIndex=Buffer.from(good)
  badIndex.writeBigUInt64LE(0n,32)
  for(const raw of [good.subarray(0,-1),Buffer.concat([good,Buffer.alloc(1)]),corrupt,badIndex,gzipSync(good).subarray(0,-4)])
    await assert.rejects(importVolume(new Blob([raw]),target))
  assert.equal(commits,2)
})

test("one explicitly offered file crosses the virtual network, in either direction",async()=>{
  let received
  const channel=exchange(file=>{received=file})
  const get=path=>channel.get(new Request("http://dusk.internal"+path))
  assert.equal(get("/file").status,404)
  channel.offer(new File([Uint8Array.of(0,255)],"α.txt"))
  assert.equal(await get("/name").text(),"α.txt")
  assert.deepEqual(new Uint8Array(await get("/file").arrayBuffer()),Uint8Array.of(0,255))
  assert.equal(get("/etc/passwd").status,404)
  channel.offer(null)
  assert.equal(get("/name").status,404)
  for(const [name,n] of [["../file",1],["x\n",3],[".",1],["ok",maxExchange+1],["x",-1]])assert.throws(()=>checkTransfer(name,n))
  const backend=channel.wrap({connect(){throw Error("Unexpected external call")}})
  const send=async chunks=>new Promise((resolve,reject)=>{
    let answer
    const c=backend.connect({host:"198.51.100.254",port:8431},{
      onConnect(){for(const part of chunks)c.write(Buffer.from(part));c.end()},
      onData(bytes){answer=new TextDecoder().decode(bytes)},onEnd(){},
      onClose(e){if(e)reject(e);else resolve(answer)},
    })
  })
  for(const raw of ["10\nshort\n1","70000000\nbad\n","2\n../x\nab","3\nx\nabcd","-1\nx\n"])
    assert.equal(await send([raw]),"ERR\n")
  assert.equal(await send(["4","\nx.","bin\n",Uint8Array.of(0,1,2,255)]),"OK\n")
  assert.equal(received.name,"x.bin")
  assert.deepEqual(new Uint8Array(await received.arrayBuffer()),Uint8Array.of(0,1,2,255))
  assert.equal(await send(["0\nempty\n"]),"ERR\n")
  channel.setPending(false)
  assert.equal(await send(["0\nempty\n"]),"OK\n")
  assert.equal(received.size,0)
  backend.close()
})

test("YouTube links use only the fixed player origin and explicit supported fields",()=>{
  const id="jNQXAC9IVRw",player="https://www.youtube-nocookie.com/embed/"+id+"?"
  for(const u of ["https://www.youtube.com/watch?v="+id,"https://m.youtube.com/shorts/"+id,"https://youtube.com/live/"+id,"https://youtu.be/"+id,"https://www.youtube-nocookie.com/embed/"+id]){
    const value=youtubeTarget(u+(u.includes("?")?"&":"?")+"autoplay=1&t=1m5s&origin=https://evil.example")
    assert.equal(value.player,player+"start=65&playsinline=1")
  }
  assert.equal(youtubeTarget("https://www.youtube.com/playlist?list=PL00123456789").player,"https://www.youtube-nocookie.com/embed/videoseries?list=PL00123456789&playsinline=1")
  for(const u of ["/","/watch?v=too-short","/channel/000","/search?q=hello","/watch?v=hello%2Fworld","/embed/videoseries"])assert.equal(youtubeTarget("https://youtube.com"+u).player,null)
  for(const u of ["https://youtube.com.example.org/","https://youtube.com:444/","https://youtube.com@evil.example","https://login@youtube.com/","https://evil.youtu.be/","javascript:alert(0)"])assert.equal(youtubeTarget(u),null)
})

test("YouTube search accepts text and supported links without searching for credentials or other URLs",()=>{
  const search=youtubeInput("  linux desktop & files #1  ")
  assert.equal(search.kind,"search")
  assert.equal(search.url,"https://www.youtube.com/results?search_query=linux+desktop+%26+files+%231")
  const video=youtubeInput("youtu.be/jNQXAC9IVRw?t=5")
  assert.deepEqual(video,{kind:"video",url:"https://youtu.be/jNQXAC9IVRw?t=5"})
  for(const text of ["  ","javascript:alert(1)","ftp://youtube.com/","localhost:3000","http://user:secret@example.com/","youtube.com.example.org/watch?v=jNQXAC9IVRw","https://example.org?a=token","//example.org/","text https://example.org/","a".repeat(513)])
    assert.equal(youtubeInput(text),null)
})
