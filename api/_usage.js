// api/_usage.js — what every AI call costs, and a daily spending cap for background work.
// (Files starting with "_" in api/ are shared code, not endpoints.)
//
// logUsage(): one row in ai_usage per Claude call: endpoint, step, model, tokens, web searches, images sent,
//   and the product it was for. Cost in dollars is worked out in the database (ai_usage_daily view, ai_spend_today()).
// overBudget(): true once today's spend (Chicago day) passes AI_DAILY_BUDGET_USD (default $10). Batch jobs and
//   photo finding stop for the day; scanning (what users do) is never stopped.

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const DAILY_BUDGET = Number(process.env.AI_DAILY_BUDGET_USD || 10);

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, { ...init, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// `body` = the request sent to Claude, `out` = its response. Never throws: logging must not break the work.
export async function logUsage(endpoint, step, body, out, ref = null) {
  try {
    const u = out?.usage || {};
    const images = (body?.messages || []).reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter(c => c?.type === "image").length : 0), 0);
    await sb(`/rest/v1/ai_usage`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
      endpoint, step: String(step || "").slice(0, 40), model: out?.model || body?.model || "unknown",
      input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
      cache_read_tokens: u.cache_read_input_tokens || 0, cache_write_tokens: u.cache_creation_input_tokens || 0,
      web_searches: u.server_tool_use?.web_search_requests || 0, images,
      ref_id: typeof ref === "string" && UUID_RE.test(ref) ? ref : null,
    }) });
  } catch {}
}

// Fails open: if the spend can't be read, work goes ahead (the Console spend limit is the hard stop).
export async function overBudget() {
  try {
    const r = await sb(`/rest/v1/rpc/ai_spend_today`, { method: "POST", body: "{}" });
    if (!r.ok) return false;
    const spent = Number(await r.json()) || 0;
    return spent >= DAILY_BUDGET ? spent : false;
  } catch { return false; }
}

// Start of today (midnight) in Chicago, as an ISO string. Daily limits reset here, which is
// what people expect ("I added after midnight"), instead of a rolling 24 hours.
export function chicagoDayStart(now = new Date()) {
  const local = new Date(now.toLocaleString("en-US", { timeZone: "America/Chicago" }));
  const diff = Math.round((now.getTime() - local.getTime()) / 60000) * 60000;   // Chicago's offset
  local.setHours(0, 0, 0, 0);
  return new Date(local.getTime() + diff).toISOString();
}
