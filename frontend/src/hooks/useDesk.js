import {useEffect,useRef,useState} from 'react'
import {request,saveFile} from '../services/desk'

const sections={tasks:'tasks',automations:'automations,reminders,automation_runs',notes:'notes',memory:'personal_memories',
  finance:'expenses,incomes,budgets,savings_goals',study:'tasks,notes,reminders',documents:'documents',
  settings:'tool_execution_logs',plugins:'',voice:'',inbox:''}

export default function useDesk({client,profile,status},s,collapse,field) {
  const [page,setPage]=useState(sessionStorage.getItem('pa-google')?'plugins':'')
  const [data,setData]=useState({})
  const [modal,show]=useState(null)
  const [busy,setBusy]=useState(false)
  const [error,warn]=useState('')
  const [loading,load]=useState(false)
  const [version,refresh]=useState(0)
  const sending=useRef(false),first=useRef(true),seen=useRef(new Set())
  const api=(...args)=>request(client,...args)
  const prefs=data.user_settings?.[0]||{}
  const active=(data.connected_apps||[]).filter(a=>a.status==='connected').map(a=>a.provider)
  const inbox=data.notifications||[]
  const unread=inbox.filter(i=>!i.read_at).length
  const reload=()=>refresh(v=>v+1)
  function go(view=''){
    if(busy||s.locked)return
    collapse();warn('');show(null);setPage(view)
  }
  async function run(fn){
    if(sending.current)return
    sending.current=true;setBusy(true);warn('')
    try{return await fn()}
    catch(e){warn(e.message||'Request failed. Check your connection.')}
    finally{sending.current=false;setBusy(false)}
  }
  useEffect(()=>{
    if(!status.desk_ready)return
    let discard=false
    const kinds=['user_settings','connected_apps','notifications',sections[page]].filter(Boolean).join(',')
    if(page)load(true)
    api('?kinds='+kinds).then(r=>{
      if(discard)return
      setData(old=>({...old,...r}))
      if(first.current) {
        if(!s.chat&&!s.draft)s.choose(r.user_settings[0]?.default_mode||'general')
        first.current=false
      }
      for(const item of r.notifications){
        if(!seen.current.has(item.id)&&!item.read_at&&r.user_settings[0]?.notifications_enabled&&Date.now()-Date.parse(item.created_at)<65000){
          s.toast(item.title)
        }
        seen.current.add(item.id)
      }
    }).catch(e=>{if(!discard)warn(e.message)}).finally(()=>{if(!discard)load(false)})
    return ()=>{discard=true}
  },[page,version,status.desk_ready])
  useEffect(()=>{
    if(!status.desk_ready)return
    const tick=()=>api('/tick',{}).then(x=>{if(x.delivered)reload()}).catch(()=>{})
    tick()
    const clock=setInterval(tick,60000)
    const focus=()=>{if(!document.hidden){tick();reload()}}
    document.addEventListener('visibilitychange',focus)
    let channel
    if(!client.supabaseUrl.startsWith('http://')){
      channel=client.channel('pa-'+profile.user_id)
      for(const table of ['notifications','tasks']){
        channel.on('postgres_changes',{event:'*',schema:'public',table,filter:'user_id=eq.'+profile.user_id},reload)
      }
      channel.subscribe()
    }
    return ()=>{clearInterval(clock);document.removeEventListener('visibilitychange',focus);if(channel)client.removeChannel(channel)}
  },[status.desk_ready])
  useEffect(()=>{
    const callback=sessionStorage.getItem('pa-google')
    if(!callback||!status.desk_ready)return
    sessionStorage.removeItem('pa-google')
    const {state,code}=JSON.parse(callback)
    const expected=sessionStorage.getItem('pa-google-state')
    sessionStorage.removeItem('pa-google-state')
    if(!code){warn('Google connection cancelled.');return}
    if(status.hosted&&(!state||state!==expected)){warn('Restart Google connection in this tab.');return}
    run(async()=>{const res=await api('/oauth',{state,code});s.toast('Connected '+res.provider);reload()})
  },[status.desk_ready])
  useEffect(()=>{
    if(s.review){show({type:'decision',...s.review});s.setReview(null);warn('')}
  },[s.review])
  async function review(name,args){
    await run(async()=>{const res=await api('/review',{name,args});show({type:'decision',...res})})
  }
  function record(kind,row,fields,remove=false){
    return review('record',{kind,id:row?.id,stamp:row?.updated_at,fields,delete:remove})
  }
  function decide(approve){
    const {ticket,hash,plan,proof}=modal
    run(async()=>{
      show(null)
      const res=await api('/decision',{ticket,hash,approve,proof})
      reload()
      if(res.account_deleted){await client.auth.signOut({scope:'local'});location.replace('/');return}
      if(!approve){s.toast('Action cancelled');return}
      if(plan.kind==='user_settings'&&plan.args.default_mode)s.choose(plan.args.default_mode)
      if(plan.kind||res.disconnected){
        s.toast(res.result|| (res.deleted?'Document deleted':'Disconnected'))
        if(!page)show({type:'result',result:res,name:plan.tool})
      }else show({type:'result',result:res,name:plan.tool})
    })
  }
  function ask(prompt,mode='general',reference=null,documents=[]){
    if(s.locked)return
    go('')
    s.newChat();s.choose(mode);s.write(prompt)
    s.setContext({reference:reference?String(reference).slice(0,24000):null,documents})
    requestAnimationFrame(()=>field.current?.focus())
  }
  function form(kind,row=null,initial={}){
    warn('');show({type:'form',kind,row,initial})
  }
  function save(name,data,type){saveFile(name,data,type)}
  function connect(provider){
    run(async()=>{const res=await api('/connect',{provider});if(res.url){
      sessionStorage.setItem('pa-google-state',new URL(res.url).searchParams.get('state'))
      location.assign(res.url)
    }else reload()})
  }
  return {page,data,modal,busy,error,loading,prefs,active,inbox,unread,show,warn,go,run,review,decide,form,record,
    api,reload,ask,save,connect}
}
