import {useEffect,useRef,useState} from 'react'
import {X,Check,ShieldCheck,LoaderCircle,ExternalLink} from 'lucide-react'
import {label,india,today,dateText} from '../services/desk'

const forms={
  tasks:'title details? category priority due_at? recurrence_rule',
  personal_memories:'content category',notes:'title body tags? pinned',
  automations:'name kind next_run_at recurrence_rule enabled',
  reminders:'title remind_at recurrence_rule enabled',
  expenses:'amount category spent_on memo?',incomes:'amount source received_on memo?',
  budgets:'category amount month_start',savings_goals:'title target saved target_date?',
  search_emails:'query?',read_email:'message_id',reply_email:'message_id body',forward_email:'message_id to body?',
  send_email:'to subject body',create_email_draft:'to subject body',get_calendar_events:'day?',
  create_calendar_event:'title start end description? attendees?',update_calendar_event:'event_id title start end description?',
  delete_calendar_event:'event_id',search_drive:'query?',read_drive:'file_id',upload_drive:'name body',
  search_web:'query',get_weather:'city',delete_account:'verify',quiz:'topic'
}
const singular={tasks:'task',notes:'note',reminders:'reminder',automations:'automation',personal_memories:'memory',
  expenses:'expense',incomes:'income',savings_goals:'savings goal',budgets:'monthly budget'}
const options={
  priority:[['1','High'],['2','Normal'],['3','Low']],recurrence_rule:['once','daily','weekly','monthly'],
  kind:['task_summary','expense_report','meeting_alert','reminder']
}
const limits={title:200,content:4000,details:4000,body:12000,category:80,source:100,name:150,subject:200,query:300,description:2000,memo:1000,topic:200}
const captions={remind_at:'Remind me at',due_at:'Deadline',recurrence_rule:'Repeat',kind:'Report or alert',month_start:'Month',
  verify:'Type DELETE MY ACCOUNT',body:'Text',tags:'Tags, separated by commas',enabled:'Active',attendees:'Guests, separated by commas',
  name:'Name',to:'Recipient',content:'What should I remember?',next_run_at:'First run',topic:'Topic for 5 practice questions'}
