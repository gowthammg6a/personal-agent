-- PERSONAL AGENT · Phases 2 and 3. Run after Phase 1. Safe to run again.
-- Does not drop tables, reset users or enable direct transcript writes.
begin;
alter table public.messages add column if not exists attachment_name text
  check (char_length(attachment_name) between 1 and 120);
create index if not exists pa_chat_sequence on public.messages(user_id,conversation_id,sequence_no);
create unique index if not exists pa_chat_request on public.messages(user_id,request_id)
  where role='user';
create unique index if not exists pa_one_stream on public.messages(user_id,conversation_id)
  where role='assistant' and status='streaming';

create or replace function public.pa_chats(p_query text default '', p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.pinned desc,q.updated_at desc,q.id),'[]'::jsonb)
  from (
    select c.id,c.title,c.pinned,c.mode,c.updated_at
    from public.conversations c where c.user_id=(select auth.uid())
      and (coalesce(p_query,'')='' or strpos(lower(c.title),lower(left(p_query,160)))>0
        or exists(select 1 from public.messages m where m.user_id=(select auth.uid())
          and m.conversation_id=c.id and strpos(lower(m.body),lower(left(p_query,160)))>0))
    order by c.pinned desc,c.updated_at desc,c.id limit 51 offset greatest(p_offset,0)
  ) q
$$;

create or replace function public.pa_thread(p_chat uuid,p_before integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',c.id,'title',c.title,'pinned',c.pinned,'mode',c.mode,
    'messages',(select coalesce(jsonb_agg(to_jsonb(q) order by q.sequence_no),'[]'::jsonb)
       from (select m.id,m.role,m.body,m.status,m.attachment_name,m.sequence_no,m.created_at
          from public.messages m where m.user_id=(select auth.uid()) and m.conversation_id=c.id
          and (p_before is null or m.sequence_no<p_before)
          order by m.sequence_no desc limit 40) q))
    from public.conversations c where c.id=p_chat and c.user_id=(select auth.uid())
$$;

