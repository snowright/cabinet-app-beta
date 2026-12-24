-- Beauty DNA: new traits, barometer, and matching that only uses traits that are ready.
-- NOT APPLIED. Review first. Additive except cabinets_like_mine(), which is replaced
-- (dna_score is no longer returned: with shared_skin/shared_hair it gave away how many private concerns two people share).
begin;

-- 1. New answers -------------------------------------------------------------------------------
alter table public.profiles
  add column if not exists skin_tone text check (skin_tone in ('fair','light','medium','tan','deep','rich')),  -- words, not color swatches; as many steps for deep skin as for light
  add column if not exists skin_tone_public   boolean not null default false,                     -- hidden until they choose to show it
  add column if not exists skin_tone_consent_at timestamptz,                                      -- stamped by save_skin_tone(), never by the app
  add column if not exists foundation_line_id uuid references public.product_lines(id) on delete set null,  -- with the existing foundation_shade
  add column if not exists hair_porosity      text check (hair_porosity in ('low','medium','high')),
  add column if not exists hair_color         text check (hair_color in ('natural','colored','bleached')),
  add column if not exists scalp_type         text check (scalp_type in ('dry','balanced','oily'));
-- profiles only lets people update listed columns, so new ones must be added to that list
grant update (hair_porosity, hair_color, scalp_type)
  on public.profiles to authenticated;
revoke update (foundation_shade) on public.profiles from authenticated;   -- tone and shade only through save_skin_tone()

-- Skin tone can only be saved with a clear yes. Clearing it wipes the tone, the setting and the consent date.
create or replace function public.save_skin_tone(p_tone text default null, p_line uuid default null, p_shade text default null, p_show boolean default false, p_consent boolean default false) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_shade text := nullif(left(btrim(p_shade), 60), ''); has_shade boolean := p_line is not null and nullif(btrim(p_shade), '') is not null;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if (p_tone is not null or has_shade) and not coalesce(p_consent, false) then raise exception 'consent needed'; end if;
  update profiles set skin_tone = p_tone, skin_tone_public = p_tone is not null and coalesce(p_show, false),
    foundation_line_id = case when has_shade then p_line end, foundation_shade = case when has_shade then v_shade end,
    skin_tone_consent_at = case when p_tone is not null or has_shade then coalesce(skin_tone_consent_at, now()) end
  where id = auth.uid();
