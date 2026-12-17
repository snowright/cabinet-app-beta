-- Wishlist v1 (Dec 16). Add-only apart from widening one check and replacing two trigger functions.
-- A "save" is a cabinet_likes row with wishlist = true. The 24 older likes stay wishlist = false,
-- so they never show on anyone's wishlist.

alter table public.cabinet_likes add column if not exists wishlist boolean not null default false;
create index if not exists cabinet_likes_wishlist_idx on public.cabinet_likes (user_id, created_at desc) where wishlist;

-- Anyone who can see your cabinet can see your wishlist.
drop policy if exists "likes: read wishlists if their cabinet is visible" on public.cabinet_likes;
create policy "likes: read wishlists if their cabinet is visible" on public.cabinet_likes
  for select using (wishlist and public.can_view_cabinet(user_id));

-- A new kind of activity: 'save' (someone saved your product to their wishlist).
alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind = any (array['comment','like','follow','add_from','save']));

create or replace function public.activity_on_like()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id <> new.owner_id then
      insert into activity (recipient_id, actor_id, kind, product_id)
      values (new.owner_id, new.user_id, case when new.wishlist then 'save' else 'like' end, new.product_id);
    end if;
    return new;
  else
    delete from activity where kind in ('like', 'save') and recipient_id = old.owner_id and actor_id = old.user_id
      and product_id = old.product_id and read_at is null;
    return old;
  end if;
end $$;

create or replace function public.activity_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.kind in ('comment', 'add_from', 'follow', 'save') then
    perform net.http_post(
      url     := 'https://zailubkqzouvjauodmrk.supabase.co/functions/v1/send-push',
      body    := jsonb_build_object('activity_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')));
  end if;
  return new;
exception when others then
  return new;
end; $$;

-- One person's wishlist, newest first, with whose cabinet each product came from and that person's note.
create or replace function public.wishlist_items(p_user uuid)
returns table (product_id uuid, owner_id uuid, owner_username text, owner_name text, owner_note text,
               owner_repurchased boolean, saved_at timestamptz, name text, brand text, category text,
               image_url text, price_usd numeric, shade text)
language sql stable security definer set search_path to 'public' as $$
  select l.product_id, l.owner_id, op.username, op.display_name,
         up.notes, coalesce(up.status = 'repurchased', false), l.created_at,
         coalesce(pl.name, p.name), b.name, coalesce(pl.category, 'other'), p.image_url, p.price_usd, up.shade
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
grant execute on function public.wishlist_items(uuid) to authenticated, service_role;
