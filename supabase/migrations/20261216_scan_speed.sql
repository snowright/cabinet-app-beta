-- Scan speed logging (2026-12-16)
-- Two speeds to track day over day:
--   1. Reading the photo: how long the scanner takes to see what's in it (ms_read)
--   2. Finding it in the library: catalog matching (ms_match) plus the web-search second look for unsure items (ms_verify)
-- ms_total is the whole server request; client_ms is what the person felt, from picking the photo
-- to seeing results (includes shrinking the photo, upload and any Google Lens follow-up).
-- Additive only: every column is nullable, nothing existing changes.

alter table public.scan_log
  add column if not exists ms_total integer,
  add column if not exists ms_read integer,
  add column if not exists ms_match integer,
  add column if not exists ms_verify integer,
  add column if not exists verified_count integer,
  add column if not exists image_kb integer,
  add column if not exists client_ms integer;

-- The app reports client_ms once per scan, for the signed-in person's own scan only.
create or replace function public.log_scan_client_ms(p_scan uuid, p_ms integer)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update scan_log
     set client_ms = least(greatest(p_ms, 0), 600000)
   where id = p_scan and user_id = auth.uid() and client_ms is null;
$$;

revoke all on function public.log_scan_client_ms(uuid, integer) from public, anon;
grant execute on function public.log_scan_client_ms(uuid, integer) to authenticated, service_role;
