// api/audit-photos.js — looks at every stored catalog photo (product photos and shade photos) and checks it
// shows what the catalog says: the same product line and kind of item, and for shades the same shade.
//
//   match          → recorded, nothing changes
//   wrong_product  → photo taken down (the product shows its label card) and queued for "Find photos";
//                    shade photos go back to "no photo" (the product photo shows instead)
//   wrong_shade    → shade photo taken down
//   unclear        → kept, flagged "photo needs redo" so it shows in quick-add
// The old photo URL and what the photo actually shows are kept in metadata.photo_audit.
//
// Callers: an admin from quick-add (POST, ~25 photos per call; the page repeats until done) or Vercel cron (GET).
// Env: ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY, CRON_SECRET. Optional: AUDIT_MODEL.

import { sb } from "./find-image.js";

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
import { logUsage, overBudget } from "./_usage.js";

const MODEL = process.env.AUDIT_MODEL || "claude-sonnet-5-5";
const BATCH = 25, PARALLEL = 5;
const ALLOWED_ORIGINS = ["https://cabinetappbeta.vercel.app", "https://my-cabinet.app", "https://www.my-cabinet.app"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const config = { maxDuration: 300 };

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

// a small, fast version of the stored photo for the check
const thumb = (u) => u.replace("/image/upload/", "/image/upload/f_jpg,w_512,q_80/");

async function look(item) {
  const r = await fetch(thumb(item.image_url), { signal: AbortSignal.timeout(15000) });
  const type = (r.headers.get("content-type") || "").split(";")[0].trim();
  if (!r.ok || !IMG_TYPES.includes(type)) return { verdict: "unreadable", shows: `photo didn't load (${r.status})` };
  const data = Buffer.from(await r.arrayBuffer()).toString("base64");
  const what = item.kind === "shade"
    ? `brand "${item.brand}", product "${item.name}", in the shade "${item.shade}"`
    : `brand "${item.brand}", product "${item.name}" (${item.category})`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(45000),
    headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 300,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: type, data } },
        { type: "text", text:
          `This is the catalog photo for ${what}. Does the photo show exactly that? ` +
          `Same product line AND same kind of item matter: a liquid blush tube is not a powder blush compact, a candle is not a perfume, ` +
          `a set is not the single product, a different product from the same brand is wrong.` +
          (item.kind === "shade" ? ` For the shade: the label or color must fit "${item.shade}"; a different named shade is wrong.` : "") +
          ` Read any printed text. Reply with ONLY JSON: {"verdict":"match|wrong_product|wrong_shade|unclear","confidence":"high|medium|low",` +
          `"shows":"what the photo actually shows, in a few words (brand, product, shade if readable)"}` },
      ] }],
    }),
  });
  if (!res.ok) throw new Error(`model HTTP ${res.status}`);
  const out = await res.json();
  await logUsage("audit-photos", item.kind, { model: MODEL, messages: [{ content: [{ type: "image" }] }] }, out, item.product_id);
  const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  return {
    verdict: ["match", "wrong_product", "wrong_shade", "unclear"].includes(j.verdict) ? j.verdict : "unclear",
    confidence: ["high", "medium", "low"].includes(j.confidence) ? j.confidence : "low",
    shows: String(j.shows || "").slice(0, 160),
  };
}

async function apply(item, a) {
  const audit = { at: new Date().toISOString(), image_url: item.image_url, ...a };
  const wrong = (a.verdict === "wrong_product" || a.verdict === "wrong_shade") && a.confidence !== "low";
  if (item.kind === "shade") {
    const cur = await sb(`/rest/v1/product_shades?id=eq.${item.id}&select=metadata&limit=1`).then(r => r.ok ? r.json() : []);
    const metadata = { ...(cur[0]?.metadata || {}), photo_audit: { ...audit, ...(wrong ? { removed: true } : {}) } };
    const patch = wrong ? { metadata, status: "not_found", image_url: null, checked_at: new Date().toISOString() } : { metadata };
    await sb(`/rest/v1/product_shades?id=eq.${item.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
    return wrong ? "removed" : a.verdict === "match" ? "ok" : "flagged";
  }
  const cur = await sb(`/rest/v1/products?id=eq.${item.id}&select=metadata&limit=1`).then(r => r.ok ? r.json() : []);
  const md = cur[0]?.metadata || {};
  if (wrong) {
    // take the wrong photo down: the label card shows until Find photos gets the right one
    await sb(`/rest/v1/products?id=eq.${item.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
      image_url: null, updated_at: new Date().toISOString(),
      metadata: { ...md, image_source: null, image_status: "wrong_photo_removed", image_redo: false, photo_audit: { ...audit, removed: true } },
    }) });
    return "removed";
  }
  const redo = a.verdict !== "match" || a.verdict === "unreadable";
  await sb(`/rest/v1/products?id=eq.${item.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
    metadata: { ...md, ...(redo ? { image_redo: true } : {}), photo_audit: audit },
  }) });
  return redo ? "flagged" : "ok";
}

// A failed check is written down with a count: the queue retries it on later runs, up to 3 tries, then leaves it.
async function recordError(item, e) {
  const table = item.kind === "shade" ? "product_shades" : "products";
  const cur = await sb(`/rest/v1/${table}?id=eq.${item.id}&select=metadata&limit=1`).then(r => r.ok ? r.json() : []);
  const md = cur[0]?.metadata || {};
  const prev = md.photo_audit?.image_url === item.image_url && md.photo_audit?.verdict === "error" ? (md.photo_audit.attempts || 1) : 0;
  await sb(`/rest/v1/${table}?id=eq.${item.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
    metadata: { ...md, photo_audit: { at: new Date().toISOString(), image_url: item.image_url, verdict: "error", attempts: prev + 1, error: String(e?.message || e).slice(0, 120) } },
  }) });
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!SUPABASE_KEY || !ANTHROPIC_KEY) return res.status(500).json({ error: "Photo audit isn't set up yet" });
  const fromCron = req.method === "GET" && CRON_SECRET && req.headers.authorization === `Bearer ${CRON_SECRET}`;
  if (!fromCron && !(req.method === "POST" && await isAdmin(req).catch(() => false))) return res.status(401).json({ error: "Not allowed" });

  const spent = await overBudget();
  if (spent) return res.status(200).json({ checked: 0, skipped: "daily AI budget reached", spent });
  const q = await sb(`/rest/v1/rpc/photo_audit_queue`, { method: "POST", body: JSON.stringify({ p_limit: BATCH }) });
  if (!q.ok) return res.status(500).json({ error: "Couldn't load photos to audit" });
  const queue = await q.json();
  const tally = { checked: 0, ok: 0, removed: 0, flagged: 0, errors: 0 };
  const takenDown = [];
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      try {
        const a = await look(item);
        const outcome = await apply(item, a);
        tally[outcome]++;
        if (outcome === "removed") takenDown.push(`${item.brand} ${item.name}${item.shade ? " / " + item.shade : ""} — showed: ${a.shows}`);
      } catch (e) {
        tally.errors++; console.error("[audit-photos]", item.id, e?.message);
        await recordError(item, e).catch(() => {});   // so a photo that keeps failing isn't re-billed every night
      }
      tally.checked++;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  const left = await sb(`/rest/v1/rpc/photo_audit_remaining`, { method: "POST", body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
  console.log("[audit-photos]", JSON.stringify(tally));
  return res.status(200).json({ ...tally, remaining: typeof left === "number" ? left : null, taken_down: takenDown });
}
