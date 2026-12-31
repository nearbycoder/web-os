// Dusk is static. This optional loopback file server also works behind Tailscale Serve.
// There are no shell, storage, remote desktop or proxy endpoints.
import { createServer } from "node:http"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { stat, realpath } from "node:fs/promises"
import { extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { pipeline } from "node:stream/promises"

const types = {
  ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8",
  ".wasm":"application/wasm", ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".png":"image/png", ".svg":"image/svg+xml", ".webp":"image/webp", ".woff2":"font/woff2",
  ".webmanifest":"application/manifest+json", ".gz":"application/gzip", ".json":"application/json",
  ".md":"text/plain; charset=utf-8", ".txt":"text/plain; charset=utf-8", ".ico":"image/x-icon",
}
export function rangeOf(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start > end || start >= size) return null
  return { start,end }
}
const root = fileURLToPath(new URL("../dist", import.meta.url))
export async function staticServer(directory = root) {
  const dir = await realpath(directory)
  const inside = p => p.startsWith(dir+sep)
  // The kernel checks the ETag on every disk range. Rebuilding the UI may
  // change a file's timestamp without changing a single image byte. Cache
  // the digest per version, including concurrent page and worker requests.
  const validators=new Map()
  function diskTag(file,stat){
    const identity=[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join("-")
    const hit=validators.get(file)
    if(hit?.identity===identity)return hit.promise
    const promise=(async()=>{
      const hash=createHash("sha256")
      for await(const chunk of createReadStream(file))hash.update(chunk)
      return '"'+hash.digest("hex")+'"'
    })()
    validators.set(file,{identity,promise})
    promise.catch(()=>{if(validators.get(file)?.promise===promise)validators.delete(file)})
    return promise
  }
  return createServer(async (req,res) => {
    const fail = status => { res.writeHead(status, {"Content-Length":0}).end() }
    res.setHeaders(new Headers({
      "Cross-Origin-Opener-Policy":"same-origin",
      "Cross-Origin-Embedder-Policy":"require-corp",
      "Cross-Origin-Resource-Policy":"same-origin",
      "X-Content-Type-Options":"nosniff",
      "X-Frame-Options":"SAMEORIGIN",
      "Referrer-Policy":"no-referrer",
      "Cache-Control":"no-cache",
    }))
    try {
      if (req.method !== "GET" && req.method !== "HEAD") { res.setHeader("Allow","GET, HEAD"); return fail(405) }
      let url
      try { url = decodeURIComponent(req.url.split("?")[0]) } catch { return fail(400) }
      if (!url.startsWith("/") || /[\\\0]/.test(url) || url.split("/").some(part=>part.startsWith("."))) return fail(400)
      if (url==="/") url="/index.html"
      const file = resolve(dir, "."+url)
      if (!inside(file) || !inside(await realpath(file))) return fail(404)
      let body = file, info = await stat(body)
      if (!info.isFile()) return fail(404)
      const ext = extname(file)
      if ([".wasm",".js",".mjs",".html",".css",".svg"].includes(ext)) {
        res.setHeader("Vary","Accept-Encoding")
        if (!req.headers.range && /(?:^|,\s*)br\s*(?:,|$)/.test(req.headers["accept-encoding"]||"")) {
          const compressed = file + ".br"
          const ci = await stat(compressed).catch(()=>null)
          if (ci?.isFile() && ci.mtimeMs>=info.mtimeMs && inside(await realpath(compressed))) {
            info=ci; body=compressed; res.setHeader("Content-Encoding","br")
          }
        }
      }
      const tag=ext===".erofs"?await diskTag(body,info):'"'+info.size.toString(16)+"-"+Math.trunc(info.mtimeMs).toString(16)+'"'
      res.setHeader("Last-Modified",info.mtime.toUTCString())
      res.setHeader("ETag",tag)
      res.setHeader("Content-Type",types[ext]||"application/octet-stream")
      res.setHeader("Accept-Ranges","bytes")
      if (url.startsWith("/assets/")) res.setHeader("Cache-Control","public, max-age=31536000, immutable")
      if (req.headers["if-match"] && !["*",tag].includes(req.headers["if-match"])) return fail(412)
      if (req.headers["if-none-match"]===tag) return res.writeHead(304).end()
      const ir=req.headers["if-range"]
      let range
      if (req.headers.range && (!ir || ir===tag || ir===info.mtime.toUTCString())) {
        range=rangeOf(req.headers.range,info.size)
        if (!range) { res.setHeader("Content-Range","bytes */"+info.size); return fail(416) }
        res.setHeader("Content-Range",`bytes ${range.start}-${range.end}/${info.size}`)
      }
      res.writeHead(range ? 206 : 200,{"Content-Length":range ? range.end-range.start+1 : info.size})
      if (req.method==="HEAD") return res.end()
      await pipeline(createReadStream(body, range),res)
    } catch (error) {
      if (res.headersSent) res.destroy()
      else fail(error.code==="ENOENT" || error.code==="ENOTDIR" ? 404 : 500)
    }
  })
}
if (import.meta.main) {
  const server = await staticServer(process.env.DUSK_DIR||root)
  server.listen(Number(process.env.PORT||42971),"127.0.0.1",()=>{
    console.log("Dusk OS at http://127.0.0.1:"+server.address().port)
  })
}
