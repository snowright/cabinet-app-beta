// api/find-shade.js — the photo (and color) of one SHADE of a catalog product, so a cabinet entry with a shade
// ("Colorfix · Nude 8") shows that shade, not the product's generic photo.
//
// 1. Brand site on Shopify (most indie beauty brands): the product's JSON lists every shade as a variant, each
//    with its own photo → exact by construction. We search "brand product shade" to land on the page that sells it.
// 2. Else Google Images (SerpApi) for "brand product shade": only results whose TITLE names the shade.
// 3. Every candidate goes through the same house photo rules as product photos (one product, plain background…),
//    then the same cleanup, and is stored in Cloudinary as shade-<product>-<shade>.
// Result: a product_shades row { image_url, hex, family, status }. Nothing found → status "not_found"
// (the app keeps showing the product photo + the shade's color dot; retried after 14 days).
//
// Callers: a signed-in user for a shade in their own cabinet, an admin (one shade, or {all:true} backfill),
// or Vercel cron (GET, Bearer CRON_SECRET) for the nightly backfill.

import { overBudget } from "./_usage.js";
import { galleryFor, photosOfVariant, shopifySearch, nameMismatch, sb, claude, findProductPage, candidatesFromPage, loadImage, pickBest, toCloudinary, hostOf, isBlocked, withTimeout } from "./find-image.js";

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const SERPAPI_KEY = process.env.SERPAPI_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETRY_AFTER_DAYS = 14;

export const config = { maxDuration: 300 };

const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
// "Nude 8" must match "Nude 8" / "nude-8" / "Colorfix Nudes - Nude 8", never "Nude 18"
const namesShade = (text, shade) => {
  const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const s = " " + String(shade || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  return s.trim().length > 0 && t.includes(s);
};

async function getCaller(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!u?.id || !UUID_RE.test(u.id)) return null;
  const p = await sb(`/rest/v1/profiles?id=eq.${u.id}&select=role&limit=1`);
  const [profile] = p.ok ? await p.json() : [];
  return { id: u.id, isAdmin: profile?.role === "admin" };
}

