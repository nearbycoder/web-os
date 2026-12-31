import type { KernelHandle } from "@uk/sdk.ts"
import { HOME } from "../machine/paths"
import { assetPath, release, type Source } from "./runtime"

export const builtin=["coin-flip","uuid"] as const
export const extensions=HOME+"/.config/switchblade/extensions"
export const stateDir=HOME+"/.local/share/switchblade/dusk"
export const dataDir=stateDir+"/"+release
const files=["runtime.wasm","LICENSE.txt",...builtin.flatMap(slug=>["plugins/"+slug+"/switchblade.toml","plugins/"+slug+"/plugin.wasm"])]
const assets=new Map<string,Promise<Uint8Array<ArrayBuffer>>>()
function asset(path:string){
  const old=assets.get(path)
  if(old)return old
  const r=(async()=>{
    if(!files.includes(path))throw Error("Unknown Switchblade file.")
    const res=await fetch(assetPath+path,{credentials:"omit",redirect:"error"})
    if(!res.ok)throw Error("Missing Switchblade file. Reconnect or update offline storage.")
    const data=new Uint8Array(await res.arrayBuffer())
    if(!data.length||data.length>4*1024*1024)throw Error("Unexpected Switchblade file size.")
    return data
  })()
  assets.set(path,r)
  r.catch(()=>assets.delete(path))
  return r
}
export async function bundledSource(slug:typeof builtin[number]):Promise<Source>{
  const dir="plugins/"+slug+"/"
  const [manifest,wasm]=await Promise.all([asset(dir+"switchblade.toml"),asset(dir+"plugin.wasm")])
  return {manifest:new TextDecoder().decode(manifest),wasm}
}

// The base system image is read-only. Populate an owned, versioned directory
// once on each Linux overlay. Never replace a user's extension or executable.
// The desktop only executes bundled code from the site, never from the guest.
export async function installSwitchblade(vm:KernelHandle){
  async function run(command:string,args:string[],input?:Uint8Array){
    const res=await vm.exec("/bin/sh",["-c","set -eu\numask 077\n"+command,"switchblade",...args],{input})
    if(res.exitCode)throw Error(res.stderr?.trim()||"Linux could not install the bundled Switchblade files.")
    return res.stdout
  }
  const stage=await run(String.raw`
mkdir -p "$1" "$2/stores" "$2/removed"
if [ -s "$3/runtime.wasm" ] && [ -e "$3/.ready" ]; then exit 0; fi
[ ! -e "$3" ] || { echo "Switchblade data directory is already in use." >&2; exit 1; }
tmp=$(mktemp -d "$2/.setup-XXXXXXXX")
mkdir -p "$tmp/plugins/coin-flip" "$tmp/plugins/uuid"
printf %s "$tmp"`,[extensions,stateDir,dataDir])
  if(!stage)return
  if(!stage.startsWith(stateDir+"/.setup-")||!/^[a-z0-9]+$/i.test(stage.slice(stateDir.length+8)))throw Error("Unexpected Linux installation path.")
  try{
    const parts=await Promise.all(files.map(asset))
    for(const [index,data] of parts.entries()){
      await run('set -C; cat > "$1"; [ "$(stat -c %s "$1")" = "$2" ]',[stage+"/"+files[index],String(data.length)],data)
    }
    await run('touch "$1/.ready"; [ ! -e "$2" ]; mv -T "$1" "$2"',[stage,dataDir])
  }finally{assets.delete("runtime.wasm")}
}
