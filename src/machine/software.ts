import { KW } from "@uk/kw.ts"
import { flushChanges, guest, shell } from "./linux.ts"
import { baseName } from "./paths.ts"

export type Package={name:string;description:string}
export const validPackage=(s:string)=>/^[a-z0-9][a-z0-9.+_-]{0,126}[a-z0-9+_]$|^[a-z0-9]$/i.test(s)
export const distro=()=>KW.config.guest==="alpine"?"Alpine":"Debian"

export async function installedPackages() {
  const query=distro()==="Alpine"?"awk -F: '/^P:/{print $2}' /lib/apk/db/installed":
    "dpkg-query -W -f='$"+"{Package}\\t$"+"{db:Status-Status}\\n' | awk '$2==\"installed\"{print $1}'"
  return new Set((await shell(query)).trim().split("\n").filter(Boolean))
}

export async function findPackages(name:string):Promise<Package[]> {
  if(!validPackage(name))throw Error("Search by package name, such as nano or python3.")
  const alpine=distro()==="Alpine"
  const query=alpine?'sudo /etc/kw-apk-enable && apk search -q "$1*" | head -n 60':
    'apt-cache search --names-only "^$1" | head -n 60'
  const output=await shell(query,[alpine?name:name.replace(/[.+]/g,"\\$&")])
  return output.trim().split("\n").flatMap(line=>{
    const [pkg,...info]=line.split(" - ")
    return pkg&&validPackage(pkg)?[{name:pkg,description:info.join(" - ")}]:[]
  }).sort((a,b)=>Number(b.name===name)-Number(a.name===name))
}

export async function executables(pkg:string) {
  if(!validPackage(pkg))throw Error("Invalid package name")
  const query=(distro()==="Alpine"?'apk info -L "$1"':'dpkg -L "$1"')+
    String.raw` | while IFS= read -r f; do
      case "$f" in /*) ;; *) f="/$f";; esac
      case "$f" in /usr/bin/*|/bin/*|/usr/games/*|/usr/local/bin/*)
        if [ -f "$f" ] && [ -x "$f" ];then printf '%s\n' "$f"; fi;; esac
    done`
  return (await shell(query,[pkg])).trim().split("\n").filter(p=>/^\/(?:usr\/(?:local\/)?)?(?:bin|games)\/[\w.+-]+$/.test(p))
    .sort((a,b)=>Number(baseName(b)===pkg)-Number(baseName(a)===pkg))
}

async function consume(stream:ReadableStream<Uint8Array>,line:(s:string)=>void) {
  const reader=stream.getReader(),decoder=new TextDecoder()
  for(;;){
    const next=await reader.read()
    if(next.done)break
    line(decoder.decode(next.value,{stream:true}))
  }
  line(decoder.decode())
}
export type Job="install"|"remove"|"update"
const script={
  Debian:{
    install:`set -e
export DEBIAN_FRONTEND=noninteractive
install() { apt-get -o DPkg::Lock::Timeout=90 -qy --no-install-recommends --no-remove install "$@"; }
install "$@" || { apt-get -q update && install "$@"; }`,
    // Removal stays interactive. The user confirms the dependency list in apt.
    remove:'sudo apt-get remove "$1"',
    update:"apt-get update",
  },
  Alpine:{
    install:'set -e; /etc/kw-apk-enable; apk add "$@"',
    remove:'sudo apk del --interactive "$1"',
    update:"/etc/kw-apk-enable && apk update",
  },
}
export async function runPackages(job:Job,names:string[],log:(s:string)=>void) {
  if(names.some(s=>!validPackage(s))||(!names.length&&job!=="update"))throw Error("Enter a package name.")
  const program=script[distro()][job]
  if(job==="remove")return openProgram("Remove "+names[0],program,names)
  const vm=await guest()
  const process=await vm.spawn("sh",["-c",program,"packages",...names],{pty:false,user:"root"})
  try {
    await Promise.all([process.stdin.close().catch(()=>{}),consume(process.stdout,log),consume(process.stderr,log),process.ended])
    if(process.exitCode!==0)throw Error("Package manager exited with status "+(process.exitCode??"unknown")+". Check the log below.")
    await flushChanges()
  }finally {await process.close()}
}

async function openProgram(title:string,script:string,args:string[]) {
  await guest()
  if(!KW.windows) throw Error("The terminal is unavailable.")
  await KW.windows.open({window:"new",file:"sh",name:title,args:["-lc",script+'\nprintf "\\n[Exit %s]\\n" "$?"\nexec "$SHELL" -i',"dusk",...args]})
}
export const startProgram=(file:string)=>openProgram(baseName(file),'"$1"',[file])
export const runCommand=(input:string)=>openProgram("Run", 'sh -c "$1"',[input])
