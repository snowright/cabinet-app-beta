-- Discover People (2026-12-11): same ranking as onboarding's "Cabinets like yours", plus what the
-- People cards show: shared skin/hair type (both public on profiles) and a shelf of product photos.
-- Skin concerns still only count toward the ranking; they are never returned.
drop function if exists public.cabinets_like_mine(int);
create or replace function public.cabinets_like_mine(p_limit int default 8)
returns table(user_id uuid, username text, display_name text, avatar_url text, in_common int, dna_score int, product_count int, reason text,
              is_inviter boolean, is_featured boolean, is_following boolean, shared_skin text, shared_hair text, featured_note text, thumbs text[])
language sql stable security definer set search_path = public as $$
  with me as (
    select id, invited_by, nullif(skin_type::text, 'unknown') as skin, hair_type as hair, coalesce(skin_concerns, '{}') as concerns
    from profiles where id = auth.uid()
  ),
  mine as (select product_id from user_products where user_id = auth.uid() and deleted_at is null),
  cand as (
    select p.id, p.username, p.display_name, p.avatar_url, p.is_featured, p.featured_note,
      (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null and up.status <> 'discontinued')::int as product_count,
      (select count(distinct up.product_id) from user_products up where up.user_id = p.id and up.deleted_at is null and up.product_id in (select product_id from mine))::int as in_common,
      ( (case when me.skin is not null and nullif(p.skin_type::text, 'unknown') = me.skin then 2 else 0 end)
      + (case when me.hair is not null and p.hair_type = me.hair then 2 else 0 end)
      + coalesce(cardinality(array(select unnest(coalesce(p.skin_concerns, '{}')) intersect select unnest(me.concerns))), 0) )::int as dna_score,
      coalesce(p.id = me.invited_by, false) as is_inviter,
      exists (select 1 from follows f where f.follower_id = me.id and f.following_id = p.id) as is_following,
      case when me.skin is not null and nullif(p.skin_type::text, 'unknown') = me.skin then me.skin end as shared_skin,
      case when me.hair is not null and p.hair_type = me.hair then me.hair end as shared_hair,
      array(select pr.image_url from user_products up join products pr on pr.id = up.product_id
            where up.user_id = p.id and up.deleted_at is null and up.status <> 'discontinued' and pr.image_url is not null
            order by up.created_at desc limit 6) as thumbs
    from profiles p, me
    where p.id <> me.id and p.deleted_at is null and not p.is_test and p.username is not null
      and p.cabinet_visibility = 'public'
  )
  select id, username, display_name, avatar_url, in_common, dna_score, product_count,
    case when in_common > 0 then in_common || ' in common'
         when shared_skin is not null and shared_hair is not null then 'Same skin and hair type'
         when shared_skin is not null then 'Same skin type'
         when shared_hair is not null then 'Same hair type'
         when is_featured and featured_note is not null then featured_note
         else product_count || ' products in their cabinet' end as reason,
    is_inviter, is_featured, is_following, shared_skin, shared_hair, featured_note, thumbs
  from cand
  where is_inviter or is_featured or product_count > 0
  order by is_inviter desc, is_featured desc, in_common desc, dna_score desc, product_count desc
  limit least(greatest(p_limit, 1), 20);
$$;
revoke all on function public.cabinets_like_mine(int) from public, anon;
grant execute on function public.cabinets_like_mine(int) to authenticated;
