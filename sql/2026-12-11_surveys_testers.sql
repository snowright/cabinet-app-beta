-- Beta feedback: in-app survey card + tester dashboard (2026-12-11)

-- 1) Last active: the app calls touch_last_seen() on open (writes at most every 15 min)
alter table public.profiles add column if not exists last_seen_at timestamptz;

create or replace function public.touch_last_seen() returns void
language sql security definer set search_path = public as $$
  update profiles set last_seen_at = now()
  where id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '15 minutes');
$$;
revoke execute on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

-- 2) Surveys: questions live in the database so they can change without a deploy
--    question shape: { "id": "q1", "type": "choice" | "multi" | "text" | "scale", "q": "…", "options": ["…"], "optional": true }
create table if not exists public.surveys (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  title text not null,
  intro text,
  questions jsonb not null default '[]'::jsonb,
  show_after_days int not null default 3,
  status text not null default 'draft' check (status in ('draft', 'live', 'closed')),
  created_at timestamptz not null default now()
);
alter table public.surveys enable row level security;
create policy "surveys: live ones are readable" on public.surveys for select to authenticated
  using (status = 'live' or public.viewer_is_admin());
create policy "surveys: admins manage" on public.surveys for all to authenticated
  using (public.viewer_is_admin()) with check (public.viewer_is_admin());

create table if not exists public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (survey_id, user_id)
);
alter table public.survey_responses enable row level security;
create policy "responses: read own or admin" on public.survey_responses for select to authenticated
  using (user_id = auth.uid() or public.viewer_is_admin());
create policy "responses: write own" on public.survey_responses for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.surveys s where s.id = survey_id and s.status = 'live'));
create policy "responses: update own" on public.survey_responses for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 3) Tester dashboard (admins only)
create or replace function public.admin_testers()
returns table (
  id uuid, username text, display_name text, is_test boolean, joined timestamptz, last_seen timestamptz,
  products bigint, notes bigint, following bigint, followers int, answers bigint, likes bigint, comments bigint,
  push_on boolean, pushes_sent bigint, pushes_opened bigint, surveys_done text[]
)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.is_test, p.created_at, p.last_seen_at,
    (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null),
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

-- 4) Starter surveys (live: each shows per person on their day 3 and day 7; questions and look get refined after rollout)
insert into public.surveys (key, title, intro, show_after_days, status, questions) values
('day3', 'Three days in', 'Two minutes. Brutal honesty welcome.', 3, 'live', '[
  {"id":"pitch","type":"text","q":"How would you describe cabinet. to a friend, in one sentence?"},
  {"id":"setup","type":"text","q":"Anything confusing or annoying so far?","optional":true},
  {"id":"done","type":"multi","q":"What have you done so far?","options":["Added products","Answered a prompt","Followed someone","Liked or commented"]},
  {"id":"found","type":"text","q":"Did you find a product you didn''t know about? Which one?","optional":true}
]'::jsonb),
('day7', 'One week in', 'Last one, promise. Two minutes.', 7, 'live', '[
  {"id":"why_open","type":"multi","q":"What made you open cabinet. this week?","options":["A notification","The prompt","Curiosity","A friend"]},
  {"id":"public_notes","type":"choice","q":"Did knowing your notes are public change what you wrote?","options":["Yes, I held back","A little","No"]},
  {"id":"trust","type":"text","q":"Whose cabinet did you trust most, and why?","optional":true},
  {"id":"pmf","type":"choice","q":"How would you feel if cabinet. went away?","options":["Very disappointed","Somewhat disappointed","Not disappointed"]},
  {"id":"change","type":"text","q":"One thing you''d add or change.","optional":true}
]'::jsonb)
on conflict (key) do nothing;