end $$;
revoke all on function public.save_skin_tone(text, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.save_skin_tone(text, uuid, text, boolean, boolean) to authenticated;

-- 2. The switchboard: off = collecting, support = nudges ranking, lead = can be the reason on a card ---
create table if not exists public.dna_traits (
  trait text primary key, label text not null, category text not null,
  can_lead boolean not null,              -- false for anything private
  mode text not null default 'off' check (mode in ('off','support','lead')),
  updated_at timestamptz not null default now(),
  check (can_lead or mode <> 'lead')
);
alter table public.dna_traits enable row level security;   -- no policies: read and changed only through the functions below
revoke all on public.dna_traits from anon, authenticated;
insert into public.dna_traits (trait, label, category, can_lead, mode) values
  ('hair_pattern','Hair pattern','haircare',true,'lead'),   ('skin_type','Skin type','skincare',true,'support'),
  ('undertone','Undertone','makeup',true,'support'),        ('concerns','Skin concerns','skincare',false,'support'),
  ('hair_goals','Hair goals','haircare',false,'support'),   ('hair_detail','Exact hair pattern','haircare',true,'off'),
  ('hair_thickness','Hair thickness','haircare',true,'off'),('skin_tone','Skin tone','makeup',true,'off'),
  ('shade','Foundation or concealer shade','makeup',true,'off'), ('hair_porosity','Porosity','haircare',false,'off'),
  ('hair_color','Color-treated','haircare',false,'off'),    ('scalp_type','Scalp type','haircare',false,'off')
on conflict (trait) do nothing;

create or replace function public.is_complexion(p_name text, p_category text) returns boolean
language sql immutable set search_path to 'public' as $$
  select p_category = 'makeup' and p_name ~* '(foundation|concealer|skin tint|complexion|cushion|tinted moist|bb cream|cc cream)'
$$;

-- 3. One list of everyone's answers. The barometer and matching both read this, so they can't disagree. --
-- A hidden skin tone or best-match shade only helps its owner find people who show theirs. It never moves them in
-- anyone else's list, so nobody can work it out by changing their own answer and watching who moves up.
create or replace function public.dna_values() returns table (user_id uuid, trait text, val text, shown boolean)
language sql stable security definer set search_path to 'public' as $$
  with m as (select * from profiles where deleted_at is null and not coalesce(is_test, false) and username is not null)
  select id, 'skin_type', skin_type::text, true from m where nullif(skin_type::text, 'unknown') is not null
  union all select id, 'undertone', undertone::text, true from m where nullif(undertone::text, 'unknown') is not null
  union all select id, 'concerns', c, false from m, unnest(skin_concerns) c where concerns_consent_at is not null
  union all select id, 'hair_pattern', hair_type, true from m where hair_type is not null
  union all select id, 'hair_detail', hair_subtype, true from m where hair_subtype is not null
  union all select id, 'hair_thickness', hair_thickness, true from m where hair_thickness is not null
  union all select id, 'hair_goals', g, false from m, unnest(hair_goals) g
  union all select id, 'skin_tone', skin_tone, skin_tone_public from m where skin_tone is not null and skin_tone_consent_at is not null
  union all select id, 'hair_porosity', hair_porosity, false from m where hair_porosity is not null
  union all select id, 'hair_color', hair_color, false from m where hair_color is not null
  union all select id, 'scalp_type', scalp_type, false from m where scalp_type is not null
  union (select m.id, 'shade', m.foundation_line_id || ':' || shade_key(m.foundation_shade), false from m   -- private: a "best match" shade gives away skin tone
          where m.foundation_line_id is not null and shade_key(m.foundation_shade) <> '' and m.skin_tone_consent_at is not null
    union select u.user_id, 'shade', l.id || ':' || shade_key(u.shade), true
          from user_products u join m on m.id = u.user_id join products p on p.id = u.product_id join product_lines l on l.id = p.product_line_id
          where u.deleted_at is null and u.status::text <> 'discontinued' and shade_key(u.shade) <> '' and is_complexion(l.name, l.category::text))
$$;

-- Products per person per category: a DNA match needs 3+ in the right category behind it
create or replace function public.dna_shelf() returns table (user_id uuid, category text, n int)
language sql stable security definer set search_path to 'public' as $$
  select u.user_id, l.category::text, count(*)::int from user_products u
  join products p on p.id = u.product_id join product_lines l on l.id = p.product_line_id
  where u.deleted_at is null and u.status::text <> 'discontinued' group by 1, 2
$$;
revoke all on function public.dna_values(), public.dna_shelf() from public, anon, authenticated;

-- 4. The barometer --------------------------------------------------------------------------------
--   answered: half the people it applies to have answered, and at least 20 (10 for shade, which only applies to people who own complexion makeup)
--   backed:   60% of those would see 2+ people who share it AND own 3+ products in that category
--   specific: no single answer covers more than 40% (only needed to lead)
create or replace function public.dna_barometer()
returns table (trait text, label text, mode text, answered int, applies_to int, answered_pct int, backed_pct int, biggest_pct int, ready_for text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  return query
  with v as materialized (select * from dna_values()), shelf as materialized (select * from dna_shelf()),
  pub as (select id from profiles where cabinet_visibility = 'public'),
  members as (select count(*)::int n from profiles where deleted_at is null and not coalesce(is_test, false) and username is not null),
  wearers as (select count(distinct x.user_id)::int n from (
      select u.user_id from user_products u join products p on p.id = u.product_id join product_lines l on l.id = p.product_line_id
        join profiles m on m.id = u.user_id and m.deleted_at is null and not coalesce(m.is_test, false) and m.username is not null
        where u.deleted_at is null and u.status::text <> 'discontinued' and is_complexion(l.name, l.category::text)
      union select a.user_id from v a where a.trait = 'shade') x),
  person as (
    select a.trait, a.user_id, count(distinct b.user_id) filter (where s.n >= 3 and pub.id is not null) as backed
    from v a join dna_traits t on t.trait = a.trait
    left join v b on b.trait = a.trait and b.val = a.val and b.user_id <> a.user_id and (b.shown or b.trait not in ('skin_tone', 'shade'))
    left join pub on pub.id = b.user_id
    left join shelf s on s.user_id = b.user_id and s.category = t.category
    group by 1, 2),
  sums as (select p.trait, count(*)::int answered, count(*) filter (where p.backed >= 2)::int ok from person p group by 1),
  big as (select g.trait, max(g.c)::int c from (select a.trait, a.val, count(distinct a.user_id) c from v a group by 1, 2) g group by 1),
  r as (select t.*, coalesce(s.answered, 0) ans, case when t.trait = 'shade' then (select n from wearers) else (select n from members) end elig,
          coalesce(s.ok, 0) ok, coalesce(b.c, 0) c
        from dna_traits t left join sums s on s.trait = t.trait left join big b on b.trait = t.trait)
  select r.trait, r.label, r.mode, r.ans, r.elig,
    coalesce(round(100.0 * r.ans / nullif(r.elig, 0)), 0)::int, coalesce(round(100.0 * r.ok / nullif(r.ans, 0)), 0)::int, coalesce(round(100.0 * r.c / nullif(r.ans, 0)), 0)::int,
    case when r.ans < (case when r.trait = 'shade' then 10 else 20 end) or r.ans < 0.5 * r.elig or r.ok < 0.6 * r.ans then 'off'
         when r.can_lead and r.c <= 0.4 * r.ans then 'lead' else 'support' end
  from r order by r.label;
end $$;

-- The barometer recommends; a person flips the switch. It refuses to go further than the reading allows.
create or replace function public.set_dna_mode(p_trait text, p_mode text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare r text;
begin
  if not viewer_is_admin() then raise exception 'admins only'; end if;
  select b.ready_for into r from dna_barometer() b where b.trait = p_trait;
  if r is null then raise exception 'unknown trait'; end if;
  if array_position(array['off','support','lead'], p_mode) is null then raise exception 'mode is off, support or lead'; end if;
  if array_position(array['off','support','lead'], p_mode) > array_position(array['off','support','lead'], r) then
    raise exception '% is only ready for: %', p_trait, r; end if;
  update dna_traits set mode = p_mode, updated_at = now() where trait = p_trait;
end $$;

-- 5. Matching -------------------------------------------------------------------------------------
drop function if exists public.cabinets_like_mine(integer);
create function public.cabinets_like_mine(p_limit integer default 8)
returns table (user_id uuid, username text, display_name text, avatar_url text, in_common int, product_count int, reason text, reason_kind text,
  is_inviter boolean, is_featured boolean, is_following boolean, shared_skin text, shared_hair text, shared_brands int, featured_note text, thumbs text[])
language sql stable security definer set search_path to 'public' as $$
  with me as (select id, invited_by from profiles where id = auth.uid()),
  v as materialized (select * from dna_values()), shelf as materialized (select * from dna_shelf()),
  item as materialized (select u.user_id uid, u.product_id pid, l.brand_id bid from user_products u join products p on p.id = u.product_id
    join product_lines l on l.id = p.product_line_id where u.deleted_at is null and u.status::text <> 'discontinued'),
  owners as (select bid, count(distinct uid) n from item group by 1),
  hit as (   -- shared DNA that is switched on and has 3+ products behind it
    select b.user_id uid, b.trait, min(b.val) val, count(*) n, bool_and(b.shown) shown, t.mode, t.can_lead
    from v a join v b on b.trait = a.trait and b.val = a.val and b.user_id <> a.user_id and (b.shown or b.trait not in ('skin_tone', 'shade'))
    join dna_traits t on t.trait = a.trait and t.mode <> 'off'
    join shelf s on s.user_id = b.user_id and s.category = t.category and s.n >= 3
    where a.user_id = auth.uid() group by b.user_id, b.trait, t.mode, t.can_lead),
  dna as (select uid, sum(case when mode = 'lead' and shown then 3 else least(n, 2) end)::int pts from hit group by 1),
  lead as (select distinct on (uid) uid, trait, val from hit where mode = 'lead' and can_lead and shown
    order by uid, array_position(array['shade','hair_detail','skin_tone','hair_pattern','hair_thickness','undertone','skin_type'], trait)),
  br as (select o.uid, count(distinct o.bid)::int n, (array_agg(b.name order by w.n, b.name))[1] rarest
    from (select distinct uid, bid from item) o join (select distinct bid from item where uid = auth.uid()) mine using (bid)
    join owners w using (bid) join brands b on b.id = o.bid where o.uid <> auth.uid() group by 1),
  cand as (
    select p.id, p.username, p.display_name, p.avatar_url, p.is_featured, p.featured_note,
      (select count(*) from item i where i.uid = p.id)::int product_count,
      (select count(distinct i.pid) from item i where i.uid = p.id and i.pid in (select pid from item where uid = me.id))::int in_common,
      coalesce(p.id = me.invited_by, false) is_inviter,
      exists (select 1 from follows f where f.follower_id = me.id and f.following_id = p.id) is_following,
      coalesce(dna.pts, 0) pts, coalesce(br.n, 0) brands, br.rarest, lead.trait lead_trait, lead.val lead_val,
      (select val from hit where hit.uid = p.id and hit.trait = 'skin_type') shared_skin,
      (select val from hit where hit.uid = p.id and hit.trait = 'hair_pattern') shared_hair,
      array(select pr.image_url from user_products u join products pr on pr.id = u.product_id where u.user_id = p.id and u.deleted_at is null
        and u.status::text <> 'discontinued' and pr.image_url is not null order by u.created_at desc limit 6) thumbs
    from profiles p cross join me left join dna on dna.uid = p.id left join br on br.uid = p.id left join lead on lead.uid = p.id
    where p.id <> me.id and p.deleted_at is null and not coalesce(p.is_test, false) and p.username is not null and p.cabinet_visibility = 'public')
  select id, username, display_name, avatar_url, in_common, product_count,
    case lead_trait when 'shade' then 'Wears your shade' when 'skin_tone' then 'Same skin tone as you'
      when 'hair_detail' then lead_val || ' hair, like you' when 'hair_pattern' then lead_val || ' hair, like you'
      when 'hair_thickness' then 'Same hair thickness as you' when 'undertone' then initcap(lead_val) || ' undertone, like you' when 'skin_type' then lead_val || ' skin, like you'
      else case when brands > 0 then 'You both own ' || rarest when is_featured and featured_note is not null then featured_note
        when product_count = 0 then 'New to cabinet.' when product_count = 1 then '1 product in their cabinet' else product_count || ' products in their cabinet' end end,
    case when lead_trait is not null then lead_trait when brands > 0 then 'brand' else 'other' end,
    is_inviter, is_featured, is_following, shared_skin, shared_hair, brands, featured_note, thumbs
  from cand
  order by (is_inviter and not is_following) desc, (is_featured and not is_following) desc, (product_count > 0) desc, is_following, pts + least(brands, 6) desc, in_common desc, product_count desc, id
  limit least(greatest(p_limit, 1), 500)
$$;

revoke all on function public.dna_barometer(), public.set_dna_mode(text, text), public.cabinets_like_mine(integer) from public, anon;
grant execute on function public.dna_barometer(), public.set_dna_mode(text, text), public.cabinets_like_mine(integer) to authenticated;
-- 6. Other members see a skin tone only when its owner chose to show it
do $v$ declare def text := pg_get_viewdef('public.profiles_public'::regclass);
begin
  if def ~ 'skin_tone' then return; end if;
  def := regexp_replace(def, '\s+FROM profiles', E',\n    CASE WHEN (skin_tone_public AND skin_tone_consent_at IS NOT NULL) OR id = auth.uid() THEN skin_tone END AS skin_tone\n   FROM profiles');
  if def !~ 'skin_tone' then raise exception 'profiles_public has changed shape: add skin_tone by hand'; end if;
  execute 'create or replace view public.profiles_public as ' || def;
end $v$;
commit;
