import {strict as assert} from "node:assert"
import {chromium,firefox,webkit} from "playwright"
import {once} from "node:events"
import {staticServer} from "../tools/serve.mjs"

const engine=process.env.FF?firefox:process.env.WK?webkit:chromium
const browser=await engine.launch(process.env.WK_PATH?{executablePath:process.env.WK_PATH}:{})
const server=process.env.BASE?null:await staticServer()
if(server){server.listen(0,"127.0.0.1");await once(server,"listening")}
const base=process.env.BASE||"http://127.0.0.1:"+server.address().port+"/"
try{
 for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},hasTouch:mobile,isMobile:mobile&&engine!==firefox})
  const docs=[]
  page.on("request",r=>{if(r.resourceType()==="document"&&new URL(r.url()).hostname.includes("youtube"))docs.push({url:r.url(),referrer:r.headers().referer})})
  if(!process.env.YT_LIVE)await page.route("https://www.youtube-nocookie.com/embed/**",r=>r.fulfill({status:200,contentType:"text/html",body:"Player"}))
  await page.context().route("https://www.youtube.com/results?**",r=>r.fulfill({status:200,contentType:"text/html",body:"Search results"}))
  await page.goto(base)
  await page.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:45000})
  await page.locator('[data-shortcut="web"]').click()
  const web=page.locator(".web-app")
  const bar=web.getByLabel("Address or search")
  await bar.waitFor()
  if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-start-"+mobile+".png",animations:"disabled"})
  await web.getByRole("button",{name:"YouTube",exact:true}).click()
  await web.getByRole("heading",{name:"YouTube"}).waitFor()
  await web.getByRole("button",{name:"Back",exact:true}).click()
  await bar.fill("youtube.com")
  await bar.press("Enter")
  await web.getByRole("heading",{name:"YouTube"}).waitFor()
  assert.equal(await web.locator("iframe").count(),0)
  assert.equal(await web.getByRole("link",{name:"Open YouTube"}).getAttribute("href"),"https://youtube.com/")
  assert.equal(docs.length,0)
  if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-home-"+mobile+".png"})
  const canEmbed=await page.evaluate(()=>"credentialless" in HTMLIFrameElement.prototype)
  const input=web.getByLabel(canEmbed?"Watch inside Dusk":"Find a video")
  await input.fill("linux desktop & files")
  if(mobile){
   await page.setViewportSize({width:320,height:568})
   await page.waitForFunction(()=>{const box=document.querySelector(".web-youtube");return box?.clientWidth<=320&&box.clientHeight>0&&box.scrollHeight<=box.clientHeight+1})
   assert.ok(await web.locator(".web-youtube").evaluate(box=>box.scrollWidth<=box.clientWidth+1))
   if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-small.png",animations:"disabled"})
   await page.setViewportSize({width:390,height:844})
  }
  const opened=page.context().waitForEvent("page",{timeout:7500})
  await web.getByRole("button",{name:"Search YouTube"}).click()
  const results=await opened
  await results.waitForURL("https://www.youtube.com/results?search_query=linux+desktop+%26+files",{timeout:7500})
  assert.equal(await results.evaluate(()=>!!window.opener),false)
  await results.close()
  await page.bringToFront()
  console.log("YouTube tile and search in a device tab passed")
  if(canEmbed){
   const field=web.getByLabel("Watch inside Dusk")
   await field.fill("https://example.org/watch?v=jNQXAC9IVRw")
   await field.press("Enter")
   await web.getByRole("alert").waitFor()
   await field.fill("https://youtu.be/jNQXAC9IVRw?t=2s")
   await web.getByRole("button",{name:"Load player"}).click()
   const frame=web.locator('iframe[title="YouTube video player"]')
   await frame.waitFor()
   await page.waitForFunction(()=>document.querySelector(".web-video")?.src?.includes("/embed/"))
   assert.ok(await frame.evaluate(f=>f.credentialless&&f.allowFullscreen&&f.clientWidth>=200&&f.clientHeight>=200))
   await page.waitForFunction(()=>performance.getEntriesByType("resource").some(e=>e.name.startsWith("https://www.youtube-nocookie.com/embed/"))||document.querySelector(".web-video")?.contentWindow!=null)
   if(process.env.YT_LIVE){
    await page.frameLocator(".web-video").locator("body").getByText(/Me at the zoo/i).first().waitFor({state:"attached",timeout:20000})
    await page.waitForTimeout(1300)
    if(process.env.YT_PLAY){
     const player=page.frames().find(f=>f.url().startsWith("https://www.youtube-nocookie.com/embed/"))
     const buttons=await player.getByRole("button").evaluateAll(els=>els.map(b=>b.getAttribute("aria-label")).filter(Boolean))
     console.log("Player controls",buttons.slice(0,8))
     await player.getByRole("button",{name:/^play\b/i}).first().click({timeout:5500})
     try{
       await player.waitForFunction(()=>[...document.querySelectorAll('video')].some(v=>!v.paused&&v.readyState>=2&&v.currentTime>3),null,{timeout:14000})
       console.log("Video playback confirmed")
       if(!mobile){
         const box=await frame.boundingBox()
         await page.mouse.move(box.x+box.width*.7,box.y+box.height*.6)
         await page.waitForTimeout(250)
         console.log("Playback controls",await player.getByRole("button").evaluateAll(els=>els.map(b=>b.getAttribute("aria-label")).filter(Boolean).slice(0,20)))
         await player.getByRole("button",{name:/full\s*screen/i}).first().click({timeout:5500})
         await page.waitForFunction(()=>document.fullscreenElement===document.querySelector(".web-video"),null,{timeout:5500})
         await page.evaluate(()=>document.exitFullscreen())
         console.log("Player entered and exited full screen")
       }
     }catch(e){console.log("Playback status",(await player.locator("body").innerText()).slice(0,340));throw e}
    }
   }else await page.frameLocator(".web-video").getByText("Player").waitFor()
   const video=new URL(docs[0].url)
   assert.equal(video.pathname,"/embed/jNQXAC9IVRw")
   assert.equal(video.searchParams.get("start"),"2")
   assert.equal(video.searchParams.get("origin"),new URL(base).origin)
   assert.equal(docs[0].referrer,new URL(base).origin+"/")
   if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-player-"+mobile+".png"})
   await page.reload()
   await page.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:60000})
   await frame.waitFor()
   assert.equal(await bar.inputValue(),"https://youtu.be/jNQXAC9IVRw?t=2s")
   await web.getByRole("button",{name:"Back",exact:true}).click()
   await web.getByRole("heading",{name:"YouTube"}).waitFor()
  }else{
   await bar.fill("https://youtu.be/jNQXAC9IVRw")
   await bar.press("Enter")
   await web.getByText(/can’t run the embedded player/).waitFor()
   assert.equal(await web.locator("iframe").count(),0)
   assert.equal(await web.getByRole("link",{name:"Open YouTube"}).getAttribute("href"),"https://youtu.be/jNQXAC9IVRw")
  }
  console.log(mobile?"Phone":"Desktop",canEmbed?"YouTube player and back navigation passed":"YouTube full-browser handoff passed")
  await page.close()
 }
}finally{await browser.close();server?.close()}
