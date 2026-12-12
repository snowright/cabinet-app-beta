-- Evergreen starter prompt (2026-12-11): always one prompt in Feed for new members.
-- Shown when no scheduled prompt is live; never notifies (notified_at set at creation).
alter table public.prompts add column if not exists is_evergreen boolean not null default false;
insert into public.prompts (question, subtitle, starts_at, status, notified_at, is_evergreen)
select 'What''s one product you''d tell a friend to buy?', 'Start your cabinet off with a rec.', '2026-12-01 11:00-06', 'scheduled', now(), true
where not exists (select 1 from public.prompts where is_evergreen);
-- the scheduler never announces an evergreen prompt
create or replace function public.notify_due_prompts() returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  for p in select id from prompts where status = 'scheduled' and notified_at is null and not is_evergreen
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
