import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite-pgvector'

const db = new PGlite({extensions: {vector}})
const a = '11111111-1111-4111-8111-111111111111'
const b = '22222222-2222-4222-8222-222222222222'
const file = path => readFile(new URL(path, import.meta.url), 'utf8')
const run = sql => db.exec(sql)
const rows = async sql => (await db.query(sql)).rows
const denied = (sql, code='42501') => assert.rejects(run(sql), err => err.code === code)
async function login(uid) {
  await run(`reset role; set role authenticated; set request.jwt.claim.sub = '${uid}';`)
}
before(async () => {
  await run(await file('./supabase_fixture.sql'))
  await run(await file('../supabase/migrations/20261218000100_personal_agent.sql'))
  await run(`
    insert into auth.users values ('${b}');
    insert into public.notes (user_id,title) values ('${a}','first'), ('${b}','second');
    insert into public.conversations (user_id,id) values ('${a}','${a}');
    insert into public.automations (user_id,id,name,kind) values ('${b}','${b}','Daily','task_summary');
    insert into public.documents (id,user_id,original_name,object_path,mime_type,size_bytes,status)
      values ('${a}','${a}','study.txt','${a}/${a}','text/plain',27,'ready');
    insert into storage.objects (bucket_id,name) values ('pa-documents','${a}/${a}'),
      ('pa-documents','${b}/${a}'), ('other','${a}/${a}');
  `)
})
beforeEach(async () => run('reset role'))
after(async () => db.close())

test('all 21 tables, RLS, grants, provisioning, pgvector, private bucket and Realtime', async () => {
  const result = await run(await file('../supabase/tests/verify.sql'))
  assert.equal(Number(result.at(-1).rows[0].realtime_tables), 3)
  assert.equal((await rows('select * from profiles')).length, 2)
  assert.equal((await rows('select * from user_settings')).length, 2)
})
test('anonymous sees the installation marker only', async () => {
  await run('set role anon')
  assert.equal((await rows('select pa_schema_version() v'))[0].v, '20261218000100')
  await denied('select * from profiles')
  await denied('select * from notes')
})
test('two users see only their own rows and cannot move ownership or forge server actions', async () => {
  await login(a)
  assert.deepEqual(await rows('select title from notes'), [{title:'first'}])
  assert.equal((await rows(`update profiles set display_name='other' where id='${b}' returning id`)).length, 0)
  assert.equal((await rows("update profiles set display_name='Student' returning id"))[0].id, a)
  await denied(`update user_settings set user_id='${b}'`)
  await denied(`insert into messages(user_id,conversation_id,role,body) values ('${a}','${a}','assistant','invalid')`)
  await denied('delete from profiles')
  await denied('select * from private.oauth_credentials')
  await login(b)
  assert.deepEqual(await rows('select title from notes'), [{title:'second'}])
  assert.deepEqual(await rows('select id, display_name from profiles'), [{id:b,display_name:''}])
  assert.deepEqual(await rows("update user_settings set language='ta' returning user_id"), [{user_id:b}])
  await denied("update user_settings set language='xx'", '23514')
})
test('only ready, registered private documents can be read by their owner', async () => {
  await login(a)
  assert.deepEqual(await rows('select name from storage.objects'), [{name:a+'/'+a}])
  await login(b)
  assert.equal((await rows('select * from storage.objects')).length, 0)
  await denied(`insert into storage.objects(bucket_id,name) values ('pa-documents','${a}/${b}')`)
})
test('composite keys prevent cross-owner references even in trusted writes', async () => {
  await denied(`insert into messages (user_id,conversation_id,role,body) values ('${b}','${a}','user','bad')`, '23503')
  await denied(`insert into document_chunks (user_id,document_id,ordinal,body) values ('${b}','${a}',0,'bad')`, '23503')
})
test('no duplicate automation run, negative spend, unapproved memory or unconfirmed tool success', async () => {
  const claim = `insert into automation_runs(user_id,automation_id,scheduled_at) values ('${b}','${b}','2026-12-18T00:00:00Z')`
  await run(claim)
  await denied(claim, '23505')
  await denied(`insert into expenses (user_id,amount,category,spent_on) values ('${a}',-1,'Food',current_date)`, '23514')
  await denied(`insert into personal_memories(user_id, content) values ('${a}','unapproved')`, '23502')
  await denied(`insert into tool_execution_logs(user_id, tool_name, request_id, payload_hash, status)
    values ('${b}', 'send_email', '${a}', 'digest', 'succeeded')`, '23514')
})
test('workspace RPC saves atomically, with no user ID parameter', async () => {
  await login(a)
  const response = (await rows("select pa_save_workspace('Gowtham', 'ta-en') as result"))[0].result
  assert.deepEqual(response, {user_id:a, display_name:'Gowtham', language:'ta-en', timezone:'Asia/Kolkata'})
  await denied("select pa_save_workspace('wrong', 'bad')", '23514')
  assert.equal((await rows("select pa_workspace() v"))[0].v.display_name, 'Gowtham')
  await run('reset role; set role anon')
  await denied("select pa_workspace()")
})

