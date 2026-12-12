-- Tester dashboard v2 + daily review push to admins (2026-12-11)

-- 1) Active days: one row per person per day they open the app (Chicago days), for "days active in week 1"
create table if not exists public.user_active_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.user_active_days enable row level security;   -- no policies: only the functions below touch it

create or replace function public.touch_last_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into user_active_days (user_id, day) values (auth.uid(), (now() at time zone 'America/Chicago')::date)
  on conflict do nothing;
  update profiles set last_seen_at = now()
  where id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '15 minutes');
end $$;
revoke execute on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

-- 2) Tester rows: adds new day 0 vs after, days active in first 7, products new to the catalog
drop function if exists public.admin_testers();
create or replace function public.admin_testers()
returns table (
  id uuid, username text, display_name text, is_test boolean, joined timestamptz, last_seen timestamptz,
  products bigint, day0_adds bigint, later_adds bigint, new_to_catalog bigint, active_days_wk1 bigint,
  notes bigint, following bigint, followers int, answers bigint, likes bigint, comments bigint,
  push_on boolean, pushes_sent bigint, pushes_opened bigint, surveys_done text[]
)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.is_test, p.created_at, p.last_seen_at,
    (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null),
    (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null and up.created_at < p.created_at + interval '1 day'),
    (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null and up.created_at >= p.created_at + interval '1 day'),
    (select count(*) from products pr where pr.created_by = p.id and pr.deleted_at is null),
    (select count(*) from user_active_days d where d.user_id = p.id and d.day < (p.created_at at time zone 'America/Chicago')::date + 7),
    (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null and coalesce(up.notes, '') <> ''),
    (select count(*) from follows f where f.follower_id = p.id),
    p.follower_count,
    (select count(*) from prompt_answers a where a.user_id = p.id),
    (select count(*) from cabinet_likes l where l.user_id = p.id),
    (select count(*) from cabinet_comments c where c.author_id = p.id),
    exists (select 1 from push_subscriptions s where s.user_id = p.id and s.revoked_at is null),
    (select count(*) from push_log g where g.recipient_id = p.id and g.status = 'sent'),
    (select count(*) from push_log g where g.recipient_id = p.id and g.opened_at is not null),
    array(select s.key from survey_responses r join surveys s on s.id = r.survey_id
          where r.user_id = p.id and r.completed_at is not null order by s.show_after_days)
  from profiles p
  where p.deleted_at is null and public.viewer_is_admin()
  order by p.last_seen_at desc nulls last;
$$;
revoke execute on function public.admin_testers() from public, anon;
grant execute on function public.admin_testers() to authenticated;

-- 3) One person's timeline: adds (with notes, and whether they brought the product to the catalog),
--    prompt answers, comments, follows. Newest first.
create or replace function public.admin_tester_activity(p_user uuid)
returns table (at timestamptz, kind text, title text, detail text, new_product boolean)
language sql stable security definer set search_path = public as $$
  select * from (
    select up.created_at, 'added', concat_ws(' · ', b.name, coalesce(pl.name, pr.name)), nullif(up.notes, ''), pr.created_by = p_user
    from user_products up join products pr on pr.id = up.product_id
    left join product_lines pl on pl.id = pr.product_line_id left join brands b on b.id = pl.brand_id
    where up.user_id = p_user and up.deleted_at is null
    union all
    select a.created_at, 'answered', q.question, a.note, false
    from prompt_answers a join prompts q on q.id = a.prompt_id where a.user_id = p_user
    union all
    select c.created_at, 'commented', coalesce('on @' || o.username, 'a comment'), c.body, false
    from cabinet_comments c left join profiles o on o.id = c.owner_id where c.author_id = p_user
    union all
    select f.created_at, 'followed', '@' || coalesce(o.username, '?'), null, false
    from follows f left join profiles o on o.id = f.following_id where f.follower_id = p_user
  ) t
  where public.viewer_is_admin()
  order by 1 desc limit 150;
$$;
revoke execute on function public.admin_tester_activity(uuid) from public, anon;
grant execute on function public.admin_tester_activity(uuid) to authenticated;

-- 4) Daily review push: 6pm Chicago (00:00 UTC in winter, 7pm in summer), only if products are waiting.
create or replace function public.notify_review_queue() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from products where not is_verified and deleted_at is null) then
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('review_digest', true),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end if;
end $$;
revoke all on function public.notify_review_queue() from public, anon, authenticated;
select cron.schedule('notify-review-queue', '0 0 * * *', $$ select public.notify_review_queue(); $$);
