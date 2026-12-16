-- Quick-add "Flags" tab (Dec 16): wrong-photo flags and fix suggestions from Something's wrong?. Admin only. Additive.
alter table public.product_photo_flags add column if not exists resolved_at timestamptz;
alter table public.product_photo_flags add column if not exists resolution text;

create or replace function public.admin_flags_queue()
returns table(kind text, id uuid, product_id uuid, brand text, name text, category text, shade text,
              image_url text, flagged_image_url text, found_on text, reason text, outcome text,
              s_brand text, s_name text, s_category text, note text, people int, submitted_by text, created_at timestamptz, in_cabinets bigint)
language sql stable security definer set search_path to 'public' as $$
  select * from (
    -- one row per product with open photo flags
    select 'photo'::text, max(f.id::text)::uuid, p.id, b.name, pl.name, pl.category::text,
           max(f.shade), p.image_url, coalesce(p.metadata->>'image_flagged_url', max(f.image_url)),
           p.metadata->>'image_found_on',
           string_agg(distinct f.reason, ', '), string_agg(distinct f.outcome, ', '),
           null::text, null::text, null::text, null::text,
           count(distinct f.user_id)::int, string_agg(distinct pr.username, ', '), max(f.created_at),
           (select count(*) from user_products up where up.product_id = p.id and up.deleted_at is null)
    from product_photo_flags f join products p on p.id = f.product_id join product_lines pl on pl.id = p.product_line_id
    left join brands b on b.id = pl.brand_id left join profiles pr on pr.id = f.user_id
    where f.resolved_at is null and viewer_is_admin()
    group by p.id, b.name, pl.name, pl.category, p.image_url, p.metadata
    union all
    select 'fix', s.id, (select pp.id from products pp where pp.product_line_id = s.product_line_id and pp.deleted_at is null order by pp.created_at limit 1),
           b.name, pl.name, pl.category::text, null, null, null, null, null, null,
           s.brand, s.name, s.category, s.note, 1, pr.username, s.created_at,
           (select count(*) from user_products up join products pp on pp.id = up.product_id where pp.product_line_id = s.product_line_id and up.deleted_at is null)
    from product_fix_suggestions s join product_lines pl on pl.id = s.product_line_id
    left join brands b on b.id = pl.brand_id left join profiles pr on pr.id = s.user_id
    where s.status = 'pending' and viewer_is_admin()
  ) q order by 19 desc
$$;

-- p_action: 'dismiss' (photo was fine: put it back if it came down), 'done' (handled: a new photo was found or uploaded)
create or replace function public.admin_resolve_photo_flags(p_product_id uuid, p_action text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_md jsonb; v_old text;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  if p_action not in ('dismiss','done') then raise exception 'bad action'; end if;
  if p_action = 'dismiss' then
    select metadata, metadata->>'image_flagged_url' into v_md, v_old from products where id = p_product_id;
    update products set
      image_url = coalesce(image_url, v_old), updated_at = now(),
      metadata = coalesce(metadata,'{}'::jsonb) - 'image_flagged_url' - 'photo_flags'
        || jsonb_build_object('image_status', 'flag_dismissed', 'image_needs_review', false,
             -- the site was fine after all: stop skipping it
             'image_bad_sources', coalesce((select jsonb_agg(h) from jsonb_array_elements(coalesce(metadata->'image_bad_sources','[]'::jsonb)) h
                                             where h is distinct from to_jsonb(metadata->>'image_found_on')), '[]'::jsonb))
      where id = p_product_id;
  else
    update products set metadata = coalesce(metadata,'{}'::jsonb) - 'photo_flags' || jsonb_build_object('image_needs_review', false), updated_at = now()
      where id = p_product_id;
  end if;
  update product_photo_flags set resolved_at = now(), resolution = p_action where product_id = p_product_id and resolved_at is null;
end $$;

-- p_action: 'apply' (use the suggested brand / name / category) or 'reject'
create or replace function public.admin_resolve_fix(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_s product_fix_suggestions%rowtype; v_pid uuid;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  select * into v_s from product_fix_suggestions where id = p_id and status = 'pending';
  if not found then raise exception 'suggestion not found'; end if;
  if p_action = 'apply' then
    select id into v_pid from products where product_line_id = v_s.product_line_id and deleted_at is null order by created_at limit 1;
    perform admin_approve_product(v_pid, v_s.brand, v_s.name, v_s.category);
    update product_fix_suggestions set status = 'applied', resolved_at = now() where id = p_id;
  elsif p_action = 'reject' then
    update product_fix_suggestions set status = 'rejected', resolved_at = now() where id = p_id;
  else raise exception 'bad action'; end if;
end $$;

revoke all on function public.admin_flags_queue() from public, anon;
revoke all on function public.admin_resolve_photo_flags(uuid, text) from public, anon;
revoke all on function public.admin_resolve_fix(uuid, text) from public, anon;
grant execute on function public.admin_flags_queue() to authenticated;
grant execute on function public.admin_resolve_photo_flags(uuid, text) to authenticated;
grant execute on function public.admin_resolve_fix(uuid, text) to authenticated;
