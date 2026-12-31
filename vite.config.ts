import path from "node:path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwind from "@tailwindcss/vite"

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
}
const release = {
  linux: "7.3.8+", kernel: "v0.3.0-261211-8c60aa6",
  commit: "8c60aa603a3e57e385b2abc7217702faf9a6cf81", date: "2026-12-11T01:36:46Z",
}
const root = import.meta.dirname
const runtime = path.join(root, "vendor/unkernel/web/src")
export default defineConfig({
  resolve: { alias: {
    "@uk": runtime, "@dusk": path.join(root, "src"),
    "virtual:unkernel-kernel": path.join(root, "src/machine/media.ts"),
  } },
  server: { headers, host: "127.0.0.1", watch: { ignored: ["**/.work/**", "**/public/os/**"] } },
  preview: { headers, host: "127.0.0.1" },
  define: { __KW_BUILD__: JSON.stringify(release), __KW_WISP__: JSON.stringify([]) },
  plugins: [react(),tailwind()],
  worker: { format: "es" },
  build: {target: "esnext", license: { fileName: "notices/bundled.md" }},
})
