-- One item sheet (2026-12-20): wishlist notes, wishlist comment threads, @mentions in notes.
--   • A wishlist item's comments live in cabinet_comments with thread = 'wishlist' (owner_id = the person
--     whose wishlist it is), so likes/mentions/alerts/push reuse the same pipes. Existing rows stay 'cabinet'.
--   • A wishlist note is cabinet_likes.note on the save row (only its owner can edit it, only that column).
--   • @username in a cabinet note or a wishlist note notifies that person once: editing the note later only
--     notifies people newly tagged. Same visibility rule as comment mentions.

-- 1. Comment threads
alter table public.cabinet_comments add column if not exists thread text not null default 'cabinet';
alter table public.cabinet_comments drop constraint if exists cabinet_comments_thread_check;
alter table public.cabinet_comments add constraint cabinet_comments_thread_check check (thread in ('cabinet', 'wishlist'));
create index if not exists cabinet_comments_thread_idx on public.cabinet_comments (owner_id, product_id, thread, created_at);

-- 2. Alerts know which thread they belong to (null = cabinet, for older rows)
alter table public.activity add column if not exists thread text;

-- 3. Wishlist note on the save row
alter table public.cabinet_likes add column if not exists note text;
alter table public.cabinet_likes drop constraint if exists cabinet_likes_note_len;
alter table public.cabinet_likes add constraint cabinet_likes_note_len check (note is null or char_length(note) <= 280);
drop policy if exists "likes: edit your own wishlist note" on public.cabinet_likes;
create policy "likes: edit your own wishlist note" on public.cabinet_likes for update
  using (user_id = auth.uid() and wishlist) with check (user_id = auth.uid() and wishlist);
revoke update on public.cabinet_likes from anon, authenticated;
grant update (note) on public.cabinet_likes to authenticated;

