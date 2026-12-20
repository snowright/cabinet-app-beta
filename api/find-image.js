// api/find-image.js — find the official photo for a user-submitted product and store it in Cloudinary.
//
// 1. Product page, cheapest source first:
//    a. the brand's own site, if we know it (brands.website_url): its store search (Shopify) → the product page. Free.
//    b. a Google web search (Serper, SerpApi as backup; one search): the brand's page, else an authorized retailer. Learns the
//       brand's site for next time.
//    (Claude's own web search is only the last resort, on the small model: it was most of the cost.)
//    c. brand failed → Ulta, then Amazon, then Target: one Google Images search limited to each store
//       (their photo CDNs; we never load Amazon/Target pages). Then other retailers from the step-b search.
// 2. We collect EVERY product image on that page (og/twitter/JSON-LD, Shopify product gallery).
// 3. Claude looks at the candidates and applies the cabinet. photo rules (PHOTO RULES below).
//    Nothing passes? Google Images (Serper / SerpApi), then a second web search for a clean packshot. Still nothing → no photo.
// 4. The winner is cropped to the product (scrubs badges/award seals beside it), trimmed, and
//    centered on pure white, 800×800 — the same format as the catalog — and stored that way in Cloudinary.
// 5. products.image_url is set and marked image_source = "auto" for admin review.
//
// Who can call it: an admin (any product), or the person who submitted the product (their own, while unverified).
// Env (Vercel → Production): ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
//   SERPER_API_KEY (search; SERPAPI_KEY still works as a backup). Optional: IMAGE_RETRY_DAYS (default 7).

import crypto from "crypto";
import { logUsage, overBudget } from "./_usage.js";
import { HAS_SEARCH, googleWebResults, googleImageResults } from "./_search.js";

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.FIND_IMAGE_MODEL || "claude-sonnet-5-5";   // Haiku let other products through (Dec 14: a Shake N Play tube as Hot Cheeks)
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME || "dp2r3kmwk";
const CLD_KEY = process.env.CLOUDINARY_API_KEY;
const CLD_SECRET = process.env.CLOUDINARY_API_SECRET;
const SEARCH_MODEL = process.env.SEARCH_MODEL || "claude-haiku-5-5";   // last-resort page search: finding links needs no big model
// Photos are shrunk to this size before the AI looks at them (~350 tokens each instead of ~1,300–1,600).
// The full-size photo is still what gets stored.
const JUDGE_PX = Number(process.env.JUDGE_IMG_PX || 512);
// A product that came back "no clean photo" isn't searched again for this many days (one product cost 26 AI calls
// in two days, Dec 15–16, because the app re-asks every time the product is shown). Admins can pass force: true.
const RETRY_DAYS = Number(process.env.IMAGE_RETRY_DAYS || 7);
// Judging stops early once a photo ranks this high (score + white background + front view; max 13)
const GOOD_ENOUGH = Number(process.env.JUDGE_GOOD_ENOUGH || 10);
const UA = "Mozilla/5.0 (compatible; cabinetbot/1.0; +https://my-cabinet.app)";
// Authorized retailers a Google result may come from when the brand's own page isn't in the results
const RETAILERS = ["ulta.com", "sephora.com", "nordstrom.com", "bluemercury.com", "dermstore.com", "spacenk.com", "cultbeauty.co.uk",
  "lookfantastic.com", "credobeauty.com", "beautylish.com", "revolve.com", "saksfifthavenue.com", "neimanmarcus.com", "macys.com",
  "selfridges.com", "harrods.com", "boots.com", "sallybeauty.com", "thedetoxmarket.com", "skinstore.com"];

const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Retailers that block server fetches or that we shouldn't copy from
const BLOCKED_HOSTS = ["amazon.com",   // sephora.com allowed (test, Dec 14): we fetch as ourselves; if it blocks us, the trail shows it
   "walmart.com", "target.com", "pinterest.com", "instagram.com", "tiktok.com", "facebook.com",
  "ebay.com", "poshmark.com", "mercari.com", "etsy.com", "depop.com", "influenster.com", "reddit.com"];   // + resale/UGC sites (user photos)

export const config = { maxDuration: 120 };   // AI background removal can take a while on upload

// ── PHOTO RULES (the house format) ──
// Pass only when ALL are true: one product · front-facing · name readable · plain background ·
// no person, hands, props or scenery · no badge/sticker/text overlapping the product.
// Badges or award seals NEXT TO the product are fine: the crop removes them.
// Grey, cream or any solid-color background is fine too: it gets turned white (houseFormat).
// Compacts, pots and palettes (blush, powder, eyeshadow) are usually shot open from above: a straight-on
// top view passes for them. An angled shot (three-quarter packshot) passes for any product.
// Lipsticks, compacts, pots and palettes often carry the name where the camera can't read it (lid, side of
// the tube), so a readable name isn't required for them. A swatch NEXT TO the product is fine (the crop
// removes it); a swatch touching the product is not.
const FLAT_PACKS = ["compact", "pot", "palette"];
const NAME_OPTIONAL = [...FLAT_PACKS, "stick"];
const viewOk = (j) => j.view === "front" || j.view === "angled" || (j.view === "top" && FLAT_PACKS.includes(j.packaging));
const nameOk = (j) => j.name_readable || NAME_OPTIONAL.includes(j.packaging);
const PASSES = (j) => j && j.single_product && viewOk(j) && nameOk(j) &&
  ["pure_white", "transparent", "off_white", "solid_color"].includes(j.background) && !j.person_or_hands && !j.props_or_scene &&
  !j.overlay_on_product && !j.swatch_on_product && Array.isArray(j.product_box) && j.product_box.length === 4;
