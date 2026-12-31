import { manageDisk, type DiskJob } from "./x86disk.ts"
import { DISK_NAME } from "./volume.ts"
self.onmessage=async({data}:{data:DiskJob})=>{
  try {
    const result=await navigator.locks.request(DISK_NAME,{ifAvailable:true},async lock=>{
      if(!lock) throw Error("The x86 machine is open in another tab")
      return manageDisk(data)
    })
    self.postMessage(result)
  } catch(e) {self.postMessage({error:e instanceof Error?e.message:String(e)})}
  self.close()
}