test('chat migration can be reapplied without losing profile data or granting table writes', async () => {
  const migration=await file('../supabase/migrations/20261218000200_chat.sql')
  await run(migration)
  await run(migration)
  await run(await file('../supabase/tests/verify.sql'))
  await run('set role anon')
  assert.equal((await rows('select pa_schema_version() v'))[0].v,'20261218000200')
  await denied('select pa_chats()')
  await login(a)
  assert.equal((await rows("select pa_workspace() v"))[0].v.user_id,a)
  await denied('delete from conversations')
})
test('private chat lifecycle, duplicate rejection, branch, history, pin, search and deletion',async()=>{
  const chat='33333333-3333-4333-8333-333333333333'
  const fork='44444444-4444-4444-8444-444444444444'
  await login(a)
  const begin=`select pa_chat_begin('${chat}','${chat}','Hello agent','study') v`
  assert.deepEqual((await rows(begin))[0].v.history,[])
  await denied(begin,'PT409')
  await denied(`select pa_chat_begin('${chat}','${b}','other','study')`,'PT409')
  await login(b)
  assert.equal((await rows(`select pa_thread('${chat}') v`))[0].v,null)
  assert.equal((await rows(`select pa_chat_finish('${chat}','${chat}','complete','tamper') v`))[0].v,false)
  assert.equal((await rows(`select pa_chat_change('${chat}','delete','${chat}') v`))[0].v,null)
  await login(a)
  assert.equal((await rows(`select pa_chat_finish('${chat}','${chat}','complete','தமிழ்') v`))[0].v,true)
  assert.equal((await rows(`select pa_chat_finish('${chat}','${chat}','complete','overwrite') v`))[0].v,false)
  assert.equal((await rows(`select pa_chat_begin('${chat}','${b}','now what','general') v`))[0].v.history[1].body,'தமிழ்')
  await run(`select pa_chat_finish('${chat}','${b}','stopped','part')`)
  const t=(await rows(`select pa_thread('${chat}') v`))[0].v
  assert.equal(t.messages[3].status,'stopped')
  const branch=`select pa_chat_begin('${fork}','${fork}','new prompt','coding',null,'${chat}','${t.messages[2].id}') v`
  await login(b)
  await denied(branch,'PT404')
  await login(a)
  assert.equal((await rows(branch))[0].v.history.length,2)
  await run(`select pa_chat_finish('${fork}','${fork}','error','')`)
  await run(`select pa_chat_change('${chat}','rename','Test title');select pa_chat_change('${chat}','pin','true')`)
  const hits=(await rows("select pa_chats('தமிழ்') v"))[0].v
  assert.equal(hits[0].title,'Test title')
  assert.equal(hits[0].pinned,true)
  await denied(`select pa_chat_change('${fork}','delete','false')`,'22023')
  await run(`select pa_chat_change('${fork}','delete','${fork}')`)
  assert.equal((await rows(`select pa_thread('${fork}') v`))[0].v,null)
  assert.equal((await rows(`select pa_thread('${chat}') v`))[0].v.messages.length,4)
})

test('thread pagination, bounded recap and recovery from an interrupted request',async()=>{
  const id='66666666-6666-4666-8666-666666666666'
  await login(a)
  await run(`do $$
    declare r uuid;
    begin
      for i in 1..24 loop
        r:=gen_random_uuid();
        perform pa_chat_begin('${id}',r,'Question '||i,'coding');
        perform pa_chat_finish('${id}',r,'complete','Reply '||i);
      end loop;
    end $$`)
  const last=(await rows(`select pa_thread('${id}') v`))[0].v.messages
  assert.equal(last.length,40)
  assert.equal(last[0].sequence_no,8)
  const first=(await rows(`select pa_thread('${id}',8) v`))[0].v.messages
  assert.equal(first.length,8)
  assert.equal(first.at(-1).body,'Reply 4')
  const context=(await rows(`select pa_chat_begin('${id}',gen_random_uuid(),'Restart','study') v`))[0].v
  assert.equal(context.history.length,20)
  assert.equal(context.summary.split('\n').length,12)
  await denied(`select pa_chat_change('${id}','delete','${id}')`,'PT409')
  await run(`reset role; update messages set created_at=now()-interval '4 minutes' where conversation_id='${id}' and status='streaming'`)
  await login(a)
  await run(`select pa_chat_begin('${id}',gen_random_uuid(),'Continue','general')`)
  const current=(await rows(`select pa_thread('${id}') v`))[0].v.messages
  assert.equal(current.at(-3).status,'stopped')
  assert.equal(current.at(-1).status,'streaming')
})

