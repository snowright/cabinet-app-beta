// api/_search.js — Google web, Google Images and Google Lens lookups, behind one interface.
// (Files starting with "_" in api/ are shared code, not endpoints.)
//
// Provider order (Dec 2026 cost pass):
//   1. Serper (SERPER_API_KEY): prepaid credits, about $1 per 1,000 searches or less, no monthly plan.
//   2. SerpApi (SERPAPI_KEY): kept as a backup while both keys exist. Its plan cap was returning HTTP 429,
//      and every 429 fell through to Claude's own web search ($10 per 1,000 + ~23K tokens per call).
// Each function returns results in ONE shape (SerpApi's field names, so callers didn't change much),
// or null when every provider failed. Failures are pushed onto `errors` as "<label>: <reason>".

const SERPER_KEY = process.env.SERPER_API_KEY || process.env.serper_api_key;   // Vercel can't rename a sensitive var, so accept either
const SERPAPI_KEY = process.env.SERPAPI_KEY;
export const HAS_SEARCH = !!(SERPER_KEY || SERPAPI_KEY);

const withTimeout = (ms) => AbortSignal.timeout(ms);
const why = (e) => (e?.name === "AbortError" || e?.name === "TimeoutError") ? "timeout" : "failed";

async function serper(path, body, ms) {
  const r = await fetch(`https://google.serper.dev/${path}`, {
    method: "POST", signal: withTimeout(ms),
    headers: { "X-API-KEY": SERPER_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ gl: "us", hl: "en", ...body }),
  });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}
async function serpapi(params, ms) {
  const q = new URLSearchParams({ hl: "en", ...params, api_key: SERPAPI_KEY });
  const r = await fetch(`https://serpapi.com/search.json?${q}`, { signal: withTimeout(ms) });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}
// Try each configured provider in order; first success wins.
async function tryProviders(label, errors, attempts) {
  for (const [name, fn] of attempts) {
    try { const out = await fn(); console.log(`[search] ${label} via ${name}: ${out.length} results`); return out; }
    catch (e) { errors.push(`${label} (${name}): ${e?.status ? `HTTP ${e.status}` : why(e)}`); }
  }
  return null;
}

// Google web results → [{ link, title }]
export async function googleWebResults(q, errors = []) {
  const attempts = [];
  if (SERPER_KEY) attempts.push(["serper", async () => ((await serper("search", { q, num: 10 }, 15000)).organic || []).map(o => ({ link: o.link, title: o.title }))]);
  if (SERPAPI_KEY) attempts.push(["serpapi", async () => ((await serpapi({ engine: "google", q, num: "10", gl: "us" }, 20000)).organic_results || []).map(o => ({ link: o.link, title: o.title }))]);
  return tryProviders("google search", errors, attempts);
}

// Google Images results → [{ original, link, original_width, title }]
export async function googleImageResults(q, errors = []) {
  const attempts = [];
  if (SERPER_KEY) attempts.push(["serper", async () => ((await serper("images", { q }, 15000)).images || [])
    .map(it => ({ original: it.imageUrl, link: it.link, original_width: it.imageWidth, title: it.title }))]);
  if (SERPAPI_KEY) attempts.push(["serpapi", async () => ((await serpapi({ engine: "google_images", q, gl: "us" }, 20000)).images_results || [])
    .map(it => ({ original: it.original, link: it.link, original_width: it.original_width, title: it.title }))]);
  return tryProviders("google images", errors, attempts);
}

// Google Lens visual matches for an image URL → [{ title, source, link, thumbnail }]
export async function googleLensResults(url, errors = []) {
  const attempts = [];
  // Serper's Lens payload has used both `organic` and `visual_matches`; read either.
  if (SERPER_KEY) attempts.push(["serper", async () => {
    const j = await serper("lens", { url }, 25000);
    return [...(j.organic || j.visual_matches || []), ...(j.products || [])]
      .map(m => ({ title: m.title, source: m.source || m.domain || "", link: m.link, thumbnail: m.thumbnailUrl || m.imageUrl || m.thumbnail || "" }));
  }]);
  if (SERPAPI_KEY) attempts.push(["serpapi", async () => {
    const j = await serpapi({ engine: "google_lens", url, country: "us" }, 25000);
    return [...(j.visual_matches || []), ...(j.products || [])]
      .map(m => ({ title: m.title, source: m.source || "", link: m.link, thumbnail: m.thumbnail || m.image || "" }));
  }]);
  return tryProviders("google lens", errors, attempts);
}
