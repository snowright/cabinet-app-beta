-- Dec 18: typo-tolerant brand lookup ("Rare Beuty", "Olaplx", "Laneig", "Kendra" → the catalog's brand).
-- Exact, key and alias matches work as before and always win. Only when none of those finds a brand does it fall back to a
-- close spelling: trigram similarity >= 0.4 on the brand key, same first two letters, key at least 4 letters. how = 'fuzzy'.
-- Tested on 40 real and misspelled names: no false matches (Tatcha≠Tarte, Olay≠Olaplex, Dove≠Dior).
create or replace function public.resolve_brand(p_brand text)
returns table(brand_id uuid, name text, how text)
language sql stable
set search_path to 'public', 'extensions'
as $function$
  with exact as (
    select b.id, b.name,
      case when lower(b.name) = lower(p_brand) then 'exact'
           when brand_key(b.name) = brand_key(p_brand) then 'key'
           else 'alias' end as how
    from brands b
    where b.deleted_at is null and brand_key(p_brand) <> '' and (
      lower(b.name) = lower(p_brand) or brand_key(b.name) = brand_key(p_brand)
      or exists (select 1 from jsonb_array_elements_text(coalesce(b.metadata->'aliases','[]'::jsonb)) a where brand_key(a) = brand_key(p_brand)))
    order by (lower(b.name) = lower(p_brand)) desc, b.is_verified desc,
      (select count(*) from product_lines pl where pl.brand_id = b.id and pl.deleted_at is null) desc
    limit 1
  ), fuzzy as (
    select b.id, b.name, 'fuzzy'::text as how
    from brands b
    where not exists (select 1 from exact) and b.deleted_at is null
      and length(brand_key(p_brand)) >= 4
      and left(brand_key(b.name), 2) = left(brand_key(p_brand), 2)
      and similarity(brand_key(b.name), brand_key(p_brand)) >= 0.4
    order by similarity(brand_key(b.name), brand_key(p_brand)) desc, b.is_verified desc
    limit 1
  )
  select * from exact union all select * from fuzzy
$function$;
