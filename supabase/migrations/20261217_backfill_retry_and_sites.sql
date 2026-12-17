-- Brand backfill: retry brands that came back empty, and save official sites for the brands testers own most.
--
-- 1. Retry rule. Before: any result at all (even "no_site") took a brand out of the queue forever.
--    After: "no_site", "nothing_found" and "error" come back into the queue when the brand has changed since
--    the last try (e.g. a website was added) or 14 days have passed. "done" brands stay done.
--    SkinCeuticals no longer jumps the queue: its site blocks bots on every page.

create or replace function public.backfill_next_brands(p_limit int default 5)
returns table (id uuid, name text, website_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.website_url, b.created_at
  from brands b
  left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null
    and (bb.brand_id is null
         or (bb.status in ('no_site', 'nothing_found', 'error')
             and (b.updated_at > bb.ran_at or bb.ran_at < now() - interval '14 days')))
  order by (select count(*) from user_products up join products p on p.id = up.product_id
              join product_lines pl on pl.id = p.product_line_id where pl.brand_id = b.id) desc,
           (bb.brand_id is null) desc,
           b.created_at
  limit greatest(1, least(p_limit, 50));
$$;

create or replace function public.backfill_remaining()
returns table (count bigint)
language sql stable security definer set search_path = public as $$
  select count(*) from brands b left join brand_backfill bb on bb.brand_id = b.id
  where b.deleted_at is null
    and (bb.brand_id is null
         or (bb.status in ('no_site', 'nothing_found', 'error')
             and (b.updated_at > bb.ran_at or bb.ran_at < now() - interval '14 days')));
$$;

revoke all on function public.backfill_next_brands(int) from public, anon, authenticated;
revoke all on function public.backfill_remaining() from public, anon, authenticated;

-- 2. Official US sites for the most-owned brands with none saved (Dec 17). Only fills empty ones.
--    Left out on purpose: Trader Joe's (no online store), Byoma (couldn't confirm its own store),
--    fashion houses (Chloé, Hermès, Gucci, CHANEL: their sites are mostly not beauty).
update public.brands b
   set website_url = s.url, updated_at = now()
  from (values
    ('ONE/SIZE by Patrick Starrr', 'https://onesizebeauty.com'),
    ('Caudalie',                   'https://us.caudalie.com'),
    ('Merit',                      'https://www.meritbeauty.com'),
    ('Paula''s Choice',            'https://www.paulaschoice.com'),
    ('EADEM',                      'https://eadem.co'),
    ('Charlotte Tilbury',          'https://www.charlottetilbury.com/us'),
    ('L''Oréal Paris',             'https://www.lorealparisusa.com'),
    ('NARS',                       'https://www.narscosmetics.com'),
    ('SKIN1004',                   'https://www.skin1004.com'),
    ('Anua',                       'https://anua.com'),
    ('Avène',                      'https://www.aveneusa.com'),
    ('CÉCRED',                     'https://cecred.com'),
    ('OUAI',                       'https://theouai.com'),
    ('Pattern Beauty',             'https://patternbeauty.com'),
    ('rhode',                      'https://www.rhodeskin.com'),
    ('Topicals',                   'https://mytopicals.com'),
    ('Biolage',                    'https://www.biolage.com'),
    ('COLOR WOW',                  'https://colorwowhair.com'),
    ('Crown Affair',               'https://crownaffair.com'),
    ('e.l.f. Cosmetics',           'https://www.elfcosmetics.com'),
    ('Hourglass',                  'https://www.hourglasscosmetics.com'),
    ('ILIA',                       'https://iliabeauty.com'),
    ('Mielle Organics',            'https://mielleorganics.com'),
    ('Milani',                     'https://www.milanicosmetics.com'),
    ('NYX Professional Makeup',    'https://www.nyxcosmetics.com'),
    ('OLEHENRIKSEN',               'https://olehenriksen.com'),
    ('Patrick Ta Beauty',          'https://patrickta.com'),
    ('Peter Thomas Roth',          'https://www.peterthomasroth.com'),
    ('Tower 28',                   'https://www.tower28beauty.com'),
    ('wet n wild',                 'https://www.wetnwildbeauty.com'),
    ('Yves Saint Laurent',         'https://www.yslbeautyus.com'),
    ('Benefit Cosmetics',          'https://www.benefitcosmetics.com'),
    ('Bioderma',                   'https://www.bioderma.us'),
    ('Cantu',                      'https://cantubeauty.com'),
    ('Dermalogica',                'https://www.dermalogica.com'),
    ('Drybar',                     'https://www.drybar.com'),
    ('eos',                        'https://evolutionofsmooth.com'),
    ('Eucerin',                    'https://www.eucerinus.com'),
    ('First Aid Beauty',           'https://www.firstaidbeauty.com'),
    ('fresh',                      'https://www.fresh.com')
  ) as s(name, url)
 where b.name = s.name and b.website_url is null and b.deleted_at is null;
