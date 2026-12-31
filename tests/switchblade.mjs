import {strict as assert} from "node:assert"
import {chromium,firefox,webkit} from "playwright"
import {once} from "node:events"
import {staticServer} from "../tools/serve.mjs"
import {readFile} from "node:fs/promises"
const engine=process.env.FF?firefox:process.env.WK?webkit:chromium
const browser=await engine.launch(process.env.WK_PATH?{executablePath:process.env.WK_PATH}:{})
const server=process.env.BASE?null:await staticServer()
if(server){server.listen(0,"127.0.0.1");await once(server,"listening")}
const base=process.env.BASE||"http://127.0.0.1:"+server.address().port+"/"
const distro=process.argv[2]||"debian"
const mobile=!!process.env.MOBILE
const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},hasTouch:mobile,isMobile:mobile&&engine!==firefox})
const errors=[]
page.setDefaultTimeout(12000)
page.on("pageerror",e=>{console.log("page error",e.message);errors.push(e.message)})
page.on("dialog",d=>d.accept())
const shot=async n=>{if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-"+n+".png"})}
const sb=page.locator(".sb")
const btn=(n)=>sb.getByRole("button",{name:n,exact:true})
const item=(id)=>sb.locator('[data-item="'+id+'"]')
const input=sb.getByLabel("Search Switchblade")
async function shell(cmd){
 const r=await page.evaluate(async cmd=>(await KW.ready()).exec("/bin/sh",["-c",cmd]),cmd)
 assert.equal(r.exitCode,0,r.stderr)
 return r.stdout
}
async function ready(){
 await page.waitForFunction(()=>window.KW?.ui?.state()==="running",null,{timeout:40000})
 assert.match(await shell("switchblade --version"),/Switchblade 0.1.29/)
}
async function find(q,id){
 await input.fill(q)
 await item(id).waitFor()
 await page.waitForFunction(id=>document.getElementById("sb-hit-0")?.dataset.item===id,id)
}
try{
 await page.goto(base+"?distro="+distro)
 await ready()
 if(!mobile)await page.keyboard.press("Alt+Space")
 else await page.locator('[data-shortcut="switchblade"]').tap()
 await input.waitFor()
 await item("coin-flip/flip").waitFor()
 await shot("palette")
 assert.match(await shell('switchblade --version; switchblade calc "sqrt(49)"; switchblade ext list'),/Switchblade 0.1.29[^\n]*\n7\ncoin-flip\ton\tflip/)
 // Populating the read-only bundle on the overlay is independent of boot.
 await page.waitForFunction(async()=>(await (await KW.ready()).exec("sh",["-c","test -s ~/.local/share/switchblade/dusk/*/runtime.wasm"])).exitCode===0,null,{polling:180})
 await find("4 * 12","calculator")
 assert.ok((await item("calculator").innerText()).includes("48"))
 await find("fiels","files")
 await find("hello.sh","/home/user/Projects/hello.sh")
 await find("Flip a Coin","coin-flip/flip")
 await item("coin-flip/flip").click()
 assert.match(await sb.locator(".sb-copy pre").innerText(),/^(Heads|Tails)$/)
 await shot("flip")
 await btn("Done").click()
 await find("Generate UUIDs","uuid/generate")
 await item("uuid/generate").click()
 const row=sb.locator("#sb-live-active")
 await row.waitFor()
 const uuid=await row.locator("strong").innerText()
 await btn("Copy UUID").click()
 assert.equal(await sb.locator(".sb-copy pre").innerText(),uuid)
 await shot("uuid")
 await btn("Done").click()
 console.log("Terminal, calculator, typo matching, guest files, Coin Flip and UUID commands passed")
 await btn("Plugins").click()
 await btn("Add plugin").click()
 await shot("add")
 const source=sb.getByLabel("Plugin manifest")
 const template=await source.inputValue()
 await source.fill('schema = 1\nslug = "bad"\n')
 await btn("Review plugin").click()
 await sb.getByRole("alert").waitFor()
 const draft=template+"\n# Save this draft on the device.\n"
 await source.fill(draft)
 await page.waitForTimeout(230)
 await page.reload()
 await ready()
 await source.waitFor()
 assert.equal(await source.inputValue(),draft)
 assert.doesNotMatch(await shell("switchblade ext list"),/my-tools/)
 console.log("Restored the uninstalled manifest without running it")
 await btn("Review plugin").click()
 await btn("Install & enable").click()
 const expand=sb.getByRole("button",{name:/My tools/})
 await expand.click()
 await sb.getByLabel("Icon menu for Show Linux version").selectOption("files")
 await shot("plugins")
 await btn("Back to search").click()
 await find("Look up on Wikipedia","my-tools/wiki")
 await item("my-tools/wiki").click()
 await sb.locator("#sb-arg").fill("Linux & apps")
 await btn("Continue").click()
 assert.equal(await sb.getByRole("link",{name:/Open link/}).getAttribute("href"),"https://en.wikipedia.org/wiki/Special:Search?search=Linux%20%26%20apps")
 await btn("Back").click()
 await page.waitForTimeout(600)
 await page.reload()
 await ready()
 await input.waitFor()
 assert.equal(await input.inputValue(),"Look up on Wikipedia")
 await find("Show Linux version","my-tools/kernel")
 await input.press("Escape")
 if(mobile&&await page.locator("#dusk-home").isVisible())await page.locator("#dusk-home").click()
 await page.locator('[data-shortcut="files"]').click({button:"right"})
 await page.locator("#dusk-shortcut-menu").getByRole("menuitem",{name:"Show Linux version",exact:true}).click()
 await btn("Run in Linux").waitFor()
 assert.equal(await page.evaluate(()=>KW.windows.list().some(w=>w.name==="Switchblade")),false)
 await btn("Run in Linux").click()
 await page.waitForFunction(()=>KW.windows.list().some(w=>w.name==="Switchblade"&&KW.windows.text(w.n).includes("aarch64")))
 console.log("Custom links, plugin approval, reload, custom icon menu and Linux program launch passed")
 assert.match(await shell("switchblade ext list"),/my-tools\ton\tkernel, wiki/)
 await shell("switchblade ext")
 await btn("Add plugin").click()
 const file="public/assets/switchblade/0.1.29-1/plugins/coin-flip/"
 const toml=(await readFile(file+"switchblade.toml","utf8")).replace('slug = "coin-flip"','slug = "custom-coin"').replace("Coin Flip","Coin example").replace("Flip a Coin","Custom flip")
 await sb.getByLabel("Choose plugin files").setInputFiles([
  {name:"switchblade.toml",mimeType:"text/plain",buffer:Buffer.from(toml)},
  {name:"plugin.wasm",mimeType:"application/wasm",buffer:await readFile(file+"plugin.wasm")},
 ])
 await sb.getByText(/plugin.wasm ·/).waitFor()
 await page.waitForTimeout(260)
 await page.reload()
 await ready()
 await source.waitFor()
 assert.equal(await source.inputValue(),toml)
 assert.match(await sb.getByRole("alert").innerText(),/choose the .wasm file again/i)
 await sb.getByLabel("Choose plugin files").setInputFiles([
  {name:"plugin.wasm",mimeType:"application/wasm",buffer:await readFile(file+"plugin.wasm")},
 ])
 await sb.getByText(/plugin.wasm ·/).waitFor()
 await btn("Review plugin").click()
 await btn("Install & enable").click()
 await sb.getByRole("button",{name:/Coin example/}).click()
 await btn("Custom flip").click()
 assert.match(await sb.locator(".sb-copy pre").innerText(),/^(Heads|Tails)$/)
 await btn("Done").click()
 await btn("Plugins").click()
 await sb.getByRole("button",{name:/Coin example/}).click()
 await btn("Remove").click()
 await page.locator("dialog[open]").getByRole("button",{name:"Remove",exact:true}).click()
 await sb.getByRole("button",{name:/Coin example/}).waitFor({state:"detached"})
 assert.doesNotMatch(await shell("switchblade ext list"),/custom-coin/)
 console.log("Imported, ran and removed a custom WebAssembly plugin")
 assert.deepEqual(errors,[])
}catch(e){
 console.error(String(e).slice(0,700))
 console.error((await sb.innerText({timeout:700}).catch(()=>"No Switchblade window")).slice(0,590))
 await shot("fail")
 process.exitCode=1
}finally{
 await browser.close()
 server?.close()
}