const MAX_CANDIDATES = 8;
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, { ...init, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });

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

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const isBlocked = (u) => BLOCKED_HOSTS.some(h => hostOf(u) === h || hostOf(u).endsWith("." + h));
// A photo's file name often says what it is ("SHAKE-N-PLAY_BLUSH_VIOLET-VICES.jpg", "replica_jazz_club_candle.png").
// Reject it when the name clearly describes a DIFFERENT product, or a different kind of item (candle, kit, refill…).
const GENERIC = new Set(("the and with for from makeup beauty cosmetics cosmetic liquid cream powder blush lips lip eyes face skin serum balm mask " +
  "stick pencil liner color colour matte glow product products shade shades main hero front back image images photo ecomm files file shop " +
  "large zoom primary default final retina thumb thumbnail carousel silo white background packshot ppage page square full size alt edit " +
  "spring summer fall winter holiday new launch").split(" "));
const WRONG_TYPE = ["candle", "refill", "kit", "bundle", "duo", "trio", "minis", "mini", "travel", "gift", "sample", "infographic", "swatches", "texture"];
const wordsOf = (s) => String(s || "").toLowerCase()
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, " ")   // uuids
  .replace(/\b(?=[a-z]*\d)[a-z0-9]{6,}\b/g, " ")                                    // hash-like runs with digits
  .split(/[^a-z]+/).filter(w => w.length >= 4);
function nameMismatch(imgUrl, brand, name, extra = "") {
  let file = ""; try { file = decodeURIComponent(new URL(imgUrl).pathname.split("/").pop().replace(/\.[a-z0-9]+$/i, "")); } catch { return null; }
  const brandW = new Set(wordsOf(brand));
  const want = wordsOf(`${name} ${extra}`).filter(w => !GENERIC.has(w) && !brandW.has(w));
  const words = wordsOf(file).filter(w => !brandW.has(w));
  const wrongType = WRONG_TYPE.find(t => words.includes(t) && !wordsOf(`${name} ${extra}`).includes(t));
  if (wrongType) return `file says "${wrongType}"`;
  const meaningful = words.filter(w => !GENERIC.has(w));
  if (meaningful.length < 3 || !want.length) return null;                           // not descriptive enough to judge
  const overlaps = meaningful.some(w => want.some(t => w.includes(t) || t.includes(w)));
  return overlaps ? null : `file names another product (${meaningful.slice(0, 4).join(" ")})`;
}
const tooSmall = (u) => { try { const q = new URL(u).searchParams; const w = +q.get("width") || 0, h = +q.get("height") || 0; return (w && w < 600) || (h && h < 600); } catch { return false; } };

const withTimeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

// Claude API call with ONE retry on overload / rate limit (429, 5xx, 529). Failures are recorded in `errors`
// so a real error is never mistaken for "no photo passed the rules".
async function claude(body, timeoutMs, errors, label) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try {
      r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal: withTimeout(timeoutMs),
        headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (attempt === 0) continue;
      errors.push(`${label}: ${e?.name === "AbortError" ? "timeout" : "network"}`); return null;
    }
    if (r.ok) {
      const j = await r.json();
      // errors.ctx = { endpoint, ref } set by the caller, so each call is logged against its product
      await logUsage(errors.ctx?.endpoint || "find-image", label, body, j, errors.ctx?.ref);
      return j;
    }
    const retryable = r.status === 429 || r.status >= 500;
    if (attempt === 0 && retryable) {
      const wait = Math.min(3000, (Number(r.headers.get("retry-after")) || 1.5) * 1000);
      await new Promise(ok => setTimeout(ok, wait));
      continue;
    }
    errors.push(`${label}: HTTP ${r.status}`); return null;
  }
  return null;
}

