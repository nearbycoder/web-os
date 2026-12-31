import test from "node:test"
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { rangeOf, staticServer } from "../tools/serve.mjs"

test("single HTTP byte ranges include the final byte and honor suffixes",()=>{
  assert.deepEqual(rangeOf("bytes=2-5",10),{start:2,end:5})
  assert.deepEqual(rangeOf("bytes=-3",10),{start:7,end:9})
  assert.deepEqual(rangeOf("bytes=7-",10),{start:7,end:9})
  assert.deepEqual(rangeOf("bytes=7-999",10),{start:7,end:9})
  for(const s of ["bytes=-","bytes=-0","bytes=10-","bytes=3-1","bytes=0-1,2-3"])assert.equal(rangeOf(s,10),null)
})

test("the static host isolates documents and confines reads to published files",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"dusk-host-test-"))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const site=join(dir,"site")
  await mkdir(site)
  await writeFile(join(dir,"outside"),"private")
  await writeFile(join(site,"index.html"),"desktop")
  await writeFile(join(site,".env"),"secret")
  await writeFile(join(site,"disk.erofs"),"0123456789")
  await symlink(join(dir,"outside"),join(site,"outside"))
  const server=await staticServer(site)
  await new Promise(ok=>server.listen(0,"127.0.0.1",ok))
  t.after(()=>new Promise(ok=>server.close(ok)))
  const get=(file,opts)=>fetch("http://127.0.0.1:"+server.address().port+"/"+file,opts)
  const home=await get("")
  assert.equal(await home.text(),"desktop")
  assert.equal(home.headers.get("cross-origin-opener-policy"),"same-origin")
  assert.equal(home.headers.get("cross-origin-embedder-policy"),"require-corp")
  const bytes=await get("disk.erofs",{headers:{range:"bytes=4-6"}})
  assert.equal(bytes.status,206)
  assert.equal(bytes.headers.get("content-range"),"bytes 4-6/10")
  assert.equal(await bytes.text(),"456")
  assert.equal((await get("disk.erofs",{headers:{range:"bytes=12-"}})).status,416)
  assert.equal((await get("disk.erofs",{headers:{"if-match":'"old"'}})).status,412)
  assert.equal((await get("disk.erofs",{headers:{"if-none-match":bytes.headers.get("etag")}})).status,304)
  assert.equal((await get("disk.erofs",{method:"POST"})).status,405)
  const same={headers:{range:"bytes=1-2","if-match":bytes.headers.get("etag")}}
  await rm(join(site,"disk.erofs"))
  await writeFile(join(site,"disk.erofs"),"0123456789")
  assert.equal((await get("disk.erofs",same)).status,206,"a new deployment of identical bytes must keep live guests working")
  await writeFile(join(site,"disk.erofs"),"9876543210")
  assert.equal((await get("disk.erofs",same)).status,412,"never mix different disk images of the same size")
  for(const path of ["missing","outside",".env","%2e%2e%2foutside","%00","%zz"])assert(!(await get(path)).ok)
})
