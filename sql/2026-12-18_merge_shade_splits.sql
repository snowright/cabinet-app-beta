-- Dec 18: merge catalog entries that a store listed one-per-shade ("Soft'lit Foundation — 420") into one product with shades.
-- Soft deletes only (deleted_at): every merged-away line and product can be brought back.
create temp table m on commit drop as
select pl.id line_id, p.id product_id, pl.brand_id, btrim(split_part(pl.name,' — ',1)) base,
       btrim(substring(pl.name from ' — (.*)$')) shade, pl.created_at, coalesce(p.metadata->'shades','[]'::jsonb) shades
from product_lines pl join products p on p.product_line_id = pl.id
where pl.deleted_at is null and p.deleted_at is null and pl.name ~ ' — '
  and pl.name !~* 'casetify|duffel bag|puffer bag';
-- groups: every split entry (all came from the brand backfill); a plain base line already there is the target
create temp table g on commit drop as
select m.brand_id, m.base,
  coalesce((select x.id from product_lines x where x.brand_id = m.brand_id and x.name = m.base and x.deleted_at is null order by x.created_at limit 1),
           (array_agg(m.line_id order by m.created_at))[1]) target_line
from m group by m.brand_id, m.base;
alter table g add column target_product uuid;
update g set target_product = (select p.id from products p where p.product_line_id = g.target_line and p.deleted_at is null order by p.created_at limit 1);
-- every shade name in the group, for the target product
create temp table sh on commit drop as
select g.target_product, jsonb_agg(distinct jsonb_build_object('name', s.name)) shades
from g join m on m.brand_id = g.brand_id and m.base = g.base
cross join lateral (select m.shade as name union select e->>'name' from jsonb_array_elements(m.shades) e) s
where s.name is not null and s.name <> '' group by g.target_product;
-- 1. the target line and product take the base name and every shade
update product_lines pl set name = g.base, metadata = coalesce(pl.metadata,'{}'::jsonb) || jsonb_build_object('merged_shades_at', now())
  from g where pl.id = g.target_line and pl.name <> g.base;
update products p set name = g.base, metadata = coalesce(p.metadata,'{}'::jsonb) || jsonb_build_object('shades',
    (select coalesce(jsonb_agg(d.x order by d.x->>'name'),'[]'::jsonb) from (select distinct on (lower(u.x->>'name')) u.x from (select jsonb_array_elements(coalesce(p.metadata->'shades','[]'::jsonb)) x union all select jsonb_array_elements(sh.shades)) u order by lower(u.x->>'name'), (u.x ? 'image') desc) d))
  from g join sh on sh.target_product = g.target_product where p.id = g.target_product;
-- 2. cabinet items move to the target, keeping the shade they picked (the entry's own shade if they had none)
update user_products up set product_id = g.target_product, shade = coalesce(nullif(up.shade,''), m.shade)
  from m join g on g.brand_id = m.brand_id and g.base = m.base
  where up.product_id = m.product_id and m.product_id <> g.target_product;
update user_products up set shade = m.shade
  from m join g on g.brand_id = m.brand_id and g.base = m.base
  where up.product_id = m.product_id and m.product_id = g.target_product and nullif(up.shade,'') is null;
update product_shades ps set product_id = g.target_product
  from m join g on g.brand_id = m.brand_id and g.base = m.base
  where ps.product_id = m.product_id and m.product_id <> g.target_product
    and not exists (select 1 from product_shades t where t.product_id = g.target_product and t.key = ps.key);
-- 3. the other entries are soft-deleted
update products p set deleted_at = now() from m join g on g.brand_id = m.brand_id and g.base = m.base
  where p.id = m.product_id and m.product_id <> g.target_product;
update product_lines pl set deleted_at = now() from m join g on g.brand_id = m.brand_id and g.base = m.base
  where pl.id = m.line_id and m.line_id <> g.target_line;
-- 4. merch, not beauty products: Fenty x CASETiFY phone cases and Fenty bags
update products p set deleted_at = now() from product_lines pl where p.product_line_id = pl.id and pl.deleted_at is null and pl.name ~* 'casetify|duffel bag|puffer bag';
update product_lines set deleted_at = now() where deleted_at is null and name ~* 'casetify|duffel bag|puffer bag';
-- 5. Moira's product: brand and name were swapped ("Bronzed Duo" / "Juvia") → Juvia's Place Bronzed Duo
update product_lines set brand_id = 'b89b6e58-b495-4a1f-ae57-36765d475043', name = 'Bronzed Duo', slug = 'bronzed-duo'
  where id = '17d8736f-7577-4192-a7c2-341f7a4689b5';
update products set name = 'Bronzed Duo' where product_line_id = '17d8736f-7577-4192-a7c2-341f7a4689b5' and deleted_at is null;
update brands set deleted_at = now() where id = '8a33291d-855b-4e21-ba46-d9b9657d1e66'
  and not exists (select 1 from product_lines x where x.brand_id = '8a33291d-855b-4e21-ba46-d9b9657d1e66' and x.deleted_at is null);