const brandKey = (b) => String(b || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
// "danessamyricksbeauty.com" is Danessa Myricks' site; "us.iliabeauty.com" is ILIA's
function looksLikeBrandSite(host, brand) {
  const hk = host.split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
  const bk = brandKey(brand);
  if (bk.length < 3 || !hk) return false;
  return hk.includes(bk) || (hk.length >= 5 && bk.includes(hk));
}
const isRetailer = (u) => RETAILERS.some(h => hostOf(u) === h || hostOf(u).endsWith("." + h));

// Google web search (one search; Serper, SerpApi as backup): up to 3 pages, brand's own product pages first, then retailers.
// The returned array carries .brandSite (e.g. "https://iliabeauty.com") when the brand's site showed up.
// null = the search itself failed (caller falls back to Claude's search).
async function googleWeb(brand, name, errors) {
  const results = await googleWebResults(`${brand} ${name}`.trim(), errors);
  if (!results) return null;
  const links = results.map(o => o.link).filter(u => typeof u === "string" && u.startsWith("https://") && !isBlocked(u));
  const own = links.filter(u => looksLikeBrandSite(hostOf(u), brand));
  const ownPages = own.filter(u => { try { return new URL(u).pathname.length > 1; } catch { return false; } });   // not the home page
  const shops = links.filter(u => !own.includes(u) && isRetailer(u));
  const urls = [...ownPages.slice(0, 2), ...shops].slice(0, 3);
  urls.own = ownPages.slice(0, 2);
  urls.shops = shops.slice(0, 2);
  urls.brandSite = own[0] ? `https://${new URL(own[0]).hostname}` : null;
  return urls;
}

// The brand's own store search (Shopify's /search/suggest.json): product page links, best name match first. Free.
async function shopifySearch(site, name) {
  try {
    const u = new URL("/search/suggest.json", site);
    u.searchParams.set("q", name); u.searchParams.set("resources[type]", "product"); u.searchParams.set("resources[limit]", "5");
    const r = await fetch(u.href, { signal: withTimeout(6000), headers: { Accept: "application/json", "User-Agent": UA } });
    if (!r.ok) return [];
    const ps = ((await r.json())?.resources?.results?.products || []).filter(p => typeof p?.url === "string");
    const want = wordsOf(name);
    const scored = ps.map(p => ({ url: new URL(p.url.split("?")[0], site).href, s: want.length ? wordsOf(p.title).filter(w => want.includes(w)).length : 1 }))
      .filter(p => p.s > 0).sort((a, b) => b.s - a.s);
    return scored.slice(0, 2).map(p => p.url);
  } catch { return []; }
}

// The product's page: Google first (pass 1), Claude's web search only as the fallback (pass 2, or no SerpApi)
async function findProductPage(brand, name, pass = 1, errors = []) {
  if (pass === 1 && HAS_SEARCH) {
    const urls = await googleWeb(brand, name, errors);
    if (urls) return urls;
  }
  const out = await claude({
      model: SEARCH_MODEL, max_tokens: 600,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 2 }],
      messages: [{ role: "user", content: (pass === 1
        ? `Find the official product page for the beauty product "${brand} ${name}". Prefer the brand's own website. `
        : `Find web pages that show a clean front-facing packshot of the beauty product "${brand} ${name}" on a plain white background: ` +
          `the product's Ulta.com page if Ulta sells it, Bluemercury, the brand's other regional websites, the brand's press or media page, or other authorized online beauty retailers. `) +
        `Ulta and Sephora are fine as backups. Do not use Amazon, Walmart or Target. Reply with ONLY JSON: {"urls":["best page url","backup url","third url"]}. If not found: {"urls":[]}` }],
  }, 25000, errors, `search${pass}`);
  if (!out) return [];
  const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  let urls = [];
  try { urls = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).urls || []; } catch {}
  // Fall back to the raw search results if the model didn't answer in JSON
  if (!urls.length) for (const b of out.content || []) if (b.type === "web_search_tool_result" && Array.isArray(b.content)) urls.push(...b.content.map(x => x.url));
  return urls.filter(u => typeof u === "string" && u.startsWith("https://") && !isBlocked(u)).slice(0, 3);
}

// Shopify galleries hold EVERY variant's photos (a trio's five sets, a lipstick's 20 shades) and start with the
// default variant, which is often not ours: Morphe's ChromaPlus Trio page opens on "Tulle Order", so a
// "Jean Spirited" trio got the Tulle Order photo. Files usually carry the variant's name
// ("M_ChromaPlusEyeshadows_3Pan_Silo_Open_JeanSpirited.jpg"), and Shopify links some photos to variants.
// When the product name or shade names a variant: that variant's photos only. Otherwise: the gallery minus
// photos that name another variant only if one variant is clearly wanted (else the whole gallery, as before).
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const fileKey = (src) => { try { return squash(decodeURIComponent(new URL(src, "https://x").pathname.split("/").pop().replace(/\.[a-z0-9]+$/i, ""))); } catch { return squash(src); } };
function shopifyVariants(prod) {
  return (prod?.variants || []).filter(v => v && v.id && v.title && !/^default title$/i.test(v.title))
    .map(v => ({ v, k: squash(v.option1 || v.title) })).filter(x => x.k.length >= 4)
    .sort((a, b) => b.k.length - a.k.length);   // "Nude 18" is tried before "Nude 1"
}
// The variant that `text` names ("Jean Spirited Eyeshadow Trio", "Colorfix Nude 8"), or null
function variantNamedIn(prod, text) {
  const t = squash(text);
  return t ? (shopifyVariants(prod).find(x => t.includes(x.k))?.v || null) : null;
}
// One variant's photos: its featured image, images Shopify links to it, and images whose file name or alt text names it
function photosOfVariant(prod, variant) {
  const k = squash(variant.option1 || variant.title);
  const others = shopifyVariants(prod).filter(x => x.v.id !== variant.id && !k.includes(x.k));
  const namesOther = (im) => others.some(x => fileKey(im.src).includes(x.k) || squash(im.alt).includes(x.k));
  const out = [];
  if (variant.featured_image?.src) out.push(variant.featured_image.src);
  for (const im of prod.images || []) {
    if (!im?.src || out.includes(im.src)) continue;
    const linked = (im.variant_ids || []).includes(variant.id);
    const named = k.length >= 4 && (fileKey(im.src).includes(k) || squash(im.alt).includes(k));
    if ((linked || named) && !(named === false && namesOther(im))) out.push(im.src);
  }
  return out;
}
function galleryFor(prod, text) {
  const all = (prod?.images || []).filter(im => im?.src);
  const variant = variantNamedIn(prod, text);
  if (!variant) return { variant: null, srcs: all.map(im => im.src) };
  const mine = photosOfVariant(prod, variant);
  if (mine.length) return { variant: variant.title, srcs: mine };
  const k = squash(variant.option1 || variant.title);   // no photo of its own: never fall back to ANOTHER variant's photo
  const others = shopifyVariants(prod).filter(x => x.v.id !== variant.id && !k.includes(x.k));
  return { variant: variant.title, srcs: all.filter(im => !others.some(x => fileKey(im.src).includes(x.k) || squash(im.alt).includes(x.k))).map(im => im.src) };
}

