import { KW } from "@uk/kw.ts"
import { store } from "@uk/prefs.ts"
import { validSlug, type Command } from "./runtime"
import type { Pack } from "./library"

export const shortcuts={switchblade:"Switchblade",files:"Home",packages:"App Center",web:"Browser",blood:"Bloody Kernel",welcome:"Welcome.txt"}
export type Shortcut=keyof typeof shortcuts
export type PinnedCommand={target:Shortcut;slug:string;command:string;title:string;digest:string}
const key=()=>"plugin-menus-"+KW.config.guest

export function menuPins():PinnedCommand[]{
  try{
    const parsed=JSON.parse(store(key())||"[]")
    if(!Array.isArray(parsed))return []
    return parsed.filter(p=>p&&Object.hasOwn(shortcuts,p.target)&&typeof p.slug==="string"&&validSlug(p.slug)&&
      typeof p.command==="string"&&validSlug(p.command)&&typeof p.title==="string"&&p.title.length<=100&&typeof p.digest==="string").slice(0,18)
  }catch{return []}
}
export function forgetPins(slug:string){
  store(key(),JSON.stringify(menuPins().filter(p=>p.slug!==slug)))
}
export function setMenu(pack:Pack,command:Command,target:string){
  const slug=pack.manifest.slug
  const list=menuPins().filter(p=>p.slug!==slug||p.command!==command.name)
  if(Object.hasOwn(shortcuts,target)){
    if(list.length>=18||list.filter(p=>p.target===target).length>=4)throw Error("Choose up to four commands per desktop icon.")
    list.push({slug,target:target as Shortcut,command:command.name,title:command.title.slice(0,100),digest:pack.digest})
  }
  store(key(),JSON.stringify(list))
}
