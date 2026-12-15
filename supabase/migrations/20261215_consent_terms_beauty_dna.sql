-- 2026-12-15: consent + Terms/Privacy v1.0-beta + Beauty DNA split (Skin / Hair).
-- 1. Profile columns: which terms version someone agreed to and when, skin-concerns consent,
--    AI and ads opt-outs, hair detail/thickness/goals, catch-up snooze.
-- 2. Skin concerns are used ONLY after consent (fix the class): cabinets_like_mine,
--    profiles_public and the review snapshot all check concerns_consent_at.
-- 3. record_consent() stamps agreement times on the server.
-- 4. handle_new_user saves the terms version accepted at sign-up.
-- 5. Hair pattern labels move to Straight / Wavy / Curly / Coily (hair_subtype holds 3b etc.,
--    using the same values as hair_profiles so moving there later is a straight copy).

alter table public.profiles
  add column if not exists terms_version       text,
  add column if not exists terms_agreed_at     timestamptz,
  add column if not exists concerns_consent_at timestamptz,
  add column if not exists ai_training_opt_out boolean not null default false,
  add column if not exists ads_opt_out         boolean not null default false,
  add column if not exists hair_subtype        text,
  add column if not exists hair_thickness      text,
  add column if not exists hair_goals          text[] not null default '{}',
  add column if not exists dna_snoozed_until   timestamptz,
  add column if not exists dna_snooze_count    int not null default 0;

do $$ begin
  alter table public.profiles add constraint profiles_hair_subtype_chk
    check (hair_subtype is null or hair_subtype in ('1a','1b','1c','2a','2b','2c','3a','3b','3c','4a','4b','4c'));
  alter table public.profiles add constraint profiles_hair_thickness_chk
    check (hair_thickness is null or hair_thickness in ('fine','medium','coarse'));
exception when duplicate_object then null; end $$;

-- Old hair labels → patterns. "Color-treated" / "Natural / Protective styles" were never saved
-- (checked 2026-12-15); they live on as hair goals now.
update public.profiles set hair_type = case hair_type
    when 'Fine / Straight' then 'Straight'
    when 'Curly (3a–3c)'   then 'Curly'
    when 'Coily (4a–4c)'   then 'Coily'
    else hair_type end
  where hair_type in ('Fine / Straight', 'Curly (3a–3c)', 'Coily (4a–4c)');

-- One server-side place to stamp consent. p_terms_version: the version just agreed to.
-- p_concerns: true = consent now, false = withdraw (concerns stay saved but unused), null = no change.
create or replace function public.record_consent(p_terms_version text default null, p_concerns boolean default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update profiles set
    terms_version       = coalesce(p_terms_version, terms_version),
    terms_agreed_at     = case when p_terms_version is not null then now() else terms_agreed_at end,
    concerns_consent_at = case when p_concerns is true then now() when p_concerns is false then null else concerns_consent_at end,
    concerns_public     = case when p_concerns is false then false else concerns_public end,
    updated_at          = now()
  where id = auth.uid();
end $$;
grant execute on function public.record_consent(text, boolean) to authenticated;

-- Sign-up: the "I'm 18+ and agree" checkbox sends terms_version in the signup metadata.
create or replace function public.handle_new_user()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_username text := lower(nullif(trim(new.raw_user_meta_data->>'username'), ''));
  v_inviter  uuid;
  v_terms    text := left(nullif(trim(new.raw_user_meta_data->>'terms_version'), ''), 20);
begin
  if v_username is not null and (v_username !~ '^[a-z0-9_]{1,30}$' or exists (select 1 from profiles where username = v_username)) then
    v_username := null;   -- taken or invalid: the app asks again after the email code
  end if;
  select id into v_inviter from profiles
   where username = lower(nullif(trim(new.raw_user_meta_data->>'invited_by'), '')) and deleted_at is null limit 1;
  begin
    insert into profiles (id, display_name, avatar_url, username, invited_by, terms_version, terms_agreed_at)
    values (new.id, coalesce(new.raw_user_meta_data->>'full_name', null), coalesce(new.raw_user_meta_data->>'avatar_url', null), v_username, v_inviter,
            v_terms, case when v_terms is not null then now() end);
  exception when unique_violation then
    insert into profiles (id, display_name, avatar_url, invited_by, terms_version, terms_agreed_at)
    values (new.id, coalesce(new.raw_user_meta_data->>'full_name', null), coalesce(new.raw_user_meta_data->>'avatar_url', null), v_inviter,
            v_terms, case when v_terms is not null then now() end);
  end;
  return new;
end;
$function$;

-- Matching: concerns count only when BOTH people consented.
create or replace function public.cabinets_like_mine(p_limit integer default 8)
 returns table(user_id uuid, username text, display_name text, avatar_url text, in_common integer, dna_score integer, product_count integer, reason text, is_inviter boolean, is_featured boolean, is_following boolean, shared_skin text, shared_hair text, featured_note text, thumbs text[])
 language sql stable security definer set search_path to 'public'
as $function$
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
         else product_count || ' products in their cabinet' end as reason,
    is_inviter, is_featured, is_following, shared_skin, shared_hair, featured_note, thumbs
  from cand
  where is_inviter or is_featured or product_count > 0
  order by is_inviter desc, is_featured desc, in_common desc, dna_score desc, product_count desc
  limit least(greatest(p_limit, 1), 20);
$function$;

-- Others see concerns only if the owner consented AND chose to show them.
create or replace view public.profiles_public as
 select id, username, display_name, avatar_url, bio, cabinet_visibility, skin_type,
    case when (concerns_public and concerns_consent_at is not null) or id = auth.uid() or viewer_is_admin() then skin_concerns
         else null::text[] end as skin_concerns,
    hair_type, follower_count, following_count
   from profiles
  where deleted_at is null and (not is_test or id = auth.uid() or viewer_is_admin());

-- Reviews snapshot the reviewer's concerns only with consent.
create or replace function public.snapshot_user_context()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  profile_row     profiles%rowtype;
  companion_rows  jsonb;
  days_used       int;
begin
  select * into profile_row from profiles where id = new.user_id;

  new.skin_type_at_time       := profile_row.skin_type;
  new.skin_concerns_at_time   := case when profile_row.concerns_consent_at is not null then profile_row.skin_concerns else null end;
  new.age_range_at_time       := profile_row.age_range;
  new.climate_at_time         := profile_row.climate_zone;
  new.phase_of_life_at_time   := profile_row.phase_of_life;

  if new.user_product_id is not null then
    select extract(day from (now() - up.created_at))::int into days_used
    from user_products up where up.id = new.user_product_id;
    new.days_used_before_review := days_used;
  end if;

  select jsonb_agg(jsonb_build_object('product_id', p.id, 'product_name', p.name, 'brand_name', b.name))
  into companion_rows
  from user_products up
  join products p       on p.id = up.product_id
  join product_lines pl on pl.id = p.product_line_id
  join brands b         on b.id = pl.brand_id
  where up.user_id = new.user_id and up.product_id != new.product_id
    and up.status in ('using', 'loved', 'holy_grail') and up.deleted_at is null;

  new.routine_companions := coalesce(companion_rows, '[]'::jsonb);
  return new;
end;
$function$;

-- Column-level update grants (2026-12-11 lockdown): people can edit their own preferences and
-- hair fields, but NOT terms_version / terms_agreed_at / concerns_consent_at — those only
-- change through record_consent(), so the timestamps are the server's.
grant update (ai_training_opt_out, ads_opt_out, hair_subtype, hair_thickness, hair_goals, dna_snoozed_until, dna_snooze_count)
  on public.profiles to authenticated;