-- Write RPCs run with a fixed search path and owner checks on every record.
-- The authenticated role cannot submit an owner ID or create a tool message.
create or replace function public.pa_chat_change(p_chat uuid,p_action text,p_value text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  c public.conversations;
begin
  if u is null then raise insufficient_privilege; end if;
  select * into c from public.conversations where user_id=u and id=p_chat for update;
  if not found then return null; end if;
  if p_action='rename' and char_length(btrim(p_value)) between 1 and 160 then
    update public.conversations set title=btrim(p_value) where user_id=u and id=p_chat;
  elsif p_action='pin' and p_value in ('true','false') then
    update public.conversations set pinned=p_value::boolean where user_id=u and id=p_chat;
  elsif p_action='delete' and p_value=p_chat::text then
    if exists(select 1 from public.messages where user_id=u and conversation_id=p_chat
        and status='streaming' and created_at>now()-interval '3 minutes') then
      raise exception 'Chat in use' using errcode='PT409';
    end if;
    delete from public.conversations where user_id=u and id=p_chat;
  else
    raise exception 'Invalid change' using errcode='22023';
  end if;
  return jsonb_build_object('id',p_chat,'action',p_action);
end $$;

create or replace function public.pa_chat_begin(
  p_chat uuid, p_request uuid, p_text text, p_mode text, p_attachment text default null,
  p_source uuid default null, p_before uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  c public.conversations;
  n integer;
  cut integer;
  digest text;
  history jsonb;
begin
  if u is null then raise insufficient_privilege; end if;
  if p_chat is null or p_request is null or p_text is null or char_length(btrim(p_text)) not between 1 and 12000
    or p_mode is null or p_mode not in ('general','study','coding','research','productivity','finance','creative')
    or (p_source is null)<>(p_before is null) then raise exception 'Invalid chat' using errcode='22023'; end if;
  if exists(select 1 from public.messages where user_id=u and request_id=p_request) then
    raise exception 'Duplicate request' using errcode='PT409';
  end if;
  select * into c from public.conversations where user_id=u and id=p_chat for update;
  if not found then
    insert into public.conversations(id,user_id,title,mode)
      values(p_chat,u,left(regexp_replace(btrim(p_text),'[[:space:]]+',' ','g'),72),p_mode) returning * into c;
    if p_source is not null then
      select sequence_no into cut from public.messages
        where user_id=u and conversation_id=p_source and id=p_before and role='user';
      if not found then raise exception 'Unknown source' using errcode='PT404'; end if;
      insert into public.messages(user_id,conversation_id,role,body,sequence_no,status,attachment_name,created_at)
        select u,p_chat,role,body,sequence_no,status,attachment_name,created_at from public.messages
          where user_id=u and conversation_id=p_source and sequence_no<cut and role in ('assistant','user')
          order by sequence_no;
    end if;
  elsif p_source is not null then
    raise exception 'Branch must use a new chat' using errcode='PT409';
  end if;
  update public.messages set status='stopped'
    where user_id=u and conversation_id=p_chat and status='streaming' and created_at<=now()-interval '3 minutes';
  if exists(select 1 from public.messages where user_id=u and conversation_id=p_chat and status='streaming')
    then raise exception 'Chat in use' using errcode='PT409'; end if;
  select coalesce(max(sequence_no)+1,0) into n from public.messages where user_id=u and conversation_id=p_chat;
  if n>=400 then raise exception 'Start a new chat' using errcode='PT413'; end if;
  -- A bounded extractive recap of older user instructions, without an extra AI call.
  select string_agg(left(t.body,160),E'\n' order by t.sequence_no) into digest from
    (select body,sequence_no from public.messages where user_id=u and conversation_id=p_chat
       and role='user' and sequence_no<n-20 order by sequence_no desc limit 12) t;
  select coalesce(jsonb_agg(jsonb_build_object('role',m.role,'body',m.body) order by m.sequence_no),'[]'::jsonb)
    into history from public.messages m where m.user_id=u and m.conversation_id=p_chat
    and m.sequence_no>=n-20 and m.status='complete' and m.role in ('user','assistant')
    and exists (select 1 from public.messages other where other.user_id=u and other.conversation_id=p_chat
       and other.role='assistant' and other.sequence_no=m.sequence_no+(case when m.role='user' then 1 else 0 end)
       and other.status='complete');
  update public.conversations set mode=p_mode,summary=digest where user_id=u and id=p_chat;
  insert into public.messages(user_id,conversation_id,request_id,sequence_no,role,body,status,attachment_name)
    values(u,p_chat,p_request,n,'user',p_text,'complete',p_attachment),
          (u,p_chat,p_request,n+1,'assistant','','streaming',null);
  return jsonb_build_object('id',p_chat,'title',c.title,'summary',digest,'history',history);
end $$;

create or replace function public.pa_chat_finish(p_chat uuid,p_request uuid,p_status text,p_body text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null then raise insufficient_privilege; end if;
  if p_status is null or p_status not in ('complete','error','stopped') or p_body is null
     or char_length(p_body)>64000 or (p_status='complete' and btrim(p_body)='') then
    raise exception 'Invalid response' using errcode='22023';
  end if;
  update public.messages set status=p_status,body=p_body
    where user_id=u and conversation_id=p_chat and request_id=p_request and role='assistant' and status='streaming';
  if not found then return false; end if;
  update public.conversations set updated_at=now() where user_id=u and id=p_chat;
  return true;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.pa_chats(text,integer)'::regprocedure,
    'public.pa_thread(uuid,integer)'::regprocedure,
    'public.pa_chat_change(uuid,text,text)'::regprocedure,
    'public.pa_chat_begin(uuid,uuid,text,text,text,uuid,uuid)'::regprocedure,
    'public.pa_chat_finish(uuid,uuid,text,text)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
create or replace function public.pa_schema_version() returns text language sql stable security invoker
set search_path='' as $$ select '20261218000200'::text $$;
notify pgrst, 'reload schema';
commit;
