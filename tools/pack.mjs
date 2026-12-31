import { createHash } from "node:crypto"
import { readFile, writeFile, readdir, copyFile, stat } from "node:fs/promises"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"
import { join } from "node:path"
const compress = promisify(brotliCompress)
for(const font of ["geist","geist-mono"]) await copyFile("node_modules/@fontsource-variable/"+font+"/LICENSE","dist/notices/"+font+".txt")
await copyFile("LICENSE","dist/notices/dusk-MIT.txt")
const sources = ["dusk-MIT.txt","unkernel-MIT.txt","unkernel.md","bloodykernel-MIT.txt","bloodykernel.md","bundled.md"]
const licenses = await Promise.all(sources.map(name=>readFile("dist/notices/"+name,"utf8")))
licenses.push(await readFile("dist/assets/switchblade/0.1.29-1/LICENSE.txt","utf8"))
await writeFile("dist/licenses.md", ["# Dusk OS",await readFile("docs/NOTICES.md","utf8"), ...licenses].join("\n\n"))
const files = await readdir("dist",{recursive:true})
if(process.env.VERCEL!=="1")await Promise.all(files.filter(p=>/\.(wasm|m?js|html|css|svg)$/.test(p)).map(async p=>{
  const path=join("dist",p), data=await readFile(path)
  if (data.byteLength<4096) return
  const small=await compress(data,{params:{[constants.BROTLI_PARAM_QUALITY]:5}})
  if(small.byteLength<data.byteLength*0.9) await writeFile(path+".br",small)
}))

// All desktop assets, even lazy apps, come from this one release. Exclude
// generated Brotli copies because fetch() returns the decoded representation.
const hash=data=>createHash("sha256").update(data).digest("hex")
const media=[]
for(const name of files.sort()) {
  if(!/^(assets\/|os\/|images\/|notices\/|index\.html$|manifest\.webmanifest$|vm-ws\.js$|licenses\.md$)/.test(name)||name.endsWith(".br"))continue
  const path=join("dist",name)
  const info=await stat(path)
  if(!info.isFile())continue
  media.push({url:"/"+name,size:info.size,hash:hash(await readFile(path))})
}
await writeFile("dist/boot-files.json",JSON.stringify({version:hash(JSON.stringify(media)),files:media}))
