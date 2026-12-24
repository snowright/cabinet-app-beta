-- Wishlist notes post to the Feed, and a wishlist item has its own shade (2026-12-24).
--   • The Feed reads the note off the save row itself (no copy in feed_posts), so an edit, a cleared note,
--     "I got it" or a removal is always reflected. note_at = when it was first posted; edits don't bump it.
--   • Notes written before today keep note_at null: they were saved as "Visible on your wishlist", so they
--     only reach the Feed once their writer edits them.
--   • shade is the wisher's own pick. Until they pick, a save still shows the shade of the person it came from.
-- Safe to run before the app update: everything is additive.

alter table public.cabinet_likes add column if not exists note_at timestamptz;
alter table public.cabinet_likes add column if not exists shade text;
alter table public.cabinet_likes add column if not exists shade_hex text;
alter table public.cabinet_likes drop constraint if exists cabinet_likes_shade_len;
alter table public.cabinet_likes add constraint cabinet_likes_shade_len
  check ((shade is null or char_length(shade) <= 60) and (shade_hex is null or char_length(shade_hex) <= 9));
grant update (shade, shade_hex) on public.cabinet_likes to authenticated;   -- note_at stays trigger-only
create index if not exists cabinet_likes_note_at_idx on public.cabinet_likes (note_at desc) where wishlist and note_at is not null;

create or replace function public.stamp_wish_note()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if not new.wishlist or nullif(btrim(new.note), '') is null then
    new.note_at := null;
  elsif tg_op = 'INSERT' then
    if new.note_at is not null then new.note_at := least(new.note_at, now()); end if;   -- Undo puts a removed item back as it was
  elsif new.note is distinct from old.note then
    new.note_at := coalesce(old.note_at, now());
  end if;
  return new;
end $$;
drop trigger if exists trg_stamp_wish_note on public.cabinet_likes;
create trigger trg_stamp_wish_note before insert or update of note on public.cabinet_likes
  for each row execute function public.stamp_wish_note();

-- Undo re-inserts the row with its note: don't alert the people tagged in it a second time
drop trigger if exists trg_wish_note_mentions on public.cabinet_likes;
create trigger trg_wish_note_mentions after update of note on public.cabinet_likes
  for each row execute function public.activity_on_note_mentions();

-- A like on a wishlist post opens the wishlist item, not a cabinet product you don't have
create or replace function public.activity_on_like()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_wish boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.user_id <> new.owner_id then
      if not new.wishlist then
        v_wish := exists (select 1 from cabinet_likes w where w.user_id = new.owner_id and w.product_id = new.product_id and w.wishlist)
          and not exists (select 1 from user_products u where u.user_id = new.owner_id and u.product_id = new.product_id and u.deleted_at is null);
      end if;
      insert into activity (recipient_id, actor_id, kind, product_id, cabinet_owner_id, thread)
      values (new.owner_id, new.user_id, case when new.wishlist then 'save' else 'like' end, new.product_id,
              case when v_wish then new.owner_id end, case when v_wish then 'wishlist' end);
    end if;
    return new;
  else
    delete from activity where kind = (case when old.wishlist then 'save' else 'like' end)
      and recipient_id = old.owner_id and actor_id = old.user_id and product_id = old.product_id and read_at is null;
    return old;
  end if;
end $$;

