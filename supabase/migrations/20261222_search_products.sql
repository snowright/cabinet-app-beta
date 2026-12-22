-- Search + browse for the whole catalog (B39, B40, 2026-12-22).
-- One function behind Discover, the + sheet and "Find the right one", with paging and a total.
--   Accents, capitals and punctuation don't matter: Cecred = CÉCRED, kiehls = Kiehl's, elf = e.l.f.
--   Spaces don't matter:                            lamer = La Mer
--   Typos ("Cecrd", "Laniege", "Charlote Tilbury") only count when nothing matches as typed, so good results stay clean.
-- Runs with the caller's own permissions, so the existing read rules still apply.

create extension if not exists fuzzystrmatch with schema extensions;   -- levenshtein(): counts letter differences

create or replace function public.search_fold(p text)
returns text language sql immutable parallel safe set search_path to 'public' as $$
  select btrim(regexp_replace(
    regexp_replace(
      replace(translate(regexp_replace(normalize(lower(coalesce(p, '')), NFD), '[\u0300-\u036f]', '', 'g'), 'øłı', 'oli'), '&', ' and '),
      '[''’‘`´.™®]', '', 'g'),
    '[^[:alnum:]]+', ' ', 'g'))
$$;

create or replace function public.search_fold_tags(p text, p_tags text[])
returns text language sql immutable parallel safe set search_path to 'public' as $$
  select search_fold(coalesce(p, '') || ' ' || coalesce(array_to_string(p_tags, ' '), ''))
$$;

-- Kept up to date by the database itself, so search stays fast as the catalog grows.
alter table public.brands        add column if not exists search_name text generated always as (public.search_fold(name)) stored;
alter table public.brands        add column if not exists search_aliases text generated always as (public.search_fold(metadata->>'aliases')) stored;
alter table public.product_lines add column if not exists search_name text generated always as (public.search_fold(name)) stored;
alter table public.product_lines add column if not exists search_more text generated always as (public.search_fold_tags(description, search_tags)) stored;

create or replace function public.search_products(
  p_query text default '', p_category text default null, p_limit integer default 40, p_offset integer default 0)
returns table(product_id uuid, line_name text, brand text, category text, price_usd numeric, image_url text, fuzzy boolean, total bigint)
language sql stable set search_path to 'public', 'extensions' as $$
  with raw as (
    select search_fold(p_query) as f
  ), q as (
    select f, replace(f, ' ', '') as squashed,
      -- plurals match their singular: serums = serum
      array(select case when length(x) >= 4 and x ~ '[^siu]s$' then left(x, -1) else x end
            from unnest(array_remove(string_to_array(f, ' '), '')) x) as words,
      f ~ '\m(black ?owned|black brand|black beauty)\M' as black_owned,
      f ~ '\m(indie|independent)\M' as indie,
      array_remove(string_to_array(btrim(regexp_replace(f, '\m(black ?owned|black brands?|black beauty|indie|independent|brands?)\M', '', 'g')), ' '), '') as rest
    from raw
  ), base as (
    select pl.id as line_id, pl.name as line_name, b.name as brand, pl.category::text as category,
      b.black_owned, b.is_indie,
      b.search_name as brand_f,
      b.search_name || ' ' || coalesce(b.search_aliases, '') || ' ' || pl.search_name as name_f,
      pl.search_more as more_f
    from product_lines pl join brands b on b.id = pl.brand_id and b.deleted_at is null
    where pl.deleted_at is null and (p_category is null or pl.category::text = p_category)
  ), typed as (   -- every word starts a word in the brand, name, tags or description
    select base.*, false as fuzzy, 0::real as closeness,
      case when q.f = '' then 0
           when base.brand_f = q.f then 0
           when starts_with(base.brand_f, q.f) then 1
           when (' ' || base.name_f || ' ') like '% ' || q.f || ' %' then 2   -- the exact phrase
           when not exists (select 1 from unnest(q.words) w where strpos(' ' || base.name_f, ' ' || w) = 0) then 3
           else 4 end as tier
    from base, q
    where btrim(coalesce(p_query, '')) = ''   -- no search: browse everything (or the category)
       or (q.f <> '' and not exists (select 1 from unnest(q.words) w where strpos(' ' || base.name_f || ' ' || base.more_f, ' ' || w) = 0))
       or (length(q.squashed) >= 4 and strpos(replace(base.name_f, ' ', ''), q.squashed) > 0)
       or (((q.black_owned and base.black_owned) or (q.indie and base.is_indie))
           and not exists (select 1 from unnest(q.rest) w where strpos(' ' || base.name_f || ' ' || base.more_f, ' ' || w) = 0))
  ), close as (   -- only when nothing matched as typed
    select base.*, true as fuzzy, (-s.off)::real as closeness, 5 as tier
    from base, q, lateral (
      -- each word needs a near twin with the same first letter: 1 letter off, or 2 for words of 6+
      select bool_and(d.best is not null) as ok, sum(d.best) as off
      from unnest(q.words) w cross join lateral (
        select min(case when starts_with(n, w) then 0 else levenshtein(w, n) end) as best
        from unnest(string_to_array(base.name_f, ' ')) n
        where starts_with(n, w)
           or (length(w) >= 4 and length(n) < 60 and length(w) < 60 and left(n, 1) = left(w, 1)
               and levenshtein(w, n) <= case when length(w) >= 6 then 2 else 1 end)) d) s
    where length(q.squashed) >= 4 and not exists (select 1 from typed) and s.ok
  ), hits as (
    select * from typed union all select * from close
  ), owners as (
    select up.product_id as pid, count(distinct up.user_id) as n from user_products up where up.deleted_at is null group by 1
  )
  select p.id, h.line_name, h.brand, h.category, p.price_usd, p.image_url, h.fuzzy, count(*) over () as total
  from hits h
  join lateral (select x.id, x.price_usd, x.image_url from products x
    where x.product_line_id = h.line_id and x.deleted_at is null order by x.is_verified desc, x.created_at, x.id limit 1) p on true
  left join owners o on o.pid = p.id
  order by h.tier, h.closeness desc, coalesce(o.n, 0) desc, (p.image_url is null), h.brand, h.line_name, p.id
  limit least(greatest(coalesce(p_limit, 40), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
$$;

grant execute on function public.search_products(text, text, integer, integer) to anon, authenticated, service_role;
