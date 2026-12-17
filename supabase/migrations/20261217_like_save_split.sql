-- Like vs Save split (Dec 17). Add-only apart from widening one key and replacing two functions.
-- ♡ Like = the post. For a note or rebuy post that is the cabinet item, so it stays a cabinet_likes
-- row with wishlist = false. + Save = the product, a cabinet_likes row with wishlist = true.
-- Until now one person could hold only one of the two per item (same key). Now both can exist.
-- The 22 older likes stay as likes, which is what they were.

alter table public.cabinet_likes drop constraint if exists cabinet_likes_pkey;
alter table public.cabinet_likes add constraint cabinet_likes_pkey primary key (owner_id, product_id, user_id, wishlist);

-- Likes count only likes now (saves are counted on the wishlist side).
create or replace function public.item_social(p_owner_ids uuid[], p_product_ids uuid[])
returns table(owner_id uuid, product_id uuid, likes bigint, liked_by_me boolean, comments bigint)
language sql stable set search_path to 'public' as $$
  with items as (select unnest(p_owner_ids) as owner_id, unnest(p_product_ids) as product_id)
  select i.owner_id, i.product_id,
    (select count(*) from cabinet_likes l where l.owner_id = i.owner_id and l.product_id = i.product_id and not l.wishlist),
    exists (select 1 from cabinet_likes l where l.owner_id = i.owner_id and l.product_id = i.product_id and l.user_id = auth.uid() and not l.wishlist),
    (select count(*) from cabinet_comments c where c.owner_id = i.owner_id and c.product_id = i.product_id)
  from items i;
$$;

-- Unliking no longer clears a save alert, and unsaving no longer clears a like alert.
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
    delete from activity where kind = (case when old.wishlist then 'save' else 'like' end)
      and recipient_id = old.owner_id and actor_id = old.user_id and product_id = old.product_id and read_at is null;
    return old;
  end if;
end $$;

-- Likes on prompt answers (they aren't cabinet items).
create table if not exists public.prompt_answer_likes (
  answer_id  uuid not null references public.prompt_answers(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);
alter table public.prompt_answer_likes enable row level security;

drop policy if exists "answer likes: read if answer visible" on public.prompt_answer_likes;
create policy "answer likes: read if answer visible" on public.prompt_answer_likes
  for select using (exists (select 1 from public.prompt_answers a where a.id = answer_id and public.can_view_cabinet(a.user_id)));
drop policy if exists "answer likes: like as yourself" on public.prompt_answer_likes;
create policy "answer likes: like as yourself" on public.prompt_answer_likes
  for insert with check (user_id = auth.uid() and exists (select 1 from public.prompt_answers a where a.id = answer_id and public.can_view_cabinet(a.user_id)));
drop policy if exists "answer likes: unlike your own" on public.prompt_answer_likes;
create policy "answer likes: unlike your own" on public.prompt_answer_likes
  for delete using (user_id = auth.uid());

create or replace function public.answer_social(p_answer_ids uuid[])
returns table(answer_id uuid, likes bigint, liked_by_me boolean)
language sql stable set search_path to 'public' as $$
  select i.id,
    (select count(*) from prompt_answer_likes l where l.answer_id = i.id),
    exists (select 1 from prompt_answer_likes l where l.answer_id = i.id and l.user_id = auth.uid())
  from unnest(p_answer_ids) as i(id);
$$;

-- In-app alert for an answer like (no push, same as other likes). body = the prompt's question.
alter table public.activity add column if not exists answer_id uuid references public.prompt_answers(id) on delete cascade;
alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind = any (array['comment','like','follow','add_from','save','answer_like']));

create or replace function public.activity_on_answer_like()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_owner uuid; v_q text;
begin
  if tg_op = 'INSERT' then
    select a.user_id, p.question into v_owner, v_q from prompt_answers a join prompts p on p.id = a.prompt_id where a.id = new.answer_id;
    if v_owner is not null and v_owner <> new.user_id then
      insert into activity (recipient_id, actor_id, kind, answer_id, body) values (v_owner, new.user_id, 'answer_like', new.answer_id, v_q);
    end if;
    return new;
  else
    delete from activity where kind = 'answer_like' and actor_id = old.user_id and answer_id = old.answer_id and read_at is null;
    return old;
  end if;
end $$;

drop trigger if exists trg_activity_answer_like on public.prompt_answer_likes;
create trigger trg_activity_answer_like after insert or delete on public.prompt_answer_likes
  for each row execute function public.activity_on_answer_like();
