import {useEffect,useRef} from 'react'
import {X, Pin, Trash2, Pencil, Download, ArrowLeft, ShieldCheck} from 'lucide-react'

export default function ChatDialog({state:s,guide,model}) {
  const ref=useRef()
  const {kind,item,retry,upload}=s.modal
  const close=()=>s.setModal(null)
  useEffect(()=>{
    const el=ref.current
    el.showModal()
    return ()=>el.close()
  },[])
  const title={consent:'Share this prompt with Gemini?',setup:'Finish chat setup',options:item?.title,
    rename:'Rename conversation',delete:'Delete this conversation?',privacy:'About this chat'}[kind]
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close} className="chat-dialog">
    <div className="dialog-title"><h2 id="dialog-title">{title}</h2>
      <button className="icon" onClick={close} aria-label="Close"><X size={19}/></button></div>
    {kind==='options'&&<div className="option-list">
      <button onClick={()=>s.setModal({kind:'rename',item})}><Pencil/>Rename</button>
      <button onClick={()=>s.change(item,'pin',String(!item.pinned))}><Pin/>{item.pinned?'Unpin':'Pin'} chat</button>
      <button onClick={()=>s.change(item,'export','md')}><Download/>Export Markdown</button>
      <button onClick={()=>s.change(item,'export','json')}><Download/>Export JSON</button>
      <button className="danger" onClick={()=>s.setModal({kind:'delete',item})}><Trash2/>Delete chat</button>
    </div>}
    {kind==='rename'&&<form onSubmit={e=>{
      e.preventDefault()
      const name=new FormData(e.currentTarget).get('title').trim()
      if(name)s.change(item,'rename',name)
    }}>
      <label>Chat title<input name="title" required maxLength={160} defaultValue={item.title} autoFocus/></label>
      <button disabled={s.busy} className="primary">Save title</button>
    </form>}
    {kind==='delete'&&<>
      <p>“{item.title}” and all of its messages will be permanently deleted. This cannot be undone.</p>
      <div className="dialog-actions"><button className="secondary" onClick={close}>Cancel</button>
      <button className="primary destructive" disabled={s.busy} onClick={()=>s.change(item,'delete',item.id,true)}>Delete permanently</button></div>
    </>}
    {kind==='setup'&&<><p>Apply the chat SQL upgrade and set GEMINI_API_KEY in the server .env. Restart Python and reload this page.</p>
      <button className="primary w-full resend" onClick={()=>{close();guide()}}>Open setup guide</button></>}
    {(kind==='privacy'||kind==='consent')&&<>
      {s.context?.reference&&<details><summary>Review the selected context sent to Google</summary><pre className="context-view">{s.context.reference}</pre></details>}
      {s.context?.documents?.length>0&&<p>Share selected excerpts or images from {s.context.documents.map(d=>d.original_name).join(', ')}.</p>}
      {upload&&<p className="upload-note">This request includes <strong>{upload}</strong>.</p>}
      <p>Replies use <strong>{model}</strong>. Your prompt, recent chat context and any attached file go to Google. Free-tier data may be used to improve Google products. Keep sensitive information out of chat.</p>
      <p>Supabase stores messages and file names. Attachments are sent for one turn. Enabled personal memory adds approved facts to your prompts. Review each proposed action before it runs. Files and references cannot call tools.</p>
      {kind==='consent'?<>
        <p>Allow text chat for this tab. Each attachment needs separate approval.</p>
        <div className="dialog-actions"><button className="secondary" onClick={close}>Cancel</button>
        <button className="primary" onClick={()=>s.send(retry,true)}><ShieldCheck size={17}/>Allow and send</button></div>
      </>:<button className="secondary w-full resend" onClick={close}><ArrowLeft size={16}/>Back to chat</button>}
    </>}
  </dialog>
}
