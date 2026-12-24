-- Beauty DNA events (Dec 24). Run before merging beauty-dna-questions, next to 20261223_beauty_dna_barometer.sql.
-- Stores which question and what happened. Never the answer.
alter table public.app_events drop constraint if exists app_events_name_check;
alter table public.app_events add constraint app_events_name_check check (name in (
  'prompt_shown','prompt_dismissed','prompt_opened','prompts_pill_opened','answer_started','answer_posted','note_started','note_saved',
  'dna_shown','dna_later','dna_opened','dna_answered','dna_skipped','dna_left','dna_matched','dna_no_match','dna_failed','dna_followed'));
alter table public.app_events drop constraint if exists app_events_via_check;
alter table public.app_events add constraint app_events_via_check check (via in ('popup','feed','discover','notification','bell','cabinet','wishlist','settings','onboarding','link'));
alter table public.app_events add column if not exists step text;
alter table public.app_events drop constraint if exists app_events_step_check;
alter table public.app_events add constraint app_events_step_check check (step in ('shade','type','under','pattern','exact','water','color','scalp','concerns','goals'));
grant insert (step) on public.app_events to authenticated;

-- One row per way in: how many people got to each step (admins and test accounts left out)
create or replace view public.dna_funnel with (security_invoker = true) as
with e as (select ev.* from public.app_events ev join public.profiles p on p.id = ev.user_id
           where ev.name like 'dna\_%' and p.role <> 'admin' and not coalesce(p.is_test, false))
select coalesce(via, 'all') as via,
  count(distinct user_id) filter (where name = 'dna_shown') as saw_it,
  count(distinct user_id) filter (where name = 'dna_opened') as opened,
  count(distinct user_id) filter (where name = 'dna_answered') as answered_one,
  count(distinct user_id) filter (where name in ('dna_matched','dna_no_match','dna_failed')) as finished,
  count(distinct user_id) filter (where name = 'dna_matched') as got_matches,
  count(distinct user_id) filter (where name = 'dna_followed') as followed_someone,
  count(*) filter (where name = 'dna_followed') as follows,
  count(distinct user_id) filter (where name = 'dna_later') as said_later,
  count(distinct user_id) filter (where name = 'dna_failed') as match_errors
from e group by grouping sets ((via), ());

-- One row per question: where people skip or leave
create or replace view public.dna_questions with (security_invoker = true) as
select ev.step,
  count(distinct ev.user_id) filter (where ev.name = 'dna_answered') as answered,
  count(distinct ev.user_id) filter (where ev.name = 'dna_skipped') as skipped,
  count(distinct ev.user_id) filter (where ev.name = 'dna_left') as left_here
from public.app_events ev join public.profiles p on p.id = ev.user_id
where ev.step is not null and p.role <> 'admin' and not coalesce(p.is_test, false) group by ev.step;
revoke all on public.dna_funnel, public.dna_questions from anon, authenticated;
