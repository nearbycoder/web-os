import { MAX_DESKTOP, parseWorkspace, type Workspace } from "./model.ts"

const dbName="dusk-recovery"
const key=(guest:string)=>"dusk.workspace.1."+guest
const stores=["localStorage","sessionStorage"] as const
let db:Promise<IDBDatabase>|undefined
function open(){
  return db??=new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open(dbName,1)
    r.onupgradeneeded=()=>r.result.createObjectStore("workspaces")
    r.onerror=()=>reject(r.error)
    r.onsuccess=()=>resolve(r.result)
  })
}

export async function readCache(guest:string){
  let latest:Workspace|null=null
  function accept(raw:unknown){
    try {
      if(typeof raw!=="string"||raw.length>MAX_DESKTOP)return
      const value=parseWorkspace(JSON.parse(raw),guest)
      if(value&&(!latest||latest.updated<value.updated))latest=value
    }catch{/* Try the next available store. */}
  }
  for(const store of stores){try{accept(window[store].getItem(key(guest)))}catch{}}
  try{
    const db=await open()
    const r=db.transaction("workspaces").objectStore("workspaces").get(guest)
    await new Promise<void>(ok=>{
      r.onsuccess=()=>{accept(r.result);ok()}
      r.onerror=()=>ok()
    })
  }catch{/* The synchronous journal may be the only storage available. */}
  return latest as Workspace|null
}

// A synchronous pagehide journal covers refresh even when a new IndexedDB
// transaction can't commit. Larger drafts spill over to IndexedDB while typing.
export async function writeCache(guest:string,raw:string):Promise<"device"|"tab"|"none">{
  try{localStorage.setItem(key(guest),raw);return "device"}catch{}
  try{
    const db=await open()
    await new Promise<void>((ok,fail)=>{
      const tx=db.transaction("workspaces","readwrite")
      tx.oncomplete=()=>ok()
      tx.onabort=()=>fail(tx.error)
      tx.objectStore("workspaces").put(raw,guest)
    })
    return "device"
  }catch{}
  try{sessionStorage.setItem(key(guest),raw);return "tab"}catch{return "none"}
}
export async function clearCache(guest:string){
  for(const store of stores){try{window[store].removeItem(key(guest))}catch{}}
  try{
    const db=await open()
    await new Promise<void>(done=>{
      const tx=db.transaction("workspaces","readwrite")
      tx.oncomplete=tx.onabort=()=>done()
      tx.objectStore("workspaces").delete(guest)
    })
  }catch{}
}
