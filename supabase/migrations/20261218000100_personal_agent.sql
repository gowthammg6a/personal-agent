-- PERSONAL AGENT · Phase 1. Apply once to a fresh Supabase project as postgres.
-- All operations commit together. A naming conflict aborts instead of replacing data.
begin;

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create schema if not exists private;
set local search_path = public, extensions, pg_catalog;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  avatar_url text check (char_length(avatar_url) <= 2048)
);
create table public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  language text not null default 'en' check (language in ('en','ta','ta-en')),
  theme text not null default 'dark' check (theme in ('light','dark','system')),
  timezone text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 80),
  memory_enabled boolean not null default false,
  notifications_enabled boolean not null default false,
  default_mode text not null default 'general'
    check (default_mode in ('general','study','coding','research','productivity','finance','creative'))
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat' check (char_length(title) between 1 and 200),
  pinned boolean not null default false,
  summary text,
  mode text not null default 'general' check (mode in
    ('general','study','coding','research','productivity','finance','creative')),
  unique (user_id, id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('user','assistant','tool')),
  body text not null,
  request_id uuid not null default gen_random_uuid(),
  sequence_no integer not null default 0 check (sequence_no >= 0),
  status text not null default 'complete' check (status in ('streaming','complete','stopped','error')),
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  unique(user_id, request_id, role, sequence_no),
  foreign key(user_id, conversation_id) references public.conversations(user_id, id) on delete cascade
);
create table public.personal_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  category text not null default 'general',
  approved_at timestamptz not null,
  embedding vector(768),
  embedding_model text,
  check (embedding is null or embedding_model is not null)
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 250),
  details text, category text not null default 'Personal',
  priority smallint not null default 2 check (priority between 1 and 3),
  due_at timestamptz, completed_at timestamptz, recurrence_rule text,
  unique (user_id, id)
);
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid, title text not null check (char_length(btrim(title)) between 1 and 250),
  remind_at timestamptz not null, timezone text not null default 'Asia/Kolkata',
  recurrence_rule text, enabled boolean not null default true,
  foreign key (user_id, task_id) references public.tasks(user_id, id) on delete cascade
);
create table public.automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  kind text not null check (kind in ('reminder','task_summary','expense_report','meeting_alert')),
  parameters jsonb not null default '{}' check (jsonb_typeof(parameters)='object'),
  recurrence_rule text, timezone text not null default 'Asia/Kolkata',
  next_run_at timestamptz, enabled boolean not null default true,
  unique (user_id, id)
);
create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  automation_id uuid not null, scheduled_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  finished_at timestamptz, error_code text,
  foreign key (user_id, automation_id) references public.automations(user_id, id) on delete cascade,
  unique (user_id, automation_id, scheduled_at)
);
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text not null default '', tags text[] not null default '{}', pinned boolean not null default false
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  original_name text not null check (char_length(original_name) between 1 and 255),
  object_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain','text/csv','image/png','image/jpeg')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  status text not null default 'pending' check (status in ('pending','processing','ready','error')),
  check (object_path = user_id::text || '/' || id::text),
  unique(user_id, id)
);
create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null, ordinal integer not null check (ordinal >= 0),
  page_no integer check (page_no > 0), body text not null check (char_length(body) > 0),
  embedding vector(768), embedding_model text,
  check (embedding is null or embedding_model is not null),
  foreign key (user_id, document_id) references public.documents(user_id, id) on delete cascade,
  unique (user_id, document_id, ordinal)
);
create table public.connected_apps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gmail','calendar','drive','weather','web_search')),
  scopes text[] not null default '{}',
  status text not null default 'disconnected' check (status in ('connected','expired','disconnected','revoked')),
  connected_at timestamptz, unique(user_id, provider), unique(user_id, id)
);
-- The OAuth adapter must use authenticated encryption before writing any bytes.
-- No exposed RPC or end-user policy can read this table.
create table private.oauth_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app_id uuid not null, ciphertext bytea not null check (octet_length(ciphertext) > 16),
  nonce bytea not null check (octet_length(nonce) = 12),
  key_version integer not null check (key_version >= 1), expires_at timestamptz,
  unique (user_id, app_id), unique(key_version, nonce),
  foreign key (user_id, app_id) references public.connected_apps(user_id, id) on delete cascade
);
create table public.tool_execution_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tool_name text not null, request_id uuid not null, payload_hash text not null,
  status text not null check (status in ('proposed','denied','running','succeeded','failed','unknown')),
  requires_confirmation boolean not null default true,
  confirmed_at timestamptz, expires_at timestamptz, error_code text,
  check (not requires_confirmation or status not in ('running','succeeded') or
    (confirmed_at is not null and expires_at is not null and confirmed_at < expires_at)),
  unique(user_id, request_id)
);
create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  source text not null check (char_length(btrim(source)) between 1 and 100),
  received_on date not null, memo text
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  category text not null check (char_length(btrim(category)) between 1 and 100),
  spent_on date not null, memo text
);
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 1 and 100),
  month_start date not null check (extract(day from month_start) = 1),
  amount numeric(14,2) not null check (amount >= 0 and amount <> 'NaN'::numeric),
  unique(user_id, month_start, category)
);
create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  target numeric(14,2) not null check (target > 0 and target <> 'NaN'::numeric),
  saved numeric(14,2) not null default 0 check (saved >= 0 and saved <> 'NaN'::numeric),
  target_date date
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, body text not null, read_at timestamptz,
  dedup_key text, unique(user_id, dedup_key)
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event text not null, resource_id uuid, request_id uuid, outcome text not null
);

