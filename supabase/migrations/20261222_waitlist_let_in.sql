-- "Let them in" (2026-12-22): Symone lets a waitlist email in from quick-add › Waitlist.
-- Kept in its own table because anyone can add rows to waitlist; nobody but the server can write here.
create table if not exists public.waitlist_invites (
  waitlist_id   uuid primary key references public.waitlist(id) on delete cascade,
  let_in_by     uuid not null references public.profiles(id),
  let_in_at     timestamptz not null default now(),
  email_sent_at timestamptz
);
alter table public.waitlist_invites enable row level security;   -- no policies: only the functions below and the server
revoke all on public.waitlist_invites from anon, authenticated;

-- The admin list: who's waiting, who was let in, who has joined
create or replace function public.admin_waitlist()
returns table(id uuid, email text, source text, joined_list_at timestamptz, let_in_at timestamptz, email_sent_at timestamptz, account_at timestamptz, username text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  select w.id, w.email, w.source, w.created_at, i.let_in_at, i.email_sent_at, u.created_at::timestamptz, p.username::text
    from waitlist w
    left join waitlist_invites i on i.waitlist_id = w.id
    left join auth.users u on lower(u.email) = lower(w.email)
    left join profiles p on p.id = u.id
   order by w.created_at desc;
end $$;
revoke all on function public.admin_waitlist() from public, anon;
grant execute on function public.admin_waitlist() to authenticated;

-- The waitlist screen asks: has this email been let in? Returns the handle that let them in, else null.
create or replace function public.waitlist_pass(p_email text)
returns text language sql stable security definer set search_path to 'public' as $$
  select p.username::text from waitlist w
    join waitlist_invites i on i.waitlist_id = w.id
    join profiles p on p.id = i.let_in_by and p.deleted_at is null
   where lower(w.email) = lower(btrim(p_email)) limit 1;
$$;
revoke all on function public.waitlist_pass(text) from public;
grant execute on function public.waitlist_pass(text) to anon, authenticated;