-- One person's wishlist: now with their own shade, its color, and when the note was posted
drop function if exists public.wishlist_items(uuid);
create function public.wishlist_items(p_user uuid)
returns table(product_id uuid, owner_id uuid, owner_username text, owner_name text, owner_note text, owner_repurchased boolean,
              saved_at timestamptz, name text, brand text, category text, image_url text, price_usd numeric, shade text,
              wish_note text, comments bigint, shade_hex text, note_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select l.product_id, l.owner_id, op.username, op.display_name,
         up.notes, coalesce(up.status = 'repurchased', false), l.created_at,
         coalesce(pl.name, p.name), b.name, coalesce(pl.category, 'other'), p.image_url, p.price_usd, coalesce(l.shade, up.shade),
         l.note,
         (select count(*) from cabinet_comments c where c.owner_id = p_user and c.product_id = l.product_id and c.thread = 'wishlist'),
         case when l.shade is not null then l.shade_hex else up.shade_hex end, l.note_at
  from cabinet_likes l
  join products p on p.id = l.product_id and p.deleted_at is null
  left join product_lines pl on pl.id = p.product_line_id
  left join brands b on b.id = pl.brand_id
  left join profiles_public op on op.id = l.owner_id
  left join lateral (select u.notes, u.status, u.shade, u.shade_hex from user_products u
                     where u.user_id = l.owner_id and u.product_id = l.product_id and u.deleted_at is null
                     order by u.created_at desc limit 1) up on public.can_view_cabinet(l.owner_id)
  where l.user_id = p_user and l.wishlist and public.can_view_cabinet(p_user)
  order by l.created_at desc
  limit 100;
$$;
revoke all on function public.wishlist_items(uuid) from public, anon;
grant execute on function public.wishlist_items(uuid) to authenticated;

-- Wishlist notes as posts: everyone's for the Feed, or one person's for their Posts tab
create or replace function public.wishlist_posts(p_user uuid default null, p_limit integer default 20)
returns table(user_id uuid, username text, display_name text, avatar_url text, product_id uuid, name text, brand text, category text,
              image_url text, price_usd numeric, shade text, shade_hex text, note text, note_at timestamptz, comments bigint)
language sql stable set search_path to 'public' as $$
  select l.user_id, w.username, w.display_name, w.avatar_url, l.product_id, coalesce(pl.name, p.name), b.name, coalesce(pl.category, 'other'),
         p.image_url, p.price_usd, coalesce(l.shade, up.shade), case when l.shade is not null then l.shade_hex else up.shade_hex end,
         l.note, l.note_at,
         (select count(*) from cabinet_comments c where c.owner_id = l.user_id and c.product_id = l.product_id and c.thread = 'wishlist')
  from cabinet_likes l
  join profiles_public w on w.id = l.user_id
  join products p on p.id = l.product_id and p.deleted_at is null
  left join product_lines pl on pl.id = p.product_line_id
  left join brands b on b.id = pl.brand_id
  left join lateral (select u.shade, u.shade_hex from user_products u
                     where u.user_id = l.owner_id and u.product_id = l.product_id and u.deleted_at is null
                     order by u.created_at desc limit 1) up on true
  where l.wishlist and l.note_at is not null and (p_user is null or l.user_id = p_user) and public.can_view_cabinet(l.user_id)
  order by l.note_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 60);
$$;
revoke all on function public.wishlist_posts(uuid, integer) from public, anon;
grant execute on function public.wishlist_posts(uuid, integer) to authenticated;

-- Swapping a cabinet product moved other people's saves over as plain likes (the wishlist flag was dropped),
-- so the item vanished from their wishlist. Saves now move whole.
create or replace function public.swap_cabinet_product(p_user_product_id uuid, p_new_product_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_row user_products%rowtype;
  v_old uuid;
  v_others int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_row from user_products where id = p_user_product_id and user_id = v_uid and deleted_at is null;
  if not found then raise exception 'not your product'; end if;
  if not exists (select 1 from products where id = p_new_product_id and deleted_at is null) then raise exception 'product not found'; end if;
  v_old := v_row.product_id;
  if v_old = p_new_product_id then return v_row.id; end if;
  if exists (select 1 from user_products where user_id = v_uid and product_id = p_new_product_id and deleted_at is null
             and shade_key(coalesce(shade,'')) = shade_key(coalesce(v_row.shade,''))) then
    raise exception 'already in your cabinet';
  end if;

  update user_products set product_id = p_new_product_id, shade_hex = null where id = v_row.id;

  select count(*) into v_others from user_products where user_id = v_uid and product_id = v_old and deleted_at is null;
  if v_others = 0 then
    insert into cabinet_likes (owner_id, product_id, user_id, created_at, wishlist, note, note_at, shade, shade_hex)
      select owner_id, p_new_product_id, user_id, created_at, wishlist, note, note_at, shade, shade_hex
      from cabinet_likes where owner_id = v_uid and product_id = v_old
      on conflict do nothing;
    delete from cabinet_likes where owner_id = v_uid and product_id = v_old;
    update cabinet_comments set product_id = p_new_product_id where owner_id = v_uid and product_id = v_old;
    update activity set product_id = p_new_product_id where recipient_id = v_uid and product_id = v_old;
    if exists (select 1 from feed_posts where user_id = v_uid and product_id = p_new_product_id and post_type = 'note') then
      delete from feed_posts where user_id = v_uid and product_id = v_old and post_type = 'note';
    end if;
    update feed_posts set product_id = p_new_product_id where user_id = v_uid and product_id = v_old;
    update feed_posts set product_ids = array_replace(product_ids, v_old, p_new_product_id)
      where user_id = v_uid and v_old = any(product_ids);
  end if;
  return v_row.id;
end $$;
