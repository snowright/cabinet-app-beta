// api/lens.js — identify one product whose label doesn't name it (most lipsticks, compacts, palettes).
// Flow: the photo is uploaded to Cloudinary for a few seconds → Google Lens (via SerpApi) finds visually
// matching products online → Claude compares the photo with those matches and picks up to 3 candidates
// (product + shade) → each is fuzzy-matched to our catalog. The temporary photo is deleted right after.
//
// Env (Vercel): SERPER_API_KEY (or SERPAPI_KEY as a backup), ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY, CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET.
// Optional: LENS_MODEL (defaults to claude-sonnet-5-5: one product, accuracy over speed).
// Single products only (never shelf photos), and limited per person per day.

import crypto from "crypto";

import { logUsage, chicagoDayStart } from "./_usage.js";
import { HAS_SEARCH, googleLensResults } from "./_search.js";
const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.LENS_MODEL || "claude-sonnet-5-5";
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME || "dp2r3kmwk";
const CLD_KEY = process.env.CLOUDINARY_API_KEY;
const CLD_SECRET = process.env.CLOUDINARY_API_SECRET;
const DAILY_LIMIT = 50;   // was 15
const MAX_IMAGE_CHARS = 6_000_000;
const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const config = { maxDuration: 60 };

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
const withTimeout = (ms) => AbortSignal.timeout(ms);
const clean = (v, max = 120) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

async function getUserId(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id && UUID_RE.test(u.id) ? u.id : null;
}

const sign = (params) => crypto.createHash("sha1").update(Object.keys(params).sort().map(k => `${k}=${params[k]}`).join("&") + CLD_SECRET).digest("hex");

async function uploadTemp(base64) {
  const params = { folder: "lens-tmp", timestamp: String(Math.floor(Date.now() / 1000)) };
  const body = new URLSearchParams({ ...params, file: `data:image/jpeg;base64,${base64}`, api_key: CLD_KEY, signature: sign(params) });
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: "POST", body, signal: withTimeout(15000) });
  if (!r.ok) throw new Error("upload " + r.status);
  const j = await r.json();
  return { url: j.secure_url, publicId: j.public_id };
}

async function deleteTemp(publicId) {
  if (!publicId) return;
  const params = { invalidate: "true", public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)) };
  const body = new URLSearchParams({ ...params, api_key: CLD_KEY, signature: sign(params) });
  await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/destroy`, { method: "POST", body, signal: withTimeout(10000) }).catch(() => {});
}

async function lens(url) {
  const errors = [];
  const pool = await googleLensResults(url, errors);
  if (!pool) throw new Error(errors.join("; ") || "lens failed");
  return pool.filter(m => m && m.title).slice(0, 20).map((m, i) => ({
    i, title: clean(m.title, 160), source: clean(m.source || "", 60), link: typeof m.link === "string" ? m.link : "",
    thumbnail: typeof m.thumbnail === "string" ? m.thumbnail : "",
  }));
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const t0 = Date.now();   // scan speed (2026-12-16)
  if (!SUPABASE_KEY || !ANTHROPIC_KEY || !HAS_SEARCH || !CLD_KEY || !CLD_SECRET) return res.status(500).json({ error: "Photo lookup isn't set up yet" });

  const userId = await getUserId(req).catch(() => null);
  if (!userId) return res.status(401).json({ error: "Please sign in again" });

  const { image, hint = {} } = req.body || {};
  if (typeof image !== "string" || image.length < 1000 || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return res.status(400).json({ error: "That photo couldn't be read — try another" });
  }
  const brandHint = clean(hint.brand, 80), typeHint = clean(hint.type, 40);

  try {
    const since = chicagoDayStart();
    const c = await sb(`/rest/v1/scan_log?user_id=eq.${userId}&mode=eq.lens&created_at=gte.${since}&select=id`, { headers: { Prefer: "count=exact", Range: "0-0" } });
    if (Number((c.headers.get("content-range") || "").split("/")[1] || 0) >= DAILY_LIMIT) return res.status(429).json({ error: "You've hit today's photo lookups (they reset at midnight) — add this one yourself" });
  } catch { /* don't block on a count failure */ }

  // 1. Temporary upload → Google Lens → delete
  let matches = [], temp = null;
  try {
    temp = await uploadTemp(image);
    matches = await lens(temp.url);
  } catch (e) {
    console.error("[lens]", e.message);
  } finally {
    deleteTemp(temp?.publicId);
  }
  if (!matches.length) {
    logLookup(userId, 0, [], brandHint, typeHint, t0);
    return res.status(200).json({ candidates: [] });
  }

  // 2. Claude compares the photo with what Lens found and names the product (+ shade)
  let picks = [];
  try {
    const list = matches.map(m => `[${m.i}] ${m.title}${m.source ? ` — ${m.source}` : ""}`).join("\n");
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      signal: withTimeout(30000),
      body: JSON.stringify({
        model: MODEL, max_tokens: 800,
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text:
`This photo shows one beauty product whose packaging doesn't print its full name.${brandHint ? ` The label shows the brand "${brandHint}".` : ""}${typeHint ? ` It looks like a ${typeHint}.` : ""}
Google Lens found these visually similar items online:
${list}

