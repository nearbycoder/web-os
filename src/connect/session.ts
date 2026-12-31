import { useSyncExternalStore } from "react"
import { KW } from "@uk/kw.ts"
import { store } from "@uk/prefs.ts"
import { isHeld, isStopped, ui$ } from "@uk/store.ts"
import { knownPeer, request, type Peer } from "./peer.ts"
import { hasDrafts, parseWorkspace, syncPayload, type Workspace } from "../session/model.ts"
import { currentWorkspace, replaceWorkspace, saveWorkspace, sessionEvent } from "../session/workspace.ts"
import { openApp } from "../apps/registry.ts"

type Account={peer:Peer;drafts:boolean;base:string;hash:string;server:string}
type Phase="off"|"checking"|"saved"|"pending"|"offline"|"conflict"|"paused"
interface State{phase:Phase;account?:Account;message:string;last?:number}
let state:State={phase:"off",message:""}
let remote:{revision:string;workspace:Workspace}|undefined
let queued=0,operation=0,working=false,more=false
let testedAt=0
let preferred:Workspace|null=null
const updates=new Set<()=>void>()
const subscribe=(f:()=>void)=>{updates.add(f);return ()=>{updates.delete(f)}}
export function useSyncStatus(){return useSyncExternalStore(subscribe,()=>state)}
function set(next:Partial<State>){
  state={...state,...next}
  for(const update of updates)update()
}
const key=()=>"session-peer-"+KW.config.guest
function remember(account:Account){
  store(key(),JSON.stringify(account))
  set({account})
}
function saved():Account|undefined{
  try{
    const data=JSON.parse(store(key())||"null")
    if(data?.peer&&typeof data.peer.name==="string"&&typeof data.base==="string"&&typeof data.hash==="string"&&data.server===KW.config.tsServer)return data
  }catch{}
}
export function disconnectSession(){
  operation++
  clearTimeout(queued)
  remote=undefined
  preferred=null
  store(key(),"")
  set({phase:"off",account:undefined,message:"",last:undefined})
}
async function fingerprint(w:Workspace,drafts:boolean){
  const data=JSON.stringify({...syncPayload(w,drafts),updated:0})
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(data))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("")
}
async function readRemote(account:Account){
  const result=await request(account.peer,"session")
  if(typeof result.revision!=="string"||result.revision.length>128)throw Error("Invalid session response.")
  if(!result.revision&&result.workspace===null)return
  const parsed=parseWorkspace(result.workspace,KW.config.guest)
  if(!parsed)throw Error("The desktop saved on that computer uses an unsupported format.")
  return {revision:result.revision,workspace:syncPayload(parsed,account.drafts)}
}
function conflict(next:NonNullable<typeof remote>){
  remote=next
  set({phase:"conflict",message:"A different desktop is saved on your tailnet. Choose which one to keep."})
  KW.ui?.toast("Another device saved a desktop. Your work here is preserved.",{action:"Review",run:()=>openApp("access"),ms:15000})
}
function offline(e:unknown){
  set({phase:"offline",message:"Keeping changes on this device. "+(e instanceof Error?e.message:"The sync host could not be reached.")})
}
function synced(){
  set({phase:"saved",last:Date.now(),message:"Desktop saved on your tailnet and this device."})
}
async function check(startup:Workspace|null,auto:boolean){
  const account=state.account
  if(!account)return
  const n=operation
  const fetched=await readRemote(account)
  if(n!==operation)return
  testedAt=Date.now()
  const here=startup||currentWorkspace()
  if(fetched&&fetched.revision!==account.base){
    if(here&&await fingerprint(here,account.drafts)===await fingerprint(fetched.workspace,account.drafts)){
      if(n!==operation)return
      remember({...account,base:fetched.revision,hash:await fingerprint(here,account.drafts)})
      synced()
      return
    }
    if(auto&&(!here||!hasDrafts(here)&&account.hash&&await fingerprint(here,account.drafts)===account.hash)){
      if(n!==operation)return
      preferred=fetched.workspace
      remember({...account,base:fetched.revision,hash:await fingerprint(preferred,account.drafts)})
      synced()
    }else if(n===operation)conflict(fetched)
  }else{
    if(!fetched&&account.base){set({phase:"paused",message:"Your saved desktop was removed from the server. Reconnect to save a new one."});return}
    set({phase:"pending",message:"Checking for changes…"})
  }
}

