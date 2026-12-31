import { Plus, SquareTerminal, X, Minus, Maximize2 } from "lucide-react"
import type { ThemeModule, WindowTitleProps } from "@uk/themes/types.ts"
import { wm } from "@uk/wm.ts"
import { newTerminal } from "@uk/terminals.ts"
import { useTermTabs } from "@uk/termtabs.ts"
import { TopBar } from "./TopBar"
import "./shell.css"

function WindowTitle({win,closable,compact,fixed,onTitleDown}:WindowTitleProps) {
  const tabs=useTermTabs(s=>s.windows.find(w=>w.id===win.id))
  const tid=win.id
  const many=tabs&&tabs.tabs.length>1
  const close=()=>closable?wm.close(tid):wm.minimize(tid)
  const terminal=win.appId==="terminal"
  return <>
    <header className={`dusk-title ${compact?"wm-strip":"wm-title"}`} onMouseDown={e=>e.preventDefault()} onPointerDown={onTitleDown}>
      <div className="dusk-lights">
        <button title={closable?"Close":"Hide console"} aria-label={closable?"Close":"Hide console"} onClick={close}><X/></button>
        {!compact&&<><button title="Minimize" aria-label="Minimize" onClick={()=>wm.minimize(tid)}><Minus/></button>
        <button disabled={fixed} title={win.maximized?"Restore":"Maximize"} aria-label={win.maximized?"Restore":"Maximize"} onClick={()=>wm.maximize(tid)}><Maximize2/></button></>}
      </div>
      <span className="dusk-caption">
        {terminal&&<SquareTerminal size={15}/>}
        <span>{terminal&&tid==="terminal-1"&&!many?"Terminal — ~":win.title}</span>
      </span>
      {terminal?<button className="dusk-newtab" title="New terminal tab" aria-label="New terminal tab" onClick={()=>newTerminal(tid)}><Plus size={17}/></button>:null}
    </header>
    {win.titleContent&&<div className="dusk-tabs" hidden={!many}>{win.titleContent}</div>}
  </>
}
export const theme: ThemeModule = {parts:{TopBar,WindowTitle}}
