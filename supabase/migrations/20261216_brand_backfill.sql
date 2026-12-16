-- Brand backfill: one row per brand recording when we pulled its lineup from the brand's own site.
-- Written only by the server (service key); admins can read it for quick-add.

create table if not exists public.brand_backfill (
  brand_id   uuid primary key references public.brands(id) on delete cascade,
  status     text not null check (status in ('done','no_site','nothing_found','error')),
  platform   text,            -- 'shopify' | 'sitemap'
  site       text,
  found      int not null default 0,
  added      int not null default 0,
  skipped    int not null default 0,
  ran_at     timestamptz not null default now(),
  by         text,            -- 'cron', 'admin', or the member's id whose new brand started it
  detail     jsonb not null default '{}'
);

alter table public.brand_backfill enable row level security;
drop policy if exists "admins read brand_backfill" on public.brand_backfill;
create policy "admins read brand_backfill" on public.brand_backfill for select using (public.viewer_is_admin());

-- Next brands to backfill: never run, SkinCeuticals first, then the brands most people own.
create or replace function public.backfill_next_brands(p_limit int default 5)
returns table (id uuid, name text, website_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.website_url, b.created_at
  from brands b
  left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null and bb.brand_id is null
  order by (b.name ilike 'skinceuticals') desc,
           (select count(*) from user_products up join products p on p.id = up.product_id
              join product_lines pl on pl.id = p.product_line_id where pl.brand_id = b.id) desc,
           b.created_at
  limit greatest(1, least(p_limit, 50));
$$;

create or replace function public.backfill_remaining()
returns table (count bigint)
language sql stable security definer set search_path = public as $$
  select count(*) from brands b left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null and bb.brand_id is null;
$$;

-- server only
revoke all on function public.backfill_next_brands(int) from public, anon, authenticated;
revoke all on function public.backfill_remaining() from public, anon, authenticated;
