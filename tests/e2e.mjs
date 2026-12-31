// Real guest boots, using an empty profile. Run npm run build first.
import { chromium, firefox, webkit } from "playwright"
import { strict as assert } from "node:assert"
import { once } from "node:events"
import { staticServer } from "../tools/serve.mjs"

const engine=process.env.FF?firefox:process.env.WK?webkit:chromium
const browser=await engine.launch(process.env.WK_PATH?{executablePath:process.env.WK_PATH}:{})
const server=process.env.BASE?null:await staticServer()
if(server){server.listen(0,"127.0.0.1");await once(server,"listening")}
const base=process.env.BASE||"http://127.0.0.1:"+server.address().port+"/"
const errors=[]
async function desktop(mobile=false){
  const p=await browser.newPage({
    viewport:mobile?{width:390,height:844}:{width:1440,height:900},
    hasTouch:mobile,isMobile:mobile&&engine!==firefox,
  })
  p.setDefaultTimeout(10000)
  p.on("dialog",d=>d.accept())
  p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)})
  await p.goto(base)
  await ready(p)
  return p
}
async function ready(p){
  await p.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:55000})
  await p.waitForFunction(()=>!!window.KW.wm.get("terminal-1"))
  assert.equal(await p.evaluate(()=>crossOriginIsolated),true)
}
const icon=(p,id)=>p.locator('[data-shortcut="'+id+'"]')
const menu=p=>p.locator("#dusk-shortcut-menu")
const choose=(p,label)=>menu(p).getByRole("menuitem",{name:label,exact:true}).click()
async function icons(p){
  await p.locator("#dusk-install").waitFor()
  const home=icon(p,"files")
  await home.click({button:"right"})
  await menu(p).waitFor()
  assert.equal(await p.locator("#desktop-menu").count(),0)
  assert.equal(await p.locator("#win-app-files").count(),0)
  await choose(p,"Remove from Dock")
  await p.locator('#dock [data-label="Files"]').waitFor({state:"detached"})
  await home.focus()
  await p.keyboard.press("Shift+F10")
  await choose(p,"Keep in Dock")
  await p.locator('#dock [data-label="Files"]').waitFor()
  await home.press("Shift+F10")
  await p.keyboard.press("Escape")
  await menu(p).waitFor({state:"detached"})
  assert.equal(await home.evaluate(el=>el===document.activeElement),true)
  await home.press("F2")
  const name=p.getByLabel("Shortcut name")
  await name.fill("My workspace")
  await name.press("Enter")
  assert.equal(await home.textContent(),"My workspace")
  await home.click({button:"right"})
  await choose(p,"Reset name")
  assert.equal(await home.textContent(),"Home")
  await icon(p,"packages").click({button:"right"})
  await choose(p,"Manage packages")
  await p.locator("#win-app-packages").waitFor()
  console.log("Icon menus, pinning, renaming and keyboard controls work")
}
async function recovery(p){
  await icon(p,"files").click({button:"right"})
  await choose(p,"Projects")
  await p.locator('#win-app-files [aria-label="hello.sh"]').waitFor()
  await p.locator('#win-app-files [aria-label="List view"]').click()
  await p.evaluate(async()=>{
    await KW.windows.open({window:"terminal-1",select:false})
    await KW.windows.open({window:"new",select:false})
    KW.wm.snap("app-files","right")
    KW.wm.minimize("terminal-1")
    KW.wm.minimize("app-packages")
  })
  await icon(p,"welcome").click()
  const editor=p.locator('#win-app-editor [aria-label="Document text"]')
  await editor.fill("Saved before refresh ☀")
  await p.locator('#win-app-editor').getByRole("button",{name:"Save",exact:true}).click()
  await p.waitForFunction(()=>!KW.wm.get("app-editor")?.title.includes("•"))
  await p.locator('#win-app-editor [aria-label="New document"]').click()
  const draft=p.locator('#win-editor-1 [aria-label="Document text"]')
  await draft.fill("A draft that I have not saved yet 🐈")
  await p.evaluate(()=>{
    KW.wm.resize("editor-1",{x:90,y:104,w:580,h:390})
    KW.wm.maximize("app-editor",true)
    KW.wm.focus("editor-1")
  })
  await p.reload()
  await ready(p)
  await p.waitForFunction(()=>!!KW.wm.get("editor-1"))
  await p.waitForFunction(()=>document.querySelectorAll(".editor-app textarea").length===2)
  const contents=await p.locator(".editor-app textarea").evaluateAll(els=>els.map(el=>el.value))
  assert.deepEqual(contents.sort(),["A draft that I have not saved yet 🐈","Saved before refresh ☀"])
  const read=()=>p.evaluate(()=>{
    const wm=KW.wm,e=wm.get("editor-1")
    return {
      editor:e&&[e.x,e.y,e.w,e.h],max:wm.get("app-editor")?.maximized,focused:wm.focused(),
      terminal:wm.get("terminal-1")?.minimized,tabs:KW.windows.list().length,
      packages:wm.get("app-packages")?.minimized,files:wm.get("app-files")?.snap,
    }
  })
  assert.deepEqual(await read(),{editor:[90,104,580,390],max:true,focused:"editor-1",terminal:true,tabs:3,packages:true,files:"right"})
  await p.locator('#win-app-files [aria-label="hello.sh"]').waitFor({state:"attached"})
  await p.locator('#win-app-files [aria-label="Grid view"]').waitFor({state:"attached"})
  await p.evaluate(()=>KW.wm.close("app-packages"))
  await p.reload()
  await ready(p)
  await draft.waitFor()
  assert.equal((await read()).packages,undefined)
  assert.equal(await draft.inputValue(),"A draft that I have not saved yet 🐈")
  console.log("Recovery preserves files, unsaved drafts, shells, folders, layout and closed windows")
}

async function touch(){
  const p=await desktop(true)
  const files=icon(p,"files")
  await files.waitFor()
  if(engine===chromium){
    const cdp=await p.context().newCDPSession(p)
    const box=await files.boundingBox()
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]})
    await menu(p).waitFor()
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]})
  }else{
    await files.dispatchEvent("pointerdown",{pointerType:"touch",isPrimary:true,button:0,clientX:100,clientY:200})
    await menu(p).waitFor()
    await files.dispatchEvent("pointerup",{pointerType:"touch",button:0})
    await files.dispatchEvent("click")
  }
  assert.equal(await p.locator("#win-app-files").count(),0)
  await choose(p,"Downloads")
  await p.locator("#win-app-files").waitFor()
  await p.locator("#dusk-home").tap()
  await icon(p,"install").waitFor()
  await p.close()
  console.log("Touch menu opens Downloads and returns to the home screen")
}

try{
  const p=await desktop()
  await icons(p)
  await recovery(p)
  await p.close()
  await touch()
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  if(server)server.close()
}
