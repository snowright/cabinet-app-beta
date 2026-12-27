-- Notes over time: every note on a cabinet item is kept, dated, instead of overwriting the last one.
-- user_products.notes stays as "the newest note", so the Feed, wishlists, mentions and any phone still
-- running the old app keep working without changes.
create table if not exists public.item_notes (
  id uuid primary key default gen_random_uuid(),
  user_product_id uuid not null references public.user_products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  status text,                                   -- where they stood on rebuy when they wrote it (not shown)
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz
);
create index if not exists item_notes_by_item on public.item_notes (user_product_id, created_at desc);

alter table public.item_notes enable row level security;
-- user_products' own rules decide who can see an item; its notes follow it.
create policy "item_notes: read with the item" on public.item_notes for select to authenticated
  using (exists (select 1 from public.user_products up where up.id = user_product_id));
create policy "item_notes: write on your own items" on public.item_notes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.user_products up where up.id = user_product_id and up.user_id = auth.uid()));
create policy "item_notes: edit your own" on public.item_notes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "item_notes: delete your own" on public.item_notes for delete to authenticated
  using (user_id = auth.uid());
revoke all on public.item_notes from anon, authenticated;
grant select, delete on public.item_notes to authenticated;
grant insert (user_product_id, user_id, body), update (body) on public.item_notes to authenticated;

-- Everyone's existing note becomes their first entry, dated by its Feed post when there is one.
insert into public.item_notes (user_product_id, user_id, body, status, created_at)
select up.id, up.user_id, left(btrim(up.notes), 280), up.status::text,
       coalesce((select min(f.created_at) from public.feed_posts f
                 where f.user_id = up.user_id and f.product_id = up.product_id and f.post_type = 'note'), up.created_at)
from public.user_products up
where btrim(coalesce(up.notes, '')) <> ''
  and not exists (select 1 from public.item_notes n where n.user_product_id = up.id);

create or replace function public.item_notes_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status is null then select up.status::text into new.status from user_products up where up.id = new.user_product_id; end if;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger item_notes_stamp before insert or update on public.item_notes for each row execute function public.item_notes_stamp();

-- item_notes → user_products.notes (always the newest note, or empty)
create or replace function public.item_notes_to_latest() returns trigger language plpgsql security definer set search_path = public as $$
declare v_item uuid := coalesce(new.user_product_id, old.user_product_id); v_latest text;
begin
  select body into v_latest from item_notes where user_product_id = v_item order by created_at desc, id desc limit 1;
  update user_products set notes = v_latest where id = v_item and notes is distinct from v_latest;
  return null;
end $$;
create trigger item_notes_to_latest after insert or update of body or delete on public.item_notes for each row execute function public.item_notes_to_latest();

-- user_products.notes → item_notes, for notes written the old way (onboarding, "I got it", older app versions)
create or replace function public.latest_to_item_notes() returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_body text; v_new text := nullif(left(btrim(coalesce(new.notes, '')), 280), '');
begin
  select id, body into v_id, v_body from item_notes where user_product_id = new.id order by created_at desc, id desc limit 1;
  if v_new is not distinct from v_body then return null; end if;       -- already in step
  if v_new is null then delete from item_notes where id = v_id;
  elsif v_id is null then insert into item_notes (user_product_id, user_id, body) values (new.id, new.user_id, v_new);
  else update item_notes set body = v_new where id = v_id;
  end if;
  return null;
end $$;
create trigger trg_latest_to_item_notes after insert or update of notes on public.user_products for each row execute function public.latest_to_item_notes();
revoke execute on function public.item_notes_stamp(), public.item_notes_to_latest(), public.latest_to_item_notes() from public, anon, authenticated;
