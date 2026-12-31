-- Block duplicate listings (B61, Symone Dec 28). Adding two products from a brand-new brand started two pulls of
-- that brand at once, and each added the full lineup (CYKLAR and FULLY: 45 products in twice).
-- Run this BEFORE deploying the matching api/backfill-brands.js.

-- 1. The rule: one store listing, one live product. Shopify ids only: other stores reuse a code across different
--    products ("sku:bundle"). Merged and removed entries don't count, so they never block the one we kept.
create unique index if not exists products_one_live_per_listing
  on public.products ((metadata->>'external_id'))
  where deleted_at is null and metadata->>'external_id' like 'shopify:%';

-- 2. One pull per brand at a time. The first caller gets true; anyone else gets false until it finishes
--    (or 10 minutes pass, in case it died: the function itself is cut off at 5).
alter table public.brand_backfill drop constraint if exists brand_backfill_status_check;
alter table public.brand_backfill add constraint brand_backfill_status_check
  check (status in ('running','done','no_site','nothing_found','error'));

create or replace function public.claim_brand_pull(p_brand_id uuid, p_by text default null)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  insert into brand_backfill as bb (brand_id, status, ran_at, by) values (p_brand_id, 'running', now(), p_by)
  on conflict (brand_id) do update set status = 'running', ran_at = now(), by = excluded.by
    where bb.status <> 'running' or bb.ran_at < now() - interval '10 minutes'
  returning brand_id into v_id;
  return v_id is not null;
end $$;
revoke all on function public.claim_brand_pull(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_brand_pull(uuid, text) to service_role;

-- A pull that died halfway goes back in the queue.
create or replace function public.backfill_next_brands(p_limit int default 5)
returns table (id uuid, name text, website_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.website_url, b.created_at
  from brands b
  left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null
    and (bb.brand_id is null
         or (bb.status = 'running' and bb.ran_at < now() - interval '10 minutes')
         or (bb.status in ('no_site', 'nothing_found', 'error')
             and (b.updated_at > bb.ran_at or bb.ran_at < now() - interval '14 days')))
  order by (select count(*) from user_products up join products p on p.id = up.product_id
              join product_lines pl on pl.id = p.product_line_id where pl.brand_id = b.id) desc,
           (bb.brand_id is null) desc,
           b.created_at
  limit greatest(1, least(p_limit, 50));
$$;
create or replace function public.backfill_remaining()
returns table (count bigint)
language sql stable security definer set search_path = public as $$
  select count(*) from brands b left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null
    and (bb.brand_id is null
         or (bb.status = 'running' and bb.ran_at < now() - interval '10 minutes')
         or (bb.status in ('no_site', 'nothing_found', 'error')
             and (b.updated_at > bb.ran_at or bb.ran_at < now() - interval '14 days')));
$$;

-- 3. Needs review shows which product a held one looks like.
drop function if exists public.admin_held_products();
create function public.admin_held_products()
returns table(product_id uuid, brand text, name text, category text, page text, held_at timestamptz, looks_like text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  select p.id, b.name::text, pl.name::text, pl.category::text, p.metadata->>'source_url', p.created_at::timestamptz,
         p.metadata->'held_match'->>'name'
    from products p join product_lines pl on pl.id = p.product_line_id join brands b on b.id = pl.brand_id
   where p.metadata->>'held' = 'pending' and p.deleted_at is not null
   order by b.name, pl.name;
end $$;
revoke all on function public.admin_held_products() from public, anon;
grant execute on function public.admin_held_products() to authenticated;