const upgrade='../supabase/migrations/20261218000300_workspace.sql'
async function result(sql){return (await rows('select '+sql+' as val'))[0].val}
test('workspace re-application preserves chats and restricts vault, scheduler and records',async()=>{
  await run(await file(upgrade))
  await run(await file(upgrade))
  await run(await file('../supabase/tests/verify.sql'))
  assert.equal(await result('pa_schema_version()'),'20261218000300')
  await run('set role anon')
  await denied('select pa_tick()')
  await denied("select pa_board(array['notes'])")
  await login(a)
  await denied("select pa_board(array['oauth_credentials'])")
  await denied("select private.pa_due(null)")
  await denied("select pa_vault('"+a+"','gmail','get')")
  await denied("select pa_write('tasks',null,'{\"user_id\":\""+b+"\",\"title\":\"tamper\"}',null,false)")
  await denied("select pa_write('oauth_credentials',null,'{}',null,false)",'22023')
  assert.equal((await result("pa_thread('33333333-3333-4333-8333-333333333333')")).messages[0].body,'Hello agent')
  assert.equal((await result("pa_board(array['user_settings'])")).user_settings[0].memory_enabled,false)
})
test('owner controls, stale revision rejection and recurring task completion',async()=>{
  await login(a)
  const item=await result("pa_write('tasks',null,jsonb_build_object('title','Python','due_at',now()+interval '1 hour','recurrence_rule','daily'),null,false)")
  await login(b)
  assert.equal(await result("pa_write('tasks','"+item.id+"','{}','"+item.updated_at+"',true)"),null)
  assert(!(await result("pa_board(array['tasks'])")).tasks.find(t=>t.id===item.id))
  await login(a)
  const cmd="pa_write('tasks','"+item.id+"',jsonb_build_object('completed_at',now()),'"+item.updated_at+"',false)"
  assert((await result(cmd)).completed_at)
  await denied('select '+cmd,'PT409')
  const list=(await result("pa_board(array['tasks'])")).tasks
  assert.equal(list.filter(t=>t.series_id===item.id).length,1)
  const save=await result("pa_write('personal_memories',null,'{\"content\":\"Prefers Tanglish\"}',null,false)")
  assert(save.approved_at)
  await login(b)
  assert.equal((await result("pa_board(array['personal_memories'])")).personal_memories.length,0)
})
test('inbox jobs are user-bound and idempotent, paused and one-off schedules stay inactive',async()=>{
  await login(a)
  await run("select pa_write('reminders',null,jsonb_build_object('title','Test reminder','remind_at',now()-interval '1 hour'),null,false)")
  await run("select pa_write('reminders',null,jsonb_build_object('title','Paused','remind_at',now(),'enabled',false),null,false)")
  await run("select pa_write('automations',null,jsonb_build_object('name','Weekly','kind','expense_report','recurrence_rule','weekly','next_run_at',now()-interval '30 days'),null,false)")
  await login(b)
  await run('select pa_tick()')
  await login(a)
  assert.equal(await result('pa_tick()'),2)
  assert.equal(await result('pa_tick()'),0)
  const view=await result("pa_board(array['notifications','automation_runs','automations','reminders'])")
  assert.equal(view.notifications.length,2)
  assert.equal(view.automation_runs[0].status,'succeeded')
  assert.equal(view.automations[0].enabled,true)
  assert(view.reminders.every(x=>!x.enabled))
})
test('action audit only allows one owner claim before expiry',async()=>{
  const call=(action)=>"pa_audit('"+a+"','send_email',repeat('a',64),'"+action+"')"
  await login(a)
  assert.equal(await result(call('proposed')),true)
  await login(b)
  assert.equal(await result(call('running')),false)
  await login(a)
  assert.equal(await result(call('succeeded')),false)
  assert.equal(await result(call('running')),true)
  assert.equal(await result(call('running')),false)
  assert.equal(await result(call('succeeded')),true)
  assert.equal(await result(call('succeeded')),false)
})
test('private documents enforce paths, owner reads, ordinal references and safe removal',async()=>{
  const id='77777777-7777-4777-8777-777777777777'
  await login(a)
  const doc=await result("pa_doc('"+id+"','create','{\"name\":\"physics.txt\",\"mime\":\"text/plain\",\"size\":7}')")
  assert.equal(doc.object_path,a+'/'+id)
  const add="insert into storage.objects(bucket_id,name) values('pa-documents','"+a+"/"+id+"')"
  await login(b)
  await denied(add)
  await login(a)
  await run(add)
  await run("select pa_doc('"+id+"','ready','[{\"page\":1,\"body\":\"Gravity\"}]')")
  const read="pa_doc('"+id+"','read','{}')"
  assert.equal((await result(read)).parts[0].text,'Gravity')
  await login(b)
  assert.equal(await result(read),null)
  await login(a)
  await denied("select pa_doc('"+id+"','remove','{}')","PT409")
  await run("delete from storage.objects where name='"+a+"/"+id+"'")
  await run("select pa_doc('"+id+"','remove','{}')")
  assert.equal(await result(read),null)
})
test('encrypted grant lookup requires service credentials and the matching owner',async()=>{
  await run("set role service_role")
  await run("select pa_vault('"+a+"','gmail','put',repeat('01',64),repeat('02',12),array['example'])")
  assert.equal(await result("pa_vault('"+b+"','gmail','get')"),null)
  assert.equal((await result("pa_vault('"+a+"','gmail','get')")).nonce,'02'.repeat(12))
  await run("select pa_vault('"+a+"','gmail','remove')")
  assert.equal(await result("pa_vault('"+a+"','gmail','get')"),null)
})
