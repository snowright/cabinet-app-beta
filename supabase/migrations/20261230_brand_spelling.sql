-- Brand names: save what people type, and stop typos from swallowing the real brand (Dec 30).
-- "Parfum de marsay" became a brand; correcting it to "Parfums de Marly" fuzzy-matched straight back to the typo,
-- said "Fixed" and changed nothing.
-- Applied to the live database Dec 30, before the matching App.jsx + api/check-brand.js. Old app versions keep working.

-- 1. A close-but-not-equal spelling may only snap to a VERIFIED brand, never to an unreviewed one.
create or replace function public.resolve_brand(p_brand text)
returns table(brand_id uuid, name text, how text)
language sql stable set search_path to 'public', 'extensions' as $function$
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
    where not exists (select 1 from exact) and b.deleted_at is null and b.is_verified
      and length(brand_key(p_brand)) >= 4
      and left(brand_key(b.name), 2) = left(brand_key(p_brand), 2)
      and similarity(brand_key(b.name), brand_key(p_brand)) >= 0.4
    order by similarity(brand_key(b.name), brand_key(p_brand)) desc
    limit 1
  )
  select * from exact union all select * from fuzzy
$function$;

-- 2. One place that corrects a product's brand. Uses exactly what was typed unless it's a true match
--    (same name, same key, or a saved alias). Internal: called by the two functions below.
create or replace function public.set_line_brand(p_line uuid, p_brand text, p_by uuid, p_source text, p_verified boolean)
returns uuid language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  v_brand text := btrim(regexp_replace(p_brand, '\s+', ' ', 'g'));
  v_old brands%rowtype; v_id uuid; v_slug text; v_line_slug text; v_only boolean;
begin
  select b.* into v_old from brands b join product_lines pl on pl.brand_id = b.id where pl.id = p_line;
  select slug into v_line_slug from product_lines where id = p_line;
  v_only := not exists (select 1 from product_lines where brand_id = v_old.id and id <> p_line and deleted_at is null);
  select r.brand_id into v_id from resolve_brand(v_brand) r where r.how <> 'fuzzy';

  -- Same brand, new spelling or capitals; or an unreviewed brand holding only this product: rename it in place
  if not v_old.is_verified and ((v_id is null and v_only) or (v_id = v_old.id and (v_only or p_verified))) then
    v_slug := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' or exists (select 1 from brands where slug = v_slug and id <> v_old.id) then v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5); end if;
    update brands set name = v_brand, slug = v_slug, is_verified = p_verified,
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('renamed_from', v_old.name, 'renamed_by', p_by, 'renamed_at', now())
      where id = v_old.id and name <> v_brand;
    return v_old.id;
  end if;
  if v_id = v_old.id then return v_id; end if;

  if v_id is null then
    v_slug := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' or exists (select 1 from brands where slug = v_slug) then v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5); end if;
    insert into brands (name, slug, is_verified, metadata)
      values (v_brand, v_slug, p_verified, jsonb_build_object('source', p_source, 'created_by', p_by)) returning id into v_id;
  end if;
  if exists (select 1 from product_lines where brand_id = v_id and slug = v_line_slug) then v_line_slug := v_line_slug || '-' || substr(md5(random()::text), 1, 5); end if;
  update product_lines set brand_id = v_id, slug = v_line_slug where id = p_line;

  -- The misspelled brand is now empty: retire it so nothing can match it again
  if v_only and not v_old.is_verified then update brands set deleted_at = now() where id = v_old.id; end if;
  return v_id;
end $function$;
revoke all on function public.set_line_brand(uuid, text, uuid, text, boolean) from public, anon, authenticated;

