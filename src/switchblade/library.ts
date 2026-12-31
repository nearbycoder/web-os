import { KW } from "@uk/kw.ts"
import { store } from "@uk/prefs.ts"
import { exists, flushChanges, guest, refreshFiles, shell, writeFile } from "../machine/linux"
import { HOME, baseName, type FileEntry } from "../machine/paths"
import { builtin, bundledSource, extensions, stateDir } from "./image"
import { launcher } from "./client"
import { validSlug, MAX_MANIFEST, MAX_MODULE, MAX_STORE, type Manifest, type Source } from "./runtime"

export interface Pack {
  source:Source
  manifest:Manifest
  digest:string
  enabled:boolean
  bundled:boolean
}
export type Catalog={packs:Pack[];issues:{slug:string;message:string}[]}
const reserved=(slug:string)=>builtin.some(id=>id===slug)
const key=(slug:string)=>"switchblade-"+KW.config.guest+"-"+slug
function folder(slug:string){
  if(!validSlug(slug)||reserved(slug))throw Error("Choose a unique slug made from lowercase letters, numbers, hyphens and underscores.")
  return extensions+"/"+slug
}
const decoder=new TextDecoder("utf-8",{fatal:true})
export async function inspect(source:Source,bundled=false):Promise<Pack>{
  const manifest=await launcher.call("describe",{source,validate:true})
  if(manifest.schema===1&&source.wasm)throw Error("Schema 1 commands only need a manifest. Remove the WebAssembly file.")
  if(!bundled)folder(manifest.slug)
  const bytes=new TextEncoder().encode(source.manifest+"\0")
  const full=new Uint8Array(bytes.length+(source.wasm?.length??0))
  full.set(bytes);if(source.wasm)full.set(source.wasm,bytes.length)
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",full)),x=>x.toString(16).padStart(2,"0")).join("")
  const saved=store(key(manifest.slug))
  return {source,manifest,digest,bundled,enabled:bundled?saved!=="off":saved===digest}
}

export function setEnabled(pack:Pack,enabled:boolean){
  const id=key(pack.manifest.slug),pref=enabled?pack.digest:"off"
  store(id,pref)
  if(store(id)!==pref)throw Error("Allow site storage to remember plugin permissions on this device.")
}

async function data(path:string,limit:number){
  const vm=await guest()
  const r=await vm.exec("sh",["-c",String.raw`
[ -f "$1" ] && [ ! -L "$1" ] && [ ! -L "$(dirname "$1")" ] || exit 1
[ "$(stat -c %s "$1")" -le "$2" ] || exit 2
cat "$1"`,"switchblade",path,String(limit)],{encoding:"buffer",maxBuffer:limit})
  if(r.exitCode===2)throw Error(baseName(path)+" exceeds "+limit+" bytes.")
  if(r.exitCode!==0)throw Error("Could not read "+baseName(path)+". Use a regular file in the plugin folder.")
  return r.stdout.slice()
}
async function fromFolder(slug:string){
  const dir=folder(slug)
  const manifest=decoder.decode(await data(dir+"/switchblade.toml",MAX_MANIFEST))
  const parsed=await launcher.call("describe",{source:{manifest}})
  if(parsed.slug!==slug)throw Error("The folder name must match the manifest slug.")
  const wasm=parsed.schema===2?await data(dir+"/"+parsed.wasm,MAX_MODULE):undefined
  return inspect({manifest,wasm})
}

export async function loadPacks():Promise<Catalog>{
  const packs:Pack[]=[],issues:Catalog["issues"]=[]
  async function load(slug:string,read:()=>Promise<Pack>){
    try{packs.push(await read())}
    catch(e){issues.push({slug,message:e instanceof Error?e.message:String(e)})}
  }
  for(const slug of builtin)await load(slug,async()=>inspect(await bundledSource(slug),true))
  if(!KW.config.distro||!KW.ready)return {packs,issues}
  const folders=await shell(String.raw`set -eu
mkdir -p "$1"
cd "$1"
for dir in *; do
  [ -d "$dir" ] && [ ! -L "$dir" ] && [ -f "$dir/switchblade.toml" ] || continue
  printf '%s\000' "$dir"
done`,[extensions])
  const names=folders.split("\0").filter(Boolean)
  for(const slug of names.slice(0,32))await load(slug,()=>fromFolder(slug))
  if(names.length>32)issues.push({slug:"Plugins",message:"Only the first 32 custom packs are loaded."})
  return {packs,issues}
}

