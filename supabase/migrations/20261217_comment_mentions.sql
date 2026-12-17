-- @mentions in comments (2026-12-17)
-- Typing @username in a comment notifies that person (bell + push), like the owner already is.
--   • parsed on the server from the saved comment, so it can't be spoofed from the app
--   • never notifies the author, and skips the cabinet owner (they already get the 'comment' row)
--   • only people who can see that cabinet (public, or followers_only and they follow the owner)
--   • at most 10 people per comment; deleting the comment removes the notifications (FK cascade)

-- 1. New activity kind + whose cabinet the thread lives in (so a tap opens the right thread)
alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind = any (array['comment','like','follow','add_from','save','answer_like','mention']));
alter table public.activity add column if not exists cabinet_owner_id uuid references auth.users(id) on delete cascade;

-- 2. Comment saved → one 'mention' row per valid @username
create or replace function public.activity_on_comment_mentions()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into activity (recipient_id, actor_id, kind, product_id, comment_id, body, cabinet_owner_id)
  select r.id, new.author_id, 'mention', new.product_id, new.id, left(new.body, 200), new.owner_id
  from (
    select distinct lower(rtrim(m[1], '.')) as handle   -- "@katie." at the end of a sentence → katie
    from regexp_matches(new.body, '(?:^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{1,30})', 'g') as m
    limit 10
  ) h
  join profiles r on r.username = h.handle and r.deleted_at is null
  join profiles o on o.id = new.owner_id
  where r.id <> new.author_id
    and r.id <> new.owner_id
    and (not o.is_test or r.role = 'admin')
    and (o.cabinet_visibility = 'public'
         or (o.cabinet_visibility = 'followers_only'
             and exists (select 1 from follows f where f.follower_id = r.id and f.following_id = o.id)));
  return new;
exception when others then
  return new;   -- a mention problem must never block the comment itself
end $$;

drop trigger if exists trg_activity_comment_mentions on public.cabinet_comments;
create trigger trg_activity_comment_mentions after insert on public.cabinet_comments
  for each row execute function public.activity_on_comment_mentions();

-- 3. Mentions push too (same sender, quiet hours + daily cap still apply)
create or replace function public.activity_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.kind in ('comment', 'add_from', 'follow', 'save', 'mention') then
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('activity_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end if;
  return new;
exception when others then
  return new;
end; $$;
