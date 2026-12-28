-- Sentra: chat history tables `chat_groups`, `chats` and `messages`.
--
-- Chat history belongs to the person who wrote it. Row-Level Security lets only the
-- owner (user_id = auth.uid()) read or change a row. Admin cannot read other people's
-- chats, and the service key is not used for chat history.
--
-- What is saved per message: the question, the answer text, the source filenames, the
-- model (A, B or C) and the role the person had at that moment. No chunk content is
-- saved. The role is filled in by the database from the JWT (app_metadata), so the
-- browser cannot forge it.
--
-- Run after create_tables.sql. This file does not depend on the other files in backend/sql/.
-- Safe to re-run: tables use "create table if not exists", so a re-run does NOT change the
-- columns of an existing table; everything else (columns added with "add column if not exists",
-- policies, grants, triggers, functions) is replaced with the current version.
-- While the tables are empty you can start over with:
--   drop table public.messages, public.chats, public.chat_groups;
-- and run this file again.


-- 1. Tables -----------------------------------------------------------------------------

create table if not exists public.chat_groups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (btrim(name) <> '' and char_length(name) <= 60),
  created_at timestamptz not null default now()
);

-- Group names are unique per person, ignoring capitals and outer spaces
-- ("IT policies" and "it policies " are the same name). The app shows error code 23505 as
-- "A group with that name already exists."
create unique index if not exists chat_groups_user_name_key
  on public.chat_groups (user_id, lower(btrim(name)));

create table if not exists public.chats (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- null = ungrouped (shown as "Uncategorized"). A pinned chat keeps its group_id, so
  -- unpinning returns it to the old group. Deleting a group ungroups its chats.
  group_id   uuid references public.chat_groups (id) on delete set null,
  title      text not null check (btrim(title) <> '' and char_length(title) <= 80),
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  -- Last activity. Raised by the trigger below when a message is saved, and by the app when
  -- a chat is moved to a group. Rename and pin do not change it.
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.chats (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Keep the 2000 limit in step with MAX_QUERY_CHARS in the frontend and the backend.
  question    text not null check (char_length(question) <= 2000),
  -- A message is saved only when its answer has arrived, so answer is never null.
  answer      text not null,
  sources     text[] not null default '{}',
  model       text not null check (model in ('A', 'B', 'C')),
  -- Filled in by the database from the signed-in person's JWT. The app never sends it.
  role        text not null default (auth.jwt() -> 'app_metadata' ->> 'role')
                   check (role in ('admin', 'hr', 'legal', 'employee')),
  asked_at    timestamptz not null,
  answered_at timestamptz not null default now()
);

-- Set when a question is edited and its answer asked again (edit feature, built later).
alter table public.messages add column if not exists edited_at timestamptz;

-- Access label of the answer and of each cited file (same as add_access_label.sql).
alter table public.messages
  add column if not exists access text check (access in ('all', 'hr', 'legal', 'admin'));
alter table public.messages
  add column if not exists source_access jsonb not null default '{}'::jsonb;

-- Indexes for the sidebar, the All chats page (newest first) and opening one chat.
create index if not exists chats_user_recent_idx on public.chats (user_id, updated_at desc, id desc);
create index if not exists chats_group_idx       on public.chats (group_id);
create index if not exists messages_chat_idx     on public.messages (chat_id, asked_at);


-- 2. Triggers --------------------------------------------------------------------------------

-- A new message makes its chat the most recent one.
create or replace function public.touch_chat_on_message()
 returns trigger
 language plpgsql
 set search_path = ''
as $function$
begin
  update public.chats set updated_at = now() where id = new.chat_id;
  return new;
end;
$function$;

drop trigger if exists messages_touch_chat on public.messages;

create trigger messages_touch_chat
after insert on public.messages
for each row execute function public.touch_chat_on_message();

-- Editing a message re-stamps the role from the JWT (never from the browser) and the edit time.
create or replace function public.stamp_edited_message()
 returns trigger
 language plpgsql
 set search_path = ''
as $function$
begin
  new.role := auth.jwt() -> 'app_metadata' ->> 'role';
  new.edited_at := now();
  return new;
end;
$function$;

drop trigger if exists messages_stamp_edit on public.messages;

create trigger messages_stamp_edit
before update on public.messages
for each row execute function public.stamp_edited_message();


-- 3. Row-Level Security: owner only ---------------------------------------------------------

alter table public.chat_groups enable row level security;
alter table public.chats       enable row level security;
alter table public.messages    enable row level security;

drop policy if exists own_chat_groups on public.chat_groups;
create policy own_chat_groups on public.chat_groups
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- A chat can only be placed in a group that the same person owns.
drop policy if exists own_chats on public.chats;
create policy own_chats on public.chats
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and (
    group_id is null
    or exists (
      select 1 from public.chat_groups g
      where g.id = group_id and g.user_id = (select auth.uid())
    )
  )
);

