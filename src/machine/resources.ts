// Capacity of the two shipped Wasm32 kernels. A URL must never silently turn
// an oversized request into a different machine via the SDK fallback chain.
export const GiB=1024**3
export const maxLinuxMiB=4096
export const bloodMemory=[256,384,512,768,1024,1536,2047] as const
export function fixedMemory(value:string|null) {
  if(value===null||!/^\d+$/.test(value)||Number(value)<64) return null
  return String(Math.min(Number(value),maxLinuxMiB))
}
export function memoryForDevice(auto:number,reported:number|undefined,mobile:boolean) {
  return !mobile&&reported!==undefined&&reported>=16?maxLinuxMiB:auto
}
export function diskGiB(value:string|null,mobile:boolean) {
  const n=value!==null&&/^\d+$/.test(value)?Number(value):0
  return n>=4&&n<=1024?n:mobile?4:8
}
// Chromium may always report usage plus 10 GiB. This is a hint about the
// site's budget, not a reservation or a measurement of the filesystem.
export function hasRollingEstimate(est:{quota?:number;usage?:number}|undefined,ua:string) {
  return !!est?.quota && /(?:Chrome|Chromium|Edg)\//.test(ua) &&
    Math.abs(est.quota-(est.usage??0)-10*GiB)<1024*1024
}
export function maxVirtualDisk(est:{quota?:number;usage?:number}|undefined,stored:number,have:number,ua:string) {
  if(est?.quota===undefined) return Math.max(have,64)
  if(hasRollingEstimate(est,ua)) return Math.max(have,1024)
  const other=Math.max(0,(est.usage??0)-stored)
  return Math.max(4,have,Math.min(1024,Math.floor(Math.max(0,est.quota-other)/GiB)))
}
