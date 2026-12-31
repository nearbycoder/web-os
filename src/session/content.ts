import { useLayoutEffect } from "react"
import type { Content } from "./model.ts"

export const content=new Map<string,Content>()
export const changed="dusk-window-changed"
export const markChanged=()=>window.dispatchEvent(new Event(changed))

export function useWindowData(id:string,data:Content) {
  useLayoutEffect(()=>{
    content.set(id,data)
    markChanged()
  },[id,data])
  useLayoutEffect(()=>()=>{content.delete(id)},[id])
}
