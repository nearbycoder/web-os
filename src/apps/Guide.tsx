import { useWindowData } from "../session/content"
import { useState, type ReactNode } from "react"
import { AppWindow, BookOpen, Box, Cpu, Database, FolderOpen, Network, Puzzle, Search, Server, SquareTerminal } from "lucide-react"
import { openSection } from "@uk/sysapps.ts"
import { newTerminalWindow } from "@uk/terminals.ts"
import { useStore } from "@uk/store.ts"
import { KW } from "@uk/kw.ts"
import { appWindow, formatBytes } from "./common"
import { openApp } from "./registry"
import "./guide.css"

export function openGuide(topic=0) {
  appWindow("guide",<Guide topic={topic}/>,{w:764,h:520,minW:340})
}
function Action({label,run}:{label:string;run:()=>void}) {
  return <button className="ds-button" onClick={run}>{label}</button>
}

function Guide({topic}:{topic:number}) {
  const [pick,setPick]=useState(topic)
  useWindowData("app-guide",{topic:pick})
  const [search,setSearch]=useState("")
  const disk=useStore(s=>s.disk)
  const booted=useStore(s=>s.state==="running")
  const alpine=KW.config.guest==="alpine"
  const desktop=KW.config.distro?(alpine?"Alpine":"Debian"):"Base Linux"
  const topics:{title:string;icon:typeof Box;tags:string;body:ReactNode}[]=[
    {title:"Welcome",icon:BookOpen,tags:"start desktop shortcuts help",body:<>
      <div className="guide-banner"><img alt="" width={42} src="/images/dusk.svg"/><strong>Dusk OS</strong></div>
      <h2>Your computer in a tab</h2>
      <p>This device runs the desktop and both Linux machines. The site delivers the boot files. Your work stays in this browser profile until you choose to transfer it.</p>
      <h3>Try the terminal</h3>
      <p>The first terminal belongs to the main machine. Run the sample program below or open it in Files under Projects.</p>
      <pre>cd ~/Projects{"\n"}./hello.sh</pre>
      <div className="ds-row"><Action label="Files" run={()=>openApp("files")}/>{booted&&<Action label="New terminal" run={newTerminalWindow}/>}<Action label="Keyboard shortcuts" run={()=>openSection("keys")}/></div>
      <h3>Make the desktop yours</h3>
      <p>The grid in the dock opens applications. Right-click a running app to pin it. Drag a title bar to move a window, or double-click to maximize it. On small screens, use the dock to switch windows.</p>
      <Action label="Desktop settings" run={()=>openSection("desktop")}/>
    </>},
    {title:"Install apps",icon:Box,tags:"apt apk debian alpine packages programs launch run uninstall pin",body:<>
      <h2>Install and run Linux software</h2>
      <p>In App Center, select <b>Install &amp; run</b> on an app, or use <b>Packages</b> to search the distribution’s repositories. Installed lists apps and packages, including those you installed from Terminal.</p>
      <p>To launch a binary directly, enter its command under <b>Run</b>. A Wayland app can open its own window. Some graphical apps need additional display or GPU support.</p>
      <h3>Try a command-line program</h3>
      <pre>{alpine?"sudo apk add jq":"sudo apt-get update\nsudo apt-get install jq"}{"\n"}{'echo \'{"message":"Hello"}\' | jq .message'}</pre>
      <div className="ds-row"><Action label="App Center" run={()=>openApp("packages")}/><Action label="Change distribution" run={()=>openSection("distro")}/></div>
      <h3>Compatibility</h3>
      <p>The main machine uses ARM64 Linux packages. Use Bloody Kernel for x86-64 Alpine tools. Native macOS and Windows software, hardware drivers and apps requiring a full host init system may be incompatible.</p>
    </>},
    {title:"Files",icon:FolderOpen,tags:"edit code folder save trash upload restore download disk",body:<>
      <h2>Move files between devices</h2>
      <p>Open Home to browse Linux. Use Upload to copy in a local file and Download to take one back. A file chosen for upload becomes a separate copy inside the guest.</p>
      <p>Open a text file in Text Editor, make your changes and use Save or Ctrl+S. To run code, install its interpreter first. Select the file and choose Run, or open a terminal in its folder.</p>
      <div className="ds-row"><Action label="Files" run={()=>openApp("files")}/><Action label="Text Editor" run={()=>openApp("editor")}/></div>
      <h3>Keep a backup</h3>
      <p>Use Settings → Storage to export the main disk. Store the backup somewhere private. It can contain credentials and the SSH host key. Close other tabs using the disk before importing. Keep a copy of the current disk before replacing it.</p>
      <p>To share files between Debian and Alpine, keep them under <code>/data</code>. Their installed packages live in separate overlays. Bloody Kernel has its own disk.</p>
    </>},
    {title:"Memory & CPU",icon:Cpu,tags:"gb gib ram cores processor swap zram zswap machine performance speed resources",body:<>
      <h2>Choose how much RAM to use</h2>
      <p>{booted?desktop+" currently has "+(KW.memActualMiB?formatBytes(KW.memActualMiB*1024**2):"automatic memory")+". ":""}The main kernel supports up to <b>4 GiB</b>. Memory also has to fit alongside the tab, other apps and any second machine. If allocation fails the browser may start a smaller machine.</p>
      <p>Choose CPU count and memory under Machine, save your work and reboot. Leave some cores free for the rest of your device. Smaller machines are usually a better fit for phones.</p>
      <h3>Swap</h3>
      <p>zram compresses pages in RAM. zswap can move less-used pages to a swap file on the data disk. It costs storage and can slow the machine down.</p>
      <pre>grep MemTotal /proc/meminfo{"\n"}cat /proc/swaps</pre>
      <div className="ds-row"><Action label="Machine settings" run={()=>openSection("boot")}/><Action label="System status" run={()=>openSection("status")}/></div>
    </>},
    {title:"Storage",icon:Database,tags:"disk quota size 1024 1 tib opfs usage persistent backup space reset restore",body:<>
      <h2>Virtual disk and local storage</h2>
      <p>{disk?"Your "+formatBytes(disk.size)+" disk is "+(disk.saved?"saved on this device.":"temporary. "):"Check disk status under Storage. "} The data disk starts at 8 GiB on desktop and 4 GiB on mobile. A sparse disk only uses space for blocks written and filesystem metadata.</p>
      <p>Settings → Storage offers larger sizes, up to <b>1 TiB</b> where supported. The browser’s estimate can be rounded or hidden. A bigger virtual disk never reserves that much real space. Check free space on your actual device too.</p>
      <Action label="Storage & backups" run={()=>openSection("storage")}/>
      <h3>Before you resize</h3>
      <p>Back up first. Linux grows the filesystem on reboot. Shrinking requires a new disk. Clearing site data or using a temporary session can erase files. Browser storage is specific to the profile, host name, port and protocol.</p>
      <pre>df -h /data{"\n"}du -sh ~/Projects</pre>
    </>},
    {title:"Bloody Kernel",icon:SquareTerminal,tags:"x86-64 x86_64 microvm qemu apk alpine second vm terminal",body:<>
      <h2>Boot an x86-64 machine</h2>
      <p>Bloody Kernel runs in a separate QEMU worker with Alpine Linux and a root shell. Initial boot takes longer than the main desktop. Software emulation uses the client CPU.</p>
      <pre>uname -a{"\n"}apk add jq{"\n"}jq --version{"\n"}exit</pre>
      <p>Type <code>exit</code> at the root prompt to sync the disk and shut down. Then use Machine options to change RAM, make a backup or restore it. The memory limit is 2,047 MiB, with disk choices of 256 MiB, 1, 4, 16 and 64 GiB.</p>
      <p>Resizing this machine requires reinstalling. Save important files first. A temporary boot discards changes when it stops.</p>
      <Action label="Open Bloody Kernel" run={()=>openApp("blood")}/>
    </>},
    {title:"Remote access",icon:Network,tags:"tailscale tailnet ssh sftp scp hostname keys share connection address sync recovery drafts devices",body:<>
      <h2>Reach a running guest</h2>
      <p>Use the site address to boot a separate Linux machine on each device. For a shell into this exact Linux session, open Remote Access, choose <b>Sign in with Tailscale</b> and approve the guest on your tailnet.</p>
      <p>In Remote Access, add your other machine’s Ed25519 <b>public</b> key, start SSH and copy the command. Compare the displayed host key fingerprint when connecting. The Linux user has sudo access. Only allow keys you control.</p>
      <p>Keep this device awake and its tab running. Closing or suspending the tab breaks remote access. A sleeping or backgrounded browser may throttle the network. Use Stop SSH to disconnect clients.</p>
      <Action label="Remote Access" run={()=>openApp("access")}/>
      <h3>Continue on another device</h3>
      <p>Run Dusk Connect with Tailscale on a computer you own. In Remote Access, choose that computer on both devices and use the same Linux distribution. Turn on draft sharing on both if you want unsaved text to follow you. Review changes before replacing a desktop.</p>
      <p>Settings → Session keeps a local copy for refreshes and offline starts. Each device keeps its own disk, browser history and logins. Choose <b>Reopen</b> in a restored Linux app window to launch a fresh copy. Suspend Linux to resume running processes on this device.</p>
      <Action label="Desktop recovery" run={()=>openSection("session")}/>
      <h3>On shared devices</h3>
      <p>The Tailscale identity stays in this browser profile. Use Forget device in Remote Access to remove it. Only run Dusk on an origin and device you trust.</p>
    </>},
    {title:"Network",icon:Server,tags:"ports browser preview localhost http internet wisp web services packages mirrors exit node",body:<>
      <h2>Packages and the internet</h2>
      <p>By default, the browser downloads public npm, Debian and Alpine packages. For Linux web access, use Remote Access → Get Dusk Connect. Connect reaches public sites on ports 80 and 443. Choose a trusted Tailscale computer to send package downloads through your tailnet.</p>
      <p>A selected Tailscale exit node takes priority for the main machine. You can also configure a Wisp proxy in Network. Network providers can see destinations and unencrypted traffic. Use secure protocols and servers you trust.</p>
      <div className="ds-row"><Action label="Remote Access" run={()=>openApp("access")}/><Action label="Network settings" run={()=>openSection("network")}/></div>
      <h3>YouTube and full websites</h3>
      <p>Choose <b>Browser → YouTube</b> and search by title. Searches open in Linux Firefox when Debian has web access, or in a device tab. Paste a video or playlist link to watch here where supported. Some sites only open in a full browser. Try <b>Open YouTube</b> for a device tab. For the full site inside Dusk, select Debian, set up Linux internet in Remote Access and choose <b>Open in Linux Firefox</b>.</p>
      <p>You can set Firefox to open full sites and web searches from the start page. The embedded player and device tabs use your device’s connection. Linux Firefox uses the configured Linux route.</p>
      <Action label="Browser" run={()=>openApp("web")}/>
      <h3>Preview a local website</h3>
      <p>Install Python 3 and run the command below from a folder you want to serve. In App Center → Run, open port 8000. Stop the server with Ctrl+C.</p>
      <pre>python3 -m http.server 8000 --bind 127.0.0.1</pre>
      <Action label="App Center" run={()=>openApp("packages")}/>
    </>},
    {title:"About",icon:AppWindow,tags:"version sources licenses linux hosting requirements https COOP COEP browser",body:<>
      <h2>About Dusk OS</h2>
      <p>The main machine uses unkernel. Bloody Kernel boots separately through the WebPod QEMU engine. Both run in WebAssembly. The web host serves static files, and each browser manages its own resources.</p>
      <h3>Hosting</h3>
      <p>Serve the build at the root of a dedicated HTTPS origin. Enable byte ranges and isolation headers for fast image reads, multiple CPU cores and x86 shared memory.</p>
      <pre>Cross-Origin-Opener-Policy: same-origin{"\n"}Cross-Origin-Embedder-Policy: require-corp</pre>
      <p>This page is {crossOriginIsolated?"cross-origin isolated.":"missing cross-origin isolation. Check your host settings."}</p>
      <div className="ds-row">
        <a className="ds-button" target="_blank" rel="noopener noreferrer" href="https://github.com/pithings/unkernel">unkernel</a>
        <a className="ds-button" target="_blank" rel="noopener noreferrer" href="https://github.com/Ataraxy-Labs/bloodykernel">Bloody Kernel</a>
        <a className="ds-button" target="_blank" rel="noopener noreferrer" href="/licenses.md">Licenses</a>
      </div>
    </>},
    {title:"Switchblade",icon:Puzzle,tags:"search calculator plugin extensions shortcuts keyboard menu launcher command toml wasm",body:<>
      <h2>Search with Switchblade</h2>
      <p>Use the desktop icon, the magnifying glass in the top bar or <b>Alt+Space</b>. Type an app or a filename from Home. Use the arrow keys and Enter to open a result. Try <code>sqrt(49)</code>, <code>Flip a Coin</code> or <code>Generate UUIDs</code>.</p>
      <Action label="Open Switchblade" run={()=>openApp("switchblade")}/>
      <h3>Add your own commands</h3>
      <p>Choose <b>Plugins → Add plugin</b>. Edit the sample or choose a Switchblade TOML file and its optional WebAssembly file. Review the commands and permissions before installing. Expand the plugin and choose an <b>Icon menu</b> to add a command to a right-click or long press.</p>
      <p>Check each command before choosing <b>Run in Linux</b>. Programs can access your Linux files. Imported plugins, permissions and plugin drafts stay on this device. If you refresh during an import, choose the WebAssembly file again.</p>
      <h3>Use Terminal</h3>
      <pre>{'switchblade calc "6 * 7"\nswitchblade ext list\nswitchblade ext path'}</pre>
      <a className="ds-button" target="_blank" rel="noopener noreferrer" href="https://github.com/nearbycoder/web-os/blob/main/docs/SWITCHBLADE.md">Plugin guide</a>
    </>},
  ]
  const q=search.trim().toLowerCase()
  const selected=q?topics.findIndex(t=>(t.title+" "+t.tags).toLowerCase().includes(q)):topics[pick]?pick:0
  return <div className="ds-app guide"><div className="ds-split">
    <aside className="ds-side ds-scroll" aria-label="Guide topics">
      <label className="ds-row ds-wide"><Search/><input placeholder="Search topics" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {topics.map(({title,icon:Icon,tags},i)=>(title+" "+tags).toLowerCase().includes(q)&&
        <button title={title} aria-label={title} key={title} aria-current={selected===i?"page":undefined} onClick={()=>{setPick(i);setSearch("")}}><Icon/><span>{title}</span></button>)}
    </aside>
    <article key={selected} className="ds-scroll ds-selectable">{topics[selected]?.body??<p>No matching topic. Try “disk”, “SSH” or “install”.</p>}</article>
  </div></div>
}
