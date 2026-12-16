-- 2026-12-16: invites. Every member who finished onboarding can invite 5 people per cohort
-- (Symone, Dec 15). Replaces the INVITE_HANDLES = ["symone"] list in App.jsx with a server check.
-- A cohort is a start date. Invites used = accounts created with you as invited_by since your
-- cohort started. Admins have no limit. Start a new cohort with:
--   insert into invite_cohorts (name, starts_at) values ('Cohort 3', now());

create table if not exists public.invite_cohorts (
  id          serial primary key,
  name        text not null,
  starts_at   timestamptz not null default now(),
  per_member  int not null default 5 check (per_member between 0 and 100),
  created_at  timestamptz not null default now()
);
alter table public.invite_cohorts enable row level security;   -- read only through the functions below

insert into public.invite_cohorts (name, starts_at, per_member)
select 'Cohort 2', now(), 5
where not exists (select 1 from public.invite_cohorts);

create or replace function public.current_invite_cohort()
returns public.invite_cohorts language sql stable security definer set search_path = public as $$
  select * from invite_cohorts where starts_at <= now() order by starts_at desc, id desc limit 1;
$$;
revoke all on function public.current_invite_cohort() from public, anon, authenticated;

-- How many invites a member has used in the current cohort (internal).
create or replace function public.invites_used(p_member uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from profiles p
   where p.invited_by = p_member and not p.is_test
     and p.created_at >= coalesce((select starts_at from current_invite_cohort()), '-infinity');
$$;
revoke all on function public.invites_used(uuid) from public, anon, authenticated;

-- Front door: is this handle's invite link good right now? Callable before sign-in.
-- Returns only what the invited landing shows. Product pictures only for public cabinets.
create or replace function public.invite_status(p_handle text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  h    text := lower(regexp_replace(coalesce(p_handle, ''), '[^a-zA-Z0-9_]', '', 'g'));
  m    profiles%rowtype;
  c    invite_cohorts%rowtype;
  lim  int;
  used int;
  n    int;
  pics text[];
begin
  if h = '' then return jsonb_build_object('ok', false, 'reason', 'none'); end if;
  select * into m from profiles where username = h and deleted_at is null and not is_test limit 1;
  if not found or not coalesce(m.onboarding_complete, false) then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  c := current_invite_cohort();
  lim := case when m.role = 'admin' then null else coalesce(c.per_member, 5) end;
  used := invites_used(m.id);
  select count(*)::int into n from user_products where user_id = m.id and deleted_at is null;
  if coalesce(m.cabinet_visibility, 'public') = 'public' then
    select array_agg(img) into pics from (
      select pr.image_url img from user_products up join products pr on pr.id = up.product_id
       where up.user_id = m.id and up.deleted_at is null and pr.image_url is not null
       order by up.created_at desc limit 3) t;
  end if;
  return jsonb_build_object(
    'ok', lim is null or used < lim,
    'reason', case when lim is not null and used >= lim then 'full' end,
    'username', m.username, 'display_name', m.display_name, 'avatar_url', m.avatar_url,
    'product_count', n, 'product_images', coalesce(to_jsonb(pics), '[]'::jsonb));
end $$;
revoke all on function public.invite_status(text) from public;
grant execute on function public.invite_status(text) to anon, authenticated;

-- The Invite a friend sheet: my cohort, limit, and who joined with my link this cohort.
create or replace function public.my_invites()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me  profiles%rowtype;
  c   invite_cohorts%rowtype;
  lim int;
begin
  select * into me from profiles where id = auth.uid();
  if not found then return null; end if;
  c := current_invite_cohort();
  lim := case when me.role = 'admin' then null else coalesce(c.per_member, 5) end;
  return jsonb_build_object(
    'cohort', c.name,
    'can_invite', coalesce(me.onboarding_complete, false),
    'limit', lim,
    'used', invites_used(me.id),
    'invitees', coalesce((
      select jsonb_agg(jsonb_build_object('username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url) order by p.created_at)
        from profiles p
       where p.invited_by = me.id and not p.is_test and p.deleted_at is null
         and p.created_at >= coalesce(c.starts_at, '-infinity')), '[]'::jsonb));
end $$;
revoke all on function public.my_invites() from public, anon;
grant execute on function public.my_invites() to authenticated;

-- Sign-up keeps the inviter only when their link was still good, so a used-up or unknown
-- handle can't be credited (the app already sends those people to the waitlist).
create or replace function public.handle_new_user()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_username text := lower(nullif(trim(new.raw_user_meta_data->>'username'), ''));
  v_inviter  uuid;
  v_handle   text := lower(nullif(trim(new.raw_user_meta_data->>'invited_by'), ''));
  v_terms    text := left(nullif(trim(new.raw_user_meta_data->>'terms_version'), ''), 20);
begin
  if v_username is not null and (v_username !~ '^[a-z0-9_]{1,30}$' or exists (select 1 from profiles where username = v_username)) then
    v_username := null;   -- taken or invalid: the app asks again after the email code
  end if;
  if v_handle is not null and coalesce((invite_status(v_handle)->>'ok')::boolean, false) then
    select id into v_inviter from profiles where username = v_handle and deleted_at is null limit 1;
  end if;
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
