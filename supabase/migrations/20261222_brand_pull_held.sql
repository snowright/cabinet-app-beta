-- Brand pulls, beauty only (2026-12-22): products the check wasn't sure about are saved hidden (deleted_at set,
-- metadata.held = 'pending') until Symone decides in quick-add › Needs review.
create or replace function public.admin_held_products()
returns table(product_id uuid, brand text, name text, category text, page text, held_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  select p.id, b.name::text, pl.name::text, pl.category::text, p.metadata->>'source_url', p.created_at::timestamptz
    from products p join product_lines pl on pl.id = p.product_line_id join brands b on b.id = pl.brand_id
   where p.metadata->>'held' = 'pending' and p.deleted_at is not null
   order by b.name, pl.name;
end $$;

create or replace function public.admin_decide_held(p_product_id uuid, p_add boolean, p_category text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_line uuid;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  update products set metadata = metadata || jsonb_build_object('held', case when p_add then 'added' else 'left_out' end),
         deleted_at = case when p_add then null else deleted_at end, updated_at = now()
   where id = p_product_id and metadata->>'held' = 'pending' returning product_line_id into v_line;
  if v_line is null then raise exception 'already decided'; end if;
  if p_add then update product_lines set deleted_at = null, category = coalesce(p_category::public.product_category, category) where id = v_line; end if;
end $$;
revoke all on function public.admin_held_products() from public, anon;
revoke all on function public.admin_decide_held(uuid, boolean, text) from public, anon;
grant execute on function public.admin_held_products() to authenticated;
grant execute on function public.admin_decide_held(uuid, boolean, text) to authenticated;
