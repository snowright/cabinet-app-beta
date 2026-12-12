// api/scan.js — read a photo (shelf, one product, or an order screenshot) with Claude,
// then fuzzy-match every product against the cabinet catalog.
//
// Needs Vercel env vars: ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY (already set).
// Optional: SCAN_MODEL (defaults to claude-haiku-5-5).
// Photos are never stored: the image is sent to the model and discarded.

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.SCAN_MODEL || "claude-haiku-5-5";
const DAILY_LIMIT = 40;
const MAX_IMAGE_CHARS = 6_000_000; // ~4.4 MB of base64; the app sends ~0.3–1 MB

const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROMPTS = {
  shelf: "This is a photo of someone's beauty shelf, vanity, or bathroom cabinet. List every distinct beauty, skincare, haircare, fragrance, or body product you can identify.",
  product: "This is a photo of a single beauty product. Identify it.",
  order: "This is a screenshot of a beauty order, receipt, or purchase history (e.g. Sephora, Ulta, Amazon). List every beauty product purchased. Ignore prices, addresses, payment details, and order numbers.",
};
const FORMAT = `Reply with ONLY a JSON object, no prose:
{"items":[{"brand":"Brand name","product":"Product name, without size or shade (empty if you truly can't tell)","type":"what it is, e.g. lipstick, blush compact, eyeshadow palette, serum","shade":"shade or variant if visible anywhere (side, cap, or the small sticker on the bottom), else empty","category":"skincare|makeup|haircare|bodycare|fragrance|tools|other","confidence":"high|medium|low"}]}
Rules: one entry per distinct product (no duplicates). Identify products the way someone who knows beauty would: from printed text AND from the packaging itself (shape, cap, color, logo, finish). Many products (lipsticks, compacts, palettes) only print the brand: if you can tell the brand but not the product name, still include it with "product" empty and "type" filled in. Skip only things you can't identify at all. If nothing is identifiable, return {"items":[]}.`;

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });

async function getUserId(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id && UUID_RE.test(u.id) ? u.id : null;
}

const clean = (v, max = 120) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!SUPABASE_KEY || !ANTHROPIC_KEY) return res.status(500).json({ error: "Scanning isn't set up yet" });

  const userId = await getUserId(req).catch(() => null);
  if (!userId) return res.status(401).json({ error: "Please sign in again" });

  const { mode, image } = req.body || {};
  if (!PROMPTS[mode]) return res.status(400).json({ error: "Unknown scan type" });
  if (typeof image !== "string" || image.length < 1000 || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return res.status(400).json({ error: "That photo couldn't be read — try another" });
  }

  // Daily limit per person (keeps cost bounded; ~40 scans is far beyond normal use)
  try {
    const since = new Date(Date.now() - 86400000).toISOString();
    const c = await sb(`/rest/v1/scan_log?user_id=eq.${userId}&created_at=gte.${since}&select=id`, { headers: { Prefer: "count=exact", Range: "0-0" } });
    const total = Number((c.headers.get("content-range") || "").split("/")[1] || 0);
    if (total >= DAILY_LIMIT) return res.status(429).json({ error: "You've hit today's scan limit — try again tomorrow" });
  } catch { /* if the count fails, don't block the user */ }

  // 1. Read the photo
  let items = [];
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: mode === "product" ? (process.env.SCAN_PRODUCT_MODEL || "claude-sonnet-5-5") : MODEL,
        max_tokens: 2000,
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text: `${PROMPTS[mode]}\n\n${FORMAT}` },
        ] }],
      }),
    });
    if (!r.ok) { console.error("[scan] model error", r.status, (await r.text()).slice(0, 300)); throw new Error("model"); }
    const out = await r.json();
    const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const seen = new Set();
    items = (Array.isArray(json.items) ? json.items : []).map(i => ({
      brand: clean(i.brand, 80), product: clean(i.product), type: clean(i.type, 40), shade: clean(i.shade, 60),
      category: clean(i.category, 20), confidence: ["high", "medium", "low"].includes(i.confidence) ? i.confidence : "low",
    })).map(i => ({ ...i, partial: !i.product }))   // brand-only ("Milani · lipstick"): the app looks it up by photo
      .filter(i => (i.product || i.brand) && !seen.has((i.brand + "|" + (i.product || i.type)).toLowerCase()) && seen.add((i.brand + "|" + (i.product || i.type)).toLowerCase())).slice(0, 30);
  } catch {
    return res.status(502).json({ error: "We couldn't read that photo — try again with better light" });
  }

  // 2. Match each against the catalog (fuzzy, typo-tolerant)
  const matched = await Promise.all(items.map(async (i) => {
    if (i.partial) return { ...i, candidates: [] };
    try {
      const r = await sb(`/rest/v1/rpc/match_catalog`, { method: "POST", body: JSON.stringify({ p_brand: i.brand, p_name: i.product, p_limit: 3 }) });
      const candidates = r.ok ? await r.json() : [];
      return { ...i, candidates };
    } catch { return { ...i, candidates: [] }; }
  }));

  // 3. Log (no image, just what was found) — feeds the catalog-demand list
  const unmatched = matched.filter(m => !(m.candidates[0]?.score >= 0.5)).map(m => ({ brand: m.brand, product: m.product || m.type }));
  sb(`/rest/v1/scan_log`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
    user_id: userId, mode, found: matched.length, matched: matched.length - unmatched.length, unmatched,
  }) }).catch(() => {});

  return res.status(200).json({ items: matched });
}