function type(k) {
  if(['start','end','due_at','remind_at','next_run_at'].includes(k))return 'datetime-local'
  if(['day','spent_on','received_on','target_date'].includes(k))return 'date'
  if(['amount','target','saved'].includes(k))return 'number'
  if(['pinned','enabled'].includes(k))return 'checkbox'
  return {month_start:'month',to:'email'}[k]||'text'
}
function Form({d,m}) {
  const {kind,row,initial}=m
  const list=forms[kind].split(' ')
  const values={enabled:true,category:kind==='tasks'?'Personal':kind==='personal_memories'?'Preference':'',priority:2,
    kind:'task_summary',recurrence_rule:'once',spent_on:today(),received_on:today(),month_start:today().slice(0,7),
    saved:0,...initial,...row}
  function submit(e) {
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const args={}
    for(const spec of list){
      const key=spec.replace('?','')
      let value=f.get(key)
      if(type(key)==='checkbox')value=f.has(key)
      else if(key==='tags')value=value.split(',').map(x=>x.trim()).filter(Boolean)
      else if(!value&&spec.endsWith('?')){
        if(row&&['due_at','target_date','memo','details'].includes(key))value=null
        else continue
      }else if(type(key)==='datetime-local')value+=':00+05:30'
      else if(key==='month_start')value+='-01'
      args[key]=value
    }
    if(singular[kind])d.record(kind,row,args)
    else if(kind==='quiz')d.run(async()=>{
      const result=await d.api('/quiz',{...args,share_with_gemini:true})
      d.show({type:'quiz',topic:args.topic,...result})
    })
    else d.review(kind,args)
  }
  return <form className="desk-form" onSubmit={submit}>
    {list.map(spec=>{
      const key=spec.replace('?',''),t=type(key)
      const optional=spec.endsWith('?')
      let value=values[key]??''
      if(value&&t==='datetime-local')value=india(value)
      if(t==='month')value=value.slice(0,7)
      if(key==='tags'&&Array.isArray(value))value=value.join(', ')
      const title=captions[key]||label(key)
      return <label key={key} className={t==='checkbox'?'inline-field':''}>
        {title}{t==='datetime-local'?' (IST)':t==='number'?' (₹)':''}{optional&&<small> Optional</small>}
        {options[key]?<select name={key} defaultValue={value||options[key][0]}>{options[key].map(o=>Array.isArray(o)?
          <option key={o[0]} value={o[0]}>{o[1]}</option>:<option key={o} value={o}>{label(o)}</option>)}</select>:
          ['body','content','details','description','memo'].includes(key)?
          <textarea name={key} required={!optional} maxLength={limits[key]} defaultValue={value} rows={key==='body'?5:3}/>:
          t==='checkbox'?<input type="checkbox" name={key} defaultChecked={!!value}/>:
          <input type={t} name={key} required={!optional} defaultValue={value} maxLength={limits[key]||500} min={t==='number'?(key==='saved'?0:0.01):undefined} step={t==='number'?'0.01':undefined}/>}
      </label>
    })}
    {kind==='quiz'&&<p>Your topic goes to Gemini. AI-generated answers can contain mistakes.</p>}
    {kind==='personal_memories'&&<p>When memory is on, relevant facts may be shared with Gemini. Keep secrets out.</p>}
    {kind==='delete_account'&&<p>This permanently deletes your account, history and all records. Export a copy first.</p>}
    <button className="primary" disabled={d.busy}>{d.busy?<LoaderCircle className="spin" size={18}/>:kind==='quiz'?'Share topic & generate quiz':'Review'}</button>
  </form>
}
function Result({value,depth=0,links=false}){
  if(value==null||value==='')return <span>—</span>
  if(links&&typeof value==='string'&&/^https?:\/\/[^\s]+$/i.test(value))return <a href={value} rel="noreferrer noopener" target="_blank">{value} <ExternalLink size={13}/></a>
  if(typeof value!=='object')return <span>{String(value)}</span>
  if(!Object.keys(value).length)return <span>No results</span>
  if(Array.isArray(value))return <div>{value.map((x,i)=><div className="result-block" key={i}><Result value={x} links={links} depth={depth+1}/></div>)}</div>
  return <dl className="receipt">{Object.entries(value).map(([k,v])=><div key={k}><dt>{label(k)}</dt><dd><Result value={v} links={links} depth={depth+1}/></dd></div>)}</dl>
}
function Quiz({d,m}){
  const [answers,mark]=useState({})
  const all=m.questions.length
  const score=m.questions.filter((q,i)=>answers[i]===q.correct).length
  return <div className="quiz"><p>{m.topic} · {Object.keys(answers).length} of {all} answered</p>
    {m.questions.map((q,i)=><section key={i}><strong>{i+1}. {q.question}</strong>
      {q.choices.map((v,n)=><button key={n} disabled={i in answers} className={i in answers?(n===q.correct?'right':n===answers[i]?'wrong':''):''} onClick={()=>mark({...answers,[i]:n})}>{v}</button>)}
      {i in answers&&<p>{q.explanation}</p>}
    </section>)}
    {Object.keys(answers).length===all&&<button className="primary" onClick={()=>d.form('notes',null,{title:'Quiz • '+m.topic.slice(0,170),body:'Score '+score+'/'+all+'\n'+m.questions.map((q,i)=>q.question+'\n'+q.choices[q.correct]).join('\n\n'),tags:['study','quiz']})}>Save score {score}/{all} to notes</button>}
  </div>
}
export default function DeskDialog({d,s}){
  const m=d.modal,ref=useRef(),p=m.plan,review=m.type==='decision'
  const close=()=>{if(d.busy)return;d.warn('');if(review)d.decide(false);else d.show(null)}
  useEffect(()=>{
    const dialog=ref.current
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  useEffect(()=>{ref.current.scrollTop=0},[m])
  const title=m.type==='form'?(singular[m.kind]?(m.row?'Edit ':'Add ')+singular[m.kind]:label(m.kind)):review?'Review action':
    m.type==='quiz'?'Practice quiz':m.name?label(m.name):'Result'
  const dangerous=p?.action==='delete'||['delete_account','delete_calendar_event','disconnect'].includes(p?.tool)
  const r=m.result||{}
  return <dialog ref={ref} className="desk-dialog" onCancel={e=>{e.preventDefault();close()}} aria-labelledby="desk-title">
    <div className="dialog-title"><h2 id="desk-title">{title}</h2><button className="icon" aria-label="Close" onClick={close} disabled={d.busy}><X size={20}/></button></div>
    {d.error&&<p className="notice bad" role="alert">{d.error}</p>}
    {m.type==='form'&&<Form d={d} m={m} key={m.kind}/>}
    {m.type==='quiz'&&<Quiz m={m} d={d}/>}
    {review&&<>
      <p><ShieldCheck size={15} style={{display:'inline'}}/> Review every detail. This approval expires in five minutes.</p>
      <div className="review-name">{p.kind?label(p.action)+' · '+label(p.kind):label(p.tool)}</div>
      {p.target&&<p>{p.target}</p>}
      {p.tool.includes('calendar_event')&&p.tool!=='get_calendar_events'&&<p>Google Calendar may email guests about this change.</p>}
      {['reply_email','forward_email','send_email'].includes(p.tool)&&<p>This sends a real message from the linked Gmail account. Attachments are excluded.</p>}
      {p.tool==='disconnect'&&<p>The app will remove its locally stored permission. Review third-party access in Google to revoke the provider grant.</p>}
      {p.kind==='user_settings'&&p.args.memory_enabled&&<p>Up to six approved memories may be sent with future prompts. Disable this in Personal memory at any time.</p>}
      {Object.keys(p.args).length>0&&<Result value={p.args}/>}
      {dangerous&&<p className="bad">This change cannot be undone from this screen.</p>}
      <div className="dialog-actions"><button className="secondary" disabled={d.busy} onClick={close}>Cancel</button>
        <button className={'primary '+(dangerous?'destructive':'')} disabled={d.busy||s.sending} onClick={()=>d.decide(true)}><Check size={17}/>{dangerous?'Confirm':'Approve'}</button></div>
    </>}
    {m.type==='result'&&<>
      <Result value={r} links={m.name==="search_web"||m.name==="get_weather"||m.name?.includes("calendar")||m.name?.includes("drive")}/>
      <div className="shortcuts">
        {r.emails?.map(x=><button key={x.message_id} onClick={()=>d.review('read_email',{message_id:x.message_id})}>Read {x.subject||'email'}</button>)}
        {r.files?.map(x=><button key={x.id} onClick={()=>d.review('read_drive',{file_id:x.id})}>Read {x.name}</button>)}
        {m.name==='read_email'&&<><button onClick={()=>d.form('reply_email',null,{message_id:r.id})}>Reply</button><button onClick={()=>d.form('forward_email',null,{message_id:r.id})}>Forward text</button></>}
        {r.events?.map(x=><div className="line" key={x.event_id}><button onClick={()=>d.form('update_calendar_event',null,x)}>Edit {x.title}</button>
          <button onClick={()=>d.review('delete_calendar_event',{event_id:x.event_id})}>Delete {x.title}</button>
          <button onClick={()=>d.form('reminders',null,{title:x.title,remind_at:new Date(Date.parse(x.start)-900000).toISOString()})}>Remind 15 min before</button></div>)}
        {r.document_id&&<button onClick={()=>d.ask(r.question,'general',null,[{id:r.document_id,original_name:r.extracts?.[0]?.[1]}])}>Ask about document</button>}
        {!r.result&&!r.deleted&&<button onClick={()=>d.ask('Summarize these results. Preserve visible sources and dates.','general',JSON.stringify(r,null,2))}>Prepare summary in chat</button>}
      </div>
    </>}
  </dialog>
}
