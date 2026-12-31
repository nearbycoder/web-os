import { assetPath, SwitchbladeCore, type Requests } from "./runtime.ts"

// Only this fixed, same-origin module is loaded by the browser. User-provided
// WebAssembly goes through the interpreter inside it, with metered execution.
const engine=(async()=>{
  const res=await fetch(assetPath+"runtime.wasm",{credentials:"omit",redirect:"error"})
  if(!res.ok)throw Error("Could not load Switchblade. Reconnect or save boot files in Storage.")
  return new SwitchbladeCore(await WebAssembly.compile(await res.arrayBuffer()))
})()
const worker=self
type RequestMessage={ [K in keyof Requests]:{id:number;op:K;args:Requests[K]} }[keyof Requests]
worker.onmessage=async(e:MessageEvent<RequestMessage>)=>{
  const request=e.data
  try{
    const core=await engine
    const result=request.op==="search"?core.search(request.args):request.op==="describe"?core.describe(request.args):
      request.op==="start"?core.start(request.args):core.update(request.args)
    worker.postMessage({id:request.id,result})
  }catch(error){
    const message=error instanceof Error?error.message:"Switchblade stopped."
    worker.postMessage({id:request.id,error:message,trap:error instanceof WebAssembly.RuntimeError})
  }
}
