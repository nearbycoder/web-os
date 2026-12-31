import { buildTools } from "./host-tools.mjs"
import { volumeSizes } from "../src/machine/volume.ts"
/** Download the two machines' boot files once. No live upstream fetches at boot. */
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile, copyFile, rename, rm } from "node:fs/promises"
import { promisify } from "node:util"
import { gzip, zstdDecompressSync } from "node:zlib"
import { fileURLToPath } from "node:url"
import { execFile } from "node:child_process"
process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const run = promisify(execFile)
const cache = ".work/cache"
const target = "public/os"
const tag = "v0.3.0-261211-8c60aa6"
const uk = target + "/linux"
const bk = target + "/blood"
for (const dir of [cache, uk, bk]) await mkdir(dir, { recursive: true })
const sha = data => createHash("sha256").update(data).digest("hex")
async function valid(file, hash) {
  try { return sha(await readFile(file)) === hash } catch { return false }
}
async function get(url, name, hash) {
  const path = cache + "/" + name
  if (await valid(path, hash)) return path
  console.log("Downloading", name)
  const tmp = path + "." + process.pid
  try {
    await run("curl", ["--fail", "--location", "--silent", "--show-error", "--proto", "=https", "--retry", "3", "--connect-timeout", "15", "-o", tmp, url])
    if (!await valid(tmp, hash)) throw Error("Checksum mismatch for " + name)
    await rename(tmp, path)
  } finally { await rm(tmp, { force: true }) }
  return path
}
const release = "https://github.com/pithings/unkernel/releases/download/" + tag + "/"
const assets = {
  "unkernel-up.wasm.gz": "5013712ef17298b0c014631d4272654e7f12d16e84421253a2216bd56fab307a",
  "unkernel-smp.wasm.gz": "d2d111e955a1d75ceeb2ec1154e31a28ea03f52e6002c05aad11fba9bd96a685",
  "alpine.erofs": "562fe5903b78ff621cb06ba89c16a07a62eb951fbbad3a2873975a09541c28bc",
  "debian.erofs": "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78",
  "virgl.mjs": "ab244c6bbd34b22a36a3042b01acb92412d109ef7f6ca61c41abc1b2d8276115",
  "virgl.wasm": "8d0fa5ff9ac7c9360f82fd3d88b530e2d9510076d0d6fef0a7ff2cb344d35979",
  "kwvk-naga.wasm": "62e1aaeb43fcff7eb0696137816f6f3de628294565f44d89e73e672c51c0efae",
}
async function linux() {
  const nodeName="node-v24.24.0-linux-arm64.tar.gz"
  const src=await get("https://nodejs.org/dist/v24.24.0/"+nodeName,nodeName,"b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8")
  await copyFile(src,uk+"/"+nodeName)
  await writeFile("public/notices/node.txt",execFileSync("tar",["xOf",src,"node-v24.24.0-linux-arm64/LICENSE"],{maxBuffer:3<<20}))
  for (const [name,hash] of Object.entries(assets)) {
    const file = uk + "/" + name
    if (!await valid(file,hash)) await copyFile(await get(release + name, name, hash),file)
  }
}
async function blood() {
  const pkg = await get("https://github.com/Ataraxy-Labs/bloodykernel/releases/download/v0.1.6/bloodykernel-v0.1.6-x86_64.tar.gz", "bloody-0.1.6.tar.gz", "db13309a3e5cd6a934e4ad92cdeca275036d5a6ea0d4079acd1e5649f6831269")
  const kernel = execFileSync("tar", ["xOf", pkg, "bloodykernel-v0.1.6-x86_64/bloodykernel"], { maxBuffer: 10 << 20 })
  if (sha(kernel) !== "2326c4eb6d7c1b510f0032ce1f7d40820d7f7dc18b6ccf5372e624d00274c126") throw Error("Unexpected Bloody Kernel")
  await writeFile(bk + "/bloodykernel.gz", await promisify(gzip)(kernel,{level: 6}))
  const webpod = await get("https://github.com/webpodjs/webpod/releases/download/v0.9.0/webpod-engine-qemu-wasm-0.9.0.tar.zst", "webpod-0.9.0.tar.zst", "e4beb33eb58aa81072bd5dc8d08385164585081fb3b24268fc3f74756364288e")
  const qemu = ["qemu-system-x86_64.js","qemu-system-x86_64.wasm","qemu-system-x86_64.worker.js"]
  const wasmTar = zstdDecompressSync(await readFile(webpod),{maxOutputLength:96<<20})
  const archive = execFileSync("tar",["tf","-"],{input:wasmTar,encoding:"utf8"}).split("\n")
  const files = archive.filter(f=>qemu.includes(f.replace(/^\.\//,"")))
  if (files.length !== qemu.length) throw Error("QEMU runtime missing from engine archive")
  execFileSync("tar", ["xf", "-", "-C", bk, ...files],{input:wasmTar})
  const roms = {
    "bios-microvm.bin": "42780e1ab9161752848475529a25c39d7c76baee82a1b2ddff666c2f7de7bbee",
    "pvh.bin": "918ff03a118615c2f4611a5df2d9496aabe099b5cfaaf69e544ebf973305d59d",
    "qboot.rom": "9b9dfc6c25740d6225625570d71cab6805cc9216e68c8932e343266daaeb8c4b",
    "linuxboot_dma.bin": "9c49e255340c78fc12e54ed043462bca02fb7fca29b7cfab62ff88a5344b6950",
  }
  for (const [name,hash] of Object.entries(roms)) {
    const url = "https://raw.githubusercontent.com/ktock/qemu-wasm/0ef7b4e2814b231705d8371dd7997f5b72e70baf/pc-bios/" + name
    await copyFile(await get(url,name,hash),bk + "/" + name)
  }
  const base = await get("https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/x86_64/alpine-minirootfs-3.24.4-x86_64.tar.gz", "alpine-3.24.4.tar.gz", "cdaa38cb8de3537967ee5b6c9b6cd00cc962da2b018e6eea48696bb274923012")
  const stamp = sha(Buffer.concat(await Promise.all([base,"tools/disk.sh","tools/sparse.mjs","guest/blood/init","guest/blood/node","guest/blood/dusk-get","guest/blood/dusk-send","src/machine/volume.ts"].map(file => readFile(file)))))
  const disks = volumeSizes.map(size=>bk+"/alpine-"+size+".disk.gz")
  const fingerprint = await readFile(cache + "/disk-stamp", "utf8").catch(()=>"")
  if (fingerprint.split(" ")[0] !== stamp || !(await Promise.all(disks.map((file,index)=>valid(file,fingerprint.split(" ")[index+1])))).every(Boolean)) {
    const portable=process.env.VERCEL==="1"||process.env.DUSK_PORTABLE_TOOLS==="1"
    const env=portable?await buildTools(get):{}
    try {
      execFileSync("bash",["tools/disk.sh",base,bk,...volumeSizes.map(String)],{stdio:"inherit",env:{...process.env,...env}})
    }finally {
      if(env.DUSK_TOOLS)await rm(env.DUSK_TOOLS,{force:true,recursive:true})
    }
    await writeFile(cache + "/disk-stamp",[stamp,...(await Promise.all(disks.map(async file=>sha(await readFile(file)))))].join(" "))
  }
}
await Promise.all([linux(),blood()])
console.log("Dusk boot media ready.")