// Collect every likely product image on a page (not just the first one)
async function candidatesFromPage(url, brand = "", name = "", extra = "") {
  const r = await fetch(url, { signal: withTimeout(8000), redirect: "follow", headers: { "User-Agent": UA, Accept: "text/html" } });
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.httpStatus = r.status; throw e; }
  const html = (await r.text()).slice(0, 800000);
  let found = [];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*>/gi)) {
    const c = m[0].match(/content=["']([^"']+)["']/i); if (c) found.push(c[1]);
  }
  for (const m of html.matchAll(/"image"\s*:\s*(\[[^\]]*\]|"[^"]+")/gi)) {
    for (const u of m[1].matchAll(/"(https?:[^"]+|\/\/[^"]+)"/g)) found.push(u[1]);
  }
  // Shopify stores (many indie brands) expose the full product gallery as JSON
  const path = (() => { try { return new URL(url).pathname; } catch { return ""; } })();
  if (/cdn\.shopify\.com|Shopify\.theme/i.test(html) && /\/products\/[^/?#]+/.test(path)) {
    const handle = path.match(/\/products\/([^/?#]+)/)[1];
    const j = await fetch(new URL(`/products/${handle}.json`, url).href, { signal: withTimeout(6000) }).then(x => x.ok ? x.json() : null).catch(() => null);
    // The product's OWN gallery only: the page's other images include "pairs well with" products
    // …and only the photos of the variant the name or shade asks for, when it names one
    const { srcs } = galleryFor(j?.product, `${name} ${extra}`);
    const gallery = srcs.map(src => src + (src.includes("?") ? "&" : "?") + "width=1000");
    if (gallery.length) found = gallery;
    else if (j?.product?.images?.length) found = [];   // the variant has no photo here: no other variant's photo either
  }
  const out = [];
  for (let img of found) {
    img = img.replace(/&amp;/g, "&").replace(/\\\//g, "/");
    if (img.startsWith("//")) img = "https:" + img;
    try { img = new URL(img, url).href; } catch { continue; }
    if (!img.startsWith("https://") || isBlocked(img)) continue;
    if (/\.(gif|svg|mp4|webm|mov)(\?|$)/i.test(img)) continue;           // no animations or videos
    if (/logo|icon|favicon|badge|banner|sprite/i.test(img)) continue;
    if (tooSmall(img) || nameMismatch(img, brand, name, extra)) continue;
    if (!out.includes(img)) out.push(img);
  }
  return out.slice(0, MAX_CANDIDATES);
}

// A small copy for the AI check (step 3 of the cost plan). null = send the original (already small, or no sharp).
let sharpLib;
const getSharp = async () => (sharpLib ??= await import("sharp").then(m => m.default).catch(() => null));
async function shrinkForJudge(buf) {
  const sharp = await getSharp();
  if (!sharp) return null;
  try {
    const img = sharp(buf, { failOn: "none" });
    const meta = await img.metadata();
    if ((meta.width || 0) <= JUDGE_PX && (meta.height || 0) <= JUDGE_PX) return null;
    const small = img.resize(JUDGE_PX, JUDGE_PX, { fit: "inside", withoutEnlargement: true });
    const out = meta.hasAlpha ? await small.png().toBuffer() : await small.jpeg({ quality: 82 }).toBuffer();   // keep transparency visible
    return { type: meta.hasAlpha ? "image/png" : "image/jpeg", data: out.toString("base64") };
  } catch { return null; }
}

// Download a candidate (still images only, ≤ 5 MB): full size for storing, a small copy for the AI to look at
async function loadImage(url) {
  const r = await fetch(url, { signal: withTimeout(8000) });
  const type = (r.headers.get("content-type") || "").split(";")[0].trim();
  if (!r.ok || !IMG_TYPES.includes(type)) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 5_000_000 || buf.length < 5_000) return null;
  const small = await shrinkForJudge(buf);
  return { url, type, data: buf.toString("base64"), judgeType: small?.type || type, judgeData: small?.data || null };
}

// Claude judges every candidate against the house format in ONE call
async function judge(brand, name, imgs, errors = []) {
  const content = [];
  imgs.forEach((im, i) => { content.push({ type: "text", text: `Image ${i}:` }, { type: "image", source: { type: "base64", media_type: im.judgeType || im.type, data: im.judgeData || im.data } }); });
  content.push({ type: "text", text:
    `These are candidate catalog photos for the beauty product "${brand} ${name}". For EACH image reply with one JSON object:\n` +
    `If an image is NOT this exact product, reply for it with only {"i":index,"is_this_product":false} and skip every other field.\n` +
    `Otherwise: {"i":index,"is_this_product":bool (true ONLY if it is clearly this exact product: same product line AND same kind of item — a blush compact is not a liquid blush tube, a perfume is not a candle; read any printed name; unsure → false),"single_product":bool (exactly one item, not a set, not box+product; one product shown with its own cap or lid beside it still counts as single),` +
    `"view":"front"|"angled"|"side"|"back"|"top"|"texture"|"other" (back = ingredient/label side; top = straight down from above, e.g. an open compact showing its pan),` +
    `"packaging":"compact"|"pot"|"palette"|"tube"|"bottle"|"stick"|"jar"|"other",` +
    `"name_readable":bool (brand or product name legible on the front),` +
    `"background":"pure_white"|"transparent"|"off_white"|"solid_color"|"scene" (off_white = visibly grey, cream or tinted; solid_color = one plain color. A plain studio backdrop is off_white or solid_color even with a soft gradient, vignette, or the product's own shadow or reflection on it — most brand packshots are shot this way (e.g. a bottle on light grey). scene = a real setting or surface: marble, wood, fabric, water, sand, podiums, other objects),` +
    `"person_or_hands":bool,"props_or_scene":bool (other objects or a setting: flowers, water, fruit, fabric, podiums, stones, shadows cast by OTHER objects. The product's OWN shadow or reflection is NOT a prop. NOT swatches),` +
    `"swatch_beside":bool (a swatch or smear of the product's color/texture next to it, not touching it),` +
    `"swatch_on_product":bool (a swatch or smear touching or covering the product),` +
    `"overlay":bool (award seal, badge, sticker, "new", price, text banner or watermark anywhere),` +
    `"overlay_on_product":bool (any overlay touching the product itself),` +
    `"product_box":[x0,y0,x1,y1] tight box around the product only, as fractions 0-1 of width/height,` +
    `"product_color_hex":"#rrggbb" the color of the makeup itself (bullet, pan, liquid, swatch) if visible, else "",` +
    `"score":0-10 (how close to a clean e-commerce packshot)}\n` +
    `Reply with ONLY a compact JSON array (no spaces or line breaks).` });
  const out = await claude({ model: MODEL, max_tokens: 1200, messages: [{ role: "user", content }] }, 25000, errors, "judge");
  if (!out) return [];
  const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  try { return JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)); } catch { return []; }
}

// Judge loaded images against the house format; the best passing one, or null.
// `pageOf(img)` says which page an image came from (for the record).
async function pickBest(imgs, brand, name, errors, step, pageOf) {
  // judge 3 at a time (big batches time out), ONE BATCH AFTER ANOTHER, stopping once a photo is good enough.
  // Candidates arrive best-source-first, so the first batch usually decides it; the old parallel version paid
  // for every batch every time. Indexes mapped back to imgs.
  const rank = (v) => (v.score || 0) + (["pure_white", "transparent"].includes(v.background) ? 2 : 0) + (v.view === "front" ? 1 : 0);
  const verdicts = [];
  for (let k = 0; k < imgs.length; k += 3) {
    const vs = await judge(brand, name, imgs.slice(k, k + 3), errors).catch(() => []);
    verdicts.push(...vs.filter(v => v && Number.isInteger(v.i)).map(v => ({ ...v, i: v.i + k })));
    if (verdicts.some(v => v.is_this_product && PASSES(v) && imgs[v.i] && rank(v) >= GOOD_ENOUGH)) break;
  }
  step.verdicts = verdicts.map(v => v && `${v.i}: ${v.packaging || "?"}/${v.view}/${v.background}${v.is_this_product ? "" : "/not-this"}${v.single_product ? "" : "/multi"}${v.name_readable ? "" : "/no-name"}${v.person_or_hands ? "/person" : ""}${v.props_or_scene ? "/props" : ""}${v.swatch_beside ? "/swatch-beside" : ""}${v.swatch_on_product ? "/swatch-on-product" : ""}${v.overlay_on_product ? "/badge-on-product" : ""}${PASSES(v) ? " PASS" : ""}`);
  const winner = verdicts.filter(v => v && v.is_this_product && PASSES(v) && imgs[v.i]).sort((a, b) => rank(b) - rank(a))[0];
  if (!winner) return null;
  return { url: imgs[winner.i].url, dataUri: `data:${imgs[winner.i].type};base64,${imgs[winner.i].data}`, box: (winner.overlay || winner.swatch_beside) ? winner.product_box : null, page: pageOf(imgs[winner.i]),
    needsWhite: ["off_white", "solid_color"].includes(winner.background),
    hex: /^#[0-9a-f]{6}$/i.test(winner.product_color_hex || "") ? winner.product_color_hex.toUpperCase() : null };
}

// Best passing photo from a list of pages, or null
async function bestFrom(pages, brand, name, trail = [], seen = new Set(), errors = []) {
  for (const page of pages) {
    if (seen.has(page) || seen.badHosts?.has(hostOf(page))) continue; seen.add(page);   // badHosts: sites a user flagged a wrong photo from
    let blocked = null;
    const urls = await candidatesFromPage(page, brand, name).catch((e) => { blocked = e?.httpStatus ? `HTTP ${e.httpStatus}` : e?.name === "AbortError" ? "timeout" : "fetch failed"; errors.push(`page ${hostOf(page)}: ${blocked}`); return []; });
    const imgs = (await Promise.all(urls.map(u => loadImage(u).catch(() => null)))).filter(Boolean);
    const step = { page: hostOf(page), candidates: urls.length, readable: imgs.length, ...(blocked ? { blocked } : {}) };
    trail.push(step);
    if (!imgs.length) continue;
    const best = await pickBest(imgs, brand, name, errors, step, () => page);
    if (best) return best;
  }
  return null;
}

// Google Images, the way a shopper would look: search "brand product", take the top results' full-size
// images from sites that let us load them (Sephora/Amazon/resale/social stay excluded), judge them by the
// same house rules. One search per call (Serper, SerpApi as backup).
// site: one retailer ("ulta.com", "amazon.com", "target.com") → only results from that store, and that store is
// allowed even if it's in BLOCKED_HOSTS: we never fetch its pages, only the photo files on its image CDN.
const RETAILER_ORDER = (process.env.IMAGE_RETAILER_ORDER || "ulta.com,amazon.com,target.com").split(",").map(s => s.trim()).filter(Boolean);
const IMAGE_CDNS = { "amazon.com": ["media-amazon.com", "ssl-images-amazon.com"], "target.com": ["scene7.com", "target.com"], "ulta.com": ["ulta.com"] };
async function bestFromGoogleImages(brand, name, trail, errors, badHosts = null, badUrl = null, site = null) {
  if (!HAS_SEARCH) return null;
  if (site && badHosts?.has(site)) return null;
  const step = { page: site ? `google images: ${site}` : "google images", candidates: 0, readable: 0 };
  trail.push(step);
  const results = await googleImageResults(`${brand} ${name}${site ? ` site:${site}` : ""}`.trim(), errors);
  if (!results) return null;
  const onSite = (u, hosts) => hosts.some(h => hostOf(u) === h || hostOf(u).endsWith("." + h));
  const picks = [];
  for (const it of results) {
    const url = it.original, from = it.link || url;
    if (typeof url !== "string" || !url.startsWith("https://")) continue;
    if (site) {
      if (!onSite(from, [site]) || !onSite(url, IMAGE_CDNS[site] || [site])) continue;   // that store's own listing photo only
    } else if (isBlocked(url) || isBlocked(from)) continue;
    if (badHosts?.has(hostOf(from)) || (badUrl && url === badUrl)) continue;   // a user flagged a wrong photo from here
    if (/\.(gif|svg)(\?|$)/i.test(url)) continue;
    if (it.original_width && it.original_width < 500) continue;           // too small for an 800×800 card
    if (nameMismatch(url, brand, name)) continue;
    if (!picks.some(p => p.url === url)) picks.push({ url, from });
    if (picks.length >= 9) break;
  }
  step.candidates = picks.length;
  const imgs = (await Promise.all(picks.map(p => loadImage(p.url).then(im => im && { ...im, from: p.from }).catch(() => null)))).filter(Boolean);
  step.readable = imgs.length;
  if (!imgs.length) return null;
  return pickBest(imgs, brand, name, errors, step, (im) => im.from);
}

// Copy the image into our Cloudinary (signed upload)
// Stored already in the house format: cropped to the product (drops badges/swatches beside it), trimmed,
// centered on pure white with even margins, 800×800 JPG.
//
// Grey/cream/colored backgrounds: AI background removal (separates the product from the background), never
// a color key. The old color key (e_make_transparent) also erased every product pixel near the background
// color — pale pink bottles and white tubes came out washed-out and "eaten". If background removal is
// unavailable (quota), the fallback keeps the photo's own background and pads with that same color, so the
// product is never touched.
function houseFormat(box, mode) {
  const lead = mode === "remove_bg" ? ["e_background_removal"] : [];          // must be first in the chain
  const fill = mode === "keep_bg" ? "b_auto:border" : "b_white";
  const tail = ["e_trim:10", `${fill},c_pad,w_740,h_740`, `${fill},c_lpad,w_800,h_800`, "f_jpg,q_auto"];
  if (!box) return [...lead, ...tail].join("/");   // no badge/swatch: just trim and re-center (never cuts the product)
  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));
  let [x0, y0, x1, y1] = box.map(clamp);
  const padX = (x1 - x0) * 0.12, padY = (y1 - y0) * 0.12;                 // generous margin; e_trim removes the extra
  x0 = clamp(x0 - padX); y0 = clamp(y0 - padY); x1 = clamp(x1 + padX); y1 = clamp(y1 + padY);
  const f = (v) => Math.max(0.01, v).toFixed(3);
  return [...lead, `c_crop,x_${f(x0)},y_${f(y0)},w_${f(x1 - x0)},h_${f(y1 - y0)}`, ...tail].join("/");
}