Compare the photo (packaging shape, color, finish, logo, and the shade if visible) with these results and identify the exact product.
Reply with ONLY JSON: {"candidates":[{"brand":"","product":"official product name without shade or size","shade":"shade name if you can tell, else empty","category":"skincare|makeup|haircare|bodycare|fragrance|tools|other","match":index of the best supporting result,"confidence":"high|medium|low"}]}
Give up to 3 distinct products, best first. Only products that are plausibly what's in the photo. If none fit, {"candidates":[]}.` },
        ] }],
      }),
    });
    if (!r.ok) throw new Error("model " + r.status);
    const out = await r.json();
    await logUsage("lens", "pick", { messages: [{ content: [{ type: "image" }] }] }, out);
    const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const seen = new Set();
    picks = (Array.isArray(json.candidates) ? json.candidates : []).map(c => {
      const m = matches[Number(c.match)] || null;
      return {
        brand: clean(c.brand, 80) || brandHint, product: clean(c.product), shade: clean(c.shade, 60),
        category: clean(c.category, 20) || "makeup", confidence: ["high", "medium", "low"].includes(c.confidence) ? c.confidence : "low",
        thumbnail: m?.thumbnail || "", source: m?.source || "",
      };
    }).filter(c => c.product && !seen.has((c.brand + "|" + c.product).toLowerCase()) && seen.add((c.brand + "|" + c.product).toLowerCase())).slice(0, 3);
  } catch (e) {
    console.error("[lens] pick", e.message);
  }

  // 3. Match each to the catalog
  const candidates = await Promise.all(picks.map(async (c) => {
    try {
      const r = await sb(`/rest/v1/rpc/match_catalog`, { method: "POST", body: JSON.stringify({ p_brand: c.brand, p_name: c.product, p_limit: 1, p_type: typeHint || "" }) });
      const top = r.ok ? (await r.json())[0] : null;
      const bk = (b) => String(b || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
      // a catalog product from ANOTHER brand is never this one (CÉCRED vs OUAI, Dec 18); "Fenty Beauty by Rihanna" still matches "Fenty Beauty"
      return { ...c, catalog: top && top.score >= 0.8 && (!c.brand || bk(c.brand).includes(bk(top.brand)) || bk(top.brand).includes(bk(c.brand))) ? top : null };
    } catch { return { ...c, catalog: null }; }
  }));

  logLookup(userId, candidates.length, candidates.filter(c => !c.catalog).map(c => ({ brand: c.brand, product: c.product })), brandHint, typeHint, t0);
  return res.status(200).json({ candidates });
}

function logLookup(userId, found, unmatched, brand, type, t0) {
  sb(`/rest/v1/scan_log`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
    user_id: userId, mode: "lens", found, matched: found - unmatched.length, unmatched: unmatched.length ? unmatched : (found ? [] : [{ brand, product: type || "" }]),
    ms_total: t0 ? Date.now() - t0 : null,
  }) }).catch(() => {});
}
