-- Notifications part 1: build the opt-in pool before the sender exists (2026-12-11)
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  platform    text,
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at  timestamptz
);
alter table public.push_subscriptions enable row level security;
-- Owner-only. Writes go through save_push_subscription(); the sender (later) uses the service role.
create policy "push: own read"   on public.push_subscriptions for select using (auth.uid() = user_id);
create policy "push: own delete" on public.push_subscriptions for delete using (auth.uid() = user_id);

alter table public.profiles add column if not exists notif_status text
  check (notif_status in ('granted','denied','dismissed','unsupported'));
alter table public.profiles add column if not exists notif_asked_at timestamptz;

-- Save (or refresh) this device's subscription for the signed-in user. A shared device
-- that changes hands moves to the new user; refreshing keeps last_seen_at current.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null, p_platform text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'bad endpoint'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, platform)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), left(p_platform, 40))
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, platform = excluded.platform, last_seen_at = now(), revoked_at = null;
  update profiles set notif_status = 'granted', notif_asked_at = coalesce(notif_asked_at, now()) where id = auth.uid();
end; $$;
revoke all on function public.save_push_subscription(text,text,text,text,text) from public, anon;
grant execute on function public.save_push_subscription(text,text,text,text,text) to authenticated;

-- Pool size for quick-add (admins only)
create or replace function public.admin_push_pool()
returns table(people bigint, devices bigint, asked bigint, declined bigint) language sql stable security definer set search_path = public as $$
  select (select count(distinct user_id) from push_subscriptions where revoked_at is null),
         (select count(*) from push_subscriptions where revoked_at is null),
         (select count(*) from profiles where notif_asked_at is not null and deleted_at is null),
         (select count(*) from profiles where notif_status in ('denied','dismissed') and deleted_at is null)
  where public.viewer_is_admin();
$$;
revoke all on function public.admin_push_pool() from public, anon;
grant execute on function public.admin_push_pool() to authenticated;
