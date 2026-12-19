import {useCallback,useEffect,useRef,useState} from 'react'
import {call,streamReply,stopReply,download} from '../services/chats'

export default function useChat({client,status,profile}) {
  const [review,setReview]=useState(null)
  const [context,setContext]=useState(null)
  const consentKey='pa-ai-v12:'+client.supabaseUrl+':'+profile.user_id
  const [items,list]=useState([])
  const [more,setMore]=useState(false)
  const [query,search]=useState('')
  const [loading,setLoading]=useState(false)
  const [chat,select]=useState(null)
  const [rows,setRows]=useState([])
  const [mode,choose]=useState('general')
  const [draft,write]=useState('')
  const [file,attach]=useState(null)
  const [branch,setBranch]=useState(null)
  const [busy,work]=useState(false)
  const [sending,setSending]=useState(false)
  const [stopping,setStopping]=useState(false)
  const [error,warn]=useState('')
  const [notice,tell]=useState('')
  const [modal,setModal]=useState(null)
  const [revision,bump]=useState(0)
  const pending=useRef(null)
  const listVersion=useRef(0)
  const refresh=()=>bump(v=>v+1)
  const toast=useCallback(value=>tell(value),[])
  useEffect(()=>{
    if(!notice) return
    const timer=setTimeout(()=>tell(''),3500)
    return ()=>clearTimeout(timer)
  },[notice])
  useEffect(()=>()=>{pending.current?.controller.abort()},[])
  async function getList(offset=0){
    if(!status.chat_ready) return
    const id=++listVersion.current
    setLoading(true)
    try {
      const result=await call(client,'?q='+encodeURIComponent(query)+'&offset='+offset)
      if(listVersion.current===id){
        list(old=>offset?[...old,...result.items]:result.items)
        setMore(result.more)
      }
    }catch(e){if(id===listVersion.current)warn(e.message)}
    finally{if(id===listVersion.current)setLoading(false)}
  }
  useEffect(()=>{
    const timer=setTimeout(()=>getList(),query?260:0)
    return ()=>{clearTimeout(timer);listVersion.current++}
  },[query,revision,status.chat_ready])

  function clearDraft(){
    write(''); setContext(null); attach(null); setBranch(null); warn(''); setModal(null)
  }
  function newChat(){
    if(busy||pending.current)return
    clearDraft(); select(null);setRows([]);search('')
  }
  async function open(item){
    if(busy||pending.current)return
    work(true)
    try {
      const data=await call(client,'/'+item.id)
      clearDraft();select(data);setRows(data.messages);choose(data.mode)
    }catch(e){warn(e.message)}
    finally{work(false)}
  }
  async function older() {
    if(!rows[0]?.sequence_no || busy||sending) return
    work(true)
    try {
      const result=await call(client,'/'+chat.id+'?before='+rows[0].sequence_no)
      setRows(old=>[...result.messages,...old])
    }catch(e){warn(e.message)}
    finally{work(false)}
  }
  async function change(item,action,value){
    if(busy||sending) return
    work(true);warn('')
    try{
      if(action==='export'){
        await download(client,item,value)
      }else{
        await call(client,'/'+item.id,{data:{action,value,confirmed:action==='delete'}})
        if(item.id===chat?.id) {
          if(action==='delete'){select(null);setRows([]);clearDraft()}
          else select(old=>({...old,...(action==='rename'?{title:value}:{pinned:value==='true'})}))
        }
        refresh()
        toast(action==='delete'?'Chat deleted':action==='pin'?(value==='true'?'Chat pinned':'Chat unpinned'):'Chat renamed')
      }
      setModal(null)
    }catch(e){setModal(null);warn(e.message)}
    finally{work(false)}
  }
  function edit(row) {
    write(row.body);attach(null);setBranch(row);warn('')
  }
  function cancelEdit(){setBranch(null);write('');attach(null)}
  async function send(retry=null,approved=false) {
    const text=(retry?.body??draft).trim()
    if(!text||busy||pending.current||sending)return
    if(!status.chat_ready||!status.ai_configured) return setModal({kind:'setup'})
    const from=retry||branch
    const upload=retry?null:file
    const ref=retry?null:context
    if(from?.attachment_name&&!upload&&!ref?.reference&&!ref?.documents?.length){
      edit(from)
      warn('Attach the original file again. You can reopen a saved document from Documents.')
      return
    }
    if(!approved&&(!sessionStorage.getItem(consentKey)||upload||ref?.reference||ref?.documents?.length)) {
      return setModal({kind:'consent',retry,upload:upload?.name})
    }
    if(approved) sessionStorage.setItem(consentKey,'yes')
    setModal(null)
    const id=crypto.randomUUID()
    const target=(!chat||from)?crypto.randomUUID():chat.id
    const job={controller:new AbortController(),id,started:false}
    pending.current=job
    setSending(true);warn('');setStopping(false)
    const prefix=from?rows.slice(0,rows.findIndex(row=>row.id===from.id)):rows
    const answer={id:'assistant-'+id,role:'assistant',body:'',status:'streaming'}
    const question={id:'user-'+id,role:'user',body:text,attachment_name:upload?.name,status:'complete'}
    const update=attrs=>setRows(old=>old.map(r=>r.id===answer.id?{...r,...attrs}:r))
    let saved=false
    try{
      await streamReply(client,{
        chat_id:target,request_id:id,message:text,mode,attachment:upload,share_with_gemini:true,agent:!!status.desk_ready,
        reference:ref?.reference||null,document_ids:ref?.documents?.map(x=>x.id)||[],
        source_id:from?chat.id:null,before_id:from?from.id:null,
      },job.controller.signal,event=>{
        if(event.type==='start'){
          job.started=true
          clearDraft()
          if(from)toast('New version opened. The original chat is unchanged.')
          select({id:target,title:event.title,mode,pinned:!from&&chat?.pinned})
          setRows([...prefix,question,answer])
          refresh()
        }else if(event.type==='delta'){
          setRows(old=>old.map(r=>r.id===answer.id?{...r,body:r.body+event.text}:r))
        }else if(event.type==='preparing'){
          toast('Preparing '+event.name.replaceAll('_',' ')+'…')
        }else if(event.type==='review'){
          setReview(event.data);update({body:event.text})
        }else if(event.type==='end'){
          saved=event.saved
          update({status:event.status,tokens:event.tokens})
          if(event.message)warn(event.message)
        }
      })
    } catch(e) {
      if(job.started)update({status:job.controller.signal.aborted?'stopped':'error'})
      warn(job.controller.signal.aborted?'Stopped locally. Reopen the chat to check what was saved.':e.message)
    } finally {
      if(job.started&&saved){
        try{
          const page=await call(client,'/'+target)
          if(pending.current===job) {
            select(page)
            setRows(old=>{
              const preceding=old.slice(0,Math.max(0,old.length-page.messages.length))
              const tokens=old.at(-1)?.tokens
              if(tokens&&page.messages.length)page.messages.at(-1).tokens=tokens
              return [...preceding,...page.messages]
            })
          }
        }catch{warn('Reopen this chat to refresh the saved response.')}
      }
      refresh()
      pending.current=null;setSending(false);setStopping(false)
    }
  }
  async function stop(){
    const job=pending.current
    if(!job)return
    setStopping(true)
    if(!job.started){job.controller.abort();return}
    try{await stopReply(client,job.id)}catch{job.controller.abort()}
  }
  return {context,setContext,review,setReview,items,more,loading,getList,query,search,chat,rows,mode,choose,draft,write,file,attach,branch,
    busy,sending,stopping,error,warn,notice,toast,modal,setModal,newChat,open,older,change,edit,cancelEdit,
    send,stop,locked:busy||sending,refresh}
}
