-- Held pushes (Dec 23, B52): every 10 minutes, ask send-push to group and send what's waiting (quiet hours, daily limit, new followers).
create index if not exists push_log_held on public.push_log (recipient_id, sent_at) where status = 'held';
create or replace function public.flush_held_pushes() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (select 1 from push_log where status = 'held') then
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('flush', true),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end if;
end $$;
revoke all on function public.flush_held_pushes() from public, anon, authenticated;
select cron.schedule('flush-held-pushes', '*/10 * * * *', $$ select public.flush_held_pushes(); $$);
