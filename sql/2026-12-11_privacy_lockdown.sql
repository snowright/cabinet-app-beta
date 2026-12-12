-- Privacy check before beta (2026-12-11)

-- 1) P0: people could edit protected fields on their own profile (role → admin, featured, follower counts, test flag).
--    Only the fields the app actually edits stay editable. Server functions (follow counts, admin tools) are unaffected.
revoke update on public.profiles from anon, authenticated;
grant update (
  username, display_name, avatar_url, bio, cabinet_name, cabinet_visibility,
  skin_type, skin_behavior_tags, skin_concerns, skin_concerns_top3, concerns_public,
  undertone, is_olive, foundation_shade, hair_type,
  city, country, climate_zone, age_range, budget_tier, lifestyle_prefs, shopping_channels,
  ethnicity_primary, ethnicity_specific, ethnicity_self_desc, ethnicity_opted_in, ethnicity_data_optin,
  phase_of_life, phase_opted_in,
  onboarding_complete, notif_status, notif_asked_at, timezone, updated_at
) on public.profiles to authenticated;

-- 2) P1: user_cabinet_summary listed every cabinet to anyone, signed in or not, ignoring cabinet privacy.
--    Nothing in the app uses it (or the two stats views), so close all three.
alter view public.user_cabinet_summary set (security_invoker = on);
alter view public.product_stats        set (security_invoker = on);
alter view public.brand_stats          set (security_invoker = on);
revoke select on public.user_cabinet_summary, public.product_stats, public.brand_stats from anon, authenticated;
