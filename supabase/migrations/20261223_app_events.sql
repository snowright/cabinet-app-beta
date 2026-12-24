-- Bare-bones event tracking (Dec 23, I33): prompts and notes only. Covered by "Usage data" in the Privacy Policy.
-- Stores who, what, which prompt and where from. Never the words of a note or an answer.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (name in ('prompt_shown','prompt_dismissed','prompt_opened','prompts_pill_opened','answer_started','answer_posted','note_started','note_saved')),
  via text check (via in ('popup','feed','discover','notification','bell','cabinet','wishlist')),
  prompt_id uuid references public.prompts(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists app_events_name_at on public.app_events (name, created_at);
create index if not exists app_events_prompt on public.app_events (prompt_id) where prompt_id is not null;
create index if not exists app_events_user on public.app_events (user_id);
alter table public.app_events enable row level security;
revoke all on public.app_events from anon, authenticated;
grant insert (name, via, prompt_id) on public.app_events to authenticated;   -- write-only, always as yourself, always now
drop policy if exists "log own events" on public.app_events;
create policy "log own events" on public.app_events for insert to authenticated with check (user_id = (select auth.uid()));

-- One row per prompt: how many people got to each step (admins and test accounts left out)
create or replace view public.prompt_funnel with (security_invoker = true) as
with p as (select id from public.profiles where role <> 'admin' and not coalesce(is_test, false)),
     e as (select ev.* from public.app_events ev join p on p.id = ev.user_id where ev.prompt_id is not null)
select pr.id as prompt_id, pr.question, pr.starts_at,
  count(distinct e.user_id) filter (where e.name = 'prompt_shown') as saw_it,
  count(distinct e.user_id) filter (where e.name = 'prompt_shown' and e.via = 'popup') as got_popup,
  count(distinct e.user_id) filter (where e.name = 'prompt_dismissed' and e.via = 'popup') as closed_popup,
  count(distinct e.user_id) filter (where e.name = 'prompt_opened') as tapped_it,
  count(distinct e.user_id) filter (where e.name = 'answer_started') as started_answer,
  (select count(*) from public.prompt_answers a join p on p.id = a.user_id where a.prompt_id = pr.id) as answered
from public.prompts pr left join e on e.prompt_id = pr.id
where pr.status = 'scheduled' and pr.starts_at <= now()
group by pr.id, pr.question, pr.starts_at order by pr.starts_at desc;
revoke all on public.prompt_funnel from anon, authenticated;