async function uploadOnce(imageUrl, productId, transformation) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder: "cabinet-products", format: "jpg", invalidate: "true", overwrite: "true", public_id: `auto-${productId}`, timestamp: String(timestamp), transformation };
  const toSign = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join("&");
  const signature = crypto.createHash("sha1").update(toSign + CLD_SECRET).digest("hex");
  const body = new URLSearchParams({ ...params, file: imageUrl, api_key: CLD_KEY, signature });
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: "POST", body, signal: withTimeout(30000) });
  if (!r.ok) return null;
  const j = await r.json();
  return j.secure_url || null;
}

// Returns { url, treatment } — treatment: "clean" (white already), "bg_removed", or "kept_bg" (fallback)
async function toCloudinary(imageUrl, productId, box, needsWhite) {
  if (!needsWhite) { const url = await uploadOnce(imageUrl, productId, houseFormat(box, "white")); return url ? { url, treatment: "clean" } : null; }
  const removed = await uploadOnce(imageUrl, productId, houseFormat(box, "remove_bg")).catch(() => null);
  if (removed) return { url: removed, treatment: "bg_removed" };
  const kept = await uploadOnce(imageUrl, productId, houseFormat(box, "keep_bg")).catch(() => null);
  return kept ? { url: kept, treatment: "kept_bg" } : null;
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!SUPABASE_KEY || !ANTHROPIC_KEY || !CLD_KEY || !CLD_SECRET) return res.status(500).json({ error: "Image finder isn't set up yet" });

  const caller = await getCaller(req).catch(() => null);
  if (!caller) return res.status(401).json({ error: "Please sign in again" });

  const { productId, force = false } = req.body || {};
  if (typeof productId !== "string" || !UUID_RE.test(productId)) return res.status(400).json({ error: "Invalid productId" });

  const pr = await sb(`/rest/v1/products?id=eq.${productId}&deleted_at=is.null&select=id,image_url,is_verified,created_by,metadata,product_lines(name,brands(id,name,website_url))&limit=1`);
  const [product] = pr.ok ? await pr.json() : [];
  if (!product) return res.status(404).json({ error: "Product not found" });
  const ownsIt = product.created_by === caller.id && !product.is_verified;
  if (!caller.isAdmin && !ownsIt) return res.status(403).json({ error: "Not allowed" });
  if (product.image_url && !caller.isAdmin) return res.status(200).json({ image_url: product.image_url, found: true });
  return res.status(200).json(await findPhoto(product, { isAdmin: caller.isAdmin, force }));
}

