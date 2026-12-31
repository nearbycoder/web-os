import {chromium,firefox,webkit} from "playwright"
import {strict as assert} from "node:assert"
export async function checks(p,distro,base,activate){
 p.setDefaultTimeout(14000)
 const say=(...args)=>console.log(distro,Math.round(performance.now()/1000),...args)
 const bypass=[],connected=[]
 p.on("pageerror",e=>say("error",e.message.slice(0,150)))
 p.on("console",m=>{if(m.type()==="error")say("console",m.text().slice(0,210))})
 p.on("request",r=>{if(!r.url().startsWith(base)&&/mirrors\.sdu|tux\.si|npmjs|nodejs\.org|deb\.debian|alpinelinux\.org/.test(r.url()))bypass.push(new URL(r.url()).hostname)})
 p.on('websocket',ws=>{if(ws.url().startsWith("ws://127.0.0.1:43127"))connected.push(new URL(ws.url()).searchParams.get("host"))})
 const run=async c=>{
  say("starting",c.slice(0,86))
  const v=await p.evaluate(async c=>(await KW.ready()).exec('/bin/sh',['-c',c],{signal:AbortSignal.timeout(150000)}),c)
  say("result",v.exitCode,v.stdout.slice(-205),v.stderr.slice(-245))
  assert.equal(v.exitCode,0)
 }
 if(activate)await activate()
 else {
  if(!process.env.UI)await p.addInitScript(()=>localStorage.setItem("kw.internet",JSON.stringify({mode:"local"})))
  await p.goto(base+"?distro="+distro)
  await p.waitForFunction(()=>window.KW?.ui?.state()==="running")
  if(process.env.UI){
   await p.locator("#tb-tailnet").click()
   await p.locator("#dusk-connect-local").click()
   await p.locator('#dusk-connect-status[data-mode="local"]').waitFor()
   await p.waitForTimeout(500)
  }
 }
 try{
  await run("wget -T 15 -qO- https://example.com/ | grep -o 'Example Domain' | grep -q 'Example Domain'")
  await run("wget -T 15 -O /tmp/test-web https://registry.npmjs.org/is-number/latest && wc -c /tmp/test-web")
  await run(distro==="debian"?"sudo apt-get -qy --no-install-recommends install jq && jq --version":"sudo apk add jq && jq --version")
  await run("npm ping --fetch-retries=0 && cd ~/Projects && npm --fetch-retries=0 install is-number@7.0.0 && node -e 'console.log(require(\"is-number\")(123))'")
  assert.deepEqual(bypass,[])
  say("verified no mirrors")
 }finally{say("browser downloads",bypass.length,"through local helper",connected.length, [...new Set(connected)].slice(0,9))}
}
if(import.meta.main){
const engine=process.env.FF?firefox:process.env.WK?webkit:chromium
const b=await engine.launch(process.env.WK?{executablePath:process.env.WK_PATH}:{})
const p=await b.newPage({viewport:{width:1440,height:900}})
try{
 if(process.env.LOCAL_ACCESS==="1")await p.context().grantPermissions(["local-network-access"],{origin:new URL(process.env.BASE||"http://127.0.0.1:42971").origin})
 await checks(p,process.argv[2]||"debian",process.env.BASE||"http://127.0.0.1:42971/")}finally{await b.close()}
}
