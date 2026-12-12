-- Clear the May 22 import's photos (2026-12-11): 250px Sephora thumbnails, several confirmed wrong
-- (NARS Orgasm Blush and Estée Lauder ANR showed an Elie Saab bottle; 4 Rare Beauty, 3 Fenty, 3 Laneige,
-- and pairs of Charlotte Tilbury / Tatcha / Glossier / Sol de Janeiro shared one photo file).
-- The old URL is kept in metadata.old_image_url so this can be undone. Quick-add → Missing only →
-- "Find photos for all" refills them by product name.
update public.products
set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('old_image_url', image_url, 'image_cleared', '2026-12-11 May batch'),
    image_url = null,
    updated_at = now()
where deleted_at is null
  and image_url ~ '-[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-';

-- Undo:
-- update public.products set image_url = metadata->>'old_image_url', metadata = metadata - 'old_image_url' - 'image_cleared'
-- where metadata->>'image_cleared' = '2026-12-11 May batch';
