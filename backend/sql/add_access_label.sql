-- Document access label on saved answers. Only adds two columns to public.messages.
-- It does not touch documents or chunks. Safe to run more than once.
-- Old messages keep null and show no label.
alter table public.messages
  add column if not exists access text check (access in ('all', 'hr', 'legal', 'admin'));
alter table public.messages
  add column if not exists source_access jsonb not null default '{}'::jsonb;
