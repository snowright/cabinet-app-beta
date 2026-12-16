-- Wrong photo flags (Dec 16). Anyone with the product in their cabinet can flag its photo.
-- Product photo the finder pulled from the web (image_source = auto): taken down right away (no photo beats a
-- wrong one), its source site is remembered so the finder skips it next time, and it shows in quick-add.
-- Hand-picked photo: kept until a second person flags it, but sent back through the nightly photo audit.
-- Wrong shade photo: that shade photo comes down and goes back in the shade finder's queue.
-- Additive only.

create table if not exists public.product_photo_flags (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  shade text,
  reason text not null check (reason in ('different_product','wrong_shade','bad_photo','other')),
  image_url text,
  outcome text,
  created_at timestamptz not null default now()
);
create index if not exists product_photo_flags_product on public.product_photo_flags (product_id, created_at desc);
alter table public.product_photo_flags enable row level security;
drop policy if exists "photo flags: read own or admin" on public.product_photo_flags;
create policy "photo flags: read own or admin" on public.product_photo_flags for select
  using (user_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'admin'));

create or replace function public.flag_product_photo(p_product_id uuid, p_reason text, p_shade text default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_p products%rowtype;
  v_s product_shades%rowtype;
  v_admin boolean;
  v_host text; v_flags int; v_out text;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_reason not in ('different_product','wrong_shade','bad_photo','other') then raise exception 'bad reason'; end if;
  if (select count(*) from product_photo_flags where user_id = v_uid and created_at > now() - interval '1 day') >= 30 then
    raise exception 'daily limit reached';
  end if;
  select * into v_p from products where id = p_product_id and deleted_at is null;
  if not found then raise exception 'product not found'; end if;
  select coalesce(role = 'admin', false) into v_admin from profiles where id = v_uid;

  -- A wrong shade photo: take that shade photo down and queue the shade again
  if p_reason = 'wrong_shade' and nullif(btrim(coalesce(p_shade,'')),'') is not null then
    select * into v_s from product_shades where product_id = p_product_id and key = shade_key(p_shade) and image_url is not null limit 1;
    if found then
      v_host := nullif(substring(coalesce(v_s.source_url,'') from '^https?://(?:www\.)?([^/]+)'), '');
      update product_shades set
        image_url = null, status = 'pending', checked_at = null, updated_at = now(),
        metadata = coalesce(metadata,'{}'::jsonb) - 'photo_audit' || jsonb_build_object(
          'photo_flag', jsonb_build_object('at', now(), 'by', v_uid, 'image_url', v_s.image_url),
          'bad_sources', coalesce(metadata->'bad_sources','[]'::jsonb) || coalesce(to_jsonb(v_host), '[]'::jsonb))
        where id = v_s.id;
      insert into product_photo_flags (product_id, user_id, shade, reason, image_url, outcome) values (p_product_id, v_uid, p_shade, p_reason, v_s.image_url, 'shade_removed');
      return 'shade_removed';
    end if;
  end if;

  if v_p.image_url is null then
    insert into product_photo_flags (product_id, user_id, shade, reason, image_url, outcome) values (p_product_id, v_uid, p_shade, p_reason, null, 'no_photo');
    return 'no_photo';
  end if;

  select count(distinct user_id) + 1 into v_flags from product_photo_flags
    where product_id = p_product_id and image_url = v_p.image_url and user_id <> v_uid;
  v_host := v_p.metadata->>'image_found_on';

  if coalesce(v_p.metadata->>'image_source','manual') = 'auto' or v_flags >= 2 or v_admin then
    update products set image_url = null, updated_at = now(),
      metadata = coalesce(metadata,'{}'::jsonb) - 'photo_audit' || jsonb_build_object(
        'image_status', 'flagged_by_user', 'image_needs_review', true, 'image_redo', false,
        'image_flagged_url', v_p.image_url,
        'image_bad_sources', coalesce(metadata->'image_bad_sources','[]'::jsonb) || coalesce(to_jsonb(v_host), '[]'::jsonb))
      where id = p_product_id;
    v_out := 'removed';
  else
    update products set updated_at = now(),
      metadata = coalesce(metadata,'{}'::jsonb) - 'photo_audit' || jsonb_build_object('image_needs_review', true, 'photo_flags', v_flags)
      where id = p_product_id;
    v_out := 'flagged';
  end if;
  insert into product_photo_flags (product_id, user_id, shade, reason, image_url, outcome) values (p_product_id, v_uid, p_shade, p_reason, v_p.image_url, v_out);
  return v_out;
end $$;

revoke all on function public.flag_product_photo(uuid, text, text) from public, anon;
grant execute on function public.flag_product_photo(uuid, text, text) to authenticated;
