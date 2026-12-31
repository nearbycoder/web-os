import nodeSetup from "../../guest/linux/node-setup?raw"
import nodeLauncher from "../../guest/linux/node?raw"
import { route, routeChange } from "../connect/route.ts"
import { KW } from "@uk/kw.ts"
import { ui$, isHeld, isStopped } from "@uk/store.ts"
import { startTransfer } from "@uk/transfers.ts"
import type { KernelHandle } from "@uk/sdk.ts"
import { baseName, parseListing, type FileEntry, HOME } from "./paths.ts"

export const filesChanged="dusk-files-changed"
export function refreshFiles() {window.dispatchEvent(new Event(filesChanged))}
let firstRun:Promise<void>|undefined
export function installHome(vm:KernelHandle) {
  if(!KW.config.distro||KW.config.root)return
  firstRun=(async()=>{
    const direct=()=>!!KW.config.routes&&!KW.config.wisp?.length&&route().mode==="browser"
    let mode=direct()
    const configure=async()=>{
      const setup=await vm.exec("sh",["-c",nodeSetup,"dusk",mode?"direct":"native"],{input:nodeLauncher})
      if(setup.exitCode!==0)throw Error(setup.stderr.trim())
    }
    let changes=configure()
    {
      const unsubscribe=routeChange(()=>{
        if(isStopped(ui$().get())){unsubscribe();return}
        if(mode===direct())return
        mode=direct()
        changes=changes.then(configure,configure)
        void changes.catch(e=>console.warn("Node launcher",e))
      })
    }
    await changes.catch(e=>console.warn("Node launcher",e))
    void import("../switchblade/image").then(m=>m.installSwitchblade(vm)).catch(e=>console.warn("Switchblade setup",e))
    const pkg=KW.config.guest==="alpine"?"sudo apk add jq":"sudo apt-get install -y jq"
    const welcome=`Welcome to Dusk OS

This desktop runs in your browser. The main computer runs Linux with
unkernel. Open Bloody Kernel for an independent x86-64 shell.

Try these commands in Terminal

    uname -a
    cd ~/Projects
    ./hello.sh
    switchblade calc "7 * 8"
    node --version
    npm ping
    npx --yes cowsay Hello
    ${pkg}
    echo '{"hello":"world"}' | jq .hello

Open Browser to search the web or preview a guest server.
Open App Center for graphical apps and package management.
Use Home to edit files, upload them, or take a download with you.
Open Switchblade with Alt+Space to search or add plugins.
Right-click the dock to pin apps. The grid opens all applications.

Your disk is local to this browser profile and website address.
Back up your main disk in Settings → Storage. To back up Bloody Kernel,
type exit in its shell, then choose Back up.

Remote Access connects your guest to Tailscale. Choose your own computer
running Dusk Connect for package downloads and desktop sync. Settings →
Session controls offline recovery. Shell tabs reopen with fresh shells.
The Dusk OS menu has the full guide, shortcuts and machine settings.
`
    const r=await vm.exec("sh",["-c",`set -eu
cd "$HOME"
[ ! -e .dusk-home-v1 ] || exit 0
mkdir -p Documents Downloads Projects Pictures
umask 022
set -C
if [ ! -e Welcome.txt ]; then cat > Welcome.txt; fi
if [ ! -e Projects/hello.sh ]; then
  printf '%s\\n' '#!/bin/sh' 'echo "Hello from Dusk OS"' 'uname -srmo' 'printf "Running as %s in %s\\n" "$(id -un)" "$PWD"' > Projects/hello.sh
  chmod +x Projects/hello.sh
fi
touch .dusk-home-v1`],{input:welcome})
    if(r.exitCode!==0) throw Error(r.stderr.trim()||"Could not set up the home directory")
    refreshFiles()
  })()
  firstRun.catch(e=>console.warn("Home setup",e))
}

export async function guest():Promise<KernelHandle> {
  const state=ui$().get()
  if(isStopped(state))throw Error("Start the Linux machine to use this app.")
  if(isHeld(state))throw Error("Resume Linux to use this app.")
  if(!KW.config.distro)throw Error("Choose Debian or Alpine in Settings to use this app.")
  if(!KW.ready)throw Error("Wait for Linux to finish booting, then try again.")
  const vm=await KW.ready()
  await firstRun?.catch(()=>{})
  return vm
}

// Commands are fixed strings. Paths, package names and other arguments are
// passed as positional parameters and user content only through stdin.
export async function shell(program:string,args:string[]=[],input?:string|Uint8Array,options:{root?:boolean;signal?:AbortSignal}={}) {
  const vm=await guest()
  const r=await vm.exec("sh",["-c",program,"dusk",...args],{input,user:options.root?"root":undefined,signal:options.signal})
  if (r.exitCode!==0) throw Error((r.stderr||r.stdout).trim().slice(-600)||"Command exited with status "+r.exitCode)
  return r.stdout
}

// One stat process handles the entire folder. Do not build executable shell
// code from filenames. Symbolic links are labelled and opened explicitly.
const LIST=String.raw`set -e
cd -P "$1"
printf '%s\000\000' "$PWD"
# Keep complete glob groups to avoid copying an ever-growing argument list
# for every entry. An unmatched pattern remains literal in ash and dash.
set -- .[!.]*
[ -e "$1" ] || [ -L "$1" ] || shift
set -- ..?* "$@"
[ -e "$1" ] || [ -L "$1" ] || shift
set -- * "$@"
[ -e "$1" ] || [ -L "$1" ] || shift
sep=
for glob do
  printf '%b' "$sep"
  sep='\000'
  kind=f
  if [ -L "$glob" ]; then
    if [ -d "$glob" ]; then kind=s; else kind=l; fi
  elif [ -d "$glob" ]; then kind=d; fi
  printf '%s%s' "$kind" "$glob"
done
printf '\000\000'
if [ "$#" != 0 ]; then stat -c '%f %s %Y' -- "$@" 2>/dev/null || exit 1; fi`

