import { useEffect, useRef, useState } from "react"
import { Download, FilePlus2, Folder, Play, Save, WrapText } from "lucide-react"
import { useWindowData } from "../session/content"
import type { DocumentView } from "../session/model"
import { wm } from "@uk/wm.ts"
import { KW } from "@uk/kw.ts"
import { baseName, HOME, parentPath, resolvePath, validateName } from "../machine/paths"
import { exists, readText, terminalAt, writeFile } from "../machine/linux"
import { Alert, appWindow, ask, download, message, notify, useUnload } from "./common"
import "./editor.css"

interface DocumentState {id:string;path:string;dirty:boolean;busy:boolean}
const documents=new Map<string,DocumentState>()
let seq=0
const other=(path:string,id?:string)=>[...documents.values()].find(doc=>doc.id!==id&&doc.path===path)

export function openEditor(path="",folder=HOME,restore?:DocumentView) {
  const existing=path?other(path):undefined
  if(existing&&wm.get(existing.id)) {wm.focus(existing.id);return existing.id}
  const id=wm.get("app-editor")?"editor-"+(++seq):"app-editor"
  const doc:DocumentState={id,path,dirty:false,busy:false}
  documents.set(id,doc)
  function remove() {documents.delete(id);wm.remove(id)}
  appWindow("editor",<Editor doc={doc} directory={folder} restore={restore}/>,{
    id,w:744,h:530,minW:340,
    title:(path?baseName(path):"Untitled")+" — Text Editor",
    onClose:()=>{
      if(doc.busy){notify("Wait for the file operation to finish.");return false}
      if(!doc.dirty) {documents.delete(id);return true}
      void ask("Discard changes?",(doc.path||"Untitled")+" has unsaved changes.","Discard",true).then(discard=>{if(discard)remove()})
      return false
    },
  })
  return id
}

