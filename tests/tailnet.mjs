import {createHash} from "node:crypto"
import {chromium} from "playwright"
import {mkdtemp,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {strict as assert} from "node:assert"
import {spawn,execFileSync} from "node:child_process"
import {once} from "node:events"
import {checks} from "./connect.mjs"
process.env.UNKERNEL_TAILSCALE_DIR ??= "/usr/bin"
const {headscaleAvailable,tailscaleAvailable,startHeadscale,startTailscaled}=await import("../vendor/unkernel/test/tailscale-fixture.ts")
assert.ok(tailscaleAvailable()&&headscaleAvailable(),"Set UNKERNEL_HEADSCALE to your headscale binary and UNKERNEL_TAILSCALE_DIR to the directory with tailscale and tailscaled.")
const distro=process.argv[2]||"alpine"
const base="http://127.0.0.1:42971/"
const portBase=Number(process.env.TEST_PORT||23671)
const graphical=process.env.GRAPHICAL&&distro==="debian"
const program=process.env.GRAPHICAL==="firefox"?"firefox":"galculator"
const hs=await startHeadscale({portBase,embeddedDerp:true})
let b,t,p,f
const scratch=await mkdtemp(join(tmpdir(),"dusk-connect-"))
try{
 execFileSync("go",["test","-c","-o",join(scratch,"fixture")],{cwd:"connect"})
 const user=await hs.createUser('dusk')
 const key=await hs.createAuthKey(user.id,{reusable:true,expiration:'15m'})
 const serverkey=(await(await fetch(hs.url+"/key?v=130")).json()).publicKey
 t=await startTailscaled({port:portBase+12})
 try{await t.up(hs.url,key,"client",["--accept-dns=false"])}catch{throw Error("test peer did not come online")}
 const ip=await t.ip4()
 const status=await t.status()
 console.log("guest distro",distro,"temporary peer",ip,"id",status.Self.ID,"owner",status.Self.UserID)
 await writeFile(t.dir+"/tailscale",'#!/bin/sh\nexec "$UNKERNEL_TAILSCALE_DIR/tailscale" --socket="$DUSK_TEST_SOCKET" "$@"\n',{mode:0o700})
 f=spawn(join(scratch,"fixture"),["-test.run","^TestUserspaceTailnet$","-test.v","-test.timeout","12m"],{env:{...process.env,PATH:t.dir+":"+process.env.PATH,DUSK_TEST_TAILNET:'1',DUSK_TEST_SOCKET:t.socket}})
 let output=""
 const target=await new Promise((ok,no)=>{
  f.stdout.on('data',d=>{output+=d;console.log(d.toString().trim());const line=output.match(/Dusk fixture (127\.0\.0\.1:\d+)/);if(line)ok(line[1])})
  f.stderr.on('data',d=>console.log(d.toString().slice(0,144)))
  f.on('exit',()=>no(Error("fixture failed")))
 })
 await t.cli(['serve','--bg','--yes','--tcp=43127','--proxy-protocol=1','tcp://'+target],10000)
 b=await chromium.launch({args:['--disable-dev-shm-usage']})
 async function device(name){
  const p=await b.newPage({viewport:{width:1440,height:900}})
  p.on('dialog',d=>d.accept())
  p.on('pageerror',e=>console.log("pageerror",e.message.slice(0,120)))
  p.setDefaultTimeout(18000)
  await p.goto(base+"images/dusk.svg")
  await p.evaluate(({server,key,tsserverkey,distro,name})=>{
    localStorage.setItem('kw.tailscale',JSON.stringify({authKey:{server,key}}))
    localStorage.setItem('kw.settings',JSON.stringify({distro,tailscale:'1',tsserver:server,tsserverkey,tshost:name}))
  },{server:hs.url,key,tsserverkey:serverkey,distro,name})
  await p.goto(base)
  await p.waitForFunction(()=>window.KW?.ui?.state()==="running"&&KW.vm?.tailscale?.status().state==="running",null,{timeout:30000})
  console.log(name,await p.evaluate(()=>{const {self,peers}=KW.vm.tailscale.netmap;return [self.User,peers.map(p=>[p.ID,p.User,p.StableID,p.Addresses[0]])]}))
  return p
 }
 async function connect(p,second=false){
  const a=p.locator(".access-app")
  await p.locator("#tb-tailnet").click()
  await p.locator("#dusk-connect-peer").selectOption({label:"client · "+ip})
  await a.getByLabel("Include unsaved text drafts").check()
  await p.locator("#dusk-connect-peer-go").click()
  await p.waitForFunction(()=>document.querySelector(".access-app .ds-alert")||["offline","saved","conflict"].includes(document.querySelector(".dusk-sync-note")?.dataset.phase))
  const result=await p.locator(".connect-panel").innerText()
  console.log(result.slice(0,550))
  assert.ok(result.includes(second?"Open tailnet desktop":"Desktop saved on your tailnet"))
 }
 p=await device("dusk-one")
 await p.locator('#dock [data-label="Text Editor"]').first().click()
 await p.getByLabel('Document text').fill("hello other device")
 await p.locator('[data-shortcut="files"]').click({button:"right"})
 await p.locator("#dusk-shortcut-menu").getByRole("menuitem",{name:"Projects",exact:true}).click()
 await p.locator('#win-app-files [aria-label="hello.sh"]').waitFor()
 await connect(p)
 if(process.env.BULK){
  const block=Uint8Array.from({length:32768},(_,i)=>i)
  const hash=createHash("sha256")
  for(let i=0;i<2048;i++)hash.update(block)
  const expected=hash.digest("hex")
  for(let i=0;i<Number(process.env.BULK);i++){
   const r=await p.evaluate(async distro=>{
    const tries=distro==="debian"?" -t 1":""
    return KW.vm.exec("sh",["-c","wget -q -T 10"+tries+" -O- http://speed.dusk.invalid/bulk | sha256sum"],{signal:AbortSignal.timeout(95000)})
   },distro)
   assert.equal(r.stdout.split(/\s/)[0],expected,"The 64 MiB stream was interrupted or corrupted")
   console.log(distro,"verified 64 MiB through Tailscale",i+1)
  }
 }
 if(!process.env.SKIPNET)await checks(p,distro,base,async()=>{})
 if(graphical){
  if(program==="firefox"){
   await p.locator('[data-shortcut="web"]').click()
   const web=p.locator(".web-app")
   await web.getByRole("button",{name:"YouTube",exact:true}).click()
   await web.getByRole("button",{name:"Open in Linux Firefox"}).click()
   await p.getByRole("button",{name:"Start Firefox"}).click()
   await p.waitForFunction(()=>KW.wm.list().some(w=>w.appId==="wayland"&&w.meta.id==="firefox"&&/YouTube/.test(w.title)),null,{timeout:420000})
   console.log("Installed Firefox and loaded YouTube in Debian")
   const id=await p.evaluate(()=>{
    const app=KW.wm.list().find(w=>w.appId==="wayland"&&w.meta.id==="firefox")
    KW.wm.minimize(app.id)
    KW.wm.focus("app-web")
    return app.id
   })
   await web.getByLabel("Watch inside Dusk").fill("linux desktop")
   await web.getByRole("button",{name:"Search YouTube"}).click()
   await p.waitForFunction(id=>KW.wm.focused()===id,id)
   await p.waitForFunction(id=>/linux desktop/i.test(KW.wm.get(id)?.title||""),id,{timeout:180000})
   assert.deepEqual(await p.evaluate(()=>KW.windows.list().map(w=>w.name)),["console","firefox"])
   console.log("YouTube search opened in the existing Firefox window")
  }else{
   await p.locator('[data-shortcut="packages"]').click()
   await p.locator('[data-entry="galculator"]').getByRole("button",{name:"Install & run"}).click()
   await p.waitForFunction(()=>KW.wm.list().some(w=>w.appId==="wayland"&&w.meta.id==="galculator"),null,{timeout:180000})
  }
  await p.evaluate(name=>{
    KW.wm.snap(KW.wm.list().find(w=>w.appId==="wayland"&&w.meta.id===name).id,"right")
    KW.wm.focus("app-access")
  },program)
  await p.waitForFunction(name=>JSON.parse(localStorage.getItem("dusk.workspace.1.debian")||"null")?.windows.some(w=>w.data.program===name&&w.frame.snap==="right"),program)
  await p.getByRole("button",{name:"Sync now"}).click()
  await p.locator(".dusk-sync-note[data-phase=saved]").waitFor()
 }
 if(process.env.SCREENSHOT)await p.screenshot({path:process.env.SCREENSHOT})
 const one=p
 p=await device("dusk-two")
 await connect(p,true)
 await p.getByRole('button',{name:"Open tailnet desktop"}).click()
 await p.getByRole('button',{name:"Save disk and reload"}).click()
 await p.waitForEvent("framenavigated",{timeout:3000}).catch(()=>{})
 await p.waitForFunction(()=>window.KW?.ui?.state()==="running")
 await p.locator('#win-app-files [aria-label="hello.sh"]').waitFor({state:"attached"})
 assert.equal(await p.getByLabel('Document text').inputValue(),"hello other device")
 console.log("Restored open folder and unsaved draft from second profile")
 if(graphical){
  await p.locator("#win-reopen-"+program).getByRole("button",{name:/^Reopen /}).waitFor({state:"attached"})
  assert.equal(await p.evaluate(name=>KW.wm.get("reopen-"+name).snap,program),"right")
  assert.deepEqual(await p.evaluate(()=>KW.windows.list().map(w=>w.name)),["console"])
  assert.notEqual((await p.evaluate(name=>KW.vm.exec("sh",["-c",'command -v "$1"',"test",name]),program==="firefox"?"firefox-esr":program)).exitCode,0)
  console.log("A graphical app followed the session without installing or starting software on device two")
 }
 await p.evaluate(()=>KW.wm.minimize("app-files"))
 await p.waitForFunction(()=>document.querySelector(".dusk-sync-note[data-phase=saved]"))
 await p.waitForTimeout(1500)
 await one.evaluate(()=>KW.wm.minimize("app-editor"))
 await one.getByRole('button',{name:'Sync now'}).click()
 await one.locator(".dusk-sync-note[data-phase=conflict]").waitFor()
 console.log("Stale write prompted for review")
 f.stdin.end("\n");await once(f,"exit");f=undefined
 let bypass=0
 p.on("request",r=>{if(/mirrors\.sdu|tux\.si|npmjs/.test(r.url()))bypass++})
 const refused=await p.evaluate(async()=>{const r=await KW.vm.exec("wget",["-T","4","-qO-","http://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/APKINDEX.tar.gz"]);return r.exitCode!==0})
 assert.ok(refused&&!bypass)
 console.log("No direct fallback when the companion is offline")
 await p.evaluate(()=>KW.wm.focus("app-editor"))
 await p.getByLabel("Document text").fill("kept while offline")
 await p.waitForTimeout(300)
 await p.reload()
 await p.waitForFunction(()=>window.KW?.ui?.state()==="running")
 await p.getByLabel("Document text").waitFor()
 assert.equal(await p.getByLabel("Document text").inputValue(),"kept while offline")
 console.log("Recovered the second device’s changed draft while the companion was offline")
}catch(e){
 console.log("Failure",e.stack.split("\n").slice(0,9).join("\n").replace(/(tskey-|hskey-)\S+/g,"<redacted>").slice(0,500))
 if(p){console.log("info",await p.locator(".access-app").innerText({timeout:700}).then(s=>s.slice(0,650)).catch(()=>"none"));if(process.env.SCREENSHOT)await p.screenshot({path:process.env.SCREENSHOT}).catch(()=>{})}
 process.exitCode=1
}finally{f?.stdin.end("\n");await b?.close();await t?.stop();await hs.stop();await rm(scratch,{recursive:true,force:true})}
