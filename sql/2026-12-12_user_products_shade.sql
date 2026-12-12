-- Shades on cabinet items (beta): what THIS person owns. Filled by the scanner/photo lookup or typed.
alter table public.user_products add column if not exists shade text check (shade is null or char_length(shade) <= 60);
alter table public.user_products add column if not exists shade_hex text check (shade_hex is null or shade_hex ~ '^#[0-9A-Fa-f]{6}$');
-- Also 2026-12-12: scan_log.mode now allows 'lens' (photo lookups).