function Editor({doc,directory,restore}:{doc:DocumentState;directory:string;restore?:DocumentView}) {
  const recovered=restore?.draft!==undefined
  const [path,setPath]=useState(doc.path)
  const [draft,setDraft]=useState(doc.path||resolvePath("Untitled.txt",directory))
  const [savingAs,setSavingAs]=useState(false)
  const [text,setText]=useState(restore?.draft??"")
  const [original,setOriginal]=useState(restore?.original??"")
  const [loading,setLoading]=useState(!!doc.path&&!recovered)
  const [wrap,setWrap]=useState(restore?.wrap??true)
  const [cursor,setCursor]=useState({line:1,col:1})
  const [error,setError]=useState("")
  const [loaded,setLoaded]=useState(!doc.path||recovered)
  const el=useRef<HTMLTextAreaElement>(null)
  const crlf=useRef(restore?.crlf??false)
  const dirty=text!==original
  doc.dirty=dirty
  doc.busy=loading
  useUnload(dirty||loading)
  useWindowData(doc.id,{document:{path,folder:directory,wrap,crlf:crlf.current,cursor:el.current?.selectionStart??restore?.cursor??0,
    ...(dirty?{draft:text,original}:{}),
  }})
  useEffect(()=>{
    if(!loaded||!restore||!el.current)return
    el.current.setSelectionRange(restore.cursor,restore.cursor)
    trackCursor()
  },[loaded,restore])
  useEffect(()=>{
    wm.update(doc.id,{title:(dirty?"• ":"")+(path?baseName(path):"Untitled")+" — Text Editor"})
  },[path,dirty,doc.id])
  async function load() {
    if(recovered) {
      if(restore.copy)notify("Recovered a draft from your tailnet. Save a copy to keep it on this disk.")
      return
    }
    if(!doc.path) {if(!restore&&!KW.config.coarse)el.current?.focus();return}
    setLoading(true);setError("")
    try {
      const content=await readText(doc.path)
      crlf.current=/\r\n/.test(content)
      const t=content.replace(/\r\n/g,"\n")
      setText(t);setOriginal(t);setLoaded(true)
      if(!restore&&!KW.config.coarse)requestAnimationFrame(()=>el.current?.focus())
    }catch(e){setError(message(e))}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[])
  function file() {return new Blob([crlf.current?text.replace(/\n/g,"\r\n"):text],{type:"text/plain;charset=utf-8"})}
  async function save(target=path) {
    if(loading||!loaded)return false
    if(!target) {setSavingAs(true);return false}
    const old=other(target,doc.id)
    if(old) {wm.focus(old.id);notify("This file is already open.");return false}
    setError("");setLoading(true)
    try {
      if(target.endsWith("/"))throw Error("Enter a filename")
      validateName(baseName(target))
      const replace=await exists(target)
      if(replace&&target!==path&&!await ask("Replace file?",target+" already exists.","Replace",true))return false
      if(replace&&target===path&&(await readText(path)).replace(/\r\n/g,"\n")!==original&&
        !await ask("File changed on disk","Someone edited this file since you opened it. Overwrite their changes?","Overwrite",true))return false
      await writeFile(target,file(),replace)
      doc.path=target;setPath(target);setDraft(target);setOriginal(text);setSavingAs(false)
      notify("Saved "+baseName(target))
      return true
    }catch(e){setError(message(e));return false}
    finally{setLoading(false);requestAnimationFrame(()=>el.current?.focus())}
  }
  function trackCursor() {
    const area=el.current
    if(!area)return
    const before=area.value.slice(0,area.selectionStart)
    setCursor({line:before.split("\n").length,col:before.length-before.lastIndexOf("\n")})
  }
  async function run() {
    if(!path){setSavingAs(true);return}
    if(!await ask("Run this file?","Run "+path+" as your Linux user. Only run code you trust.","Run"))return
    if(dirty&&!await save())return
    try{await terminalAt(parentPath(path),path)}catch(e){setError(message(e))}
  }
  return <div className="ds-app editor-app" onKeyDown={e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s") {
      e.preventDefault();e.stopPropagation()
      if(e.shiftKey)setSavingAs(true);else void save()
    }
  }}>
    <div className="ds-bar">
      <button className="ds-button plain" title="New document" aria-label="New document" onClick={()=>openEditor("",directory)}><FilePlus2/></button>
      <button className="ds-button plain" title="Open Files" aria-label="Open Files" onClick={()=>void import("./Files").then(m=>m.openFiles(path?parentPath(path):directory))}><Folder/></button>
      <button className="ds-button primary" disabled={loading||!loaded} onClick={()=>void save()}><Save/>Save</button>
      <button className="ds-button plain" disabled={loading||!loaded} onClick={()=>setSavingAs(!savingAs)}>Save as…</button>
      <span className="ds-space"/>
      {/\.(?:sh|py|m?js)$/.test(path)&&<button className="ds-button" onClick={()=>void run()} disabled={loading||!loaded}><Play/>Run</button>}
      <button className="ds-button plain" title="Wrap text" aria-label="Wrap text" aria-pressed={wrap} onClick={()=>setWrap(!wrap)}><WrapText/></button>
      <button className="ds-button plain" title="Download a copy" aria-label="Download a copy" disabled={!loaded} onClick={()=>download(file(),path?baseName(path):"Untitled.txt")}><Download/></button>
    </div>
    {savingAs&&<form className="ds-bar" onSubmit={e=>{e.preventDefault();if(draft)void save(resolvePath(draft,directory))}}>
      <input autoFocus className="ds-input ds-space" value={draft} aria-label="Save path" required onFocus={e=>{const v=e.target.value;e.target.setSelectionRange(v.lastIndexOf("/")+1,v.lastIndexOf(".")>v.lastIndexOf("/")?v.lastIndexOf("."):v.length)}} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")setSavingAs(false)}}/>
      <button className="ds-button primary" disabled={loading}>Save file</button>
      <button className="ds-button plain" type="button" onClick={()=>setSavingAs(false)}>Cancel</button>
    </form>}
    <Alert error={error} retry={!loaded?()=>void load():undefined}/>
    {loaded?<textarea className="ds-text" ref={el} spellCheck={false} autoCapitalize="off" autoCorrect="off" readOnly={loading} wrap={wrap?"soft":"off"}
      onKeyDown={e=>{
        if(e.key==="Tab"&&!e.shiftKey&&!loading){
          e.preventDefault()
          e.currentTarget.setRangeText("  ",e.currentTarget.selectionStart,e.currentTarget.selectionEnd,"end")
          setText(e.currentTarget.value);trackCursor()
        }
      }}
      value={text} aria-label="Document text" onSelect={trackCursor} onChange={e=>{setText(e.target.value);trackCursor()}}/>:
      <div className="ds-empty">{loading?"Reading from Linux…":"Could not open this file."}</div>}
    <footer className="ds-foot ds-bar">
      <span className="ds-ellip ds-space" title={path}>{path||"Untitled"}{dirty?"  ·  Unsaved":""}</span>
      <span>Ln {cursor.line}, Col {cursor.col}</span><span className="ds-wide">UTF-8</span>
    </footer>
  </div>
}
