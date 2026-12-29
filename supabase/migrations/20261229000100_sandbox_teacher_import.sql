create table public.sandbox_teacher_import (
 id uuid primary key default gen_random_uuid(),
 admin_id uuid not null references auth.users(id) on delete cascade,
 code text not null, name text not null, email text unique not null,
 expires_at timestamptz not null default (now()+interval '7 days'),
 outcome text not null default 'queued' check(outcome in ('queued','saved','conflict','check_setup'))
);
alter table public.sandbox_teacher_import enable row level security;
revoke all on public.sandbox_teacher_import from public, anon, authenticated;
grant select, update(outcome) on public.sandbox_teacher_import to authenticated;
create policy read_own_import on public.sandbox_teacher_import for select to authenticated using (admin_id=(select auth.uid()) and expires_at>now());
create policy finish_own_import on public.sandbox_teacher_import for update to authenticated using (admin_id=(select auth.uid()) and outcome='queued' and expires_at>now()) with check (admin_id=(select auth.uid()) and outcome<>'queued');
