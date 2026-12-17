-- 2026-12-16: People shows every public cabinet, not just ones with products, with no 20-person cap.
-- Empty cabinets sort last and read "New to cabinet." Followers-only cabinets stay hidden.
CREATE OR REPLACE FUNCTION public.cabinets_like_mine(p_limit integer DEFAULT 8)
 RETURNS TABLE(user_id uuid, username text, display_name text, avatar_url text, in_common integer, dna_score integer, product_count integer, reason text, is_inviter boolean, is_featured boolean, is_following boolean, shared_skin text, shared_hair text, featured_note text, thumbs text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select id, invited_by, nullif(skin_type::text, 'unknown') as skin, hair_type as hair,
      case when concerns_consent_at is not null then coalesce(skin_concerns, '{}') else '{}' end as concerns
    from profiles where id = auth.uid()
  ),
  mine as (select product_id from user_products where user_id = auth.uid() and deleted_at is null),
  cand as (
    select p.id, p.username, p.display_name, p.avatar_url, p.is_featured, p.featured_note,
      (select count(*) from user_products up where up.user_id = p.id and up.deleted_at is null and up.status <> 'discontinued')::int as product_count,
      (select count(distinct up.product_id) from user_products up where up.user_id = p.id and up.deleted_at is null and up.product_id in (select product_id from mine))::int as in_common,
      ( (case when me.skin is not null and nullif(p.skin_type::text, 'unknown') = me.skin then 2 else 0 end)
      + (case when me.hair is not null and p.hair_type = me.hair then 2 else 0 end)
      + coalesce(cardinality(array(select unnest(case when p.concerns_consent_at is not null then coalesce(p.skin_concerns, '{}') else '{}' end) intersect select unnest(me.concerns))), 0) )::int as dna_score,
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
         when product_count = 0 then 'New to cabinet.'
         else product_count || ' products in their cabinet' end as reason,
    is_inviter, is_featured, is_following, shared_skin, shared_hair, featured_note, thumbs
  from cand
  order by is_inviter desc, is_featured desc, (product_count > 0) desc, in_common desc, dna_score desc, product_count desc
  limit least(greatest(p_limit, 1), 500);
$function$;
