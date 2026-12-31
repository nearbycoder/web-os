import test from "node:test"
import assert from "node:assert/strict"
import { hasDrafts, parseWorkspace, portable, syncPayload } from "../src/session/model.ts"

const frame={x:9,y:28,w:440,h:525,min:false,max:true,snap:null}
const saved=(windows)=>({guest:"debian",updated:123,version:1,windows:windows.map(([app,data])=>({app,frame,data}))})
test("workspace recovery clamps untrusted windows and never restores arbitrary commands",()=>{
  const raw=saved([["terminal",{console:true,tabs:9000,command:"whoami"}],["terminal",{tabs:12}],["unsafe",{}],["editor",{document:{path:"/../../root",folder:12,draft:"unsaved"}}]])
  raw.windows[0].frame={x:Infinity,y:-20,w:-1,h:2e20,snap:"where"}
  assert.equal(parseWorkspace(raw,"alpine"),null)
  assert.equal(parseWorkspace({...raw,version:0},"debian"),null)
  const parsed=parseWorkspace(raw,"debian")
  assert.equal(parsed.windows.length,2)
  assert.deepEqual(parsed.windows[0].frame,{x:12,y:0,w:128,h:16384,max:false,min:false,snap:null})
  assert.deepEqual(parsed.windows[0].data,{console:true,tabs:10,tab:0})
  assert.equal(parsed.windows[1].data.document.path,"")
  assert.equal(parsed.windows[1].data.document.draft,"unsaved")
  assert.equal(parseWorkspace({...raw,windows:Array(77).fill(raw.windows[1])},"debian"),null)
})
test("recovered browser history validates schemes, credentials and indices",()=>{
  const pages=["https://example.org/","javascript:throw 9","https://u:p@x.test/a","file:///etc/passwd","https://localhost:3000/"].map(url=>({kind:"site",url}))
  const b=parseWorkspace(saved([["web",{browser:{pages,engine:"invalid",index:999}}]]),"debian").windows[0].data.browser
  assert.deepEqual(b.pages.map(p=>p.kind),["site","home","home","home","home"])
  assert.equal(b.engine,"Web")
  assert.equal(b.index,4)
})
test("tailnet sessions leave out private paths, URL history, commands and original file text",()=>{
  const doc={path:"/home/user/Projects/a.txt",folder:"/home/user",draft:"draft notes",original:"disk value",cursor:3,wrap:true}
  const parsed=parseWorkspace(saved([
    ["files",{folder:{path:"/home/user/.ssh",hidden:true}}],
    ["editor",{document:doc}],
    ["editor",{document:{...doc,path:"/home/user/.ssh/identity",draft:"private text"}}],
    ["web",{browser:{pages:[{kind:"site",url:"https://example.org/?code=Secret"}]}}],
    ["browser",{port:5432,path:"/Secret"}],
    ["packages",{section:"installed",query:"Secret",command:"Secret"}],
    ["access",{tailKey:"Secret"}],
    ["blood",{running:true}],
  ]),"debian")
  const sync=portable(parsed,true)
  assert.doesNotMatch(JSON.stringify(sync),/private text|disk value|Secret|\.ssh|a\.txt|5432/)
  assert.equal(sync.windows[1].data.document.draft,"draft notes")
  assert.equal(sync.windows[1].data.document.copy,true)
  assert.equal(sync.windows.at(-1).data.running,false)
  assert.doesNotMatch(JSON.stringify(portable(parsed,false)),/draft notes/)
  assert.equal(parsed.windows[1].data.document.path,doc.path)
})

test("unchanged desktops compare equally after a round trip and private drafts stay local",()=>{
  const live={version:1,guest:"debian",windows:[
    {app:"terminal",data:{tabs:2,tab:1,console:true},frame},
    {app:"editor",data:{document:{wrap:true,path:"",folder:"/home/user/.config",draft:"private",cursor:12}},frame},
  ],pins:["files"],names:{},updated:7}
  const payload=syncPayload(live,true)
  assert.equal(JSON.stringify(payload),JSON.stringify(syncPayload(parseWorkspace(live,"debian"),true)))
  assert.equal(JSON.stringify(payload),JSON.stringify(syncPayload(JSON.parse(JSON.stringify(payload)) ,true)))
  assert.ok(hasDrafts(live))
  assert.ok(!hasDrafts(payload))
  assert.doesNotMatch(JSON.stringify(payload),/private|\.config/)
})

test("a plugin edit stays local, cannot launch on recovery, and blocks automatic replacement",()=>{
  const launcher={page:"edit",query:"private search",source:"private manifest",editing:"a".repeat(64),module:"pick",argv:["rm"],wasm:[2,3]}
  const local=parseWorkspace(saved([["switchblade",{launcher}]]),"debian")
  assert.deepEqual(local.windows[0].data.launcher,{page:"edit",query:launcher.query,source:launcher.source,editing:launcher.editing,module:"pick"})
  assert.equal(hasDrafts(local),true)
  assert.deepEqual(syncPayload(local,true).windows[0].data,{})
  assert.deepEqual(syncPayload(local,false).windows[0].data,{})
  const unknown=parseWorkspace(saved([["switchblade",{launcher:{...launcher,page:"command",source:"run"}}]]),"debian")
  assert.deepEqual(unknown.windows[0].data.launcher,{page:"search",query:launcher.query})
  assert.equal(hasDrafts(unknown),false)
})

test("graphical Linux recovery keeps one prompt per catalog ID without titles, URLs or commands",()=>{
  const raw=saved([
    ["linux",{program:"firefox",title:"Private page",url:"https://example.org/?secret",command:"whoami"}],
    ["linux",{program:"firefox",argv:["danger"]}],
    ["linux",{program:"../run.sh"}],
    ["linux",{program:"galculator"}],
    ["linux",{program:"firefox --new-tab"}],
  ])
  const clean=parseWorkspace(raw,"debian")
  const expected=[{program:"firefox"},{program:"galculator"}]
  assert.deepEqual(clean.windows.map(w=>w.data),expected)
  assert.deepEqual(syncPayload(clean,true).windows.map(w=>w.data),expected)
})
