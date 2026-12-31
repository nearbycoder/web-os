export const HOME="/home/user"
export const TRASH=HOME+"/.local/share/Trash/files"
export type FileEntry={name:string;path:string;size:number;modified:number;dir:boolean;link:boolean;executable:boolean;regular:boolean}

export const baseName=(p:string)=>p.split("/").pop()||"/"
export const parentPath=(p:string)=>p.slice(0,p.lastIndexOf("/"))||"/"
export const childPath=(base:string,name:string)=>(base==="/"?"":base)+"/"+name

export function resolvePath(s:string,base:string=HOME) {
  if(s.includes("\0"))throw Error("Invalid path")
  if(s==="~"||s.startsWith("~/"))s=HOME+s.slice(1)
  if(!s.startsWith("/"))s=childPath(base,s)
  const parts:string[]=[]
  for(const p of s.split("/")) {
    if(p==="..")parts.pop()
    else if(p&&p!==".")parts.push(p)
  }
  return "/"+parts.join("/")
}
export function validateName(name:string) {
  if(!name||name==="."||name===".."||/[\/\0]/.test(name)||new TextEncoder().encode(name).length>255)
    throw Error("Use a single name of up to 255 bytes, without slashes.")
  return name
}

// Directory entries from LIST. NUL delimits names, including those containing
// tabs or newlines. Ignore entries which vanished between globbing and stat.
export function parseListing(s:string):FileEntry[] {
  const [root,names,stats]=s.split("\0\0")
  if(!root||names===undefined||stats===undefined) throw Error("Incomplete directory response")
  const metadata=stats.trimEnd().split("\n")
  return names?names.split("\0").flatMap((record,i)=>{
    const [mode,n,t]=metadata[i]?.split(" ")||[]
    if(!mode)return []
    const flags=parseInt(mode,16)
    if(!Number.isFinite(flags))return []
    const name=record.slice(1)
    return [{
      name,path:childPath(root,name),size:Number(n),modified:Number(t)*1000,
      dir:record[0]==="d"||record[0]==="s",link:record[0]==="l"||record[0]==="s",regular:(flags&0xf000)===0x8000,
      executable:!!(flags&0o111),
    }]
  }):[]
}
