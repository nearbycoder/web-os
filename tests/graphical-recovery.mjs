// A real GTK app installed and started in the Debian guest. Needs public package mirrors.
import {chromium,firefox,webkit} from "playwright"
import {strict as assert} from "node:assert"
import {once} from "node:events"
import {staticServer} from "../tools/serve.mjs"

const engine=process.env.FF?firefox:process.env.WK?webkit:chromium
const browser=await engine.launch(process.env.WK_PATH?{executablePath:process.env.WK_PATH}:{})
const server=process.env.BASE?null:await staticServer()
if(server){server.listen(0,"127.0.0.1");await once(server,"listening")}
const base=process.env.BASE||"http://127.0.0.1:"+server.address().port+"/"
const p=await browser.newPage({viewport:{width:1440,height:900}})
p.setDefaultTimeout(14000)
p.on("dialog",d=>d.accept())
const errors=[]
p.on("pageerror",e=>{console.error(e.message);errors.push(e.message)})
const ready=()=>p.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:60000})
const first=()=>p.evaluate(()=>KW.wm.list().find(w=>w.appId==="wayland"&&w.meta.id==="galculator")?.id)
const mapped=()=>p.waitForFunction(()=>KW.wm.list().some(w=>w.appId==="wayland"&&w.meta.id==="galculator"),null,{timeout:180000})
const prompt=p.getByRole("button",{name:"Reopen Galculator",exact:true})
const shot=async n=>{if(process.env.SHOT)await p.screenshot({path:process.env.SHOT+"-"+n+".png",animations:"disabled"})}
try{
  await p.goto(base+"?distro=debian")
  await ready()
  await p.locator('[data-shortcut="packages"]').click()
  await p.locator('[data-entry="galculator"]').getByRole("button",{name:"Install & run"}).click()
  await mapped()
  console.log("Galculator is running")
  const app=await first()
  await p.evaluate(async app=>{
    KW.wm.snap(app,"right")
    await KW.sync()
  },app)
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem("dusk.workspace.1.debian")||"null")?.windows.some(w=>w.data.program==="galculator"&&w.frame.snap==="right"))
  await p.reload()
  await ready()
  await prompt.waitFor()
  await shot("offer")
  assert.equal(await first(),undefined)
  assert.deepEqual(await p.evaluate(()=>KW.windows.list().map(w=>w.name)),["console"])
  assert.equal(await p.evaluate(()=>KW.wm.get("reopen-galculator")?.snap),"right")
  await p.reload()
  await ready()
  await prompt.click()
  await mapped()
  await p.locator("#win-reopen-galculator").waitFor({state:"detached"})
  await p.waitForFunction(id=>KW.wm.get(id)?.snap==="right",await first())
  await shot("back")
  assert.deepEqual(await p.evaluate(()=>KW.windows.list().map(w=>w.name)),["console","galculator"])
  await p.reload()
  await ready()
  await p.locator("#win-reopen-galculator").getByText("Dismiss").click()
  await p.reload()
  await ready()
  await p.locator("#win-app-packages").waitFor({state:"attached"})
  assert.equal(await prompt.count(),0)
  assert.equal(await first(),undefined)
  assert.deepEqual(errors,[])
  console.log("Linux app waited for approval, recovered its position, and stayed closed after dismissal")
}catch(e){
  await shot("failure")
  console.log(await p.evaluate(()=>window.KW?.wm?.list().map(w=>[w.id,w.appId,w.meta.id,w.snap,w.title])))
  console.log((await p.locator("body").innerText()).slice(-380))
  throw e
}finally{await browser.close();server?.close()}