export async function listFiles(path:string) {
  const s=await shell(LIST,[path])
  const root=s.slice(0,s.indexOf("\0"))
  return {root,files:parseListing(s)}
}

export async function exists(path:string) {
  return (await shell('if [ -e "$1" ] || [ -L "$1" ]; then printf yes; fi',[path]))==="yes"
}

export async function readText(path:string) {
  const vm=await guest()
  const r=await vm.exec("sh",["-c",`[ -f "$1" ] || { echo "Choose a regular text file." >&2;exit 1; }
[ "$(stat -L -c %s "$1")" -le 2097152 ] || { echo "Open files over 2 MiB with a Linux editor." >&2;exit 1; }
cat "$1"`,"dusk",path],{encoding:"buffer",maxBuffer:2097152})
  if(r.exitCode!==0)throw Error(new TextDecoder().decode(r.stderr).trim()||"Could not open file")
  if(r.stdout.includes(0))throw Error("This is a binary file. Download it or open it with a Linux app.")
  return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(r.stdout)
}

const SAVE=String.raw`set -eu
dest=$1
if [ -L "$dest" ] || { [ -e "$dest" ] && [ ! -f "$dest" ]; }; then echo "Choose a regular file. Links and devices cannot be replaced." >&2; exit 1; fi
old=
if [ -f "$dest" ]; then
  if [ "$3" != yes ]; then echo "A file with that name already exists." >&2;exit 1;fi
  [ -w "$dest" ] || { echo "This file is read-only." >&2; exit 1; }
  old=$(stat -c %a "$dest")
fi
tmp=$(mktemp "$(dirname "$dest")/.dusk-XXXXXX")
trap 'rm -f "$tmp"' EXIT
cat > "$tmp"
[ "$(stat -c %s "$tmp")" = "$2" ] || { echo "The file transfer was incomplete." >&2;exit 1; }
if [ -n "$old" ]; then chmod "$old" "$tmp"; fi
if [ "$3" = yes ]; then mv -fT "$tmp" "$dest"; else ln "$tmp" "$dest"; fi`

export async function flushChanges() {
  if(!ui$().get().disk?.saved)return
  if(!await KW.sync?.({timeout:6000}))throw Error("Linux could not confirm that the disk is saved. Keep this tab open and check Storage.")
}

export async function writeFile(path:string,blob:Blob,replace=false,signal?:AbortSignal) {
  const vm=await guest()
  const process=await vm.spawn("sh",["-c",SAVE,"dusk",path,String(blob.size),replace?"yes":"no"],{pty:false,signal})
  try {
    const stdout=process.stdout.cancel()
    const stderr=new Response(process.stderr).text()
    const copy=blob.stream().pipeTo(process.stdin,{signal}).catch((e:unknown)=>e)
    const [,error,failed]=await Promise.all([stdout,stderr,copy,process.ended])
    if(process.exitCode!==0||failed)throw Error(error.trim()||String(failed||"Could not save this file"))
    await flushChanges()
    refreshFiles()
  } finally { await process.close() }
}

export async function readFile(entry:FileEntry) {
  const vm=await guest()
  const transfer=startTransfer({kind:"download",name:entry.name,total:entry.size,path:entry.path})
  try {
    const p=await vm.spawn("sh",["-c",'[ -f "$1" ] && cat "$1"',"dusk",entry.path],{pty:false})
    try {
      let done=0
      const data=p.stdout.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,out){done+=chunk.length;transfer.progress(done);out.enqueue(chunk)}
      }))
      const [blob,stderr]=await Promise.all([new Response(data).blob(),new Response(p.stderr).text(),p.ended])
      if(p.exitCode!==0)throw Error(stderr.trim()||"Only regular files can be downloaded.")
      transfer.finish({done})
      return blob
    }finally{await p.close()}
  }catch(e){transfer.fail(e);throw e}
}

export async function uploadFile(path:string,file:File,replace:boolean) {
  const ctrl=new AbortController()
  const tx=startTransfer({kind:"upload",name:file.name,path,total:file.size,cancel:()=>ctrl.abort()})
  try {
    await writeFile(path,file,replace,ctrl.signal)
    tx.finish({done:file.size})
  }catch(e){if(ctrl.signal.aborted)tx.cancelled();else tx.fail(e);throw e}
}

export async function terminalAt(dir=HOME,file?:string) {
  await guest()
  const script=String.raw`cd "$1" || exit 1
if [ -n "$2" ]; then
  case "$2" in *.sh) /bin/sh "$2";; *.py) python3 "$2";; *.js|*.mjs) node "$2";; *) "$2";; esac
  status=$?
  printf '\n[Process exited with status %s]\n' "$status"
fi
exec "$SHELL" -i`
  if(!KW.windows) throw Error("The terminal is unavailable")
  await KW.windows.open({window:"new",file:"sh",args:["-lc",script,"dusk",dir,file||""],name:baseName(file||dir)})
}
