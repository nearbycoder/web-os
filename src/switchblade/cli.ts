import type { HostCommandContext } from "@uk/sdk.ts"
import { extensions } from "./image"
import { launcher } from "./client"
import { version } from "./runtime"
import { loadPacks } from "./library"

const help=`Switchblade ${version} for Dusk
  switchblade               Open the launcher
  switchblade QUERY         Search apps and files
  switchblade calc "6 * 7"  Evaluate an expression
  switchblade ext           Review, add or manage plugins
  switchblade ext path      Show the Linux extensions directory
  switchblade ext list      Show plugin commands and status
`

// The guest can show the launcher, never dispatch a result, approve an
// installation, run a command or read back a user's search or selection.
export async function switchblade({args,stderr,signal}:HostCommandContext){
  const [verb,op]=args
  const fail=async(text:string)=>{
    const writer=stderr.getWriter()
    try{await writer.write("switchblade: "+text+"\n")}finally{writer.releaseLock()}
    return 1
  }
  try{
    if(verb==="--version"||verb==="-V")return "Switchblade "+version+" · Dusk WebAssembly\n"
    if(verb==="--help"||verb==="-h")return help
    if(verb==="calc"){
      const {answer}=await launcher.call("search",{query:args.slice(1).join(" "),items:[]})
      return answer?answer+"\n":fail("Enter an expression, for example 6 * 7.")
    }
    if(verb==="ext"&&op==="path")return extensions+"\n"
    if(verb==="ext"&&op==="list"){
      const {packs,issues}=await loadPacks()
      return packs.map(p=>[p.manifest.slug,p.enabled?"on":"off",p.manifest.commands.map(c=>c.name).join(", ")].join("\t")+"\n").join("")+
        (issues.length?issues.length+" extension(s) need attention in Plugins.\n":"")
    }
    if(verb==="ext"&&op||verb?.startsWith("-"))return fail("Unknown option. Use --help for commands.")
    if(signal.aborted)return 1
    const {openSwitchblade}=await import("../apps/Switchblade")
    if(signal.aborted)return 1
    openSwitchblade(verb==="ext"?{page:"plugins"}:{page:"search",query:args.join(" ").slice(0,224)})
    return 0
  }catch(error){return fail(error instanceof Error?error.message:"Unable to start.")}
}
