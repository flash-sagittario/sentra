-- Run one step at a time in the Supabase SQL editor.

-- STEP 1: back up. The "backup" schema is not exposed by the API, so the copies
-- cannot be read with a user token. (A copy in "public" would have no RLS.)
create schema if not exists backup;
create table backup.documents as table public.documents;
create table backup.chunks as table public.chunks;

select (select count(*) from backup.documents) as documents,  -- expect 30
       (select count(*) from backup.chunks) as chunks;        -- expect 93

-- STEP 2: only after step 1 shows 30 and 93. Removes the old data.
-- delete from public.chunks;
-- delete from public.documents;

-- ROLLBACK: only if you need the old data back.
-- delete from public.chunks;
-- delete from public.documents;
-- insert into public.documents select * from backup.documents;
-- insert into public.chunks select * from backup.chunks;
