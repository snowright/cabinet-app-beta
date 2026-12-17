-- Followers / following lists with "in common" (Dec 17, F42). Read-only functions, no table changes.
-- "In common" = shared products, plus shared brands that no shared product already covers.
-- It only counts a cabinet the viewer is allowed to see (can_view_cabinet), so a followers-only
-- cabinet never leaks through the number. The whole list is hidden if you can't see p_user's cabinet.

create or replace function public.follow_list(p_user uuid, p_kind text)
returns table(user_id uuid, username text, display_name text, avatar_url text, i_follow boolean,
              in_products int, in_brands int, top_brands text[], followed_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  with ppl as (
    select case when p_kind = 'following' then f.following_id else f.follower_id end as uid, f.created_at
    from follows f
    where (p_kind = 'following' and f.follower_id = p_user) or (p_kind <> 'following' and f.following_id = p_user)
  ),
  mine as (select distinct up.product_id from user_products up where up.user_id = auth.uid() and up.deleted_at is null),
  my_brands as (
    select distinct pl.brand_id from user_products up
    join products pr on pr.id = up.product_id join product_lines pl on pl.id = pr.product_line_id
    where up.user_id = auth.uid() and up.deleted_at is null and pl.brand_id is not null
  )
  select p.id, p.username, p.display_name, p.avatar_url,
    exists (select 1 from follows f2 where f2.follower_id = auth.uid() and f2.following_id = p.id),
    coalesce(o.prod, 0), coalesce(o.brands, 0), coalesce(o.names, '{}'::text[]), ppl.created_at
  from ppl
  join profiles p on p.id = ppl.uid and p.deleted_at is null and p.username is not null
    and (not p.is_test or public.viewer_is_admin())
  left join lateral (
    with theirs as (
      select up.product_id, pl.brand_id from user_products up
      join products pr on pr.id = up.product_id left join product_lines pl on pl.id = pr.product_line_id
      where up.user_id = p.id and up.deleted_at is null
    ),
    sp as (select distinct product_id, brand_id from theirs where product_id in (select product_id from mine)),
    sb as (select distinct brand_id from theirs
           where brand_id in (select brand_id from my_brands)
             and brand_id not in (select brand_id from sp where brand_id is not null))
    select (select count(distinct product_id) from sp)::int as prod,
           (select count(*) from sb)::int as brands,
           array(select b.name from sb join brands b on b.id = sb.brand_id order by b.name limit 2) as names
  ) o on p.id <> auth.uid() and public.can_view_cabinet(p.id)
  where public.can_view_cabinet(p_user)
  order by (coalesce(o.prod, 0) * 3 + coalesce(o.brands, 0)) desc, ppl.created_at desc
  limit 500;
$$;

-- "Followed by kia, lauren and 4 others you follow": people you follow who follow p_user.
create or replace function public.followed_by_people_i_follow(p_user uuid)
returns table(total int, names text[])
language sql stable security definer set search_path to 'public' as $$
  with x as (
    select p.username as n from follows a
    join follows b on b.follower_id = a.following_id and b.following_id = p_user
    join profiles p on p.id = a.following_id and p.deleted_at is null and p.username is not null and not p.is_test
    where a.follower_id = auth.uid() and a.following_id <> p_user
  )
  select count(*)::int, array(select n from x order by n limit 2) from x;
$$;

revoke all on function public.follow_list(uuid, text) from public, anon;
revoke all on function public.followed_by_people_i_follow(uuid) from public, anon;
grant execute on function public.follow_list(uuid, text) to authenticated;
grant execute on function public.followed_by_people_i_follow(uuid) to authenticated;
