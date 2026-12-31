export const engines=["Web","Wikipedia","npm"] as const
export type Engine=typeof engines[number]
export type Page =
  | {kind:"home"}
  | {kind:"guest";port:number;path:string}
  | {kind:"site";url:string}
  | {kind:"results";query:string;engine:Exclude<Engine,"Web">}
  | {kind:"external";url:string}

export function address(value:string,engine:Engine="Web"):Page {
  const input=value.trim()
  if(!input)return {kind:"home"}
  if(input.length>4096)throw Error("That address is too long.")
  const hasScheme=/^[a-z][a-z\d+.-]*:/i.test(input)
  const local=/^(localhost|127\.0\.0\.1|\[::1\])([:/?#]|$)/i.test(input)
  const host=/^(?:[^/\s@.:]+\.)+[^/\s@.:]+(?::\d+)?(?:[/?#].*)?$/.test(input)
  if(!hasScheme&&!local&&!host&&!input.startsWith("[")){
    return engine==="Web"
      ?{kind:"external",url:"https://www.google.com/search?q="+encodeURIComponent(input)}
      :{kind:"results",query:input,engine}
  }
  if(hasScheme&&!local&&!host&&!/^https?:\/\//i.test(input)) throw Error("Enter an HTTP or HTTPS address.")
  const url=new URL(local?"http://"+input:host||!hasScheme?"https://"+input:input)
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password) throw Error("Use an HTTP or HTTPS address without credentials.")
  if(["localhost","127.0.0.1","[::1]"].includes(url.hostname)) {
    if(url.protocol==="https:")throw Error("Guest Preview uses HTTP. Enter localhost and the port, e.g. localhost:3000.")
    const port=Number(url.port||80)
    if(port<1)throw Error("Enter a port between 1 and 65535.")
    return {kind:"guest",port,path:url.pathname+url.search+url.hash}
  }
  return {kind:"site",url:url.href}
}

export function pageLabel(page:Page){
  if(page.kind==="home")return ""
  if(page.kind==="guest")return "localhost:"+page.port+page.path
  if(page.kind==="results")return page.query
  return page.url
}
export type Result={title:string;summary:string;url:string;version?:string}
export async function search(query:string,engine:Exclude<Engine,"Web">,signal:AbortSignal):Promise<Result[]>{
  const options={signal,credentials:"omit",referrerPolicy:"no-referrer"} as const
  if(engine==="npm"){
    const res=await fetch("https://registry.npmjs.org/-/v1/search?size=14&text="+encodeURIComponent(query),options)
    if(!res.ok)throw Error("npm returned HTTP "+res.status+".")
    const {objects}=await res.json() as {objects:Array<{package:{name:string;description?:string;version:string}}>}
    return objects.map(({package:pkg})=>({
      title:pkg.name,summary:pkg.description??"",version:pkg.version,
      url:"https://www.npmjs.com/package/"+pkg.name.split("/").map(encodeURIComponent).join("/"),
    }))
  }
  const params=new URLSearchParams({action:"query",generator:"search",gsrsearch:query,gsrlimit:"9",prop:"extracts",
    explaintext:"1",exintro:"1",exlimit:"9",formatversion:"2",format:"json",origin:"*"})
  const res=await fetch("https://en.wikipedia.org/w/api.php?"+params,options)
  if(!res.ok)throw Error("Wikipedia returned HTTP "+res.status+".")
  const data=await res.json() as {error?:{info:string};query?:{pages:{title:string;extract?:string;pageid:number;index:number}[]}}
  if(data.error)throw Error(data.error.info)
  return (data.query?.pages||[]).sort((a,b)=>a.index-b.index).map(page=>({
    title:page.title,summary:page.extract?.trim()||"",
    url:"https://en.wikipedia.org/?curid="+page.pageid,
  }))
}
