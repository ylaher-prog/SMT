create table public.teacher_access (
  id text primary key,
  email text unique not null check (email = lower(trim(email))),
  teacher jsonb not null,
  enabled boolean not null default true,
  administrator boolean not null default false,
  approved_by uuid,
  approved_at timestamptz default now(),
  check (teacher->>'id' is not distinct from id),
  check (teacher->>'email' is not distinct from email)
);
alter table public.teacher_access enable row level security;
revoke all on public.teacher_access from public, anon, authenticated;
grant select, insert, update on public.teacher_access to service_role;