// The whole finder for one product (product row with metadata + product_lines(name, brands(id,name,website_url))).
// Shared with the nightly job (api/backfill-brands.js), which runs it first for products in people's cabinets.
export async function findPhoto(product, { isAdmin = true, force = false } = {}) {
  const productId = product.id;
  const caller = { isAdmin };
  // Searched recently and nothing passed: don't pay to search again yet (a redo request or admin force still runs)
  const meta = product.metadata || {};
  const lastTry = Date.parse(meta.image_trail?.at || "");
  if (meta.image_status === "no_clean_photo" && !meta.image_redo && !(caller.isAdmin && force) &&
      Number.isFinite(lastTry) && Date.now() - lastTry < RETRY_DAYS * 86400000) {
    return ({ found: false, cooldown: true, error: "No photo matched the house format — upload one" });
  }

  // Daily AI budget (AI_DAILY_BUDGET_USD): stop for today without marking the product, so it's retried tomorrow
  if (await overBudget()) return ({ found: false, error: "Today's AI budget is used up — photo finding picks up again tomorrow" });

  const brandRow = product.product_lines?.brands || {};
  const brand = brandRow.name || "";
  const name = product.product_lines?.name || "";
  // What happened, saved on the product so a miss can be diagnosed later (Vercel keeps logs for 1 hour)
  const trail = [];
  const errors = [];
  errors.ctx = { endpoint: "find-image", ref: productId };   // cost log: which product each AI call was for
  const record = (extra = {}) => ({ at: new Date().toISOString(), query: `${brand} ${name}`.trim(), trail: trail.slice(0, 12), errors: errors.slice(0, 10), ...extra });
  const patch = (fields) => sb(`/rest/v1/products?id=eq.${productId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) });
  try {
    const seen = new Set();
    // Sites (and the exact photo) a user flagged as showing the wrong product are skipped from now on
    seen.badHosts = new Set((product.metadata?.image_bad_sources || []).filter(h => typeof h === "string"));
    const flaggedOriginal = product.metadata?.image_flagged_url ? product.metadata?.image_original_url : null;
    let best = null;
    // a. the brand's own store search, when we know its site (free)
    if (brandRow.website_url) {
      const pages = await shopifySearch(brandRow.website_url, name);
      trail.push({ page: "brand store search", site: hostOf(brandRow.website_url), found: pages.length });
      best = await bestFrom(pages, brand, name, trail, seen, errors);
    }
    // b. Google web search for the brand's own page; learns the brand's site for next time
    let webPages = null;
    if (!best) {
      const pages = await findProductPage(brand, name, 1, errors);
      if (pages.brandSite && !brandRow.website_url && brandRow.id) {
        await sb(`/rest/v1/brands?id=eq.${brandRow.id}&website_url=is.null`, { method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ website_url: pages.brandSite, updated_at: new Date().toISOString() }) }).catch(() => {});
      }
      webPages = pages;
      best = await bestFrom(pages.own || pages, brand, name, trail, seen, errors);   // brand's own pages only here
    }
    // c. the brand failed: Ulta, then Amazon, then Target (IMAGE_RETAILER_ORDER), one image search each
    for (const site of RETAILER_ORDER) {
      if (best) break;
      best = await bestFromGoogleImages(brand, name, trail, errors, seen.badHosts, flaggedOriginal, site);
    }
    // d. other authorized retailers from the same web search (no extra search)
    if (!best && webPages?.shops?.length) best = await bestFrom(webPages.shops, brand, name, trail, seen, errors);
    if (!best) best = await bestFromGoogleImages(brand, name, trail, errors, seen.badHosts, flaggedOriginal);                                          // Google Images
    if (!best) best = await bestFrom(await findProductPage(brand, name, 2, errors), brand, name, trail, seen, errors);   // alternative search
    let stored = null;
    if (best) {
      stored = await toCloudinary(best.dataUri || best.url, productId, best.box, best.needsWhite).catch(() => null);
      if (!stored) errors.push("cloudinary upload failed");
    }
    if (stored) {
      const fromBrandSite = !!brandRow.website_url && hostOf(best.page) === hostOf(brandRow.website_url);
      const { photo_audit: _oldAudit, image_flagged_url: _oldFlag, ...keepMeta } = product.metadata || {};
      await patch({
        image_url: stored.url,
        metadata: { ...keepMeta, image_source: "auto", image_found_on: hostOf(best.page), image_original_url: best.url,
          image_needs_review: true, image_status: stored.treatment, image_redo: false, image_trail: record(),
          // Only a photo from the brand's own site counts as already checked. One from a retailer or Google
          // Images gets the nightly photo audit too (a retailer photo of the wrong product passed the finder's
          // own check: belif Aqua Bomb from Instacart, Dec 16).
          ...(fromBrandSite ? { photo_audit: { at: new Date().toISOString(), image_url: stored.url, verdict: "match", confidence: "high", by: "finder" } } : {}) },
      });
      return ({ image_url: stored.url, found: true, source: hostOf(best.page), ...(caller.isAdmin ? { trail, errors } : {}) });
    }
    // Something broke (rate limit, timeout, upload): say so, and keep any photo it already has
    if (errors.some(e => !e.startsWith("page "))) {   // a page that times out is just a dead end, not an error
      await patch({ metadata: { ...(product.metadata || {}), image_needs_review: true, image_status: "error", image_trail: record() } });
      return ({ found: false, error: "Couldn't look for a photo right now — try again", ...(caller.isAdmin ? { trail, errors } : {}) });
    }
    // Everything worked but no photo meets the rules: show none rather than an off-format one (an old auto photo is removed too)
    const wasAuto = product.metadata?.image_source === "auto" && !product.metadata?.image_redo;   // a redo keeps its old photo until a better one is found
    await patch({
      ...(wasAuto ? { image_url: null } : {}),
      metadata: { ...(product.metadata || {}), image_needs_review: true, image_status: "no_clean_photo", image_trail: record() },
    });
    return ({ found: false, error: "No photo matched the house format — upload one", ...(caller.isAdmin ? { trail } : {}) });
  } catch (e) {
    console.error("[find-image]", e?.message);
    errors.push(`crash: ${String(e?.message || e).slice(0, 120)}`);
    await patch({ metadata: { ...(product.metadata || {}), image_needs_review: true, image_status: "error", image_trail: record() } }).catch(() => {});
    return ({ found: false, error: "Couldn't look for a photo right now — try again" });
  }
}

// Shared with api/find-shade.js (same rules, same house format)
export { galleryFor, variantNamedIn, photosOfVariant, shopifySearch, nameMismatch, sb, claude, findProductPage, candidatesFromPage, loadImage, pickBest, bestFrom, toCloudinary, hostOf, isBlocked, withTimeout, PASSES };
