-- 2026-12-15: Symone approved showing undertone and hair detail on members' cabinets
-- ("it entices other users to follow"). Skin concerns stay hidden unless consented AND shown.
-- New columns go at the end (CREATE OR REPLACE VIEW can add, not drop or reorder).
create or replace view public.profiles_public as
 select id, username, display_name, avatar_url, bio, cabinet_visibility, skin_type,
    case when (concerns_public and concerns_consent_at is not null) or id = auth.uid() or viewer_is_admin() then skin_concerns
         else null::text[] end as skin_concerns,
    hair_type, follower_count, following_count,
    nullif(undertone::text, 'unknown') as undertone, hair_subtype, hair_thickness
   from profiles
  where deleted_at is null and (not is_test or id = auth.uid() or viewer_is_admin());