create function private.pa_touch() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end
$$;
revoke all on function private.pa_touch() from public, anon, authenticated;

-- Fail closed. Grant only the operations shipped in this phase.
do $$
declare
  t text;
  relation regclass;
  owner_column text;
begin
  foreach t in array array[
    'profiles','user_settings','conversations','messages','personal_memories','tasks',
    'reminders','automations','automation_runs','notes','documents','document_chunks',
    'connected_apps','oauth_credentials','tool_execution_logs','incomes','expenses',
    'budgets','savings_goals','notifications','activity_logs'
  ] loop
    relation := (case when t='oauth_credentials' then 'private.' else 'public.' end || t)::regclass;
    owner_column := case when t='profiles' then 'id' else 'user_id' end;
    execute format('alter table %s add column created_at timestamptz not null default now(),
       add column updated_at timestamptz not null default now()', relation);
    execute format('create trigger pa_touch before update on %s for each row execute function private.pa_touch()', relation);
    execute format('alter table %s enable row level security', relation);
    execute format('revoke all privileges on table %s from public, anon, authenticated', relation);
    if t='oauth_credentials' then
      execute format('revoke all privileges on table %s from service_role', relation);
      continue;
    end if;
    execute format('grant select on table %s to authenticated', relation);
    execute format('create policy pa_read on %s for select to authenticated using
      ((select auth.uid()) = %I)', relation, owner_column);
    if t in ('profiles','user_settings','notifications') then
      execute format('create policy pa_change on %s for update to authenticated using
        ((select auth.uid()) = %I) with check ((select auth.uid()) = %I)', relation, owner_column, owner_column);
    end if;
    if t not in ('profiles','user_settings') then
      execute format('create index on %s (user_id, created_at desc)', relation);
    end if;
  end loop;
end
$$;
grant update(display_name) on public.profiles to authenticated;
grant update(language,theme,memory_enabled,notifications_enabled,default_mode) on public.user_settings to authenticated;
grant update(read_at) on public.notifications to authenticated;
create index messages_history on public.messages(user_id, conversation_id, created_at, id);
create index tasks_pending on public.tasks(user_id, due_at) where completed_at is null;
create index reminders_due on public.reminders(remind_at) where enabled;
create index reminders_task on public.reminders(user_id, task_id);
create index automations_due on public.automations(next_run_at) where enabled;
create index runs_queue on public.automation_runs(scheduled_at) where status='queued';
create index expenses_month on public.expenses(user_id, spent_on, category);
create index incomes_month on public.incomes(user_id, received_on);
create index conversations_recent on public.conversations(user_id, pinned desc, updated_at desc);
create index notes_text on public.notes using gin (to_tsvector('simple', title || ' ' || body));
create index memories_text on public.personal_memories using gin (to_tsvector('simple', content));
create index chunks_text on public.document_chunks using gin (to_tsvector('simple', body));
-- Exact per-user vector search for small collections. Add ANN indexes after measuring recall.

create function private.pa_provision() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.profiles(id) values (new.id) on conflict (id) do nothing;
  insert into public.user_settings(user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end
$$;
revoke all on function private.pa_provision() from public, anon, authenticated;
create trigger pa_provision after insert on auth.users
  for each row execute function private.pa_provision();
insert into public.profiles(id) select id from auth.users on conflict do nothing;
insert into public.user_settings(user_id) select id from auth.users on conflict do nothing;

-- Private, immutable object names. Upload and deletion are reserved for the document service.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('pa-documents', 'pa-documents', false, 10485760, array[
  'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain','text/csv','image/png','image/jpeg']);
create policy pa_read_document on storage.objects for select to authenticated using (
  bucket_id='pa-documents' and (storage.foldername(name))[1]=(select auth.uid())::text
  and exists (select 1 from public.documents d where d.user_id=(select auth.uid())
    and d.object_path=storage.objects.name and d.status='ready')
);

do $$
declare t text;
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
    foreach t in array array['tasks','notifications','messages'] loop
      if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
          and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end
$$;

-- RLS still applies inside both functions. The caller cannot supply an owner ID.
create function public.pa_workspace() returns jsonb language sql stable security invoker
set search_path = '' as $$
  select jsonb_build_object('user_id', p.id, 'display_name', p.display_name,
    'language', s.language, 'timezone', s.timezone)
  from public.profiles p join public.user_settings s on s.user_id = p.id
  where p.id=(select auth.uid())
$$;
create function public.pa_save_workspace(p_display_name text, p_language text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80
     or p_display_name ~ '[[:cntrl:]]' then raise exception 'Invalid display name' using errcode='22023'; end if;
  update public.profiles set display_name=btrim(p_display_name) where id=(select auth.uid());
  if not found then raise exception 'Missing profile'; end if;
  update public.user_settings set language=p_language where user_id=(select auth.uid());
  if not found then raise exception 'Missing settings'; end if;
  return public.pa_workspace();
end
$$;
revoke all on function public.pa_workspace(), public.pa_save_workspace(text,text) from public, anon;
grant execute on function public.pa_workspace(), public.pa_save_workspace(text,text) to authenticated;

-- Public installation marker. No user rows or secrets are exposed.
create function public.pa_schema_version() returns text language sql stable security invoker
set search_path = '' as $$ select '20261218000100'::text $$;
revoke all on function public.pa_schema_version() from public;
grant execute on function public.pa_schema_version() to anon, authenticated;
notify pgrst, 'reload schema';
commit;
