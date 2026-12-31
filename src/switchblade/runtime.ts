// The public runtime is compiled from the pinned upstream Blood sources.
// Untrusted plugin bytes are data for plugin.host, never a browser module.
export const version="0.1.29"
export const release=version+"-1"
export const assetPath="/assets/switchblade/"+release+"/"
export const MAX_MANIFEST=64*1024
export const MAX_MODULE=1024*1024
export const MAX_STORE=512*1024
export const validSlug=(s:string)=>/^[a-z0-9][a-z0-9_-]{0,63}$/.test(s)
export interface Source {manifest:string;wasm?:Uint8Array}
export interface Command {
  name:string;title:string;subtitle:string;keywords:string[];placeholder?:string;optional?:boolean
  url?:string;argv:string[];mode?:"inline"|"no-view"|"view"
}
export interface Manifest {
  schema:1|2;slug:string;title:string;subtitle:string;version:string;wasm:string;permissions:string[];commands:Command[]
}
export interface PluginAction{id:string;title:string;danger?:boolean;confirm?:string}
export interface Row{
  id:string;title:string;subtitle:string;accessory:string;section:string;keywords:string[];detail:string;actions:PluginAction[]
}
export interface View {
  kind:"none"|"list"|"inline"|"grid"|"detail";title:string;error:string;hostFilter:boolean;empty?:string;message?:string
  rows:Row[];actions:PluginAction[];text?:string;copy?:string;toast?:string;store?:string;close?:boolean
}
export type SearchItem={title:string;extra?:string;file?:boolean}
export type SearchResult={hits:number[];answer:string}
export type Action={kind:"query"|"action"|"select"|"back"|"refresh";id?:string;value?:string}
export interface Requests {
  search:{items:SearchItem[];query:string}
  describe:{source:Source;arg?:string;validate?:boolean}
  start:{source:Source;name:string;arg:string;store?:string}
  update:Action
}
export interface Responses {search:SearchResult;describe:Manifest;start:View;update:View}
type Pair=[number,string]
interface Host {
  memory:WebAssembly.Memory
  __wasm_call_ctors():void
  score(file:number):bigint
  calculate():void
  describe_manifest(expand:number):void
  check_module():void
  invoke_plugin(now:bigint,clock:bigint,inline:number):bigint
  update_plugin(handle:bigint,kind:number,now:bigint,clock:bigint):void
}
const encoder=new TextEncoder()
const decoder=new TextDecoder("utf-8",{fatal:true})
function checked(pairs:Pair[]){
  const errors=pairs.filter(([key])=>key===1).map(([,msg])=>msg)
  if(errors.length)throw Error(errors.slice(0,3).join(" · ").slice(0,800))
  return pairs
}
export function webURL(raw:string){
  let u:URL
  try{u=new URL(raw)}catch{throw Error("A command must use a complete HTTP or HTTPS address.")}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password||/[\0-\x20\\]/.test(raw))throw Error("Only HTTP and HTTPS links without embedded logins are supported.")
  return u.href
}