function isPaused(){return state.phase==="paused"}
function enqueue(delay=950){
  if(!state.account||remote||state.phase==="paused")return
  clearTimeout(queued)
  queued=window.setTimeout(()=>void syncNow(),delay)
}
export async function syncNow(force=false){
  if(!state.account||remote||state.phase==="paused"||isStopped(ui$().get())||isHeld(ui$().get()))return
  if(working){more=true;return}
  const n=operation
  working=true
  try{
    await saveWorkspace()
    const w=currentWorkspace()
    if(!w)return
    if(n!==operation||!state.account)return
    if(!knownPeer(state.account.peer))throw Error("Waiting for your Tailscale computer.")
    if(force||!testedAt||state.phase==="offline"||Date.now()-testedAt>60000)await check(null,false)
    if(n!==operation||remote||!state.account||isPaused())return
    const account=state.account
    const hash=await fingerprint(w,account.drafts)
    if(n!==operation)return
    if(hash===account.hash&&account.base){synced();return}
    set({phase:"pending",message:"Saving the desktop to your tailnet…"})
    const next=await request(account.peer,"session",JSON.stringify({revision:account.base,workspace:syncPayload(w,account.drafts)}))
    if(n!==operation)return
    if(next.conflict){await check(null,false);return}
    if(typeof next.revision!=="string"||!next.revision)throw Error("Your computer did not confirm the save.")
    remember({...account,base:next.revision,hash})
    synced()
  }catch(e){if(n===operation)offline(e)}
  finally{working=false;if(more){more=false;enqueue(150)}}
}

export async function connectSession(peer:Peer,drafts:boolean){
  if(store("restore-desktop")==="off"||!ui$().get().disk?.saved)throw Error("Turn on desktop recovery with a saved Linux disk first.")
  const me=knownPeer(peer)
  if(!me)throw Error("Choose a computer signed in to your own Tailscale account.")
  if(working)throw Error("A sync is in progress. Try again in a moment.")
  const old=state.account
  disconnectSession()
  const same=old?.peer.id===me.id&&old.peer.address===me.address&&old.peer.stable===me.stable
  remember({peer:me,drafts,base:same?old.base:"",hash:same?old.hash:"",server:KW.config.tsServer})
  set({phase:"checking",message:"Checking your tailnet…"})
  testedAt=0
  await syncNow(true)
}
export async function decide(useRemote:boolean){
  const other=remote,account=state.account
  if(!other||!account)return
  const yes=await KW.ui?.ask(useRemote?
    {title:"Open the tailnet desktop?",msg:"Dusk will reload this device with the saved window layout. Save any unsaved work here first. Linux files stay on this device.",ok:"Save disk and reload",cancel:"Cancel"}:
    {title:"Replace the tailnet desktop?",msg:"The layout and shared drafts on your other computer will be replaced by the desktop on this device.",ok:"Replace",cancel:"Cancel",danger:true})
  if(!yes||other!==remote)return
  if(useRemote){
    const hash=await fingerprint(other.workspace,account.drafts)
    await replaceWorkspace(other.workspace,()=>remember({...account,base:other.revision,hash}))
  }else{
    remember({...account,base:other.revision,hash:""})
    remote=undefined
    await syncNow()
  }
}
export function remoteSummary(){
  return remote?{windows:remote.workspace.windows.length,time:new Date(remote.workspace.updated).toLocaleString()}:null
}

export async function initSync(cache:Workspace|null,resumed:boolean){
  const account=store("restore-desktop")==="off"?undefined:saved()
  if(account){
    set({account,phase:"pending",message:"Connecting to the desktop on your tailnet…"})
    if(KW.config.tailscale&&!resumed){
      // Bound the wait at boot. Once the local copy has opened, a different
      // remote version is offered for review instead of closing live work.
      const until=performance.now()+3800
      while(!knownPeer(account.peer)&&performance.now()<until&&!ui$().get().tailscale.authURL)await new Promise(r=>setTimeout(r,120))
      if(knownPeer(account.peer)){
        const n=operation
        try{
          await Promise.race([check(cache,true),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("Reconnecting in the background.")),3500))])
        }catch(e){if(n===operation){operation++;offline(e)}}
      }else offline(Error("Waiting for your Tailscale computer."))
    }
  }
  window.addEventListener(sessionEvent,()=>enqueue())
  window.addEventListener("online",()=>enqueue(150))
  window.addEventListener("dusk-ts-forget",()=>{
    disconnectSession()
    for(const guest of ["debian","alpine"])store("session-peer-"+guest,"")
  })
  document.addEventListener("visibilitychange",()=>{if(document.hidden)enqueue(0);else enqueue(150)})
  setInterval(()=>{if(state.account&&!document.hidden)enqueue(0)},30000)
  return preferred
}
