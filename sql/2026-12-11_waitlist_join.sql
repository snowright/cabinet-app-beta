-- Front door (2026-12-11): the app's no-invite splash adds people to the existing waitlist
-- and shows their place in line. The list itself stays unreadable to the public.
create or replace function public.join_waitlist(p_email text, p_source text default 'app')
returns int
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(btrim(coalesce(p_email, '')));
  first_at timestamptz;
  pos int;
begin
  if length(e) > 254 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
  if not exists (select 1 from waitlist where lower(email) = e) then
    insert into waitlist (email, source) values (e, left(coalesce(nullif(btrim(p_source), ''), 'app'), 40))
    on conflict (email) do nothing;
  end if;
  select min(created_at) into first_at from waitlist where lower(email) = e;
  select count(*) into pos from waitlist where created_at <= first_at;
  return pos;
end $$;
revoke execute on function public.join_waitlist(text, text) from public;
grant execute on function public.join_waitlist(text, text) to anon, authenticated;
