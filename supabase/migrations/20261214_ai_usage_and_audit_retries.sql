-- 1. What every AI call costs. Written only by the server (service key); no app access.
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  endpoint text not null,            -- find-image, find-shade, audit-photos, verify-names, scan, lens
  step text,                         -- search1, judge, check, shelf, …
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  web_searches int not null default 0,
  images int not null default 0,
  ref_id uuid                        -- the product it was for, when there is one
);
create index if not exists ai_usage_created_at on public.ai_usage (created_at);
create index if not exists ai_usage_ref on public.ai_usage (ref_id) where ref_id is not null;
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- Dollars per call, from the API price list (Dec 2026): Sonnet 5.5 $2 / $10 per million in/out,
-- Haiku 5.5 $0.10 / $0.50, web search $10 per 1,000. Cache reads 0.1×, cache writes 1.25× input. Other models priced as Sonnet.
create or replace function public.ai_call_cost(model text, input_tokens int, output_tokens int, cache_read int, cache_write int, searches int)
 returns numeric language sql immutable as $$
  select (case when model ilike '%haiku%' then 0.10 else 2.00 end) * (input_tokens + 0.1 * cache_read + 1.25 * cache_write) / 1e6
       + (case when model ilike '%haiku%' then 0.50 else 10.00 end) * output_tokens / 1e6
       + 0.01 * searches
$$;

-- Spend per Chicago day, per endpoint and model (what to look at when the bill jumps)
create or replace view public.ai_usage_daily with (security_invoker = true) as
  select (created_at at time zone 'America/Chicago')::date as day, endpoint, model,
         count(*) as calls, sum(images) as images, sum(web_searches) as web_searches,
         sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens,
         round(sum(ai_call_cost(model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches)), 4) as usd,
         count(distinct ref_id) as products,
         round(sum(ai_call_cost(model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches)) / nullif(count(distinct ref_id), 0), 4) as usd_per_product
  from public.ai_usage group by 1, 2, 3;
revoke all on public.ai_usage_daily from anon, authenticated;

-- Today's spend (Chicago day), for the daily cap in api/_usage.js
create or replace function public.ai_spend_today() returns numeric language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(ai_call_cost(model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches)), 0)
  from ai_usage where created_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago')
$$;
revoke all on function public.ai_spend_today() from public, anon, authenticated;

-- 2. Photo audit queue: only photos never checked, or changed since their check. A check that ERRORED is
--    retried on later runs, up to 3 tries, then left alone (no paying every night for a photo that won't load).
create or replace function public.photo_audit_queue(p_limit integer default 25)
 returns table(kind text, id uuid, product_id uuid, brand text, name text, shade text, category text, image_url text, image_source text, in_cabinets bigint)
 language sql stable security definer set search_path to 'public' as $function$
  select * from (
    select 'product'::text, p.id, p.id, b.name, pl.name, null::text, pl.category::text, p.image_url,
           coalesce(p.metadata->>'image_source', 'manual'),
           (select count(*) from user_products up where up.product_id = p.id and up.deleted_at is null)
    from products p join product_lines pl on pl.id = p.product_line_id join brands b on b.id = pl.brand_id
    where p.deleted_at is null and p.image_url is not null and p.image_url like 'https://res.cloudinary.com/%'
      and not (coalesce(p.metadata->'photo_audit'->>'image_url', '') = p.image_url
               and (coalesce(p.metadata->'photo_audit'->>'verdict', '') <> 'error'
                    or coalesce((p.metadata->'photo_audit'->>'attempts')::int, 1) >= 3))
    union all
    select 'shade', s.id, s.product_id, b.name, pl.name, s.name, pl.category::text, s.image_url, s.image_source,
           (select count(*) from user_products up where up.product_id = s.product_id and up.deleted_at is null and shade_key(up.shade) = s.key)
    from product_shades s join products p on p.id = s.product_id join product_lines pl on pl.id = p.product_line_id join brands b on b.id = pl.brand_id
    where s.status = 'found' and s.image_url is not null
      and not (coalesce(s.metadata->'photo_audit'->>'image_url', '') = s.image_url
               and (coalesce(s.metadata->'photo_audit'->>'verdict', '') <> 'error'
                    or coalesce((s.metadata->'photo_audit'->>'attempts')::int, 1) >= 3))
  ) q order by 10 desc, 1
  limit p_limit
$function$;