-- A message can only be added to a chat that the same person owns.
drop policy if exists own_messages on public.messages;
create policy own_messages on public.messages
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.chats c
    where c.id = chat_id and c.user_id = (select auth.uid())
  )
);


-- 4. Privileges -----------------------------------------------------------------------------
-- New Supabase tables do not grant these automatically.
-- messages: only the columns listed in the UPDATE grant can be edited. user_id, chat_id,
-- asked_at and the id can never be changed, and role is set by the trigger above.
grant select, insert, update, delete on public.chat_groups, public.chats to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant update (question, answer, sources, model, answered_at, edited_at) on public.messages to authenticated;

-- anon gets nothing; authenticated gets nothing beyond what it needs.
revoke all on public.chat_groups, public.chats, public.messages from anon;
revoke references, trigger, truncate on public.chat_groups, public.chats, public.messages from authenticated;


-- 5. All chats page: list, filter and search, newest first ------------------------------------
-- Runs as the caller (no SECURITY DEFINER), so the policies above apply and a person only
-- ever sees their own chats.
--   term            search text; matches the title, a question or an answer. strpos() is used
--                   instead of ILIKE so that % and _ typed by the person are matched literally,
--                   and the ** marks around underlined keywords in answers are ignored.
--   only_pinned     only pinned chats
--   only_group      only chats of this group (pinned ones included)
--   only_ungrouped  only chats without a group ("Uncategorized")
-- Paging is keyset based: pass the updated_at and id of the last row received to get the next
-- page. This stays correct when chats move up the list between two page loads.

drop function if exists public.list_chats(text, integer, timestamptz, uuid);
drop function if exists public.list_chats(text, integer, timestamptz, uuid, boolean, uuid, boolean);

create function public.list_chats(
  term             text        default null,
  page_size        integer     default 20,
  after_updated_at timestamptz default null,
  after_id         uuid        default null,
  only_pinned      boolean     default false,
  only_group       uuid        default null,
  only_ungrouped   boolean     default false
)
 returns table(id uuid, group_id uuid, title text, pinned boolean, created_at timestamptz, updated_at timestamptz)
 language sql
 stable
 set search_path = ''
as $function$
  select c.id, c.group_id, c.title, c.pinned, c.created_at, c.updated_at
  from public.chats c
  where (not only_pinned or c.pinned)
    and (only_group is null or c.group_id = only_group)
    and (not only_ungrouped or c.group_id is null)
    and (
      nullif(btrim(term), '') is null
      or strpos(lower(c.title), lower(btrim(term))) > 0
      or exists (
        select 1 from public.messages m
        where m.chat_id = c.id
          and (
            strpos(lower(m.question), lower(btrim(term))) > 0
            or strpos(lower(replace(m.answer, '**', '')), lower(btrim(term))) > 0
          )
      )
    )
    and (after_updated_at is null or (c.updated_at, c.id) < (after_updated_at, after_id))
  order by c.updated_at desc, c.id desc
  limit least(greatest(page_size, 1), 100);
$function$;

revoke execute on function public.list_chats(text, integer, timestamptz, uuid, boolean, uuid, boolean) from public, anon;
grant execute on function public.list_chats(text, integer, timestamptz, uuid, boolean, uuid, boolean) to authenticated;


-- Checks against a live database (run separately):
--   -- RLS must be true on all three tables:
--   select tablename, rowsecurity from pg_tables
--   where schemaname = 'public' and tablename in ('chat_groups', 'chats', 'messages');
--
--   -- One policy per table:
--   select tablename, policyname, cmd from pg_policies
--   where schemaname = 'public' and tablename in ('chat_groups', 'chats', 'messages');
--
-- Backup and restore (Table Editor > export or import CSV): keep the id columns and restore
-- in this order: chat_groups, chats, messages. Restored rows only work for the same
-- Supabase Auth users (user_id), so do not recreate the test accounts.
