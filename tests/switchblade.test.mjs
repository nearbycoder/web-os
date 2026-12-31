import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {SwitchbladeCore, webURL} from "../src/switchblade/runtime.ts"
const wasm=new WebAssembly.Module(readFileSync("public/assets/switchblade/0.1.29-1/runtime.wasm"))
const core=new SwitchbladeCore(wasm)
function source(id){
  const base="public/assets/switchblade/0.1.29-1/plugins/"+id+"/"
  return {manifest:readFileSync(base+"switchblade.toml","utf8"),wasm:readFileSync(base+"plugin.wasm")}
}
test("Switchblade scores fuzzy names, swapped letters, files and expressions",()=>{
  const items=[{title:"Terminal"},{title:"Files"},{title:"profile.txt",file:true},{title:"App Center",extra:"packages"}]
  for(const [query,i] of [["fiels",1],["term",0],["profile.txt",2],["packages",3]])
    assert.equal(core.search({items,query}).hits[0],i)
  assert.equal(core.search({items,query:"sqrt(81) * 7"}).answer,"63")
})
test("the upstream TOML parser keeps URL encoding and argument boundaries",()=>{
  const source={manifest:`schema = 1
slug = "linux-demo"
title = "Test Pack"
[[commands]]
name = "docs"
title = "Look up"
url = "https://example.org/docs?q={query}"
arg = "Topic"
[[commands]]
name = "say"
title = "Display"
argv = ["printf", "%s", "{topic}"]
[[commands.arguments]]
name = "topic"
placeholder = "Text"`}
  const arg="Read & write; $(ls)"
  const [link,program]=core.describe({source,arg}).commands
  assert.equal(link.url,"https://example.org/docs?q=Read%20%26%20write%3B%20%24%28ls%29")
  assert.deepEqual(program.argv,["printf","%s",arg])
  assert.throws(()=>core.describe({source:{manifest:source.manifest.replace('"printf", "%s"','"sh", "-c"')}}),/shell|forbidden/)
  assert.throws(()=>core.describe({source:{manifest:source.manifest.replace("{query}","{clipboard}")}}),/lipboard/)
  assert.throws(()=>core.describe({source:{manifest:"invalid = true"}}))
  for(const url of ["javascript:void(0)","file:///etc/hosts","https://user:pass@example.org","//example.org"])
    assert.throws(()=>webURL(url))
})
test("the metered host runs the original instant command and rejects unsupported access and invalid plugins",()=>{
  const flip=source("coin-flip")
  const c=new SwitchbladeCore(wasm)
  const m=c.describe({source:flip,validate:true})
  assert.equal(m.schema,2)
  assert.equal(m.commands[0].mode,"no-view")
  assert.throws(()=>core.describe({source:{...flip,wasm:new Uint8Array([1,2])},validate:true}),/WebAssembly/)
  assert.throws(()=>core.describe({source:{manifest:flip.manifest.replace("notify = true","secrets = true")}}),/permissions/)
  const v=c.start({source:flip,name:"flip",arg:""})
  assert.match(v.copy,/^(Heads|Tails)$/)
  assert.ok(v.toast.includes(v.copy))
})
test("interactive UUID output, event handling and per-plugin store survive a new instance",()=>{
  const src=source("uuid")
  const c=new SwitchbladeCore(wasm)
  const first=c.start({source:src,name:"generate",arg:""})
  assert.equal(first.kind,"list")
  const row=first.rows[0]
  assert.match(row.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.ok(row.actions.some(a=>a.id==="copy"))
  const next=c.update({kind:"action",id:"copy",value:row.id})
  assert.equal(next.copy,row.id)
  assert.ok(next.store)
  assert.notEqual(c.update({kind:"refresh"}).rows[0].id,row.id)
  const fresh=new SwitchbladeCore(wasm)
  assert.equal(fresh.start({source:src,name:"generate",arg:"",store:next.store}).rows[0].accessory,"1 copied")
  const inline=new SwitchbladeCore(wasm)
  inline.start({source:src,name:"inline",arg:""})
  assert.equal(inline.update({kind:"query",value:"uuid"}).rows.length,1)
})

test("the worker can load on the next search after a temporary connection failure",async t=>{
  const replies=[]
  const previous=Object.getOwnPropertyDescriptor(globalThis,"self")
  const self={postMessage:m=>replies.push(m)}
  Object.defineProperty(globalThis,"self",{configurable:true,value:self})
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,"self",previous)
    else delete globalThis.self
  })
  let tries=0
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(url,"/assets/switchblade/0.1.29-1/runtime.wasm")
    if(++tries===1)throw Error("Offline")
    return new Response(readFileSync("public"+url))
  })
  await import("../src/switchblade/core.worker.ts")
  const search=id=>self.onmessage({data:{id,op:"search",args:{query:"6 * 9",items:[]}}})
  await search(1)
  assert.equal(replies[0].error,"Offline")
  await Promise.all([search(2),search(3)])
  assert.equal(tries,2)
  assert.deepEqual(replies.slice(1).map(m=>m.result.answer),["54","54"])
})
