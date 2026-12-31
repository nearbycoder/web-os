import type { PageApp } from "@uk/apps/types.ts"
import { KW } from "@uk/kw.ts"
export type LocalApp = "files"|"web"|"packages"|"editor"|"access"|"blood"|"guide"|"switchblade"
const definitions: Record<LocalApp,[string,string,string,()=>Promise<void>]> = {
  web:["Browser","Visit websites, search npm and Wikipedia, or open a guest web server","🌐",async()=> (await import("./Browser")).openBrowser()],
  files:["Files","Browse the Linux filesystem, upload, download and run files","📁",async()=> (await import("./Files")).openFiles()],
  packages:["App Center","Install, manage and launch Linux software","📦",async()=> (await import("./Packages")).openPackages()],
  editor:["Text Editor","Write text or code and save it in Linux","📝",async()=> { (await import("./Editor")).openEditor() }],
  access:["Remote Access","Tailscale, SSH and web services","⛶",async()=> (await import("./Access")).openAccess()],
  blood:["Bloody Kernel","Start the x86-64 machine with Alpine Linux tools","🩸",async()=> (await import("./Blood")).openBlood()],
  switchblade:["Switchblade","Search apps and files, run commands and add plugins","⚡",async()=> (await import("./Switchblade")).openSwitchblade()],
  guide:["Dusk Guide","Using Dusk OS, saving files and connecting machines","📖",async()=> (await import("./Guide")).openGuide()],
}
export function report(error:unknown) {
  KW.ui?.toast(error instanceof Error?error.message:String(error))
}
export function openApp(id:LocalApp) {
  void definitions[id][3]().catch(report)
}
export const duskApps:PageApp[] = (Object.keys(definitions) as LocalApp[]).map(id=>{
  const [title,desc,icon]=definitions[id]
  return {kind:"page",id,title,desc,icon,glyph:icon,win:"app-"+id,open:()=>openApp(id)}
})
