// Test-only loopback fixture. Never run on a public interface.
import {PGlite} from '@electric-sql/pglite'
import {vector} from '@electric-sql/pglite-pgvector'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
const db=new PGlite({extensions:{vector}})
for(const name of ['tests/supabase_fixture.sql','supabase/migrations/20261218000100_personal_agent.sql','supabase/migrations/20261218000200_chat.sql','supabase/migrations/20261218000300_workspace.sql']) await db.exec(await readFile(name,'utf8'))
const uid="11111111-1111-4111-8111-111111111111"
await db.exec("set role authenticated;set request.jwt.claim.sub = '"+uid+"'")
const functions=['pa_board','pa_tick','pa_doc','pa_audit','pa_write','pa_link','pa_schema_version','pa_chats','pa_thread','pa_chat_begin','pa_chat_change','pa_chat_finish','pa_workspace','pa_save_workspace']
const storage=new Map()
createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:54321')
 res.setHeader('Content-Type','application/json')
 const reply=value=>res.end(JSON.stringify(value))
 if(url.pathname==='/auth/v1/settings') return reply({external:{email:true,google:true}})
 if(url.pathname==='/auth/v1/user') return reply({id:uid,role:'authenticated',is_anonymous:false})
 if(url.pathname.includes('/storage/v1/object/pa-documents/')){
  const path=url.pathname.split('pa-documents/')[1]
  if(req.method==='POST'){
    let data=[]; for await (const b of req)data.push(b)
    await db.query("insert into storage.objects(bucket_id,name) values('pa-documents',$1)",[path])
    storage.set(path,Buffer.concat(data)); return reply({ok:true})
  }
  if(req.method==='GET')return res.end(storage.get(path))
  if(req.method==='DELETE'){
    await db.query("delete from storage.objects where name=$1",[path])
    storage.delete(path);return reply({})
  }
 }
 const name=url.pathname.split('/').at(-1)
 if(!functions.includes(name)){res.statusCode=404;return reply({})}
 let body=''
 for await (const chunk of req) body+=chunk
 const args=JSON.parse(body||'{}')
 const keys=Object.keys(args)
 if(keys.some(k=>!/^p_[a-z_]+$/.test(k))) {res.statusCode=400;return reply({})}
 try{
   const sql='select '+name+'('+keys.map((k,i)=>k+' => $'+(i+1)).join(',')+') v'
   const value=await db.query(sql,Object.entries(args).map(([k,v])=>['p_info','p_data'].includes(k)?JSON.stringify(v):v))
   reply(value.rows[0].v)
 }catch(e){
   console.error(e.message,e.code)
   res.statusCode=500;reply({})
 }
}).listen(54321,'127.0.0.1',()=>console.log('DB READY'))
