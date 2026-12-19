import {ArrowRight, CircleCheck, Database, Fingerprint, LoaderCircle, RefreshCw, Server} from 'lucide-react'

function Row({icon:Icon, title, description, state}) {
  const label = {ready:'Ready', missing:'Setup needed', error:'Check failed', waiting:'Waiting', loading:'Checking'}
  return <div className="row">
    <span className="tile"><Icon size={20} strokeWidth={1.65}/></span>
    <div className="flex-1 min-w-0"><h3>{title}</h3><p>{description}</p></div>
    <span className={'pill '+state}>{state==='ready'?<CircleCheck size={13}/>:<i/>}{label[state]}</span>
  </div>
}

export default function Setup({status:s, check, guide, next}) {
  const state = s.loading?'loading':!s.online?'waiting':null
  return <>
    <div className="eyebrow"><span/>Personal Agent</div>
    <h1>Workspace setup</h1>
    <p className="sub">{s.ready?'Your services are ready. Sign in to verify your profile.':'Check your services before signing in.'}</p>
    <div className="rows" aria-live="polite" aria-busy={!!s.loading}>
      <Row icon={Server} title="FastAPI" description={s.online===false?'Start the Python server.':'Application server'}
        state={s.loading?'loading':s.online?'ready':'error'}/>
      <Row icon={Fingerprint} title="Supabase Auth" description={s.auth?.state==='error'?s.auth.detail:'Identity and sign-in'}
        state={state || s.auth?.state}/>
      <Row icon={Database} title="PostgreSQL" description={s.schema?.state==='error'?s.schema.detail:'Workspace database'}
        state={state || s.schema?.state}/>
    </div>
    {s.ready&&(!s.chat_ready||!s.desk_ready||!s.ai_configured)&&<button className="setup-tip" onClick={guide}>
      {!s.chat_ready?'Copy chat SQL to upgrade Phase 1 →':!s.desk_ready?'Copy workspace SQL to unlock tools →':'Configure your Gemini key →'}</button>}
    <div className="actions flex gap-3">
      <button disabled={!!s.loading} className="primary flex-1" onClick={s.ready?next:guide}>
        {s.ready?'Continue':s.online?'Set up Supabase':'View setup guide'} <ArrowRight size={17}/>
      </button>
      <button className="secondary" onClick={check} disabled={!!s.loading}>
        {s.loading?<LoaderCircle size={16} className="spin"/>:<RefreshCw size={15}/>} {s.loading?'Checking':'Recheck'}
      </button>
    </div>
    <p className="checked" role="status">{s.loading?'Running connection checks…':s.checked?'Last checked at '+s.checked.toLocaleTimeString('en-IN',{timeZone:s.timezone||'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit'}):''}</p>
  </>
}