function describe(fields:Pair[],expanded:boolean):Manifest{
  const m:Manifest={schema:1,slug:"",title:"",subtitle:"",version:"",wasm:"",permissions:[],commands:[]}
  let cmd:Command|undefined
  for(const [k,s] of checked(fields)){
    if(s.includes("\0"))throw Error("Unexpected null character in the manifest.")
    switch(k){
      case 2:m.slug=s;break
      case 3:m.title=s;break
      case 4:m.subtitle=s;break
      case 5:m.schema=2;break
      case 6:m.version=s;break
      case 7:m.wasm=s;break
      case 8:
        if(s==="unsupported"||s==="background")throw Error("This plugin needs unsupported permissions. Dusk allows text output, notifications and per-plugin storage. Network, secrets, clipboard reads, widgets and background hooks are unavailable.")
        m.permissions.push(s);break
      case 10:cmd={name:s,title:"",subtitle:"",keywords:[],argv:[]};m.commands.push(cmd);break
      case 11:cmd!.title=s;break
      case 12:cmd!.subtitle=s;break
      case 13:cmd!.keywords.push(s);break
      case 14:cmd!.placeholder=s||"Argument";break
      case 15:cmd!.optional=true;break
      case 16:cmd!.url=s;break
      case 17:cmd!.argv.push(s);break
      case 18:cmd!.mode=s==="inline"?"inline":"no-view";break
      case 19:throw Error("Dusk supports URLs, direct Linux arguments and WebAssembly commands. This command needs another platform feature.")
    }
  }
  if(!validSlug(m.slug)||!m.title.trim()||!m.commands.length||m.commands.length>64)throw Error("Use a short lowercase slug, a title and between 1 and 64 commands.")
  const names=new Set<string>()
  if(m.schema===2&&!/^[\w-][\w.-]{0,99}\.wasm$/.test(m.wasm))throw Error("Use a .wasm file in the extension folder.")
  for(const c of m.commands){
    if(!validSlug(c.name)||names.has(c.name)||!c.title.trim())throw Error("Each command needs a unique lowercase name and a title.")
    names.add(c.name)
    if(m.schema===2){
      if(c.url||c.argv.length)throw Error("Schema 2 plugins require WebAssembly commands.")
      c.mode??="view"
      continue
    }
    if(c.url)webURL(c.url)
    if(c.argv.length&&(!c.argv[0]?.trim()||c.argv.length>128))throw Error("Expected a Linux executable followed by at most 127 arguments.")
    if(!c.url&&!c.argv.length)throw Error("A command needs a URL or a Linux program.")
    if(expanded)continue
    for(const template of c.url?[c.url]:c.argv){
      if(/\{(clipboard|selection)\}/.test(template))throw Error("Clipboard and selection inputs are unavailable. Use an explicit argument.")
      if(/\{[\w-]+\}/.test(template)&&!c.placeholder)throw Error("Add an arg prompt to use a placeholder.")
    }
    if(c.argv[0]?.includes("{"))throw Error("The executable name must be fixed.")
  }
  return m
}
function view(fields:Pair[]):View {
  const v:View={kind:"none",title:"",error:"",rows:[],actions:[],hostFilter:false}
  let row:Row|undefined,action:PluginAction|undefined,section=""
  for(const [k,s] of checked(fields)){
    switch(k){
      case 20:v.copy=s;break
      case 21:v.toast=s;break
      case 22:if(s.length>MAX_STORE||!/^[a-f0-9]*$/i.test(s))throw Error("Invalid local plugin store.");v.store=s;break
      case 23:v.close=true;break
      case 30:if(s==="list"||s==="inline"||s==="grid"||s==="detail")v.kind=s;break
      case 31:v.title=s;break
      case 32:v.error=s;break
      case 33:section=s;break
      case 34:row={id:s,title:"",subtitle:"",accessory:"",detail:"",section,actions:[],keywords:[]};v.rows.push(row);break
      case 35:row!.title=s;break
      case 36:row!.subtitle=s;break
      case 37:row!.accessory=s;break
      case 38:row!.detail=s;break
      case 39:row!.keywords.push(s);break
      case 40:action={id:s,title:""};(row?.actions??v.actions).push(action);break
      case 41:action!.title=s;break
      case 42:action!.danger=true;break
      case 43:action!.confirm=s;break
      case 44:v.hostFilter=true;break
      case 45:v.empty=s;break
      case 46:v.message=s;break
      case 47:v.text=s;break
    }
  }
  return v
}
export class SwitchbladeCore {
  private host:Host
  private inputs:(string|Uint8Array)[]=[]
  private output:Pair[]=[]
  private size=0
  private instance=0n
  constructor(wasm:WebAssembly.Module){
    const env:Record<string,WebAssembly.ImportValue>={}
    for(const {module,name,kind} of WebAssembly.Module.imports(wasm)){
      if(module!=="env"||kind!=="function")throw Error("Unexpected Switchblade import.")
      if(name.startsWith("blood_ui_"))env[name]=()=>{throw Error("Unexpected native display request.")}
    }
    const span=(p:number,n:number)=>new Uint8Array(this.host.memory.buffer,p,n)
    env.read_input=(key:number,p:number,n:number)=>{
      const value=this.inputs[key]??""
      const bytes=typeof value==="string"?encoder.encode(value):value
      if(bytes.length>n)throw Error("This input exceeds Switchblade’s "+n+" byte limit.")
      span(p,n).set(bytes)
      return bytes.length
    }
    env.write_output=(k:number,p:number,n:number)=>{
      this.size+=n
      if(this.output.length>=8192||this.size>2*1024*1024)throw Error("Plugin output is too large.")
      this.output.push([k,decoder.decode(span(p,n))])
    }
    env.random_fill=(p:number,n:number)=>{crypto.getRandomValues(span(p,n));return 1}
    this.host=new WebAssembly.Instance(wasm,{env}).exports as unknown as Host
    this.host.__wasm_call_ctors()
  }
  private prepare(...inputs:(string|Uint8Array)[]){
    this.inputs=inputs;this.size=0;this.output=[]
  }
  search({query,items}:Requests["search"]):SearchResult{
    const q=query.trim()
    if(!q)return {hits:items.map((_,i)=>i),answer:""}
    this.prepare(q)
    this.host.calculate()
    const answer=this.output[0]?.[1]??""
    const scores:{i:number;score:number}[]=[]
    this.prepare("",q)
    for(const [i,item] of items.entries()){
      this.inputs[0]=item.title.slice(0,240)
      let score=Number(this.host.score(Number(!!item.file)))
      if(item.extra&&score<1000){
        this.inputs[0]=item.extra.slice(0,240)
        score=Math.max(score,Number(this.host.score(0))*.72)
      }
      if(score>0)scores.push({i,score})
    }
    return {hits:scores.sort((a,b)=>b.score-a.score).map(s=>s.i),answer}
  }
  describe({source,arg,validate}:Requests["describe"]):Manifest{
    this.prepare("",arg??"",source.manifest,source.wasm??"")
    this.host.describe_manifest(Number(arg!==undefined))
    const m=describe(this.output,arg!==undefined)
    if(validate&&m.schema===2){
      if(!source.wasm?.length)throw Error("Choose "+m.wasm+" with this manifest.")
      this.host.check_module()
      checked(this.output)
    }
    return m
  }
  start({source,name,arg,store}:Requests["start"]):View{
    const m=this.describe({source})
    const command=m.commands.find(c=>c.name===name)
    if(this.instance||m.schema!==2||!command||!source.wasm?.length)throw Error("This plugin command could not start.")
    if(!command.optional&&command.placeholder&&!arg.trim())throw Error("Enter a value for "+command.placeholder+".")
    this.prepare(name,arg,source.manifest,source.wasm,m.permissions.includes("store")?store??"":"")
    this.instance=this.host.invoke_plugin(BigInt(Date.now()),BigInt(Math.trunc(performance.now())),Number(command.mode==="inline"))
    return view(this.output)
  }
  update({kind,id,value}:Requests["update"]):View{
    if(!this.instance)throw Error("This plugin has closed.")
    this.prepare(id??"",value??"")
    this.host.update_plugin(this.instance,{query:1,action:2,select:3,back:4,refresh:5}[kind],BigInt(Date.now()),BigInt(Math.trunc(performance.now())))
    return view(this.output)
  }
}
