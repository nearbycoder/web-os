import type { Requests, Responses } from "./runtime"

type Pending={ok:(v:any)=>void;fail:(e:Error)=>void;timer:number}
export class SwitchbladeClient{
  private worker?:Worker
  private next=0
  private pending=new Map<number,Pending>()
  close(reason="Switchblade closed."){
    this.worker?.terminate();this.worker=undefined
    for(const {timer,fail} of this.pending.values()){
      clearTimeout(timer);fail(Error(reason))
    }
    this.pending.clear()
  }
  call<T extends keyof Requests>(op:T,args:Requests[T]):Promise<Responses[T]>{
    if(!this.worker){
      this.worker=new Worker(new URL("./core.worker.ts",import.meta.url),{type:"module",name:"Switchblade"})
      this.worker.onerror=()=>this.close("Switchblade could not start.")
      this.worker.onmessage=({data})=>{
        if(data.trap){this.close("Switchblade stopped the command. "+data.error);return}
        const target=this.pending.get(data.id)
        if(!target)return
        clearTimeout(target.timer);this.pending.delete(data.id)
        if(data.error)target.fail(Error(data.error))
        else target.ok(data.result)
      }
    }
    return new Promise((ok,fail)=>{
      const id=++this.next
      const timer=window.setTimeout(()=>this.close("Switchblade stopped a command that took too long."),12000)
      this.pending.set(id,{ok,fail,timer})
      this.worker!.postMessage({id,op,args})
    })
  }
}
export const launcher=new SwitchbladeClient()