// Write a new directory, then rename it into place. Existing versions can
// always be recovered from removed/. No removal recursively deletes a path.
export async function install(pack:Pack,replacing?:Pack){
  const slug=pack.manifest.slug
  const dest=folder(slug)
  if(replacing&&replacing.manifest.slug!==slug)throw Error("Keep the current slug when updating this plugin.")
  if(!replacing&&await exists(dest))throw Error("This extension folder already exists. Review it from Plugins.")
  const stage=extensions+"/.new-"+crypto.randomUUID()
  const backup=stateDir+"/removed/"+slug+"-"+crypto.randomUUID()
  await shell('set -eu; umask 077; mkdir -p "$1" "$2/removed"; mkdir "$3"',[extensions,stateDir,stage])
  await writeFile(stage+"/switchblade.toml",new Blob([pack.source.manifest]))
  if(pack.source.wasm)await writeFile(stage+"/"+pack.manifest.wasm,new Blob([pack.source.wasm.slice()]))
  if(replacing&&(await fromFolder(slug)).digest!==replacing.digest)throw Error("The plugin changed in Linux. Refresh the list before editing it.")
  await shell(String.raw`set -eu
if [ "$4" = replace ]; then
  [ ! -L "$2" ] && [ -d "$2" ] || exit 1
  mv -T "$2" "$3"
fi
if [ -e "$2" ] || [ -L "$2" ] || ! mv -T "$1" "$2"; then
  if [ -d "$3" ] && [ ! -e "$2" ]; then mv -T "$3" "$2"; fi
  exit 1
fi`,[stage,dest,backup,replacing?"replace":"add"])
  await flushChanges()
  refreshFiles()
  setEnabled(pack,true)
}
export async function remove(pack:Pack){
  const slug=pack.manifest.slug
  const dest=stateDir+"/removed/"+slug+"-"+crypto.randomUUID()
  await shell('set -eu; mkdir -p "$1/removed"; [ ! -L "$2" ]; mv -T "$2" "$3"',[stateDir,folder(slug),dest])
  setEnabled(pack,false)
  await flushChanges()
  refreshFiles()
}
const storeFile=(pack:Pack)=>stateDir+"/stores/"+pack.manifest.slug+"-"+pack.digest+".kv"
export async function readStore(pack:Pack){
  if(!pack.manifest.permissions.includes("store"))return ""
  const path=storeFile(pack)
  return await exists(path)?decoder.decode(await data(path,MAX_STORE)):""
}
export async function writeStore(pack:Pack,value:string){
  if(!pack.manifest.permissions.includes("store")||value.length>MAX_STORE||!/^[\da-f]+$/i.test(value))throw Error("Invalid plugin storage request.")
  await shell('umask 077; mkdir -p "$1/stores"',[stateDir])
  await writeFile(storeFile(pack),new Blob([value]),true)
}

// Limit the index to names of ordinary, visible files near the user's home.
// Never follow links, send file contents to a plugin, or walk package trees.
export async function findHome(signal:AbortSignal):Promise<Pick<FileEntry,"path"|"name"|"dir">[]>{
  const raw=await shell(String.raw`cd "$HOME" || exit 1
scan(){
  find . -maxdepth 4 \( -name '.*' ! -name . -o -name node_modules -o -name target \) -prune -o -type "$1" -print0 | head -c 65536
}
scan d
printf '\000\000.\000\000'
scan f`,[],undefined,{signal})
  // Drop the last piece of each scan in case the byte cap split a name.
  return raw.split("\0\0.\0\0").slice(0,2).flatMap((part,i)=>part.split("\0").slice(0,-1).filter(p=>p.startsWith("./")&&!p.includes("/.")&&!/[\r\n]/.test(p)).slice(0,650).map(p=>{
    const path=HOME+p.slice(1)
    return {path,name:baseName(path),dir:i===0}
  }))
}
