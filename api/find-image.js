// api/find-image.js — find the official photo for a user-submitted product and store it in Cloudinary.
//
// 1. Claude (web search) finds the product's official page, brand site preferred.
// 2. We read that page's main product image (og:image / JSON-LD / twitter:image).
// 3. Cloudinary copies it into cabinet-products (signed upload; we never hotlink retailers).
// 4. products.image_url is set and marked image_source = "auto" for admin review.
//
// Who can call it: an admin (any product), or the person who submitted the product (their own, while unverified).
// Env (Vercel → Production): ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.

import crypto from "crypto";

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.FIND_IMAGE_MODEL || process.env.SCAN_MODEL || "claude-haiku-5-5";
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME || "dp2r3kmwk";
const CLD_KEY = process.env.CLOUDINARY_API_KEY;
const CLD_SECRET = process.env.CLOUDINARY_API_SECRET;

const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Retailers that block server fetches or that we shouldn't copy from
const BLOCKED_HOSTS = ["sephora.com", "ulta.com", "amazon.com", "walmart.com", "target.com", "pinterest.com", "instagram.com", "tiktok.com", "facebook.com"];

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
const withTimeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

// Ask Claude to find the official product page
async function findProductPage(brand, name) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: withTimeout(25000),
    headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 600,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
      messages: [{ role: "user", content:
        `Find the official product page for the beauty product "${brand} ${name}". Prefer the brand's own website. ` +
        `Do not use Sephora, Ulta, Amazon, Walmart or Target. Reply with ONLY JSON: {"urls":["best page url","backup url"]}. If not found: {"urls":[]}` }],
    }),
  });
  if (!r.ok) throw new Error("search failed");
  const out = await r.json();
  const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  let urls = [];
  try { urls = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).urls || []; } catch {}
  // Fall back to the raw search results if the model didn't answer in JSON
  if (!urls.length) for (const b of out.content || []) if (b.type === "web_search_tool_result" && Array.isArray(b.content)) urls.push(...b.content.map(x => x.url));
  return urls.filter(u => typeof u === "string" && u.startsWith("https://") && !isBlocked(u)).slice(0, 3);
}

// Read the main product image from a page
async function imageFromPage(url) {
  const r = await fetch(url, { signal: withTimeout(8000), redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (compatible; cabinetbot/1.0; +https://my-cabinet.app)", Accept: "text/html" } });
  if (!r.ok) return null;
  const html = (await r.text()).slice(0, 600000);
  const meta = (prop) => {
    const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "i"));
    const c = m && m[0].match(/content=["']([^"']+)["']/i);
    return c ? c[1] : null;
  };
  let img = meta("og:image:secure_url") || meta("og:image") || meta("twitter:image");
  if (!img) {
    const ld = html.match(/"image"\s*:\s*(?:\[\s*)?"(https?:[^"]+)"/i);
    if (ld) img = ld[1];
  }
  if (!img) return null;
  img = img.replace(/&amp;/g, "&");
  if (img.startsWith("//")) img = "https:" + img;
  try { img = new URL(img, url).href; } catch { return null; }
  return img.startsWith("https://") && !isBlocked(img) ? img : null;
}

// Copy the image into our Cloudinary (signed upload)
async function toCloudinary(imageUrl, productId) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder: "cabinet-products", public_id: `auto-${productId}`, overwrite: "true", timestamp: String(timestamp) };
  const toSign = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join("&");
  const signature = crypto.createHash("sha1").update(toSign + CLD_SECRET).digest("hex");
  const body = new URLSearchParams({ ...params, file: imageUrl, api_key: CLD_KEY, signature });
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: "POST", body, signal: withTimeout(15000) });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j.secure_url || (j.width && j.width < 200)) return null;   // skip logos / tiny icons
  return j.secure_url;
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

  const { productId } = req.body || {};
  if (typeof productId !== "string" || !UUID_RE.test(productId)) return res.status(400).json({ error: "Invalid productId" });

  const pr = await sb(`/rest/v1/products?id=eq.${productId}&deleted_at=is.null&select=id,image_url,is_verified,created_by,metadata,product_lines(name,brands(name))&limit=1`);
  const [product] = pr.ok ? await pr.json() : [];
  if (!product) return res.status(404).json({ error: "Product not found" });
  const ownsIt = product.created_by === caller.id && !product.is_verified;
  if (!caller.isAdmin && !ownsIt) return res.status(403).json({ error: "Not allowed" });
  if (product.image_url && !caller.isAdmin) return res.status(200).json({ image_url: product.image_url, found: true });

  const brand = product.product_lines?.brands?.name || "";
  const name = product.product_lines?.name || "";
  try {
    const pages = await findProductPage(brand, name);
    for (const page of pages) {
      const img = await imageFromPage(page).catch(() => null);
      if (!img) continue;
      const stored = await toCloudinary(img, productId).catch(() => null);
      if (!stored) continue;
      await sb(`/rest/v1/products?id=eq.${productId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
        image_url: stored, updated_at: new Date().toISOString(),
        metadata: { ...(product.metadata || {}), image_source: "auto", image_found_on: hostOf(page), image_needs_review: true },
      }) });
      return res.status(200).json({ image_url: stored, found: true, source: hostOf(page) });
    }
    return res.status(200).json({ found: false });
  } catch (e) {
    console.error("[find-image]", e?.message);
    return res.status(200).json({ found: false });
  }
}
