-- Prompts (2026-12-11): a new question every 2–3 days during the beta. People answer with
-- 1–3 products from their own cabinet + one line. A scheduler sends one notification per new prompt.
create table if not exists public.prompts (
  id          uuid primary key default gen_random_uuid(),
  question    text not null check (char_length(question) between 3 and 120),
  subtitle    text check (char_length(subtitle) <= 140),
  starts_at   timestamptz,
  status      text not null default 'draft' check (status in ('draft', 'scheduled')),
  notified_at timestamptz,
  created_at  timestamptz not null default now()
);
alter table public.prompts enable row level security;
create policy "prompts: live ones are readable" on public.prompts for select
  using ((status = 'scheduled' and starts_at <= now()) or public.viewer_is_admin());
create policy "prompts: admins manage" on public.prompts for all
  using (public.viewer_is_admin()) with check (public.viewer_is_admin());

create table if not exists public.prompt_answers (
  id          uuid primary key default gen_random_uuid(),
  prompt_id   uuid not null references public.prompts(id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  product_ids uuid[] not null check (cardinality(product_ids) between 1 and 3),
  note        text check (char_length(note) <= 140),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (prompt_id, user_id)
);
create index if not exists prompt_answers_prompt on public.prompt_answers (prompt_id, created_at desc);
alter table public.prompt_answers enable row level security;
-- Same visibility as the person's cabinet (hides test/deactivated/private accounts)
create policy "answers: visible like cabinets" on public.prompt_answers for select using (public.can_view_cabinet(user_id));
create policy "answers: post own on a live prompt" on public.prompt_answers for insert with check (
  auth.uid() = user_id and exists (select 1 from public.prompts p where p.id = prompt_id and p.status = 'scheduled' and p.starts_at <= now()));
create policy "answers: edit own" on public.prompt_answers for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "answers: delete own" on public.prompt_answers for delete using (auth.uid() = user_id);

-- Scheduler: every 10 minutes, any prompt that just went live gets one notification (sent by send-push,
-- which applies quiet hours + the daily cap per person). Only prompts that started in the last 6h.
create extension if not exists pg_cron;
create or replace function public.notify_due_prompts() returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  for p in select id from prompts where status = 'scheduled' and notified_at is null
             and starts_at <= now() and starts_at > now() - interval '6 hours' loop
    update prompts set notified_at = now() where id = p.id;
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('prompt_id', p.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end loop;
end; $$;
revoke all on function public.notify_due_prompts() from public, anon, authenticated;
select cron.schedule('notify-due-prompts', '*/10 * * * *', $$ select public.notify_due_prompts(); $$);

-- Draft bank: Symone edits + schedules these in quick-add (11am Chicago, every 2–3 days)
insert into public.prompts (question, subtitle, starts_at, status) values
 ('Your holy grail under $20?', 'The cheap thing you''d fight for.', '2026-12-12 11:00-06', 'draft'),
 ('What''s saving your skin this winter?', 'Barrier repair, rich creams, the stuff getting you through December.', '2026-12-14 11:00-06', 'draft'),
 ('Viral and actually worth it', 'The internet made you buy it. It earned its spot.', '2026-12-16 11:00-06', 'draft'),
 ('What would you put in your best friend''s stocking?', 'The gift you know they''d actually use.', '2026-12-18 11:00-06', 'draft'),
 ('Your lip combo right now', 'Liner + balm, gloss, stain… show the stack.', '2026-12-21 11:00-06', 'draft'),
 ('Your 5-minute face', 'The bare minimum that still makes you feel put together.', '2026-12-23 11:00-06', 'draft'),
 ('The product you''ve rebought the most', 'Bottle no. ∞.', '2026-12-26 11:00-06', 'draft'),
 ('Smells like you', 'Your signature scent, body wash, or the lotion people ask about.', '2026-12-28 11:00-06', 'draft'),
 ('What are you finishing before 2027?', 'The almost-empties you''re determined to hit the bottom of.', '2026-12-30 11:00-06', 'draft'),
 ('One product on a desert island', 'Only one. Choose wisely.', '2027-01-02 11:00-06', 'draft'),
 ('Your hair MVP', 'Wash day, styling, or the one that saves a bad hair day.', '2027-01-05 11:00-06', 'draft'),
 ('The one thing you won''t let anyone borrow', 'Roommates, sisters, partners: hands off.', '2027-01-07 11:00-06', 'draft');
