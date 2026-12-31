import { useEffect, useState } from "react"
import { KW } from "@uk/kw.ts"
import { openSection } from "@uk/sysapps.ts"

type InstallPrompt = Event & {prompt:()=>Promise<unknown>}
let installPrompt:InstallPrompt|undefined
let installed=false
window.addEventListener("beforeinstallprompt",event=>{
  event.preventDefault()
  installPrompt=event as InstallPrompt
})
window.addEventListener("appinstalled",()=>{
  installPrompt=undefined
  installed=true
  window.dispatchEvent(new Event("dusk-installed"))
  KW.ui?.toast("Dusk OS installed. Open it from your apps.")
})

const standalone=()=>installed||matchMedia("(display-mode: standalone)").matches ||
  (matchMedia("(display-mode: fullscreen)").matches&&!document.fullscreenElement) ||
  !!(navigator as Navigator & {standalone?:boolean}).standalone
const apple=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||
  (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1)

export function useInstalled(){
  const [active,setActive]=useState(standalone)
  useEffect(()=>{
    const changed=()=>setActive(standalone())
    const display=matchMedia("(display-mode: standalone)")
    display.addEventListener("change",changed)
    window.addEventListener("dusk-installed",changed)
    return ()=>{
      display.removeEventListener("change",changed)
      window.removeEventListener("dusk-installed",changed)
    }
  },[])
  return active
}

export async function installDesktop() {
  if(standalone()){
    KW.ui?.toast("Dusk OS is already running as an app.")
    return
  }
  if(installPrompt) {
    const prompt=installPrompt
    installPrompt=undefined
    try{await prompt.prompt();return}catch{/* The prompt expired. Show manual instructions. */}
  }
  const steps=apple()?
    "Open this site in Safari, tap Share and choose Add to Home Screen. Enable Open as Web App if shown, then tap Add. Launch Dusk from your Home Screen to hide browser controls.":
    /Android/.test(navigator.userAgent)?
    "In Chrome, open the ⋮ menu and choose Add to Home screen, then Install. If Install app is shown, choose it directly. Launch Dusk from your home screen.":
    "Open the browser menu in Chrome or Edge and choose Install Dusk OS or Install page as app. In Safari on Mac, choose File → Add to Dock."
  if(await KW.ui?.ask({title:"Install Dusk OS",msg:steps+" For offline use, save a copy in Settings → Storage. Back up existing work before switching browsers or app profiles.",ok:"Storage settings",cancel:"Done"}))openSection("storage")
}

export function useFullScreen(){
  const [active,setActive]=useState(!!document.fullscreenElement)
  useEffect(()=>{
    const check=()=>setActive(!!document.fullscreenElement)
    document.addEventListener("fullscreenchange",check)
    return ()=>document.removeEventListener("fullscreenchange",check)
  },[])
  async function toggle() {
    if(!document.fullscreenEnabled) return installDesktop()
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen({navigationUI:"hide"})
    }catch{
      if(await KW.ui?.ask({title:"Full screen unavailable",msg:"Your browser blocked the request. Open Dusk in its own tab, or install it on this device.",ok:"Install options",cancel:"Close"}))await installDesktop()
    }
  }
  return {active,label:active?"Exit full screen":"Full screen",toggle}
}
