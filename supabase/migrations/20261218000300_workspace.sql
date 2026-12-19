-- PERSONAL AGENT • phases 4–12. Apply after 20261218000200_chat.sql.
-- Existing users, chats and preferences are retained. All functions use explicit ownership.
begin;
do $$ begin
 if public.pa_schema_version() not in ('20261218000200','20261218000300') then
   raise exception 'Apply the chat upgrade first';
 end if;
end $$;
alter table public.reminders add column if not exists last_fired_at timestamptz;
alter table public.tasks add column if not exists series_id uuid;
alter table public.automation_runs add column if not exists label text;
alter table public.user_settings add column if not exists voice_language text default 'en-IN';
grant update(voice_language) on public.user_settings to authenticated;
create unique index if not exists pa_recurring_occurrence on public.tasks(user_id,series_id,due_at)
 where series_id is not null;
create index if not exists pa_document_parts on public.document_chunks(user_id, document_id, ordinal);

-- This routine is also used for paginated exports. Never include the credential vault.
create or replace function public.pa_board(p_kinds text[], p_offset int default 0)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare k text; data jsonb; result jsonb:='{}'; u uuid:=auth.uid();
begin
 if u is null or cardinality(p_kinds)>22 then raise insufficient_privilege; end if;
 foreach k in array p_kinds loop
  if k is null or k not in ('user_settings','tasks','reminders','automations','automation_runs','notes',
    'personal_memories','documents','connected_apps','incomes','expenses','savings_goals','budgets',
    'notifications','tool_execution_logs','activity_logs','conversations','messages') then raise insufficient_privilege; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)-''user_id''-''embedding''),''[]'') from
   (select * from public.%I where user_id=$1 order by created_at desc,id limit 100 offset $2) x',k)
    into data using u,greatest(0,p_offset);
  result:=result||jsonb_build_object(k,data);
 end loop;
 return result;
end $$;

