-- Dedicated SMT Auth project. Allow first email sign-in only for approved accounts.
create function public.check_smt_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.teacher_access
                 where enabled and email = lower(new.email)) then
    raise exception 'Approval required';
  end if;
  return new;
end;
$$;
revoke all on function public.check_smt_approval() from public, anon, authenticated;
create trigger smt_approved_signup before insert on auth.users
for each row execute function public.check_smt_approval();
