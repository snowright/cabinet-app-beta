-- 2026-12-15: testers hit the new-product limit while adding their collections (Lauren, OG).
-- Limit 25 → 100 new products a day, and the day now resets at midnight Chicago instead of
-- a rolling 24 hours (people expected "after midnight" to be a new day).
-- Only this one check changed; the rest of submit_product is as it was.
CREATE OR REPLACE FUNCTION public.submit_product(p_brand text, p_name text, p_category text DEFAULT 'other'::text)
 RETURNS TABLE(product_id uuid, matched boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_brand text := btrim(regexp_replace(coalesce(p_brand, ''), '\s+', ' ', 'g'));
  v_name  text := btrim(regexp_replace(coalesce(p_name,  ''), '\s+', ' ', 'g'));
  v_cat   text := case when p_category in ('skincare','makeup','haircare','bodycare','fragrance','tools','supplements','other') then p_category else 'other' end;
  v_hit record; v_brand_id uuid; v_line_id uuid; v_prod_id uuid; v_slug text;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if char_length(v_brand) < 2 or char_length(v_brand) > 80 or char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'brand and product name are required';
  end if;
  if (select count(*) from product_lines where created_by = v_uid
        and created_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago')) >= 100 then
    raise exception 'daily limit reached';
  end if;

  -- 0. Use our spelling of the brand ("Fenty Beauty by Rihanna" → "Fenty Beauty")
  select r.brand_id, r.name into v_brand_id, v_brand from resolve_brand(v_brand) r;
  v_brand := coalesce(v_brand, btrim(regexp_replace(coalesce(p_brand, ''), '\s+', ' ', 'g')));

  -- 1. Already in the catalog (including other people's submissions)? Reuse it.
  select * into v_hit from match_catalog(v_brand, v_name, 1);
  if v_hit.product_id is not null and v_hit.score >= 0.8 then
    return query select v_hit.product_id, true; return;
  end if;

  -- 2. Brand: same key/alias (above), else a close spelling, else create (unverified)
  if v_brand_id is null then
    select id into v_brand_id from brands
     where deleted_at is null and similarity(lower(name), lower(v_brand)) >= 0.6
     order by similarity(lower(name), lower(v_brand)) desc limit 1;
  end if;
  if v_brand_id is null then
    v_slug := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
    if exists (select 1 from brands where slug = v_slug) then v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5); end if;
    insert into brands (name, slug, is_verified, metadata) values (v_brand, v_slug, false, jsonb_build_object('source', 'user_submitted', 'created_by', v_uid))
    returning id into v_brand_id;
  end if;

  -- 3. Product line + product (unverified, visible to everyone)
  v_slug := left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 70);
  if exists (select 1 from product_lines where brand_id = v_brand_id and slug = v_slug) then v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5); end if;
  insert into product_lines (brand_id, name, slug, category, is_verified, created_by, metadata)
  values (v_brand_id, v_name, v_slug, v_cat::product_category, false, v_uid, jsonb_build_object('source', 'user_submitted'))
  returning id into v_line_id;
  insert into products (product_line_id, name, is_verified, created_by, metadata)
  values (v_line_id, v_name, false, v_uid, jsonb_build_object('source', 'user_submitted'))
  returning id into v_prod_id;
  return query select v_prod_id, false;
end $function$;