-- Only fixed tables and columns can be edited. UUID, owner, approval and audit fields are server-assigned.
create or replace function public.pa_write(p_kind text,p_id uuid,p_data jsonb,p_stamp timestamptz,p_delete boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); fields text[]; ks text; vs text; k text; prev jsonb; res jsonb;
begin
 if u is null then raise insufficient_privilege; end if;
 fields:=case p_kind
   when 'tasks' then array['title','details','category','priority','due_at','completed_at','recurrence_rule']
   when 'reminders' then array['title','remind_at','recurrence_rule','enabled']
   when 'automations' then array['name','kind','next_run_at','recurrence_rule','enabled']
   when 'personal_memories' then array['category','content']
   when 'notes' then array['title','body','tags','pinned']
   when 'expenses' then array['amount','category','spent_on','memo']
   when 'incomes' then array['amount','source','received_on','memo']
   when 'budgets' then array['amount','category','month_start']
   when 'savings_goals' then array['title','saved','target','target_date']
   when 'user_settings' then array['notifications_enabled','memory_enabled','theme','default_mode','voice_language']
   when 'notifications' then array['read_at']
 end;
 if fields is null or p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>65536
   or p_delete is null then raise exception 'Invalid input' using errcode='22023'; end if;
 if p_kind in ('user_settings','notifications') and (p_id is null or p_delete) then raise insufficient_privilege; end if;
 if p_id is not null then
  execute format('select to_jsonb(x) from public.%I x where id=$1 and user_id=$2 for update',p_kind) into prev using p_id,u;
  if prev is null then return null; end if;
  if p_stamp is distinct from (prev->>'updated_at')::timestamptz then raise exception 'Changed' using errcode='PT409'; end if;
 end if;
 if p_delete then
  if p_id is null then raise insufficient_privilege; end if;
  execute format('delete from public.%I where id=$1 and user_id=$2',p_kind) using p_id,u;
  return jsonb_build_object('id',p_id,'deleted',true);
 end if;
 if p_data='{}' or coalesce(p_data->>'recurrence_rule','once') not in ('once','daily','weekly','monthly')
   or (p_kind='automations' and p_data ? 'kind' and p_data->>'kind' not in ('task_summary','expense_report','meeting_alert','reminder'))
   then raise exception 'Invalid action' using errcode='22023'; end if;
 for k in select jsonb_object_keys(p_data) loop
  if not k=any(fields) then raise insufficient_privilege; end if;
 end loop;
 if p_kind='personal_memories' then p_data:=p_data||jsonb_build_object('approved_at',now()); end if;
 select string_agg(format('%I',v),',' order by v),string_agg(format('r.%I',v),',' order by v)
  into ks,vs from jsonb_object_keys(p_data) v;
 if p_id is null then
   execute format('insert into public.%1$I as t (user_id,%2$s) select $1,%3$s from jsonb_populate_record(null::public.%1$I,$2) r
     returning to_jsonb(t)',p_kind,ks,vs) into res using u,p_data;
 else
   execute format('update public.%1$I t set (%2$s)=row(%3$s) from jsonb_populate_record(null::public.%1$I,$2) r
     where t.user_id=$1 and t.id=$3 returning to_jsonb(t)',p_kind,ks,vs) into res using u,p_data,p_id;
 end if;
 if p_kind='tasks' and prev is not null and prev->>'completed_at' is null and res->>'completed_at' is not null
    and res->>'recurrence_rule' in ('daily','weekly','monthly') and res->>'due_at' is not null then
   insert into public.tasks(user_id,series_id,title,details,category,priority,due_at,recurrence_rule)
    select u,coalesce(series_id,id),title,details,category,priority,
       private.pa_next(due_at,recurrence_rule,now()),recurrence_rule
      from public.tasks where id=p_id and user_id=u on conflict do nothing;
 end if;
 return res-'embedding'-'user_id';
end $$;

create or replace function private.pa_next(t timestamptz,frequency text,ref timestamptz)
returns timestamptz language plpgsql immutable set search_path='' as $$
declare d interval; x timestamptz:=t;
begin
 d:=case frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' when 'monthly' then interval '1 month' end;
 if d is null or t is null or not isfinite(t) or t<ref-interval '100 years' then return null; end if;
 x:=x+d;
 if x<=ref and frequency<>'monthly' then
   x:=x+d*(1+floor(extract(epoch from ref-x)/extract(epoch from d)));
 end if;
 while x<=ref loop x:=x+d; end loop;
 return x;
end $$;
revoke all on function private.pa_next(timestamptz,text,timestamptz) from public, anon, authenticated;

-- In-app delivery is transactional. Optional pg_cron calls the same worker as the signed-in polling client.
create or replace function private.pa_due(owner_id uuid) returns int language plpgsql security definer set search_path=''
set timezone='Asia/Kolkata' as $$
declare r record; msg text; nxt timestamptz; rid uuid; n int:=0; dedup text;
begin
 for r in select * from public.reminders where (owner_id is null or user_id=owner_id) and enabled and remind_at<=now()
   order by remind_at limit 100 for update skip locked loop
  dedup:='reminder/'||r.id||'/'||extract(epoch from r.remind_at);
  insert into public.notifications(user_id,title,body,dedup_key) values(r.user_id,r.title,
    'Reminder • '||to_char(r.remind_at,'DD Mon YYYY HH24:MI')||' IST',dedup) on conflict do nothing;
  nxt:=private.pa_next(r.remind_at,r.recurrence_rule,now());
  update public.reminders set last_fired_at=now(),enabled=nxt is not null,remind_at=coalesce(nxt,remind_at)
    where id=r.id and user_id=r.user_id;
  insert into public.activity_logs(user_id,event,resource_id,outcome) values(r.user_id,'reminder',r.id,'delivered');
  n:=n+1;
 end loop;
 for r in select * from public.automations where (owner_id is null or user_id=owner_id) and enabled and next_run_at<=now()
   order by next_run_at limit 100 for update skip locked loop
   rid:=null;
   insert into public.automation_runs(user_id,automation_id,scheduled_at,status,attempts,label)
    values(r.user_id,r.id,r.next_run_at,'running',1,r.name) on conflict do nothing returning id into rid;
   nxt:=private.pa_next(r.next_run_at,r.recurrence_rule,now());
   if rid is not null then
    begin
     if r.kind='task_summary' then
      select count(*)||' open tasks'||coalesce(E'\n'||string_agg(title,E'\n' order by priority,due_at) filter(where rn<=10),'') into msg
       from (select title,priority,due_at,row_number() over(order by priority,due_at) rn from public.tasks
        where user_id=r.user_id and completed_at is null) q;
     elsif r.kind='expense_report' then
      select 'Last 7 days • INR '||coalesce(sum(amount),0)||' across '||count(*)||' entries' into msg
       from public.expenses where user_id=r.user_id and spent_on between current_date-6 and current_date;
     else msg:=case when r.kind='meeting_alert' then 'Upcoming meeting' else 'Scheduled reminder' end; end if;
     insert into public.notifications(user_id,title,body,dedup_key) values(r.user_id,r.name,msg,'auto/'||rid) on conflict do nothing;
     update public.automation_runs set status='succeeded',finished_at=now() where id=rid;
     n:=n+1;
    exception when others then
     update public.automation_runs set status='failed',error_code=sqlstate,finished_at=now() where id=rid;
     nxt:=null;
    end;
   end if;
   update public.automations set next_run_at=coalesce(nxt,next_run_at),enabled=nxt is not null where id=r.id and user_id=r.user_id;
 end loop;
 return n;
end $$;
revoke all on function private.pa_due(uuid) from public, anon, authenticated;
create or replace function public.pa_tick() returns int language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 return private.pa_due(auth.uid());
end $$;

-- Only an opaque digest and state are stored. An audit row can never authorize an external request.
create or replace function public.pa_audit(p_request uuid,p_tool text,p_hash text,p_action text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_hash !~ '^[0-9a-f]{64}$' or p_tool !~ '^[a-z_]{2,60}$' then raise insufficient_privilege; end if;
 if p_action='proposed' then
  insert into public.tool_execution_logs(user_id,tool_name,request_id,payload_hash,status,expires_at)
   values(u,p_tool,p_request,p_hash,'proposed',now()+interval '5 minutes');
 else
  update public.tool_execution_logs set status=p_action,
   confirmed_at=case when p_action='running' then now() else confirmed_at end
   where user_id=u and tool_name=p_tool and request_id=p_request and payload_hash=p_hash and
    ((status='proposed' and p_action in ('denied','running') and expires_at>now()) or
     (status='running' and p_action in ('succeeded','failed','unknown')));
 end if;
 return found;
end $$;

create or replace function public.pa_link(p_provider text,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_provider not in ('weather','web_search') or auth.uid() is null then raise insufficient_privilege; end if;
 insert into public.connected_apps(user_id,provider,status,connected_at) values(auth.uid(),p_provider,
  case when p_enabled then 'connected' else 'disconnected' end,case when p_enabled then now() end)
  on conflict(user_id,provider) do update set status=excluded.status,connected_at=excluded.connected_at;
 return p_enabled;
end $$;

-- Server-only RPC. Google refresh tokens are AES-GCM encrypted before writing, bound to owner and provider.
create or replace function public.pa_vault(p_owner uuid,p_provider text,p_action text,p_box text default null,
 p_nonce text default null,p_scopes text[] default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare app uuid; secret jsonb;
begin
 if p_provider not in ('gmail','calendar','drive') then raise insufficient_privilege; end if;
 if p_action='put' then
  insert into public.connected_apps(user_id,provider,status,scopes,connected_at) values(p_owner,p_provider,'connected',p_scopes,now())
   on conflict(user_id,provider) do update set status='connected',scopes=excluded.scopes,connected_at=now() returning id into app;
  insert into private.oauth_credentials(user_id,app_id,ciphertext,nonce,key_version)
    values(p_owner,app,decode(p_box,'hex'),decode(p_nonce,'hex'),1)
    on conflict(user_id,app_id) do update set ciphertext=excluded.ciphertext,nonce=excluded.nonce;
 elsif p_action='get' then
  select jsonb_build_object('box',encode(s.ciphertext,'hex'),'nonce',encode(s.nonce,'hex')) into secret
    from private.oauth_credentials s join public.connected_apps a on s.user_id=a.user_id and s.app_id=a.id
    where a.provider=p_provider and a.user_id=p_owner and a.status='connected';
  return secret;
 elsif p_action in ('remove','expired') then
  delete from public.connected_apps where user_id=p_owner and provider=p_provider;
 else raise insufficient_privilege; end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.pa_vault(uuid,text,text,text,text,text[]) from public,anon,authenticated;
grant execute on function public.pa_vault(uuid,text,text,text,text,text[]) to service_role;

-- Pending uploads receive an immutable owner path. Only finished documents can be read.
do $$ begin
 if not exists(select from pg_policy where polname='pa_upload' and polrelid='storage.objects'::regclass) then
  create policy pa_upload on storage.objects for insert to authenticated with check (
    bucket_id='pa-documents' and exists(select 1 from public.documents d where user_id=(select auth.uid())
      and d.object_path=storage.objects.name and d.status='pending'));
 end if;
 if not exists(select from pg_policy where polname='pa_remove' and polrelid='storage.objects'::regclass) then
  create policy pa_remove on storage.objects for delete to authenticated using (
    bucket_id='pa-documents' and exists(select 1 from public.documents d where user_id=(select auth.uid())
      and d.object_path=storage.objects.name));
 end if;
 if not exists(select from pg_policy where polname='pa_pending_read' and polrelid='storage.objects'::regclass) then
  create policy pa_pending_read on storage.objects for select to authenticated using (
    bucket_id='pa-documents' and exists(select 1 from public.documents d where user_id=(select auth.uid())
      and d.object_path=storage.objects.name and d.status='pending'));
 end if;
end $$;
create or replace function public.pa_doc(p_id uuid,p_action text,p_info jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d public.documents; seg jsonb; i integer:=0;
begin
 if u is null or p_id is null then raise insufficient_privilege; end if;
 if p_action='create' then
  insert into public.documents(id,user_id,original_name,object_path,mime_type,size_bytes)
   values(p_id,u,p_info->>'name',u::text||'/'||p_id::text,p_info->>'mime',(p_info->>'size')::bigint) returning * into d;
  return to_jsonb(d);
 end if;
 select * into d from public.documents where id=p_id and user_id=u for update;
 if not found then return null; end if;
 if p_action='remove' then
  if exists(select 1 from storage.objects where bucket_id='pa-documents' and name=d.object_path) then
    raise exception 'File still exists' using errcode='PT409'; end if;
  delete from public.documents where user_id=u and id=p_id;
 elsif p_action='ready' and d.status='pending' and jsonb_array_length(p_info)<=512 and octet_length(p_info::text)<2500000 then
  if not exists(select 1 from storage.objects where bucket_id='pa-documents' and name=d.object_path) then return null; end if;
  for seg in select value from jsonb_array_elements(p_info) loop
   insert into public.document_chunks(user_id,document_id,ordinal,page_no,body) values(u,p_id,i,(seg->>'page')::int,seg->>'body');
   i:=i+1;
  end loop;
  update public.documents set status='ready' where id=p_id and user_id=u;
 elsif p_action='read' and d.status='ready' then
   return to_jsonb(d)||jsonb_build_object('parts',(select coalesce(jsonb_agg(jsonb_build_object(
    'part',ordinal+1,'page',page_no,'text',body) order by ordinal),'[]') from public.document_chunks
    where user_id=u and document_id=p_id));
 else raise insufficient_privilege; end if;
 return jsonb_build_object('id',p_id);
end $$;

do $$ declare f regprocedure; begin
 foreach f in array array[
  'public.pa_board(text[],integer)'::regprocedure,'public.pa_write(text,uuid,jsonb,timestamptz,boolean)'::regprocedure,
  'public.pa_tick()'::regprocedure,'public.pa_link(text,boolean)'::regprocedure,
  'public.pa_audit(uuid,text,text,text)'::regprocedure,'public.pa_doc(uuid,text,jsonb)'::regprocedure
 ] loop
  execute format('revoke all on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
create or replace function public.pa_schema_version() returns text language sql stable security invoker
 set search_path='' as $$ select '20261218000300'::text $$;
notify pgrst,'reload schema';
commit;
