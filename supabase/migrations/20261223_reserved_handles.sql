-- Reserved handles (Dec 23, B49): big platforms, beauty brands and cabinet.'s own names can't be claimed.
-- Sign-up and Edit profile both show "@x is taken". Existing handles are left alone.
-- To give a brand its real handle: an admin or the SQL editor can still set it.
-- To add one: insert into reserved_handles values ('name','platform') -- lowercase letters and numbers only.
create table if not exists public.reserved_handles (handle text primary key check (handle ~ '^[a-z0-9]+$'), kind text not null);
alter table public.reserved_handles enable row level security;
revoke all on public.reserved_handles from anon, authenticated;

insert into public.reserved_handles (handle, kind)
select unnest(string_to_array('tiktok instagram insta facebook meta threads youtube youtubeshorts snapchat twitter x pinterest reddit whatsapp telegram discord twitch linkedin tumblr bereal lemon8 google apple icloud gmail microsoft amazon netflix spotify openai chatgpt claude anthropic paypal venmo cashapp stripe shopify shop shopmy ltk liketoknowit substack patreon onlyfans cameo masterclass partiful goodreads yelp uber airbnb',' ')), 'platform'
on conflict do nothing;
insert into public.reserved_handles (handle, kind)
select unnest(string_to_array('sephora ulta ultabeauty target walmart walgreens cvs costco nordstrom macys bloomingdales neimanmarcus saks bluemercury spacenk cultbeauty lookfantastic dermstore credobeauty sallybeauty yesstyle oliveyoung stylevana beautybay boots ipsy birchbox allure byrdie vogue elle cosmopolitan',' ')), 'retailer'
on conflict do nothing;
insert into public.reserved_handles (handle, kind)
select unnest(string_to_array('fenty fentyskin rihanna rare rarebeauty selenagomez rhode rhodeskin haileybieber kylie kyliejenner kylieskin skims kkwbeauty hauslabs huda hudabeauty mac maccosmetics nyx nyxcosmetics elf elfcosmetics elfskin itcosmetics benefit benefitcosmetics tomford tomfordbeauty armani armanibeauty diorbeauty chanelbeauty guccibeauty pradabeauty yslbeauty loreal lorealparis esteelauder lauder patrickta patmcgrath patmcgrathlabs danessamyricks makeupbymario mariodedivanovic charlottetilbury bobbibrown anastasia abh anastasiabeverlyhills jeffreestar jeffreestarcosmetics morphe dibs dibsbeauty hero herocosmetics mightypatch juviasplace mielle cecred beyonce patternbeauty tracyelliscross blackgirlsunscreen topicals bubble bubbleskincare soldejaneiro bumandbum inkey theinkeylist inkeylist ordinary theordinary deciem youthtothepeople drjart drdennisgross paulaschoice olehenriksen innbeauty innbeautyproject westmanatelier violettefr jonesroad jonesroadbeauty livetinted onesize onesizebeauty tower28 tower28beauty tatebeauty ltbeauty bathandbodyworks victoriassecret olay neutrogena garnier revlon aveeno vaseline sheamoisture carolsdaughter biore curology hims hers',' ')), 'beauty'
on conflict do nothing;
-- Every brand in the catalog today, minus ones that are ordinary words or people's names.
insert into public.reserved_handles (handle, kind)
select distinct h, 'beauty' from (
  select regexp_replace(translate(lower(name), 'àáâãäåçèéêëìíîïñòóôõöùúûüý', 'aaaaaaceeeeiiiinooooouuuuy'), '[^a-z0-9]', '', 'g') h from public.brands where deleted_at is null) b
where length(h) between 2 and 30
  and h not in ('chloe','hanni','hera','gatsby','monday','jupiter','matrix','unknown','prescription','fully','verb','chi','cezanne','ciele','prequel','genericvalueproducts')
on conflict do nothing;
insert into public.reserved_handles (handle, kind)
select unnest(string_to_array('cabinet mycabinet cabinetapp thecabinet cabinetteam cabinetbeauty admin administrator support help team staff moderator mod official security privacy terms about contact api auth login signup settings waitlist everyone',' ')), 'cabinet'
on conflict do nothing;

-- Ignores underscores and wrappers, so tik_tok and sephora_official are caught too.
create or replace function public.is_reserved_handle(p_username text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  with n as (select regexp_replace(lower(coalesce(p_username, '')), '[^a-z0-9]', '', 'g') h)
  select exists (select 1 from n, reserved_handles r where r.handle in (
    n.h,
    regexp_replace(n.h, '^(theofficial|thereal|official|real|the)', ''),
    regexp_replace(n.h, '(official|hq|support|team|beauty|cosmetics|skincare)$', '')));
$$;
revoke execute on function public.is_reserved_handle(text) from public, anon, authenticated;

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(lower(p_username) ~ '^[a-z0-9_]{1,30}$', false)
     and not is_reserved_handle(p_username)
     and not exists (select 1 from profiles where username = lower(p_username));
$$;

-- Edit profile writes straight to profiles. 23505 is what the app already shows as "@x is taken".
create or replace function public.block_reserved_handle() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.username is not null and new.username is distinct from old.username
     and auth.uid() is not null
     and not exists (select 1 from profiles where id = auth.uid() and role = 'admin')
     and is_reserved_handle(new.username) then
    raise exception 'handle is reserved' using errcode = '23505';
  end if;
  return new;
end $$;
revoke execute on function public.block_reserved_handle() from public, anon, authenticated;
drop trigger if exists profiles_block_reserved_handle on public.profiles;
create trigger profiles_block_reserved_handle before update of username on public.profiles
  for each row execute function public.block_reserved_handle();

-- Sign-up: a reserved handle is dropped the same way a taken one already is.
do $$
declare d text; a text := 'or exists (select 1 from profiles where username = v_username)) then';
begin
  d := pg_get_functiondef('public.handle_new_user()'::regprocedure);
  if d not like '%is_reserved_handle%' then
    if position(a in d) = 0 then raise exception 'handle_new_user changed, patch by hand'; end if;
    execute replace(d, a, 'or is_reserved_handle(v_username) or exists (select 1 from profiles where username = v_username)) then');
  end if;
end $$;
