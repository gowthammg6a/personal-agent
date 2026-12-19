-- Run this read-only check in the Supabase SQL Editor after applying the migration.
do $$
declare
  t text;
  r regclass;
  f regprocedure;
begin
  if public.pa_schema_version() not in ('20261218000100','20261218000200','20261218000300') then raise exception 'Unexpected migration'; end if;
  if public.pa_schema_version() in ('20261218000200','20261218000300') then
    foreach f in array array[
      'public.pa_chats(text,integer)'::regprocedure,
      'public.pa_thread(uuid,integer)'::regprocedure,
      'public.pa_chat_change(uuid,text,text)'::regprocedure,
      'public.pa_chat_begin(uuid,uuid,text,text,text,uuid,uuid)'::regprocedure,
      'public.pa_chat_finish(uuid,uuid,text,text)'::regprocedure
    ] loop
      if has_function_privilege('anon',f,'EXECUTE')
          or not has_function_privilege('authenticated',f,'EXECUTE') then
        raise exception 'Review chat permissions on %',f;
      end if;
    end loop;
  end if;
  if public.pa_schema_version()='20261218000300' then
    foreach f in array array[
      'public.pa_board(text[],integer)'::regprocedure,
      'public.pa_write(text,uuid,jsonb,timestamptz,boolean)'::regprocedure,
      'public.pa_link(text,boolean)'::regprocedure,
      'public.pa_audit(uuid,text,text,text)'::regprocedure,
      'public.pa_tick()'::regprocedure,
      'public.pa_doc(uuid,text,jsonb)'::regprocedure
    ] loop
      if has_function_privilege('anon',f,'EXECUTE')
        or not has_function_privilege('authenticated',f,'EXECUTE')
      then raise exception 'Review workspace permissions on %',f; end if;
    end loop;
    f:='public.pa_vault(uuid,text,text,text,text,text[])'::regprocedure;
    if has_function_privilege('authenticated',f,'EXECUTE') or has_function_privilege('anon',f,'EXECUTE')
      or not has_function_privilege('service_role',f,'EXECUTE')
      or has_function_privilege('anon','private.pa_due(uuid)','EXECUTE')
      or has_function_privilege('authenticated','private.pa_due(uuid)','EXECUTE')
    then raise exception 'Check vault and scheduling permissions'; end if;
    if (select count(*) from pg_policy where polrelid='storage.objects'::regclass
       and polname in ('pa_upload','pa_pending_read','pa_remove'))<>3
    then raise exception 'Check document permissions'; end if;
  end if;
  foreach t in array array[
    'profiles','user_settings','conversations','messages','personal_memories','tasks',
    'reminders','automations','automation_runs','notes','documents','document_chunks',
    'connected_apps','oauth_credentials','tool_execution_logs','incomes','expenses',
    'budgets','savings_goals','notifications','activity_logs'
  ] loop
    r := (case when t='oauth_credentials' then 'private.' else 'public.' end || t)::regclass;
    if not (select relrowsecurity from pg_class where oid=r)
      or has_table_privilege('anon', r, 'SELECT,INSERT,UPDATE,DELETE')
      or has_table_privilege('authenticated', r, 'INSERT,DELETE,TRUNCATE')
      or not exists (select 1 from pg_trigger where tgrelid=r and tgname='pa_touch')
    then raise exception 'Review access or trigger on %', t; end if;
    if t='oauth_credentials' then
      if has_table_privilege('authenticated',r,'SELECT,UPDATE') or exists
        (select 1 from pg_policy where polrelid=r) then raise exception 'Unsafe OAuth privileges'; end if;
    elsif not exists (select 1 from pg_policy where polrelid=r and polname='pa_read')
      then raise exception 'Missing read policy on %', t;
    end if;
  end loop;
  if not exists (select 1 from storage.buckets where id='pa-documents' and not public and file_size_limit=10485760)
    or not exists (select 1 from pg_policy where polrelid='storage.objects'::regclass and polname='pa_read_document')
    then raise exception 'Check private storage'; end if;
  if not exists (select 1 from pg_trigger where tgname='pa_provision' and tgrelid='auth.users'::regclass)
    then raise exception 'Missing provisioning trigger'; end if;
  if exists (select 1 from auth.users u left join public.profiles p on p.id=u.id
    left join public.user_settings s on s.user_id=u.id where p.id is null or s.id is null)
    then raise exception 'Incomplete account provisioning'; end if;
  if not exists(select 1 from pg_extension where extname='vector') then raise exception 'Missing vector extension'; end if;
end
$$;
select public.pa_schema_version() as migration, '21 tables verified' as result,
  (select count(*) from pg_publication_tables where pubname='supabase_realtime'
   and schemaname='public' and tablename in ('messages','notifications','tasks')) as realtime_tables;
