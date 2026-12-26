import {useEffect,useRef,useState} from 'react'
import {ListChecks,AlarmClock,NotebookPen,Wallet,BookOpen,Brain,FileText,AudioLines,Blocks,Settings,
  Bell,Plus,Pencil,Trash2,RefreshCw,Check,ArrowRight,LoaderCircle,CalendarDays,Download,Upload,FileSearch,
  Pin,CheckCircle2,Clock,Mail,HardDrive,CloudSun,Globe,Play,Pause,ChevronRight,Mic,Square,Volume2,Sparkles} from 'lucide-react'
import {today,india,dateText,label,inr,csvCell} from '../services/desk'
import DeskDialog from '../components/DeskForms'
import Orb from '../components/Orb'
import './desk.css'

export {DeskDialog}
export const sections={
  voice:['Voice assistant',AudioLines,'Talk or type. Check the text before sending.'],
  plugins:['Plugins',Blocks,'Choose which services your agent can access.'],
  tasks:['Tasks',ListChecks,'Plan your day and track what’s done.'],
  automations:['Automations',AlarmClock,'Reminders and scheduled reports in India time.'],
  documents:['Documents',FileText,'Ask questions, compare files and check the sources.'],
  notes:['Smart notes',NotebookPen,'Search, organize and reuse ideas.'],
  finance:['Finance',Wallet,'Track income and spending in Indian rupees.'],
  study:['Study',BookOpen,'Plan revision and practise with a quiz.'],
  memory:['Personal memory',Brain,'Decide which details can follow you into a new chat.'],
  settings:['Settings',Settings,'Control your workspace, preferences and data.'],
  inbox:['Notifications',Bell,'Reminders and reports from your workspace.']
}
export function DeskNav({d,s}){
  return <nav className="desk-nav" aria-label="Workspace">
    {Object.entries(sections).filter(([k])=>k!=='inbox').map(([k,[name,Icon]])=>
    <button key={k} className={'nav-row '+(d.page===k?'current':'')} disabled={s.locked||d.busy} onClick={()=>d.go(k)}>
      <Icon size={17}/>{name}{k==='plugins'&&d.active.length>0&&<span>{d.active.length}</span>}</button>)}
  </nav>
}
function Buttons({d,kind,row,children}){
  return <div className="line">
    {children}
    {kind!=='documents'&&<button className="mini" title="Edit" aria-label={'Edit '+(row.title||kind)} onClick={()=>d.form(kind,row)}><Pencil size={15}/></button>}
    <button className="mini danger" title="Delete" aria-label={'Delete '+(row.title||kind)} onClick={()=>d.record(kind,row,{},true)}><Trash2 size={15}/></button>
  </div>
}
function Add({d,kind,title,initial}){
  return <button className="primary compact" onClick={()=>d.form(kind,null,initial)}><Plus size={17}/>{title}</button>
}
function Empty({children}){
  return <div className="blank">{children}</div>
}
function Stats({items}){
  return <div className="stats">{items.map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
}
function Tabs({value,set,items}){
  return <div className="filters">{items.map(i=><button key={i} aria-pressed={i===value} onClick={()=>set(i)}>{label(i)}</button>)}</div>
}
function taskFields(row,patch){
  const {title,details,category,priority,due_at,recurrence_rule}=row
  return {title,details,category,priority,due_at,recurrence_rule:recurrence_rule||'once',...patch}
}
function Tasks({d,study=false}){
  const [filter,set]=useState('all')
  const list=(d.data.tasks||[]).filter(t=>!study||t.category.toLowerCase()==='study')
  const complete=list.filter(t=>t.completed_at).length
  const due=t=>t.due_at&&india(t.due_at).slice(0,10)===today()&&!t.completed_at
  const overdue=t=>t.due_at&&!t.completed_at&&Date.parse(t.due_at)<Date.now()
  const visible=list.filter(t=>filter==='all'||(filter==='today'?due(t):filter==='pending'?!t.completed_at:filter==='overdue'?overdue(t):t.completed_at))
    .sort((a,b)=>Number(!!a.completed_at)-Number(!!b.completed_at)||a.priority-b.priority||(Date.parse(a.due_at)||Infinity)-(Date.parse(b.due_at)||Infinity))
  const reference=JSON.stringify(list.filter(t=>!t.completed_at).map(({title,due_at,priority,category})=>({title,due_at,priority,category})))
  return <>
    <Stats items={[['Due today',list.filter(due).length],['Open',list.length-complete],['Completed',complete+' / '+list.length]]}/>
    <div className="progress"><i style={{width:(complete*100/(list.length||1))+'%'}}/></div>
    <div className="line main-actions"><Add d={d} kind="tasks" title={study?'Revision task':'New task'} initial={study?{category:'Study'}:{}}/>
      <button className="secondary compact" onClick={()=>d.ask(study?'Build my revision timetable around these study tasks. Ask about my exam dates and free time first.':'Plan today around these tasks. Ask about my available time first.',study?'study':'productivity',reference)}><Sparkles size={16}/>{study?'Revision timetable':'Plan my day'}</button>
    </div>
    <Tabs value={filter} set={set} items={['all','today','pending','overdue','completed']}/>
    {!visible.length&&<Empty>{study?'Add a study task to track your revision.':'No tasks in this view.'}</Empty>}
    {visible.map(t=><div className="row-card" key={t.id}>
      <button aria-label={(t.completed_at?'Reopen ':'Complete ')+t.title} className={'checker '+(t.completed_at?'checked':'')} onClick={()=>
        d.record('tasks',t,taskFields(t,{completed_at:t.completed_at?null:new Date().toISOString()}))}>{t.completed_at&&<Check size={15}/>}</button>
      <div className="grow"><strong className={t.completed_at?'strike':''}>{t.title}</strong>
        {t.details&&<p>{t.details}</p>}<small><span className={'p'+t.priority}>{['','High','Normal','Low'][t.priority]}</span> · {t.category}
        {t.due_at&&<span className={overdue(t)?'bad':''}> · {dateText(t.due_at)}</span>}{t.recurrence_rule&&t.recurrence_rule!=='once'&&' · '+t.recurrence_rule}</small></div>
      <Buttons d={d} kind="tasks" row={t}/>
    </div>)}
  </>
}
function Toggle({title,desc,value,onClick}){
  return <div className="row-card"><div className="grow"><strong>{title}</strong><p>{desc}</p></div>
    <button className="switch" role="switch" aria-label={title} aria-checked={!!value} onClick={onClick}><i/></button></div>
}
function Notes({d,memory=false,study=false}){
  const [query,set]=useState('')
  const kind=memory?'personal_memories':'notes'
  const visible=(d.data[kind]||[]).filter(x=>(!study||x.tags.includes('study'))&&
    [x.content,x.body,x.title,x.category,x.tags].join(' ').toLowerCase().includes(query.toLowerCase())).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
  return <>
    {memory&&<Toggle title="Use approved memories" desc="When enabled, Gemini can suggest facts for review and receive up to six relevant facts with each request. Switching off keeps your list." value={d.prefs.memory_enabled}
      onClick={()=>d.record('user_settings',d.prefs,{memory_enabled:!d.prefs.memory_enabled})}/>}
    <div className="line main-actions"><input type="search" aria-label="Find entries" placeholder={memory?'Search memories':'Search titles, tags and notes'} value={query} onChange={e=>set(e.target.value)}/>
      <Add d={d} kind={kind} title={memory?'Add memory':study?'Study note':'New note'} initial={study?{tags:['study']}:null}/></div>
    {!visible.length&&<Empty>{memory?'Save a preference, goal or routine to get started.':'No matching notes.'}</Empty>}
    <div className="shelf">{visible.map(x=><section className="surface" key={x.id}>
      <div className="line"><small className="grow">{x.category||x.tags.join(' · ')||'Note'}</small><Buttons d={d} row={x} kind={kind}>
        {!memory&&<button className={'mini '+(x.pinned?'accent':'')} title="Pin" onClick={()=>d.record('notes',x,{title:x.title,body:x.body,tags:x.tags,pinned:!x.pinned})}><Pin size={15}/></button>}
      </Buttons></div>
      {!memory&&<h3>{x.title}</h3>}<p className="multiline">{x.body||x.content}</p>
      <small>{dateText(x.updated_at)}</small>
      {!memory&&<button className="textbtn accent" onClick={()=>d.ask('Explain and summarize this note.','study',x.body)}>Ask about note <ArrowRight size={14}/></button>}
    </section>)}</div>
  </>
}
function Automations({d}){
  const groups=['reminders','automations']
  const jobs=groups.flatMap(kind=>(d.data[kind]||[]).map(x=>({...x,collection:kind}))).sort((a,b)=>Number(b.enabled)-Number(a.enabled))
  function pause(x){
    const a=x.collection==='reminders'?{title:x.title,remind_at:x.remind_at}:{name:x.name,kind:x.kind,next_run_at:x.next_run_at}
    if(!x.enabled&&Date.parse(x.remind_at||x.next_run_at)<=Date.now())return d.form(x.collection,{...x,enabled:true})
    d.record(x.collection,x,{...a,enabled:!x.enabled,recurrence_rule:x.recurrence_rule||'once'})
  }
  return <>
    <div className="line main-actions"><Add d={d} kind="reminders" title="New reminder"/>
      <Add d={d} kind="automations" title="Daily tasks" initial={{kind:'task_summary',name:'Daily task summary',recurrence_rule:'daily'}}/>
      <Add d={d} kind="automations" title="Weekly spending" initial={{kind:'expense_report',name:'Weekly expense report',recurrence_rule:'weekly'}}/></div>
    <p>Delivered to Notifications. The app checks every minute while signed in. Enable the optional Supabase Cron job for delivery to your inbox while the app is closed.</p>
    <h2>Schedule</h2>
    {!jobs.length&&<Empty>Add a reminder or a recurring report.</Empty>}
    {jobs.map(x=><div className="row-card" key={x.id}><Clock size={19}/><div className="grow">
      <strong>{x.title||x.name}</strong><p>{x.enabled?'Scheduled':x.last_fired_at?'Delivered':'Inactive'} · {dateText(x.remind_at||x.next_run_at)} · {x.recurrence_rule||'once'}</p>
    </div><Buttons d={d} kind={x.collection} row={x}><button className="mini" title={x.enabled?'Pause':'Resume'} onClick={()=>pause(x)}>{x.enabled?<Pause size={16}/>:<Play size={16}/>}</button></Buttons></div>)}
    <h2>Run history</h2>
    {(d.data.automation_runs||[]).map(x=><div className="row-card" key={x.id}><div className="grow">{x.label}<p>{dateText(x.scheduled_at)}</p></div>
      <span className={x.status==='failed'?'bad':'accent'}>{label(x.status)} {x.error_code}</span></div>)}
    {!d.data.automation_runs?.length&&<Empty>Scheduled report results will appear here.</Empty>}
  </>
}
function Finance({d}){
  const [month,choose]=useState(today().slice(0,7))
  const [tab,set]=useState('expenses')
  const dated=(k,col)=> (d.data[k]||[]).filter(x=>x[col].startsWith(month))
  const groups={expenses:dated('expenses','spent_on'),incomes:dated('incomes','received_on'),budgets:dated('budgets','month_start'),savings_goals:d.data.savings_goals||[]}
  const sum=list=>list.reduce((val,r)=>val+Math.round(100*Number(r.amount)),0)/100
  const earned=sum(groups.incomes),spent=sum(groups.expenses)
  const cats=[...new Set([...groups.expenses,...groups.budgets].map(x=>x.category))]
  const report=cats.map(category=>({category,spent:sum(groups.expenses.filter(x=>x.category===category)),budget:groups.budgets.find(x=>x.category===category)?.amount}))
  function csv(){
    const rows=[['Type','Date','Category or source','Amount INR','Memo']]
    for(const key of ['expenses','incomes','budgets'])for(const x of groups[key])rows.push([key,x.spent_on||x.received_on||x.month_start,x.source||x.category,x.amount,x.memo])
    rows.push(['Balance',month,'',((earned-spent).toFixed(2)),''])
    d.save('Finance-'+month+'.csv','\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8')
  }
  const initial={month_start:month+'-01',spent_on:month===today().slice(0,7)?today():month+'-01',received_on:month===today().slice(0,7)?today():month+'-01'}
  return <>
    <div className="line main-actions"><input type="month" aria-label="Report month" value={month} onChange={e=>{if(e.target.value)choose(e.target.value)}}/>
      <button className="secondary compact" onClick={csv}><Download size={15}/>CSV report</button>
      <button className="secondary compact" onClick={()=>d.ask('Review this monthly report in INR. Suggest realistic budget adjustments.','finance',JSON.stringify({month,earned,spent,report}))}><Sparkles size={16}/>Review budget</button></div>
    <Stats items={[['Income',inr(earned)],['Spent',inr(spent)],['Balance',inr(earned-spent)]]}/>
    {report.length>0&&<div className="surface">{report.map(r=><div className="budget" key={r.category}>
      <div className="line"><span className="grow">{r.category}</span><span className={r.spent>Number(r.budget)?'bad':''}>{inr(r.spent)} {r.budget!=null?' / '+inr(r.budget):' spent'}</span></div>
      <div className="progress"><i style={{width:Math.min(100,r.spent*100/(r.budget||spent||1))+'%'}}/></div>
    </div>)}</div>}
    <Tabs value={tab} set={set} items={Object.keys(groups)}/>
    <div className="line main-actions"><Add d={d} kind={tab} title={{expenses:'Expense',incomes:'Income',budgets:'Budget',savings_goals:'Savings goal'}[tab]} initial={initial}/></div>
    {!groups[tab].length&&<Empty>No entries here yet.</Empty>}
    {groups[tab].map(x=><div className="row-card" key={x.id}><div className="grow"><strong>{x.category||x.source||x.title}</strong>
      <p>{x.spent_on||x.received_on||x.month_start||x.target_date} {x.memo}</p>
      {x.target&&<div className="progress"><i style={{width:Math.min(100,x.saved*100/x.target)+'%'}}/></div>}</div>
      <span>{x.target?inr(x.saved)+' / '+inr(x.target):inr(x.amount)}</span><Buttons d={d} row={x} kind={tab}/></div>)}
  </>
}
function Study({d}){
  const [topic,write]=useState(''),[tab,set]=useState('revision')
  const notes=(d.data.notes||[]).filter(n=>n.tags?.includes('quiz'))
  return <>
    <section className="surface study-pane"><small>STUDY SESSION</small><h3>What are you learning?</h3>
      <input placeholder="For example, Python lists" aria-label="Study topic" value={topic} maxLength={200} onChange={e=>write(e.target.value)}/>
      <div className="shortcuts">
        <button onClick={()=>d.form('quiz',null,{topic})}>Take a quiz</button>
        <button onClick={()=>d.ask('Explain '+(topic||'this topic')+' step by step. Give me a worked example.','study')}>Explain a doubt</button>
        <button onClick={()=>d.ask('Create 5 practice questions on '+(topic||'my topic')+' with hints.','study')}>Practice questions</button>
        <button onClick={()=>d.ask('Help me debug my program. '+topic,'coding')}>Coding help</button>
        <button onClick={()=>d.go('documents')}>Study a file</button>
        <button onClick={()=>d.form('reminders',null,{title:'Exam • '+topic})}>Exam reminder</button>
      </div></section>
    <Tabs value={tab} set={set} items={['revision','study_notes','quiz_history']}/>
    {tab==='revision'?<Tasks d={d} study/>:tab==='study_notes'?<Notes d={d} study/>:notes.length?notes.map(n=><div className="row-card" key={n.id}>
      <div className="grow"><strong>{n.title}</strong><p>{dateText(n.created_at)}</p></div><span>{n.body.split('\n')[0]}</span></div>):<Empty>Save a quiz result to track your scores.</Empty>}
  </>
}

function Documents({d}){
  const limit=d.data.upload_mib||10
  const [ids,set]=useState([])
  const [q,write]=useState('')
  const input=useRef()
  const list=d.data.documents||[]
  const picked=list.filter(x=>ids.includes(x.id))
  const ask=text=>d.ask(text,'study',null,picked)
  function upload(e){
    const f=e.target.files[0];e.target.value=''
    if(!f)return
    if(!f.size||f.size>limit*1024*1024){d.warn('Choose a non-empty file up to '+limit+' MiB.');return}
    d.run(async()=>{
      try{await d.api('/upload?name='+encodeURIComponent(f.name),f)}
      finally{d.reload()}
    })
  }
  return <>
    <section className="surface">
      <div className="line main-actions"><div className="grow"><h3>Private files</h3><p>PDF, DOCX, TXT, CSV, PNG or JPG · {limit} MiB each</p></div>
        <input hidden type="file" accept=".pdf,.docx,.txt,.csv,.png,.jpg,.jpeg" ref={input} onChange={upload}/>
        <button className="primary compact" disabled={d.busy} onClick={()=>input.current.click()}><Upload size={16}/>Upload to Supabase</button>
      </div>
      <p>Originals and extracted text stay in your account. Select one or two files to prepare a question. Only the reviewed excerpts or images go to Gemini.</p>
    </section>
    {list.map(x=><div className={'row-card '+(ids.includes(x.id)?'selected':'')} key={x.id}>
      <label className="line grow"><input type="checkbox" checked={ids.includes(x.id)} disabled={x.status!=='ready'||(picked.length===2&&!ids.includes(x.id))}
        onChange={e=>set(e.target.checked?[...ids,x.id]:ids.filter(k=>k!==x.id))}/>
        <span>{x.original_name}<small className="block">{x.status} · {Math.ceil(x.size_bytes/1024)} KB</small></span></label>
      <Buttons kind="documents" d={d} row={x}>
        {x.status==='ready'&&<><button className="mini" title="Read extracts" onClick={()=>d.run(async()=>{
          const res=await d.api('/documents/'+x.id)
          d.show({type:'result',name:'Extracted text',result:{name:x.original_name,text:res.parts.map(p=>'['+(p.page?'Page '+p.page+' · ':'')+'Part '+p.part+'] '+p.text).join('\n\n')||'Image • select the file and ask a question.'}})
        })}><FileSearch size={16}/></button>
        <button className="mini" title="Download original" onClick={()=>d.run(async()=>d.save(x.original_name,await d.api('/documents/'+x.id+'?download=true',undefined,true)))}><Download size={16}/></button></>}
      </Buttons>
    </div>)}
    {picked.length>0&&<div className="surface"><h3>Ask about {picked.map(x=>x.original_name).join(' & ')}</h3>
      <form className="line main-actions" onSubmit={e=>{e.preventDefault();ask(q)}}><input required value={q} aria-label="Document question" placeholder="Ask a question about the selected files" onChange={e=>write(e.target.value)}/>
        <button className="primary compact">Prepare chat <ArrowRight size={16}/></button></form>
      <div className="shortcuts">{['Summarize','Translate into Tamil','Extract key details','Make study notes','Analyze CSV',...(picked.length===2?['Compare both documents']:[])].map(x=>
        <button key={x} onClick={()=>ask(x+'. Cite the supplied source labels. Mention any missing information.')}>{x}</button>)}</div></div>}
  </>
}

const plugins={
  gmail:['Gmail',Mail,'Read and search messages, create drafts, reply, forward or send text after review.','Read mail and compose messages',['search_emails','read_email','create_email_draft','send_email']],
  calendar:['Google Calendar',CalendarDays,'Check your schedule and manage meetings on your primary calendar.','Read and edit events, invite guests',['get_calendar_events','create_calendar_event']],
  drive:['Google Drive',HardDrive,'Search authorized files and upload text. Read Google Docs, Sheets and supported files.','Only files shared with or created by this app',['search_drive','read_drive','upload_drive']],
  weather:['Weather',CloudSun,'Get current conditions and a five-day forecast.','City name sent to Open-Meteo',['get_weather']],
  web_search:['Web search',Globe,'Find sources with retrieval times. Review results before summarizing.','Search query sent to ',['search_web']]
}
function Plugins({d}){
  return <>
    <div className="shelf">{Object.entries(plugins).map(([id,[name,Icon,desc,scope,actions]])=>{
      const active=d.active.includes(id)
      const google=!['weather','web_search'].includes(id)
      const ready=!google||d.data.google_ready
      return <section className={'surface plugin '+id} key={id}>
        <div className="line"><div className="plugin-logo"><Icon size={23}/></div>
          <h3 className="grow">{name}</h3><small className={active?'good':''}>{active?'Connected':ready?'Available':'Setup needed'}</small></div>
        <p>{desc}</p>
        <small>{scope}{id==='web_search'&&d.data.web_search}</small>
        {active&&ready&&<div className="shortcuts">{actions.map(key=><button key={key} onClick={()=>d.form(key)}>{label(key)}</button>)}</div>}
        <div className="line plugin-button">
          {active?<button className="textbtn" onClick={()=>d.review('disconnect',{provider:id})}>Disconnect</button>:
          ready?<button className="secondary compact" onClick={()=>d.connect(id)}>Connect <ChevronRight size={15}/></button>:
          <button className="textbtn" onClick={()=>d.show({type:'result',name:'Google setup',result:{guide:d.data.hosted?'Open docs/VERCEL.md and configure the Google keys in Vercel, then redeploy.':'Open docs/INTEGRATIONS.md in your extracted project. Set the server-only OAuth client, admin key and encryption key. Restart the app.',redirect:location.origin+'/google/callback'}})}>View setup <ArrowRight size={14}/></button>}
        </div>
      </section>
    })}</div>
    <p>Google sign-in and app permissions are separate. Google grants can also be revoked in <a className="accent" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google Account</a>.</p>
  </>
}
function Inbox({d}){
  return <>
    <Toggle title="In-app alert banners" desc="Show new reminders while the app is open. Your inbox still receives reports when banners are off." value={d.prefs.notifications_enabled} onClick={()=>d.record('user_settings',d.prefs,{notifications_enabled:!d.prefs.notifications_enabled})}/>
    {!d.inbox.length&&<Empty>Scheduled reminders and reports appear here.</Empty>}
    {d.inbox.map(x=><div className="row-card" key={x.id}>
      <Bell className={!x.read_at?'accent':''} size={17}/><div className="grow"><strong>{x.title}</strong>
        <p className="multiline">{x.body}</p><small>{dateText(x.created_at)}</small></div>
      {!x.read_at&&<button className="textbtn" onClick={()=>d.record('notifications',x,{read_at:new Date().toISOString()})}>Mark read</button>}
    </div>)}
  </>
}
function Preferences({d,settings,toggle,light}){
  return <>
    <div className="surface">
      <div className="line main-actions"><h3 className="grow">Account and language</h3>
        <button className="secondary compact" onClick={settings}>Edit profile</button></div>
      <Toggle title="Light appearance" desc="Remember the theme on this device." value={light} onClick={toggle}/>
      <label>Default assistant for a new session<select value={d.prefs.default_mode||'general'} onChange={e=>d.record('user_settings',d.prefs,{default_mode:e.target.value})}>
        {['general','study','coding','research','productivity','finance','creative'].map(k=><option value={k} key={k}>{label(k)}</option>)}</select></label>
      <div className="shortcuts">{['memory','plugins','inbox'].map(k=><button key={k} onClick={()=>d.go(k)}>{sections[k][0]}</button>)}</div>
    </div>
    <h2>Data controls</h2>
    <p>Export includes chats, settings, stored records, document metadata and activity. Download file originals from Documents. Credentials are excluded.</p>
    <div className="line main-actions">
      <button className="secondary compact" onClick={()=>d.run(async()=>d.save('Personal-Agent-'+today()+'.json',JSON.stringify(await d.api('/export'),null,2)))}><Download size={15}/>Export my data</button>
      <button className="secondary compact danger" onClick={()=>d.form('delete_account')}>Delete account</button>
    </div>
    {!d.data.admin_ready&&<small>Account deletion requires a server-only Supabase admin key. See the setup guide in the ZIP.</small>}
    <h2>Action history</h2><p>Unapproved reviews expire after five minutes.</p>
    {(d.data.tool_execution_logs||[]).slice(0,50).map(x=><div className="row-card" key={x.id}><div className="grow">{label(x.tool_name)}
      <p>{dateText(x.created_at)} · {x.request_id?.slice(0,8)}</p></div><span>{x.status==='proposed'&&Date.parse(x.expires_at)<=Date.now()?'Expired':label(x.status)}</span></div>)}
  </>
}
function Voice({d,s,light}){
  const speech=window.SpeechRecognition||window.webkitSpeechRecognition
  const [phase,set]=useState('ready')
  const [lang,language]=useState(d.prefs.voice_language||'en-IN')
  const rec=useRef(null),previous=useRef(null)
  const answer=s.rows.filter(x=>x.role==='assistant').at(-1)
  const stop=()=>{window.speechSynthesis?.cancel();rec.current?.abort();set('ready')}
  useEffect(()=>()=>{if(rec.current){rec.current.onresult=null;rec.current.onerror=null;rec.current.abort()}window.speechSynthesis?.cancel()},[])
  function speak(){
    if(!window.speechSynthesis||!answer?.body)return
    stop()
    const u=new SpeechSynthesisUtterance(answer.body.replace(/[\x60#*]/g,'').slice(0,5000))
    u.lang=lang
    const voice=speechSynthesis.getVoices().find(x=>x.lang.startsWith(lang.split('-')[0]))
    if(voice)u.voice=voice
    u.onend=()=>set('ready');u.onerror=()=>set('ready')
    set('speaking');window.speechSynthesis.speak(u)
  }
  useEffect(()=>{
    if(s.sending){previous.current=true;set('thinking')}
    else if(previous.current){
      previous.current=false;set('ready')
      if(answer?.status==='complete'&&!answer.body.startsWith('Review required'))speak()
    }
  },[s.sending])
  function listen(){
    try{
      const voice=new speech();rec.current=voice
      voice.lang=lang
      voice.onresult=e=>s.write((s.draft+' '+e.results[0][0].transcript).trim().slice(0,12000))
      voice.onerror=e=>{if(e.error!=='aborted')d.warn('Microphone unavailable. Check permissions or type instead.')}
      voice.onend=()=>set('ready');voice.start();set('listening')
    }catch{d.warn('Speech recognition unavailable. Use the text box.')}
  }
  return <div className={'voice-panel '+phase}>
    <Orb light={light}/><h2>{label(phase)}</h2>
    <p>Speech is handled by your browser. Tamil voice availability depends on your device. The browser may use an online speech service.</p>
    <div className="line main-actions">
      <select aria-label="Speech language" value={lang} onChange={e=>language(e.target.value)}><option value="en-IN">English</option><option value="ta-IN">தமிழ்</option></select>
      {phase==='ready'&&speech&&<button className="secondary compact" onClick={listen}><Mic size={16}/>Listen</button>}
      {phase==='ready'&&answer?.body&&window.speechSynthesis&&<button className="secondary compact" onClick={speak}><Volume2 size={16}/>Speak reply</button>}
      {phase!=='ready'&&<button className="secondary compact" onClick={s.sending?s.stop:stop}><Square size={14}/>Stop {phase}</button>}
    </div>
    {!speech&&<p>Speech input is unavailable here. Type your question below.</p>}
    <textarea aria-label="Voice transcript" rows={3} maxLength={12000} readOnly={s.locked} placeholder="Speak or type a message" value={s.draft} onChange={e=>s.write(e.target.value)}/>
    <button className="primary compact" disabled={phase!=='ready'||s.locked||!s.draft.trim()} onClick={()=>s.send()}>Send & read aloud <ArrowRight size={16}/></button>
    {s.error&&<p className="bad">{s.error}</p>}
    {answer&&<section className="surface multiline">{answer.body}</section>}
  </div>
}
const pages={tasks:Tasks,notes:Notes,memory:Notes,plugins:Plugins,documents:Documents,study:Study,finance:Finance,
  automations:Automations,inbox:Inbox,settings:Preferences,voice:Voice}
export default function Desk(props){
  const {d}=props
  const [title,Icon,desc]=sections[d.page]
  const Page=pages[d.page]
  return <div className="desk-scroll"><div className="desk">
    <div className="line heading"><div className="grow"><h1>{title}</h1><p>{desc}</p></div>
      <button className="icon" title="Refresh" aria-label="Refresh workspace" onClick={d.reload} disabled={d.busy||d.loading}><RefreshCw size={18} className={d.busy||d.loading?'spin':''}/></button></div>
    {d.loading&&!d.data.user_settings?<LoaderCircle className="spin" size={21}/>:<Page {...props} memory={d.page==='memory'}/>}
  </div></div>
}
