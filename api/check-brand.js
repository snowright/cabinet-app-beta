// api/check-brand.js — someone typed a brand we don't have: is it a misspelling of a real one?
// ("Parfum de marsay" → "Parfums de Marly"). Suggests only; the person decides. Called once, when they tap Add.
// Any doubt, error or timeout returns null, so adding a product is never blocked.
// Env (already set): ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY.

import { logUsage, overBudget } from "./_usage.js";
const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = "claude-haiku-5-5";
export const config = { maxDuration: 15 };

const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Share of letter pairs two names have in common (0–1): a suggestion must look like what was typed, not be a different brand.
export function alike(a, b) {
  const pairs = (s) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
  const x = pairs(norm(a)), y = pairs(norm(b));
  if (!x.length || !y.length) return 0;
  const left = [...y];
  const same = x.filter(p => { const i = left.indexOf(p); if (i < 0) return false; left.splice(i, 1); return true; }).length;
  return (2 * same) / (x.length + y.length);
}
export function pickSuggestion(typed, reply) {
  const s = typeof reply?.brand === "string" ? reply.brand.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!s || reply.confidence !== "high" || norm(s) === norm(typed) || alike(s, typed) < 0.6) return null;
  return s;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  const u = token ? await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }).catch(() => null) : null;
  if (!u?.ok) return res.status(401).json({ error: "Sign in first" });
  const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const brand = clean(req.body?.brand, 80), product = clean(req.body?.product, 120);
  if (brand.length < 4 || !ANTHROPIC_KEY || await overBudget()) return res.status(200).json({ suggestion: null });
  try {
    const body = { model: MODEL, max_tokens: 120, messages: [{ role: "user", content:
      `Someone typed a beauty product by hand. Brand: ${JSON.stringify(brand)}. Product: ${JSON.stringify(product)}. ` +
      `Is the brand a misspelling of a real beauty brand that sells this product? Many real brands are small and unfamiliar: if it could be a real brand as typed, it is NOT a misspelling. ` +
      `Reply with ONLY JSON: {"brand":"the real brand's own spelling, or empty if not a misspelling","confidence":"high|low"}` }] };
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(6000),
      headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) return res.status(200).json({ suggestion: null });
    const out = await r.json();
    await logUsage("check-brand", "spelling", body, out);
    const text = (out.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    return res.status(200).json({ suggestion: pickSuggestion(brand, JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1))) });
  } catch { return res.status(200).json({ suggestion: null }); }
}
