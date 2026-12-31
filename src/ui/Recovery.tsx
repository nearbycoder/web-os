import { KW } from "@uk/kw.ts"
import { useRecovery, setRecovery, saveWorkspace } from "../session/workspace.ts"
import { openApp } from "../apps/registry.ts"

export function RecoveryOptions(){
  const status=useRecovery()
  const message=status.place==="temporary"?"Temporary disk. Reopen your saved disk before starting work.":
    !status.enabled?"Automatic desktop recovery is off.":status.place==="none"?"Storage is unavailable. Save a backup before closing.":
    status.place==="tab"?"Recovery is available only while this tab stays open.":status.updated?
    "Saved on this device at "+new Date(status.updated).toLocaleTimeString()+".":"Waiting for the Linux desktop."
  async function change(){
    if(status.enabled&&!await KW.ui!.ask({title:"Turn off desktop recovery?",msg:"This clears the saved window layout and unsaved recovery drafts on this browser. Open windows and files on the Linux disk stay in place.",ok:"Turn off",cancel:"Cancel"}))return
    await setRecovery(!status.enabled)
  }
  return <fieldset className="flex flex-col gap-2" id="dusk-recovery">
    <legend className="mb-1.5 text-[11.5px] text-faint">Desktop recovery</legend>
    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={status.enabled} onChange={()=>void change()}/>Reopen windows after refresh</label>
    <small className="text-[11.5px] text-faint">Restores folders, app windows, layout and unsaved text. Choose Reopen to restart a graphical Linux app. Shell tabs start fresh. Suspend Linux to preserve live processes.</small>
    <small className="text-[11.5px] text-muted" role="status">{message}</small>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded-md bg-ink/10 px-3 py-1.5 text-xs hover:bg-ink/20" disabled={!status.ready||!status.enabled||status.place==="temporary"} onClick={()=>void saveWorkspace().then(()=>KW.sync?.()).then(ok=>KW.ui?.toast(ok?"Linux disk synced.":"Could not confirm the disk save."))}>Save now</button>
      <button type="button" className="rounded-md bg-ink/10 px-3 py-1.5 text-xs hover:bg-ink/20" onClick={()=>openApp("access")}>Remote Access</button>
    </div>
  </fieldset>
}
