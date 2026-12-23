-- Product descriptions, reviewed in quick-add › Descriptions (2026-12-22, F47).
-- Drafts wait here. Nothing reaches product_lines.description (what the app reads, and what search
-- folds into search_more) until an admin saves it. RLS on with no policies: the functions below are the only way in.
create table if not exists public.description_drafts (
  product_line_id uuid primary key references public.product_lines(id) on delete cascade,
  draft       text not null check (char_length(btrim(draft)) between 1 and 80),
  source_url  text,
  note        text,                       -- set when the writer wasn't sure; those sort first
  status      text not null default 'waiting' check (status in ('waiting', 'saved', 'skipped')),
  previous    text,                       -- the live line it replaced
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
alter table public.description_drafts enable row level security;
revoke all on public.description_drafts from anon, authenticated;

-- p_view: 'review' (drafts waiting) | 'missing' (no line and no draft waiting) | 'written' (has a line)
create or replace function public.admin_descriptions(p_view text default 'review', p_query text default '', p_limit int default 50, p_offset int default 0)
returns table(line_id uuid, brand text, name text, category text, image_url text, current_line text, draft text,
              source_url text, note text, in_cabinets bigint, in_wishlists bigint, total bigint)
language plpgsql stable security definer set search_path to 'public', 'extensions' as $$
declare q text := search_fold(coalesce(p_query, ''));
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  with cab as (select up.product_id pid, count(distinct up.user_id) n from user_products up where up.deleted_at is null group by 1),
       wish as (select cl.product_id pid, count(distinct cl.user_id) n from cabinet_likes cl where cl.wishlist group by 1),
       rows as (
    select pl.id, b.name::text bn, pl.name::text ln, pl.category::text cat, max(p.image_url) img, nullif(btrim(pl.description), '') cur,
           case when d.status = 'waiting' then d.draft end dr, d.source_url src, d.note nt,
           coalesce(sum(cab.n), 0)::bigint cabs, coalesce(sum(wish.n), 0)::bigint wishes
      from product_lines pl
      join brands b on b.id = pl.brand_id
      join products p on p.product_line_id = pl.id and p.deleted_at is null
      left join description_drafts d on d.product_line_id = pl.id
      left join cab on cab.pid = p.id
      left join wish on wish.pid = p.id
     where pl.deleted_at is null
       and (q = '' or position(q in search_fold(b.name || ' ' || pl.name)) > 0)
     group by pl.id, b.name, d.product_line_id)
  select r.id, r.bn, r.ln, r.cat, r.img, r.cur, r.dr, r.src, r.nt, r.cabs, r.wishes, count(*) over ()
    from rows r
   where case p_view when 'review' then r.dr is not null
                     when 'missing' then r.cur is null and r.dr is null
                     when 'written' then r.cur is not null
                     else false end
   order by (p_view = 'review' and r.nt is not null) desc, r.cabs desc, r.wishes desc, r.bn, r.ln, r.id
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_description_counts()
returns table(review bigint, missing bigint, missing_owned bigint, written bigint)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  with l as (
    select nullif(btrim(pl.description), '') is not null has, coalesce(d.status = 'waiting', false) waiting,
           exists (select 1 from products p join user_products up on up.product_id = p.id and up.deleted_at is null where p.product_line_id = pl.id and p.deleted_at is null)
        or exists (select 1 from products p join cabinet_likes cl on cl.product_id = p.id and cl.wishlist where p.product_line_id = pl.id and p.deleted_at is null) owned
      from product_lines pl left join description_drafts d on d.product_line_id = pl.id
     where pl.deleted_at is null and exists (select 1 from products p where p.product_line_id = pl.id and p.deleted_at is null))
  select count(*) filter (where waiting), count(*) filter (where not has and not waiting),
         count(*) filter (where not has and not waiting and owned), count(*) filter (where has) from l;
end $$;

-- Saves the line people see. A blank line removes it.
create or replace function public.admin_save_description(p_line_id uuid, p_text text)
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v text := nullif(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g'), ''); v_old text;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  if char_length(v) > 80 then raise exception 'Keep it to 80 characters (this is %)', char_length(v); end if;
  select description into v_old from product_lines where id = p_line_id and deleted_at is null for update;
  if not found then raise exception 'product not found'; end if;
  update product_lines set description = v, updated_at = now() where id = p_line_id;
  update description_drafts set status = 'saved', previous = v_old, decided_at = now() where product_line_id = p_line_id and status = 'waiting';
end $$;

-- Drops the draft and leaves the live line as it was
create or replace function public.admin_skip_description(p_line_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  update description_drafts set status = 'skipped', decided_at = now() where product_line_id = p_line_id and status = 'waiting';
  if not found then raise exception 'already decided'; end if;
end $$;

revoke all on function public.admin_descriptions(text, text, int, int) from public, anon;
revoke all on function public.admin_description_counts() from public, anon;
revoke all on function public.admin_save_description(uuid, text) from public, anon;
revoke all on function public.admin_skip_description(uuid) from public, anon;
grant execute on function public.admin_descriptions(text, text, int, int) to authenticated;
grant execute on function public.admin_description_counts() to authenticated;
grant execute on function public.admin_save_description(uuid, text) to authenticated;
grant execute on function public.admin_skip_description(uuid) to authenticated;
