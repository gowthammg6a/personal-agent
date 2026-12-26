import {useEffect, useRef, useState} from 'react'
import {ArrowUpRight, Check, Copy, X} from 'lucide-react'
import {api} from '../services/api'

export function Guide({close,upgraded,configured,complete,hosted,missing,issue}) {
  const dialog = useRef()
  const [info, setInfo] = useState('')
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  },[])
  async function copy(chat) {
    const desk=chat==="desk"
    try {
      const sql = await api(desk?'migration?workspace=true':chat?'migration?chat=true':'migration', {text:true})
      if (!sql.includes(desk?'public.pa_board':chat?'public.pa_chat_begin':'create table public.profiles')) throw Error()
      await navigator.clipboard.writeText(sql)
      setInfo(desk?'desk':chat?'upgrade':'base')
    } catch {
      setInfo('Open the SQL file in supabase/migrations and copy it manually.')
    }
  }
  return <dialog ref={dialog} onCancel={close} aria-labelledby="guide-title">
    <header className="flex items-center justify-between">
      <h2 id="guide-title">Setup guide</h2>
      <button className="icon" aria-label="Close guide" onClick={close}><X size={19}/></button>
    </header>
    <ol>
      {issue ? <li><strong>Check /api/setup ({issue})</strong>
        <p>Open <a href="/api/health" target="_blank" rel="noreferrer">/api/health</a> in a new tab. A running server returns JSON with a status of ok.</p>
        <p>{issue==='HTTP 404' ? 'Check that the production commit includes api/agent.py and vercel.json at the project root. In Vercel, use the repository root and confirm that the Python function appears in the deployment.' : 'Review the runtime logs for /api/setup in the production deployment. If the request timed out, try Recheck once.'}</p>
        <p>Wait for the API to respond before changing your database.</p>
      </li> : <>
      {hosted && <li><strong>Configure the Vercel project</strong>
        <p>In Settings → Environment Variables, add <code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code> (publishable), <code>GEMINI_API_KEY</code> and <code>OAUTH_ENCRYPTION_KEY</code> for Production. Use your existing Supabase project. See docs/VERCEL.md for private access and Google settings.</p>
        <p>For a private agent, set <code>ALLOWED_USER_IDS</code> to your user UID from Supabase Authentication. Remove any localhost overrides. Redeploy and run the checks again. Keep all secrets out of chat.</p>
      </li>}
      {!missing && !configured && <li><strong>Set up the base database</strong>
        <p>For a fresh project, open the <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase dashboard <ArrowUpRight size={14}/></a> and run the base SQL once in SQL Editor. Skip this if you ran Phase 1.</p>
        <button className="secondary small" onClick={()=>copy(false)}><Copy size={15}/>{info==='base'?'Base SQL copied':'Copy migration SQL'}</button>
      </li>}
      {!missing && !upgraded && <li><strong>Enable conversation history</strong>
        <p>After Phase 1, paste this upgrade into a new SQL Editor query in the same project. Run it and refresh this page. Existing accounts are preserved.</p>
        <button className="secondary small" onClick={()=>copy(true)}><Copy size={15}/>{info==='upgrade'?'Chat SQL copied':'Copy chat SQL'}</button>
      </li>}
      {!missing && !complete&&<li><strong>Unlock the workspace</strong>
        <p>After the chat upgrade, review this SQL in a new query in the same project. Run it once and refresh the app. It adds the workspace functions for phases 4–12.</p>
        <button className="secondary small" onClick={()=>copy('desk')}><Copy size={15}/>{info==='desk'?'Workspace SQL copied':'Copy workspace SQL'}</button>
      </li>}
      {info.length>10 && <p role="status">{info}</p>}
      {!hosted && <><li><strong>Configure Gemini</strong>
        <p>Get a key from <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer">Google AI Studio <ArrowUpRight size={14}/></a> using a free-tier project. Set <code>GEMINI_API_KEY</code> in the server <code>.env</code> and restart Python. Never paste a key into chat.</p>
      </li>
      <li><strong>Set the local connection</strong>
        <p>In the project root, copy <code>.env.example</code> to <code>.env</code> if needed. Set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> using your project URL and publishable key. Keep secret keys out of these fields.</p>
      </li></>}
      <li><strong>Verify the connection</strong>
        <p>Enable Email in Auth. Google sign-in appears when you enable its provider. Allow <code>{location.origin}/</code> and <code>{location.origin}/?reset=1</code> as redirects. {hosted?"Open the production URL and recheck.":"Restart FastAPI and run the checks again."}</p>
      </li>
      </>}
    </ol>
    <button className="primary w-full" onClick={close}>Back to workspace</button>
  </dialog>
}