-- 4. One mention notifier for comments and notes
create or replace function public.notify_mentions(p_actor uuid, p_owner uuid, p_product uuid, p_comment uuid,
                                                  p_new text, p_old text, p_thread text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(p_new, '') = '' then return; end if;
  insert into activity (recipient_id, actor_id, kind, product_id, comment_id, body, cabinet_owner_id, thread)
  select r.id, p_actor, 'mention', p_product, p_comment, left(p_new, 200), p_owner, p_thread
  from (
    select distinct lower(rtrim(m[1], '.')) as handle
    from regexp_matches(p_new, '(?:^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{1,30})', 'g') as m
    limit 10
  ) h
  join profiles r on r.username = h.handle and r.deleted_at is null
  join profiles o on o.id = p_owner
  where r.id <> p_actor
    and (p_comment is null or r.id <> p_owner)            -- the owner already gets the 'comment' alert
    and (not coalesce(o.is_test, false) or r.role = 'admin')
    and (o.cabinet_visibility = 'public'
         or (o.cabinet_visibility = 'followers_only'
             and exists (select 1 from follows f where f.follower_id = r.id and f.following_id = o.id)))
    and not exists (                                       -- already tagged before this edit: no second alert
      select 1 from regexp_matches(coalesce(p_old, ''), '(?:^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{1,30})', 'g') as om
      where lower(rtrim(om[1], '.')) = h.handle);
end $$;
revoke all on function public.notify_mentions(uuid, uuid, uuid, uuid, text, text, text) from public, anon, authenticated;

-- 5. Comments: owner alert + mentions carry the thread
create or replace function public.activity_on_comment()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.author_id <> new.owner_id then
    insert into activity (recipient_id, actor_id, kind, product_id, comment_id, body, cabinet_owner_id, thread)
    values (new.owner_id, new.author_id, 'comment', new.product_id, new.id, left(new.body, 200), new.owner_id, new.thread);
  end if;
  return new;
end $$;

create or replace function public.activity_on_comment_mentions()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform notify_mentions(new.author_id, new.owner_id, new.product_id, new.id, new.body, null, new.thread);
  return new;
exception when others then
  return new;   -- a mention problem must never block the comment itself
end $$;

-- 6. Notes: cabinet notes (user_products.notes) and wishlist notes (cabinet_likes.note)
create or replace function public.activity_on_note_mentions()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_old text := null;
begin
  if tg_table_name = 'user_products' then
    if tg_op = 'UPDATE' then v_old := old.notes; end if;
    if new.deleted_at is null and new.notes is distinct from v_old then
      perform notify_mentions(new.user_id, new.user_id, new.product_id, null, new.notes, v_old, 'cabinet');
    end if;
  else
    if tg_op = 'UPDATE' then v_old := old.note; end if;
    if new.wishlist and new.note is distinct from v_old then
      perform notify_mentions(new.user_id, new.user_id, new.product_id, null, new.note, v_old, 'wishlist');
    end if;
  end if;
  return new;
exception when others then
  return new;   -- never block saving the note
end $$;
drop trigger if exists trg_note_mentions on public.user_products;
create trigger trg_note_mentions after insert or update of notes on public.user_products
  for each row execute function public.activity_on_note_mentions();
drop trigger if exists trg_wish_note_mentions on public.cabinet_likes;
create trigger trg_wish_note_mentions after insert or update of note on public.cabinet_likes
  for each row execute function public.activity_on_note_mentions();

-- 7. Counts: cabinet items count only their cabinet thread; wishlist items get their own count
create or replace function public.item_social(p_owner_ids uuid[], p_product_ids uuid[])
returns table(owner_id uuid, product_id uuid, likes bigint, liked_by_me boolean, comments bigint)
language sql stable set search_path to 'public' as $$
  with items as (select unnest(p_owner_ids) as owner_id, unnest(p_product_ids) as product_id)
  select i.owner_id, i.product_id,
    (select count(*) from cabinet_likes l where l.owner_id = i.owner_id and l.product_id = i.product_id and not l.wishlist),
    exists (select 1 from cabinet_likes l where l.owner_id = i.owner_id and l.product_id = i.product_id and l.user_id = auth.uid() and not l.wishlist),
    (select count(*) from cabinet_comments c where c.owner_id = i.owner_id and c.product_id = i.product_id and c.thread = 'cabinet')
  from items i;
$$;

-- 8. A wishlist now carries its note and comment count
drop function if exists public.wishlist_items(uuid);
create function public.wishlist_items(p_user uuid)
returns table(product_id uuid, owner_id uuid, owner_username text, owner_name text, owner_note text, owner_repurchased boolean,
              saved_at timestamptz, name text, brand text, category text, image_url text, price_usd numeric, shade text,
              wish_note text, comments bigint)
language sql stable security definer set search_path to 'public' as $$
  select l.product_id, l.owner_id, op.username, op.display_name,
         up.notes, coalesce(up.status = 'repurchased', false), l.created_at,
         coalesce(pl.name, p.name), b.name, coalesce(pl.category, 'other'), p.image_url, p.price_usd, up.shade,
         l.note,
         (select count(*) from cabinet_comments c where c.owner_id = p_user and c.product_id = l.product_id and c.thread = 'wishlist')
  from cabinet_likes l
  join products p on p.id = l.product_id and p.deleted_at is null
  left join product_lines pl on pl.id = p.product_line_id
  left join brands b on b.id = pl.brand_id
  left join profiles_public op on op.id = l.owner_id
  left join lateral (select u.notes, u.status, u.shade from user_products u
                     where u.user_id = l.owner_id and u.product_id = l.product_id and u.deleted_at is null
                     order by u.created_at desc limit 1) up on public.can_view_cabinet(l.owner_id)
  where l.user_id = p_user and l.wishlist and public.can_view_cabinet(p_user)
  order by l.created_at desc
  limit 100;
$$;
revoke all on function public.wishlist_items(uuid) from public, anon;
grant execute on function public.wishlist_items(uuid) to authenticated;