// Shopify: the shade's own variant photos from /products/<handle>.json
async function shopifyShadePhotos(pageUrl, shade) {
  let u; try { u = new URL(pageUrl); } catch { return null; }
  const m = u.pathname.match(/\/products\/([^/?#]+)/);
  if (!m) return null;
  const j = await fetch(new URL(`/products/${m[1]}.json`, u.origin).href, { signal: withTimeout(8000) }).then(r => r.ok ? r.json() : null).catch(() => null);
  const prod = j?.product;
  if (!prod?.variants?.length) return null;
  const variant = prod.variants.find(v => [v.title, v.option1, v.option2, v.option3].some(o => o && key(o) === key(shade)))
    || prod.variants.find(v => namesShade(v.title, shade));
  if (!variant) return { family: prod.title, urls: [] };            // right product page, shade not sold here
  // Its featured image, photos Shopify links to it, and photos whose FILE NAME names it (many stores never link
  // photos to variants: Morphe's trio files end in "_JeanSpirited.jpg"). Never another variant's photo.
  const urls = photosOfVariant(prod, variant);
  return { family: prod.title, variant: variant.title, urls: urls.slice(0, 4).map(s => s + (s.includes("?") ? "&" : "?") + "width=1000") };
}

async function findShade(p, trail, errors) {
  const label = `${p.name} — shade "${p.shade}"`;
  // 1. brand page(s) for this shade → Shopify variant photos, else that page's photos that name the shade
  // the brand's own store search when we know its site (free), else one Google search
  let pages = p.site ? await shopifySearch(p.site, p.name) : [];
  if (!pages.length) pages = await findProductPage(p.brand, `${p.name} ${p.shade}`, 1, errors).catch(() => []);
  for (const page of pages) {
    if (p.badHosts?.has(hostOf(page))) continue;   // a user flagged a wrong shade photo from this site
    const shop = await shopifyShadePhotos(page, p.shade);
    const step = { page: hostOf(page), shopify: !!shop, variant: shop?.variant || null, candidates: shop?.urls?.length || 0 };
    trail.push(step);
    if (!shop?.urls?.length) continue;
    const imgs = (await Promise.all(shop.urls.map(u => loadImage(u).catch(() => null)))).filter(Boolean);
    step.readable = imgs.length;
    if (!imgs.length) continue;
    const best = await pickBest(imgs, p.brand, label, errors, step, () => page);
    if (best) return { ...best, source: "shopify_variant", family: shop.family || null };
  }
  // 2. Google Images, only results whose title names this shade
  if (!SERPAPI_KEY) return null;
  const step = { page: "google images", candidates: 0, readable: 0 };
  trail.push(step);
  let results = [];
  try {
    const q = new URLSearchParams({ engine: "google_images", q: `${p.brand} ${p.name} "${p.shade}"`, hl: "en", gl: "us", api_key: SERPAPI_KEY });
    const r = await fetch(`https://serpapi.com/search.json?${q}`, { signal: withTimeout(20000) });
    if (!r.ok) { errors.push(`google images: HTTP ${r.status}`); return null; }
    results = (await r.json()).images_results || [];
  } catch (e) { errors.push("google images: failed"); return null; }
  const picks = [];
  for (const it of results) {
    const url = it.original, from = it.link || url;
    if (typeof url !== "string" || !url.startsWith("https://") || isBlocked(url) || isBlocked(from)) continue;
    if (!namesShade(it.title, p.shade)) continue;                    // the listing must name this exact shade
    if (p.badHosts?.has(hostOf(from))) continue;                     // flagged as wrong by a user
    if (nameMismatch(url, p.brand, p.name, p.shade)) continue;
    if (it.original_width && it.original_width < 500) continue;
    if (!picks.some(x => x.url === url)) picks.push({ url, from });
    if (picks.length >= 6) break;
  }
  step.candidates = picks.length;
  const imgs = (await Promise.all(picks.map(x => loadImage(x.url).then(im => im && { ...im, from: x.from }).catch(() => null)))).filter(Boolean);
  step.readable = imgs.length;
  if (!imgs.length) return null;
  const best = await pickBest(imgs, p.brand, label, errors, step, (im) => im.from);
  return best ? { ...best, source: "google_images", family: null } : null;
}

const upsertShade = (row) => sb(`/rest/v1/product_shades?on_conflict=product_id,key`, {
  method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(row),
}).then(r => r.ok ? r.json() : null).then(rows => rows?.[0] || null).catch(() => null);

async function processOne(p) {
  const trail = [], errors = [];
  errors.ctx = { endpoint: "find-shade", ref: p.product_id };   // cost log
  let best = null;
  // Sites a user flagged a wrong photo of this shade from (flag_product_photo) are skipped and kept
  const prev = await sb(`/rest/v1/product_shades?product_id=eq.${p.product_id}&key=eq.${encodeURIComponent(key(p.shade))}&select=metadata&limit=1`)
    .then(r => r.ok ? r.json() : []).catch(() => []);
  const badSources = (prev?.[0]?.metadata?.bad_sources || []).filter(h => typeof h === "string");
  p = { ...p, badHosts: new Set(badSources) };
  try { best = await findShade(p, trail, errors); } catch (e) { errors.push("crash: " + String(e?.message || e).slice(0, 100)); }
  const now = new Date().toISOString();
  const base = { product_id: p.product_id, name: String(p.shade).trim().slice(0, 80), checked_at: now, updated_at: now };
  if (best) {
    const publicKey = `shade-${p.product_id}-${key(p.shade).slice(0, 40)}`;
    const stored = await toCloudinary(best.dataUri || best.url, publicKey, best.box, best.needsWhite).catch(() => null);
    if (stored) return upsertShade({ ...base, status: "found", image_url: stored.url, hex: best.hex, family: best.family,
      image_source: best.source, source_url: best.page || null, metadata: { trail, errors, original_url: best.url, treatment: stored.treatment, bad_sources: badSources,
        // Only the brand's own variant photo counts as already checked; a Google Images pick gets the nightly audit too
        ...(best.source === "shopify_variant" ? { photo_audit: { at: now, image_url: stored.url, verdict: "match", confidence: "high", by: "finder" } } : {}) } });
    errors.push("cloudinary upload failed");
  }
  const hardError = errors.some(e => !e.startsWith("page "));
  return upsertShade({ ...base, status: hardError ? "error" : "not_found", metadata: { trail, errors, bad_sources: badSources } });
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!SUPABASE_KEY || !ANTHROPIC_KEY) return res.status(500).json({ error: "Shade photos aren't set up yet" });

  const fromCron = req.method === "GET" && CRON_SECRET && req.headers.authorization === `Bearer ${CRON_SECRET}`;
  const caller = fromCron ? null : await getCaller(req).catch(() => null);
  if (!fromCron && !caller) return res.status(401).json({ error: "Please sign in again" });
  const body = req.body || {};
  const spent = await overBudget();
  if (spent) return res.status(200).json({ found: false, skipped: "daily AI budget reached", spent });

  // Backfill: shades in cabinets without a photo (cron nightly, or an admin's button)
  if (fromCron || (caller?.isAdmin && body.all)) {
    const q = await sb(`/rest/v1/rpc/shade_photo_queue`, { method: "POST", body: JSON.stringify({ p_limit: 12 }) });
    const queue = q.ok ? await q.json() : [];
    const tally = { checked: 0, found: 0, not_found: 0, error: 0 };
    const worker = async () => { while (queue.length) { const p = queue.shift(); const row = await processOne(p); tally.checked++; tally[row?.status || "error"]++; } };
    await Promise.all([worker(), worker(), worker()]);
    console.log("[find-shade] backfill", JSON.stringify(tally));
    return res.status(200).json(tally);
  }

  // One shade
  const { productId, shade } = body;
  if (typeof productId !== "string" || !UUID_RE.test(productId) || typeof shade !== "string" || !shade.trim() || shade.length > 80)
    return res.status(400).json({ error: "Invalid shade" });
  if (!caller.isAdmin) {
    const mine = await sb(`/rest/v1/user_products?user_id=eq.${caller.id}&product_id=eq.${productId}&deleted_at=is.null&select=shade`).then(r => r.ok ? r.json() : []);
    if (!mine.some(r => key(r.shade) === key(shade))) return res.status(403).json({ error: "Not allowed" });
  }
  const existing = await sb(`/rest/v1/product_shades?product_id=eq.${productId}&key=eq.${encodeURIComponent(key(shade))}&select=*&limit=1`).then(r => r.ok ? r.json() : []).then(x => x[0]);
  if (existing?.status === "found" && !body.force) return res.status(200).json({ found: true, image_url: existing.image_url, hex: existing.hex });
  if (existing?.status === "not_found" && !body.force && existing.checked_at && Date.now() - Date.parse(existing.checked_at) < RETRY_AFTER_DAYS * 864e5)
    return res.status(200).json({ found: false });

  const pr = await sb(`/rest/v1/products?id=eq.${productId}&deleted_at=is.null&select=id,product_lines(name,category,brands(name,website_url))&limit=1`).then(r => r.ok ? r.json() : []);
  if (!pr[0]) return res.status(404).json({ error: "Product not found" });
  const row = await processOne({ product_id: productId, shade: shade.trim(), brand: pr[0].product_lines?.brands?.name || "", name: pr[0].product_lines?.name || "", category: pr[0].product_lines?.category, site: pr[0].product_lines?.brands?.website_url || null });
  return res.status(200).json({ found: row?.status === "found", image_url: row?.image_url || null, hex: row?.hex || null, ...(caller.isAdmin ? { trail: row?.metadata?.trail, errors: row?.metadata?.errors } : {}) });
}
