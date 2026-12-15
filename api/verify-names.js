// api/verify-names.js — nightly name check (Vercel cron, ~midnight Chicago) + "Check names now" in quick-add.
//
// For each product added recently (unverified ones not checked in a week, then a backlog of older catalog
// products never checked), Claude searches the web — the brand's own site first — and reports the brand and
// product name exactly as the BRAND titles it. Retailer listing titles ("Faded Tranexamic Acid Dark Spot
// Patches for Hyperpigmentation") and misread brands are the usual mismatches.
//
// Nothing is renamed automatically: a mismatch is saved as products.metadata.name_check = { status: "suggested", … }
// and shows in quick-add's Needs review tab with a "Use this" button. Approving closes it.
//
// Who can call it: Vercel cron (Authorization: Bearer CRON_SECRET) or an admin (POST, Supabase session).
// Env (Vercel → Production): CRON_SECRET, ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY. Optional: NAME_CHECK_MODEL.

import { logUsage, overBudget } from "./_usage.js";
const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const MODEL = process.env.NAME_CHECK_MODEL || "claude-sonnet-5-5";   // accuracy over speed: runs at night, ~20 products
const BATCH = 20, PARALLEL = 4;
const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const config = { maxDuration: 300 };

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, { ...init, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });

async function isAdmin(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return false;
  const u = await r.json();
  if (!u?.id || !UUID_RE.test(u.id)) return false;
  const p = await sb(`/rest/v1/profiles?id=eq.${u.id}&select=role&limit=1`);
  const [profile] = p.ok ? await p.json() : [];
  return profile?.role === "admin";
}

// Same comparison the eye makes: case, punctuation, ™/®, "&"/"and", word order of extra spaces don't count
const norm = (s) => String(s || "").toLowerCase().replace(/[™®©]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

async function checkOne(p) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(60000),
    headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 700,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
      messages: [{ role: "user", content:
        `Our beauty catalog lists: brand "${p.brand}", product "${p.name}" (${p.category}). ` +
        `It may have come from a phone scan, a retailer order screenshot, or someone typing it, so the brand could be misread ` +
        `and the name could be a retailer's padded listing title (with ingredients, benefits or sizes added).\n` +
        `Search the web. Find this product on the BRAND'S OWN website if it has one (else the most authoritative listing). ` +
        `Reply with ONLY JSON: {"brand":"the company's usual name","name":"the product name exactly as the brand's site titles it — no size, no shade, no retailer add-ons",` +
        `"url":"the page you used","source":"brand_site|retailer|other","confidence":"high|medium|low","note":"one short line on what differs, if anything"}. ` +
        `If you can't find it at all: {"brand":"","name":"","url":"","source":"other","confidence":"low","note":"not found"}.` }],
    }),
  });
  if (!r.ok) throw new Error(`model HTTP ${r.status}`);
  const out = await r.json();
  await logUsage("verify-names", "check", { model: MODEL }, out, p.product_id);
  const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  const found = j.brand && j.name;
  const brandDiffers = found && norm(j.brand) !== norm(p.brand) && !norm(j.brand).includes(norm(p.brand)) && !norm(p.brand).includes(norm(j.brand));
  const nameDiffers = found && norm(j.name) !== norm(p.name);
  const status = !found ? "not_found"
    : (brandDiffers || nameDiffers) ? (j.confidence === "high" ? "suggested" : "unsure")
    : "ok";
  return {
    status, at: new Date().toISOString(),
    was: { brand: p.brand, name: p.name },
    ...(found ? { brand: String(j.brand).slice(0, 80), name: String(j.name).slice(0, 120) } : {}),
    url: typeof j.url === "string" && j.url.startsWith("https://") ? j.url.slice(0, 300) : null,
    source: ["brand_site", "retailer", "other"].includes(j.source) ? j.source : "other",
    confidence: ["high", "medium", "low"].includes(j.confidence) ? j.confidence : "low",
    note: String(j.note || "").slice(0, 160),
  };
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!SUPABASE_KEY || !ANTHROPIC_KEY) return res.status(500).json({ error: "Name check isn't set up yet" });
  const spent = await overBudget();
  if (spent) return res.status(200).json({ checked: 0, skipped: "daily AI budget reached", spent });

  const fromCron = req.method === "GET" && CRON_SECRET && req.headers.authorization === `Bearer ${CRON_SECRET}`;
  if (!fromCron && !(req.method === "POST" && await isAdmin(req).catch(() => false))) return res.status(401).json({ error: "Not allowed" });

  const r = await sb(`/rest/v1/rpc/name_check_batch`, { method: "POST", body: JSON.stringify({ p_limit: BATCH }) });
  if (!r.ok) return res.status(500).json({ error: "Couldn't load products to check" });
  const queue = await r.json();

  const tally = { checked: 0, ok: 0, suggested: 0, unsure: 0, not_found: 0, errors: 0 };
  const suggestions = [];
  const worker = async () => {
    while (queue.length) {
      const p = queue.shift();
      let check;
      try { check = await checkOne(p); }
      catch (e) { tally.errors++; check = { status: "error", at: new Date().toISOString(), note: String(e?.message || e).slice(0, 120) }; }
      // merge into metadata without clobbering other keys (read → patch)
      const cur = await sb(`/rest/v1/products?id=eq.${p.product_id}&select=metadata&limit=1`).then(x => x.ok ? x.json() : []).catch(() => []);
      const metadata = { ...((cur[0] && cur[0].metadata) || {}), name_check: check };
      await sb(`/rest/v1/products?id=eq.${p.product_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ metadata }) }).catch(() => {});
      tally.checked++; if (tally[check.status] !== undefined) tally[check.status]++;
      if (check.status === "suggested") suggestions.push(`${check.was.brand} ${check.was.name} → ${check.brand} ${check.name}`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  console.log("[verify-names]", JSON.stringify(tally));
  return res.status(200).json({ ...tally, suggestions });
}
