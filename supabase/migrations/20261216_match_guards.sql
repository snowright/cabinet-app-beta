-- Scan matching guards (Courtney, Dec 15): stop near-name lookalikes from matching.
--   1. Short names can't be near-certain: a 1–2 word name ("Faded") or one under half the catalog name's
--      length (ignoring SEO tails after " | ") scores at most 0.75 ("Is this…?"), never an auto-match.
--   2. Different product forms aren't a match: bar ≠ eye mask, serum ≠ lotion (score × 0.6).
--   3. Different SPF numbers aren't a match: SPF 47 ≠ SPF 50 (score × 0.6).
-- match_catalog gains an optional p_type (what the scan says it is). Every caller (scan, lens,
-- Add it yourself, submit_product's "already in the catalog?" check) gets the guards.

create or replace function public.product_forms(t text)
returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct f), '{}') from (
    select case w
      when 'soap' then 'bar' when 'bars' then 'bar'
      when 'wash' then 'cleanser' when 'cleansers' then 'cleanser'
      when 'cream' then 'moisturizer' when 'creme' then 'moisturizer' when 'lotion' then 'moisturizer'
      when 'moisturiser' then 'moisturizer' when 'creams' then 'moisturizer'
      when 'masks' then 'mask' when 'patches' then 'patch' when 'pads' then 'pad' when 'serums' then 'serum'
      when 'oils' then 'oil' when 'parfum' then 'perfume' when 'sticks' then 'stick'
      else w end as f
    from regexp_split_to_table(lower(coalesce(t, '')), '[^a-z]+') w
    where w in ('serum','serums','lotion','cream','creams','creme','moisturizer','moisturiser','mask','masks','patch','patches',
                'bar','bars','soap','cleanser','cleansers','wash','oil','oils','gel','toner','essence','balm','spray','mist',
                'pad','pads','peel','shampoo','conditioner','lipstick','gloss','liner','mascara','foundation','concealer',
                'powder','blush','bronzer','highlighter','primer','palette','scrub','stick','sticks','drops','tint','perfume','parfum')
  ) x;
$$;

create or replace function public.spf_of(t text)
returns int language sql immutable as $$
  select (regexp_match(lower(coalesce(t, '')), 'spf\s*(\d{1,3})'))[1]::int;
$$;

drop function if exists public.match_catalog(text, text, integer);

create or replace function public.match_catalog(p_brand text, p_name text, p_limit integer default 3, p_type text default '')
returns table(product_id uuid, brand text, line_name text, category text, image_url text, price_usd numeric, score real)
language sql stable set search_path to 'public', 'extensions' as $function$
  with q as (
    select lower(coalesce(p_brand, '')) as b, lower(btrim(coalesce(p_name, ''))) as n,
           product_forms(coalesce(p_name, '') || ' ' || coalesce(p_type, '')) as forms,
           spf_of(p_name) as spf,
           cardinality(array_remove(regexp_split_to_array(lower(btrim(coalesce(p_name, ''))), '[^a-z0-9]+'), '')) as nwords
  ),
  c as (
    select p.id, br.name as brand, pl.name as line_name, pl.category::text as category, p.image_url, p.price_usd,
      greatest(
        similarity(lower(br.name || ' ' || pl.name), (select b || ' ' || n from q)),
        similarity(lower(pl.name), (select n from q)) * case when similarity(lower(br.name), (select b from q)) > 0.4 or (select b from q) = '' then 1.0 else 0.6 end,
        word_similarity((select n from q), lower(pl.name)) * case when similarity(lower(br.name), (select b from q)) > 0.4 then 0.95 else 0.5 end
      ) as raw,
      product_forms(pl.name) as forms, spf_of(pl.name) as spf, split_part(lower(pl.name), ' | ', 1) as lname,
      row_number() over (partition by pl.id order by p.is_verified desc, p.created_at) as rn
    from products p
    join product_lines pl on pl.id = p.product_line_id and pl.deleted_at is null
    join brands br on br.id = pl.brand_id and br.deleted_at is null
    where p.deleted_at is null
  ),
  g as (
    select c.*, (
      -- 1. short or much shorter names: at most "Is this…?"
      case when c.lname <> (select n from q)
             and ((select nwords from q) <= 2 or char_length((select n from q)) < 0.5 * char_length(c.lname))
           then least(c.raw, 0.75) else c.raw end
      -- 2. different product forms
      * case when cardinality(c.forms) > 0 and cardinality((select forms from q)) > 0 and not (c.forms && (select forms from q)) then 0.6 else 1 end
      -- 3. different SPF
      * case when c.spf is not null and (select spf from q) is not null and c.spf <> (select spf from q) then 0.6 else 1 end
    )::real as score
    from c where c.rn = 1
  )
  select id, brand, line_name, category, image_url, price_usd, score
  from g where score > 0.2
  order by score desc
  limit least(greatest(p_limit, 1), 5);
$function$;

grant execute on function public.match_catalog(text, text, integer, text) to anon, authenticated, service_role;
grant execute on function public.product_forms(text) to anon, authenticated, service_role;
grant execute on function public.spf_of(text) to anon, authenticated, service_role;
