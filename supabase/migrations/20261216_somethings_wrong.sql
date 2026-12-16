-- Something's wrong? (Dec 16)
-- 1. swap_cabinet_product: point one of my cabinet rows at the right catalog product,
--    keeping its added date, verdict, note and shade, and moving the likes, comments,
--    note post and activity that hang off (owner, product).
-- 2. fix_product_details: brand / name / category fixes. On a product I submitted that
--    isn't verified yet, the fix applies now. Otherwise it's saved as a suggestion for
--    admin review, and a category suggestion applies by itself once 2 people agree.
-- Additive only: one new table, two new functions.

create table if not exists public.product_fix_suggestions (
  id uuid primary key default gen_random_uuid(),
  product_line_id uuid not null references public.product_lines(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  brand text, name text, category text, note text,
  status text not null default 'pending' check (status in ('pending','applied','rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists product_fix_suggestions_pending on public.product_fix_suggestions (product_line_id) where status = 'pending';
alter table public.product_fix_suggestions enable row level security;
drop policy if exists "fix suggestions: read own or admin" on public.product_fix_suggestions;
create policy "fix suggestions: read own or admin" on public.product_fix_suggestions for select
  using (user_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'admin'));
-- No insert/update policies: writes go through fix_product_details() only.

create or replace function public.swap_cabinet_product(p_user_product_id uuid, p_new_product_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_row user_products%rowtype;
  v_old uuid;
  v_others int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_row from user_products where id = p_user_product_id and user_id = v_uid and deleted_at is null;
  if not found then raise exception 'not your product'; end if;
  if not exists (select 1 from products where id = p_new_product_id and deleted_at is null) then raise exception 'product not found'; end if;
  v_old := v_row.product_id;
  if v_old = p_new_product_id then return v_row.id; end if;
  if exists (select 1 from user_products where user_id = v_uid and product_id = p_new_product_id and deleted_at is null
             and shade_key(coalesce(shade,'')) = shade_key(coalesce(v_row.shade,''))) then
    raise exception 'already in your cabinet';
  end if;

  update user_products set product_id = p_new_product_id, shade_hex = null where id = v_row.id;

  -- Social rows are keyed by (owner, product). Move them only when no other live row of mine
  -- (another shade of the old product) still uses the old product.
  select count(*) into v_others from user_products where user_id = v_uid and product_id = v_old and deleted_at is null;
  if v_others = 0 then
    insert into cabinet_likes (owner_id, product_id, user_id, created_at)
      select owner_id, p_new_product_id, user_id, created_at from cabinet_likes where owner_id = v_uid and product_id = v_old
      on conflict do nothing;
    delete from cabinet_likes where owner_id = v_uid and product_id = v_old;
    update cabinet_comments set product_id = p_new_product_id where owner_id = v_uid and product_id = v_old;
    update activity set product_id = p_new_product_id where recipient_id = v_uid and product_id = v_old;
    -- one note post per product: drop the old one if the new product already has one
    if exists (select 1 from feed_posts where user_id = v_uid and product_id = p_new_product_id and post_type = 'note') then
      delete from feed_posts where user_id = v_uid and product_id = v_old and post_type = 'note';
    end if;
    update feed_posts set product_id = p_new_product_id where user_id = v_uid and product_id = v_old;
    update feed_posts set product_ids = array_replace(product_ids, v_old, p_new_product_id)
      where user_id = v_uid and v_old = any(product_ids);
  end if;
  return v_row.id;
end $$;

create or replace function public.fix_product_details(p_product_id uuid, p_brand text default null, p_name text default null, p_category text default null, p_note text default null)
returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  v_uid uuid := auth.uid();
  v_line product_lines%rowtype;
  v_brand text := nullif(btrim(coalesce(p_brand,'')), '');
  v_name text := nullif(btrim(coalesce(p_name,'')), '');
  v_cat text := case when p_category in ('skincare','makeup','haircare','bodycare','fragrance','tools','supplements','other') then p_category else null end;
  v_brand_id uuid; v_slug text; v_agree int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select pl.* into v_line from product_lines pl join products p on p.product_line_id = pl.id where p.id = p_product_id;
  if not found then raise exception 'product not found'; end if;
  if v_name is not null and (char_length(v_name) < 2 or char_length(v_name) > 120) then raise exception 'name must be 2–120 characters'; end if;
  if v_brand is not null and (char_length(v_brand) < 2 or char_length(v_brand) > 80) then raise exception 'brand must be 2–80 characters'; end if;
  if v_name = v_line.name then v_name := null; end if;
  if v_cat = v_line.category::text then v_cat := null; end if;

  -- My own submission that isn't verified yet: apply now.
  if v_line.created_by = v_uid and not coalesce(v_line.is_verified, false) then
    if v_brand is not null then
      select r.brand_id into v_brand_id from resolve_brand(v_brand) r;
      if v_brand_id is null then
        select id into v_brand_id from brands where deleted_at is null and similarity(lower(name), lower(v_brand)) >= 0.6
          order by similarity(lower(name), lower(v_brand)) desc limit 1;
      end if;
      if v_brand_id is null then
        v_slug := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
        if exists (select 1 from brands where slug = v_slug) then v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5); end if;
        insert into brands (name, slug, is_verified, metadata) values (v_brand, v_slug, false, jsonb_build_object('source','user_fix','created_by',v_uid)) returning id into v_brand_id;
      end if;
    end if;
    update product_lines set
      name = coalesce(v_name, name),
      category = coalesce(v_cat::product_category, category),
      brand_id = coalesce(v_brand_id, brand_id),
      metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('user_fixed_at', now())
    where id = v_line.id;
    if v_name is not null then update products set name = v_name where product_line_id = v_line.id and name = v_line.name; end if;
    return 'applied';
  end if;

  -- Anyone else's, or verified: a suggestion.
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

revoke all on function public.swap_cabinet_product(uuid, uuid) from public, anon;
revoke all on function public.fix_product_details(uuid, text, text, text, text) from public, anon;
grant execute on function public.swap_cabinet_product(uuid, uuid) to authenticated;
grant execute on function public.fix_product_details(uuid, text, text, text, text) to authenticated;
