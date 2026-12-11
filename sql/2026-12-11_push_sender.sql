-- Notifications part 2: the sender (2026-12-11)
create extension if not exists pg_net with schema extensions;

alter table public.profiles add column if not exists timezone text not null default 'America/Chicago';

create table if not exists public.push_log (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  activity_id  uuid,
  kind         text,
  status       text not null,     -- sent | failed | no_device | skipped_quiet | skipped_cap | skipped_kind | skipped_read | skipped_user
  devices      int not null default 0,
  sent_at      timestamptz not null default now(),
  opened_at    timestamptz
);
create index if not exists push_log_recipient_sent on public.push_log (recipient_id, sent_at desc);
alter table public.push_log enable row level security;   -- no policies: service role + functions only

-- Shared secret between the trigger and the sender, created inside the database (never seen by anyone)
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'push_hook_secret', 'Trigger → send-push shared secret')
where not exists (select 1 from vault.secrets where name = 'push_hook_secret');

-- Keys for the sender; only the service role can call this
create or replace function public.get_push_config() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'public',      (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public_key'),
    'private',     (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key'),
    'subject',     (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_subject'),
    'hook_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret'));
$$;
revoke all on function public.get_push_config() from public, anon, authenticated;
grant execute on function public.get_push_config() to service_role;

-- New activity → ask the sender (async; never slows down or breaks the comment/follow itself)
create or replace function public.activity_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('comment', 'add_from', 'follow') then
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('activity_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end if;
  return new;
exception when others then
  return new;   -- a push problem must never block the action that caused it
end; $$;
drop trigger if exists activity_push on public.activity;
create trigger activity_push after insert on public.activity for each row execute function public.activity_push();

-- Save the device's time zone with its subscription (quiet hours use it)
drop function if exists public.save_push_subscription(text,text,text,text,text);
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null, p_platform text default null, p_timezone text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'bad endpoint'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, platform)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), left(p_platform, 40))
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, platform = excluded.platform, last_seen_at = now(), revoked_at = null;
  update profiles set notif_status = 'granted', notif_asked_at = coalesce(notif_asked_at, now()),
         timezone = case when p_timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)+$' then p_timezone else timezone end
   where id = auth.uid();
end; $$;
revoke all on function public.save_push_subscription(text,text,text,text,text,text) from public, anon;
grant execute on function public.save_push_subscription(text,text,text,text,text,text) to authenticated;

-- The app calls this when someone opens the app from a notification
create or replace function public.mark_push_opened(p_activity uuid) returns void
language sql security definer set search_path = public as $$
  update push_log set opened_at = coalesce(opened_at, now()) where activity_id = p_activity and recipient_id = auth.uid();
$$;
revoke all on function public.mark_push_opened(uuid) from public, anon;
grant execute on function public.mark_push_opened(uuid) to authenticated;

-- quick-add: add sent/opened (last 7 days) to the pool line
drop function if exists public.admin_push_pool();
create or replace function public.admin_push_pool()
returns table(people bigint, devices bigint, asked bigint, declined bigint, sent_7d bigint, opened_7d bigint) language sql stable security definer set search_path = public as $$
  select (select count(distinct user_id) from push_subscriptions where revoked_at is null),
         (select count(*) from push_subscriptions where revoked_at is null),
         (select count(*) from profiles where notif_asked_at is not null and deleted_at is null),
         (select count(*) from profiles where notif_status in ('denied','dismissed') and deleted_at is null),
         (select count(*) from push_log where status = 'sent' and sent_at > now() - interval '7 days'),
         (select count(*) from push_log where status = 'sent' and opened_at is not null and sent_at > now() - interval '7 days')
  where public.viewer_is_admin();
$$;
revoke all on function public.admin_push_pool() from public, anon;
grant execute on function public.admin_push_pool() to authenticated;
