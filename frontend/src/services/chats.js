import {api} from './api'

export async function access(client) {
  const {data,error} = await client.auth.getSession()
  if (error || !data.session) throw new Error('Session expired. Sign in again.')
  return data.session.access_token
}

export async function call(client, path, options={}) {
  return api('chats'+path,{...options,token:await access(client)})
}

export async function streamReply(client,payload,signal,receive) {
  const response=await fetch('/api/chats/stream',{
    method:'POST',headers:{Authorization:'Bearer '+await access(client),'Content-Type':'application/json'},
    body:JSON.stringify(payload),signal,cache:'no-store'
  })
  if (!response.ok) {
    const problem=await response.json().catch(()=>null)
    throw new Error(problem?.detail || 'Could not start this chat. Check the API connection.')
  }
  const reader=response.body.getReader()
  const decode=new TextDecoder()
  let pending='',complete=false
  try {
    while(true){
      const {done,value}=await reader.read()
      pending+=decode.decode(value,{stream:!done})
      const lines=pending.split('\n')
      pending=lines.pop()
      for(const line of lines){
        if(!line.trim()) continue
        const event=JSON.parse(line)
        if(event.type==='end') complete=true
        if(event.type!=='ping') receive(event)
      }
      if(done) break
    }
    if(!complete) throw new Error('Response interrupted. Reopen the chat to check the saved text.')
  } finally { reader.releaseLock() }
}

export async function stopReply(client,id) {
  const result=await fetch('/api/chats/stop/'+id,{
    method:'POST',headers:{Authorization:'Bearer '+await access(client),'Content-Type':'application/json'},
    body:'{}',signal:AbortSignal.timeout(10000)
  })
  if(!result.ok) throw new Error('Could not confirm stop.')
}

export async function attachment(file) {
  if(!file.size || file.size>3145728) throw new Error('Select a non-empty file up to 3 MB.')
  if(!/\.(pdf|png|jpe?g|txt|md|csv|py|json)$/i.test(file.name)||file.name.length>120)
    throw new Error('Use a PDF, JPG, PNG, TXT, MD, CSV, PY or JSON file with a shorter name.')
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(new Error('Could not read the selected file.'))
    reader.onload=()=>resolve({name:file.name,data:String(reader.result).split(',')[1]})
    reader.readAsDataURL(file)
  })
}

export async function download(client, chat, format) {
  let thread=await call(client,'/'+chat.id)
  let rows=thread.messages
  while(rows.length && rows[0].sequence_no>0) {
    const previous=await call(client,'/'+chat.id+'?before='+rows[0].sequence_no)
    if(!previous.messages.length) break
    rows=[...previous.messages,...rows]
  }
  const data=format==='json' ? JSON.stringify({...thread,messages:rows},null,2) :
    '# '+thread.title+'\n\n'+rows.map(row=>'## '+(row.role==='user'?'You':'Personal Agent')+
      (row.status==='complete'?'':' ('+row.status+')')+'\n\n'+
      (row.attachment_name?'Attachment name: '+row.attachment_name+'\n\n':'')+row.body).join('\n\n')
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:format==='json'?'application/json':'text/markdown;charset=utf-8'}))
  a.download='Personal-Agent-'+chat.id.slice(0,8)+'.'+format
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
