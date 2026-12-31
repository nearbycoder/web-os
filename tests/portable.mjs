// Run after npm run build. This intentionally simulates a basic static host
// that ignores all byte ranges and cannot set isolation headers.
import {chromium,firefox} from "playwright"
import {createServer} from "node:http"
import {createReadStream} from "node:fs"
import {readFile,stat} from "node:fs/promises"
import {extname,resolve,sep} from "node:path"
import assert from "node:assert/strict"

const types={".mjs":"text/javascript",".js":"text/javascript",".html":"text/html",".json":"application/json",".css":"text/css",".wasm":"application/wasm",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2"}
const dir=resolve("dist")
let broken=false
let versionChanged=false
const diskDownloads=[]
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost")
    const path=resolve(dir,"."+(url.pathname==="/"?"/index.html":url.pathname))
    if(!path.startsWith(dir+sep))throw Error()
    if(broken&&url.searchParams.has("dusk-download")&&url.pathname.startsWith("/assets/"))return res.writeHead(200).end("corrupt file")
    if(url.searchParams.has("dusk-download")&&url.pathname.startsWith("/os/"))diskDownloads.push(url.pathname)
    if(versionChanged&&url.pathname==="/boot-files.json"){
      const manifest=JSON.parse(await readFile(path,"utf8"))
      manifest.version="f".repeat(64)
      return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(manifest))
    }
    const info=await stat(path)
    if(!info.isFile())throw Error()
    res.writeHead(200,{"Content-Type":types[extname(path)]||"application/octet-stream","Content-Length":info.size})
    createReadStream(path).pipe(res)
  }catch{res.writeHead(404).end()}
})
await new Promise(ok=>server.listen(0,"127.0.0.1",ok))
const base="http://127.0.0.1:"+server.address().port+"/"
const b=await (process.env.FF?firefox:chromium).launch({args:process.env.FF?[]:["--disable-dev-shm-usage"]})
const c=await b.newContext({viewport:{width:1366,height:845}})
const p=await c.newPage()
p.setDefaultTimeout(18000)
p.on("pageerror",e=>console.error(e.message.slice(-160)))
p.on("dialog",d=>d.accept())
const running=async()=>{
 await p.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:35000})
 const machine=await p.evaluate(()=>({isolated:crossOriginIsolated,name:KW.config.guest,ram:KW.memActualMiB,cpus:KW.config.cpus}))
 console.log(machine)
 assert.equal(machine.isolated,true)
}
const shell=cmd=>p.evaluate(async cmd=>(await KW.ready()).exec("sh",["-c",cmd]),cmd)
const settings=async()=>{
 await p.locator('#dock [data-label="Settings"]').click()
 await p.locator("#tab-storage").click()
}
try{
 await p.goto(base)
 await running()
 assert.equal((await shell("echo 271828 > ~/saved; sync")).exitCode,0)
 await settings()
 await p.locator("#save-offline").click()
 await p.locator("#remove-offline,#dusk-offline [role=alert]").first().waitFor({timeout:70000})
 console.log(await p.locator("#dusk-offline").innerText())
 await p.locator("#remove-offline").waitFor()
 broken=true
 await p.locator("#save-offline").click()
 await p.locator("#dusk-offline [role=alert]").waitFor()
 assert.match(await p.locator("#dusk-offline").innerText(),/Verification failed/)
 broken=false
 console.log("Corrupt update rejected")
 // Simulate a damaged device cache and a new release. Reuse verified
 // disk images while fetching a clean replacement for the damaged one.
 const damaged="/os/linux/alpine.erofs"
 assert.ok(diskDownloads.includes(damaged))
 diskDownloads.length=0
 await p.evaluate(async(url)=>{
   const {name}=await (await caches.match("/boot-files.json",{cacheName:"dusk-boot-state-v1"})).json()
   await (await caches.open(name)).put(url,new Response("truncated"))
 },damaged)
 versionChanged=true
 await p.evaluate(()=>window.dispatchEvent(new Event("focus")))
 await p.getByText(/A newer desktop is available/).waitFor()
 await p.locator("#save-offline").click()
 await p.locator("#dusk-offline progress").waitFor()
 await p.locator("#dusk-offline progress").waitFor({state:"detached",timeout:70000})
 assert.equal(await p.locator("#dusk-offline [role=alert]").count(),0)
 assert.deepEqual(diskDownloads,[damaged])
 console.log("New release reused verified images and repaired a damaged one")
 await p.evaluate(()=>KW.sync?.())
 await p.goto("about:blank")
 await c.setOffline(true)
 await p.goto(base)
 await running()
 assert.equal((await shell("cat ~/saved")).stdout.trim(),"271828")
 await p.locator("#dusk-offline").waitFor()
 assert.equal((await shell('switchblade calc "6 * 7"')).stdout.trim(),"42")
 await p.locator('[data-shortcut="switchblade"]').click()
 await p.locator('[data-item="coin-flip/flip"]').click()
 assert.match(await p.locator(".sb-copy pre").innerText(),/^(Heads|Tails)$/)
 console.log("Reopened Storage and ran Switchblade with a bundled plugin offline")
 await p.locator('[data-shortcut="blood"]').click()
 await p.locator(".blood").getByText("Running",{exact:true}).waitFor({timeout:45000})
 await p.waitForTimeout(900)
 await p.keyboard.type("uname -m")
 await p.keyboard.press("Enter")
 await p.locator(".blood-term .xterm-rows").getByText("x86_64",{exact:true}).first().waitFor()
 await p.keyboard.type("exit")
 await p.keyboard.press("Enter")
 await p.locator(".blood").getByText("Back up",{exact:true}).waitFor()
 console.log("Offline Debian retained the test file and x86 booted")
 await p.goto("about:blank")
 await p.goto(base+"?distro=alpine")
 await running()
 assert.match((await shell("cat /etc/alpine-release")).stdout,/^3\.24/)
 versionChanged=false
 await c.setOffline(false)
 await p.getByRole("button",{name:"Review update",exact:true}).click()
 await p.locator("#dusk-offline").waitFor()
 console.log("The saved desktop offered an update when it reconnected")
 await p.locator("#remove-offline").click()
 await p.getByRole("button",{name:"Save for offline use"}).waitFor()
 console.log("Offline Alpine boot and removal passed")
} catch(e) {
 console.log((await p.locator("body").innerText()).slice(-620))
 console.log(await p.evaluate(()=>[location.href,crossOriginIsolated,window.KW?.ui?.state(),window.KW?.errors?.slice(-1).map(e=>String(e.message).slice(-130))]))
 await p.screenshot({path:"test-results/portable-"+(process.env.FF?"firefox":"chromium")+".png"})
 throw e
} finally{
 await b.close()
 server.closeAllConnections()
 server.close()
}
