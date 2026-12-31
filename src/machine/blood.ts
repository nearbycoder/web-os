import type { DiskJob } from "./x86disk.ts"
export function createBloodMachine() {
  return new Worker(new URL("./blood.worker.ts",import.meta.url),{type:"module",name:"Bloody Kernel"})
}
export function diskJob(data:DiskJob):Promise<{size:number;bytes?:number;blob?:Blob}> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./disk.worker.ts",import.meta.url),{type:"module",name:"x86 disk maintenance"})
    worker.onerror=e=>{worker.terminate();reject(Error(e.message||"Disk worker failed"))}
    worker.onmessage=({data:result})=>{
      worker.terminate()
      if(result.error) reject(Error(result.error))
      else resolve(result)
    }
    worker.postMessage(data)
  })
}