-- 3. Your own fix, and the admin approve step, both go through it.
create or replace function public.fix_product_details(p_product_id uuid, p_brand text default null, p_name text default null, p_category text default null, p_note text default null)
returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  v_uid uuid := auth.uid();
  v_line product_lines%rowtype;
  v_brand text := nullif(btrim(coalesce(p_brand,'')), '');
  v_name text := nullif(btrim(coalesce(p_name,'')), '');
  v_cat text := case when p_category in ('skincare','makeup','haircare','bodycare','fragrance','tools','supplements','other') then p_category else null end;
  v_agree int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select pl.* into v_line from product_lines pl join products p on p.product_line_id = pl.id where p.id = p_product_id;
  if not found then raise exception 'product not found'; end if;
  if v_name is not null and (char_length(v_name) < 2 or char_length(v_name) > 120) then raise exception 'name must be 2–120 characters'; end if;
  if v_brand is not null and (char_length(v_brand) < 2 or char_length(v_brand) > 80) then raise exception 'brand must be 2–80 characters'; end if;
  if v_name = v_line.name then v_name := null; end if;
  if v_cat = v_line.category::text then v_cat := null; end if;

  if v_line.created_by = v_uid and not coalesce(v_line.is_verified, false) then
    if v_brand is not null then perform set_line_brand(v_line.id, v_brand, v_uid, 'user_fix', false); end if;
    update product_lines set
      name = coalesce(v_name, name),
      category = coalesce(v_cat::product_category, category),
      metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('user_fixed_at', now())
    where id = v_line.id;
    if v_name is not null then update products set name = v_name where product_line_id = v_line.id and name = v_line.name; end if;
    return 'applied';
  end if;

  if v_brand is null and v_name is null and v_cat is null and nullif(btrim(coalesce(p_note,'')),'') is null then return 'nothing'; end if;
  if (select count(*) from product_fix_suggestions where user_id = v_uid and created_at > now() - interval '1 day') >= 30 then
    raise exception 'daily limit reached';
  end if;
  delete from product_fix_suggestions where product_line_id = v_line.id and user_id = v_uid and status = 'pending';
  insert into product_fix_suggestions (product_line_id, user_id, brand, name, category, note)
    values (v_line.id, v_uid, v_brand, v_name, v_cat, left(nullif(btrim(coalesce(p_note,'')),''), 280));

  if v_cat is not null then
    select count(distinct user_id) into v_agree from product_fix_suggestions
      where product_line_id = v_line.id and status = 'pending' and category = v_cat;
    if v_agree >= 2 then
      update product_lines set category = v_cat::product_category,
        metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('category_fixed', jsonb_build_object('from', v_line.category, 'on', now(), 'by', 'two_user_agreement'))
        where id = v_line.id;
      update product_fix_suggestions set status = 'applied', resolved_at = now()
        where product_line_id = v_line.id and status = 'pending' and category = v_cat and brand is null and name is null;
      return 'applied';
    end if;
  end if;
  return 'suggested';
end $$;

create or replace function public.admin_approve_product(p_product_id uuid, p_brand text default null, p_name text default null, p_category text default null)
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_line uuid;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  select product_line_id into v_line from products where id = p_product_id and deleted_at is null;
  if v_line is null then raise exception 'product not found'; end if;
  if nullif(btrim(p_brand), '') is not null then
    perform set_line_brand(v_line, p_brand, auth.uid(), 'admin_review', true);
  end if;
  update product_lines set
    name = coalesce(nullif(btrim(p_name), ''), name),
    category = case when p_category in ('skincare','makeup','haircare','bodycare','fragrance','tools','supplements','other') then p_category::product_category else category end,
    is_verified = true, updated_at = now()
  where id = v_line;
  update products set name = coalesce(nullif(btrim(p_name), ''), name), is_verified = true, updated_at = now(),
    metadata = case when metadata ? 'name_check'
                 then jsonb_set(coalesce(metadata, '{}'::jsonb) || jsonb_build_object('approved_at', now(), 'image_needs_review', false), '{name_check,status}', '"resolved"')
                 else coalesce(metadata, '{}'::jsonb) || jsonb_build_object('approved_at', now(), 'image_needs_review', false) end
  where id = p_product_id;
  update brands set is_verified = true where id = (select brand_id from product_lines where id = v_line);
end $$;

-- 4. Adding: p_brand_exact = the person was asked and said "keep my spelling".
drop function if exists public.submit_product(text, text, text);
CREATE OR REPLACE FUNCTION public.submit_product(p_brand text, p_name text, p_category text DEFAULT 'other'::text, p_brand_exact boolean default false)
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
  select r.brand_id, r.name into v_brand_id, v_brand from resolve_brand(v_brand) r where r.how <> 'fuzzy' or not p_brand_exact;
  v_brand := coalesce(v_brand, btrim(regexp_replace(coalesce(p_brand, ''), '\s+', ' ', 'g')));

  -- 1. Already in the catalog (including other people's submissions)? Reuse it.
  select * into v_hit from match_catalog(v_brand, v_name, 1);
  if v_hit.product_id is not null and v_hit.score >= 0.8 then
    return query select v_hit.product_id, true; return;
  end if;

  -- 2. Brand: same key/alias (above), else a close spelling, else create (unverified)
  if v_brand_id is null and not p_brand_exact then
    select id into v_brand_id from brands
     where deleted_at is null and is_verified and similarity(lower(name), lower(v_brand)) >= 0.6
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
revoke all on function public.submit_product(text, text, text, boolean) from public, anon;
grant execute on function public.submit_product(text, text, text, boolean) to authenticated, service_role;
