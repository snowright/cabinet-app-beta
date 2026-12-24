// Beauty DNA, new questions (Dec 23): one tap per question, the strand that fills as you answer, and your closest matches.
// Order matters when this ships: run supabase/migrations/20261223_beauty_dna_barometer.sql BEFORE merging.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./lib/supabase";
import { previewMatches } from "./lib/dnaPreview";

// Preview links share the live database, so there nothing in this flow is written to it: answers stay on this device.
export const DNA_PREVIEW = /\.vercel\.app$|^localhost$|^127\.0\.0\.1$/.test(window.location.hostname);
export const DNA_EXTRA_COLS = DNA_PREVIEW ? "" : ", skin_tone, skin_tone_public, skin_tone_consent_at, foundation_shade, hair_porosity, hair_color, scalp_type, foundation_line:product_lines!profiles_foundation_line_id_fkey ( id, name, brands ( name ) )";
// Preview: opening the app with ?dna=reset clears this device's test answers, so the flow can be run again from the start
const RESET_URL = "/?dna=reset";
if (DNA_PREVIEW && new URLSearchParams(window.location.search).get("dna") === "reset") {
  try { Object.keys(localStorage).filter(k => k.startsWith("cabinet_dna_preview_") || k.startsWith("cabinet_dna_new_later_")).forEach(k => localStorage.removeItem(k)); } catch {}
  window.history.replaceState(null, "", "/");
}
const localKey = (id) => `cabinet_dna_preview_${id}`;
const readLocal = (id) => { try { return JSON.parse(localStorage.getItem(localKey(id)) || "{}"); } catch { return {}; } };
export const dnaExtras = (d, userId) => DNA_PREVIEW ? readLocal(userId) : {
  skinTone: d.skin_tone || null, skinTonePublic: !!d.skin_tone_public, skinToneConsentAt: d.skin_tone_consent_at || null,
  shade: d.foundation_line && d.foundation_shade ? { lineId: d.foundation_line.id, name: d.foundation_line.name, brand: d.foundation_line.brands?.name || "", shade: d.foundation_shade } : null,
  hairPorosity: d.hair_porosity || null, hairColor: d.hair_color || null, scalpType: d.scalp_type || null,
};
export const answeredNewDna = (u) => !!(u?.skinTone || u?.shade || u?.hairPorosity || u?.hairColor || u?.scalpType);

const TONES = [["Fair", "fair"], ["Light", "light"], ["Medium", "medium"], ["Tan", "tan"], ["Deep", "deep"], ["Rich", "rich"]];
const real = (x) => (x && x !== "unknown" ? x : null);
const COMPLEXION = /(foundation|concealer|skin tint|complexion|cushion|tinted moist|bb cream|cc cream)/i;   // same rule as is_complexion() in the database

const serif = { fontFamily: "'Cormorant Garamond', serif", fontWeight: 600 };
const sans = "'Jost', sans-serif";
const GREY = "#6B6B6B", INK = "#1A1A1A";
const h1Style = { margin: 0, ...serif, fontSize: 32, lineHeight: 1.05, letterSpacing: "-0.01em", outline: "none" };
const linkStyle = { minHeight: 44, padding: 0, border: "none", background: "none", fontFamily: sans, fontSize: 16, color: INK, textDecoration: "underline", textUnderlineOffset: 4, cursor: "pointer", textAlign: "left" };
const Main = ({ children, ...p }) => <button type="button" {...p} style={{ width: "100%", minHeight: 54, border: "none", borderRadius: 27, background: INK, color: "#FFF", fontFamily: sans, fontSize: 17, cursor: "pointer" }}>{children}</button>;
const Quiet = ({ children, ...p }) => <button type="button" {...p} style={{ width: "100%", minHeight: 44, border: "none", background: "none", fontFamily: sans, fontSize: 16, color: GREY, cursor: "pointer" }}>{children}</button>;
const isCalm = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const CSS = `
@keyframes dnaIn{from{opacity:0;transform:translateY(8px)}}
@keyframes dnaUp{from{transform:translateY(100px)}}
@keyframes dnaSk{50%{opacity:.45}}
@keyframes dnaSit{0%{transform:translateY(-46px);opacity:0}15%{opacity:1}35%{transform:translateY(0)}45%{transform:translateY(-7px)}55%,100%{transform:translateY(0)}}
@keyframes dnaSink{0%{transform:translateY(-46px);opacity:0}15%{opacity:1}30%{transform:translateY(0) scale(1)}85%,100%{transform:translateY(8px) scale(.35);opacity:1}}
@keyframes dnaGone{0%{transform:translateY(-46px);opacity:0}15%{opacity:1}30%{transform:translateY(0) scale(1);opacity:1}42%,100%{transform:translateY(10px) scale(0);opacity:0}}
@keyframes dnaSlow{0%,30%{stroke-dashoffset:-.5;stroke-dasharray:0 1;opacity:0}85%,100%{stroke-dashoffset:-.25;stroke-dasharray:.5 1;opacity:.7}}
@keyframes dnaFast{0%,30%{stroke-dasharray:0 1;stroke-dashoffset:-.5;opacity:0}50%,100%{stroke-dasharray:1 1;stroke-dashoffset:0;opacity:.7}}
@keyframes dnaPaint{from{stroke-dasharray:0 1;stroke-dashoffset:-1}}
@keyframes dnaFlake{0%{transform:translateY(-8px);opacity:0}}
@keyframes dnaPop{0%{transform:scale(0)}60%{transform:scale(1.15)}}
.dna-in{animation:dnaIn .42s cubic-bezier(.22,1,.36,1) backwards}
.dna-card{transition:opacity .3s,background .2s,border-color .2s,transform .15s}button.dna-card:active{transform:scale(.975)}
.dna-up{animation:dnaUp .4s cubic-bezier(.22,1,.36,1) backwards}
.dna-sk{animation:dnaSk 1.1s ease infinite;background:#ECE7E0;border-radius:24px}
.dna-sit,.dna-sink,.dna-gone{transform-box:fill-box;transform-origin:50% 100%}
.dna-sit{animation:dnaSit 3.2s ease infinite}.dna-sink{transform:translateY(8px) scale(.35);animation:dnaSink 3.2s ease infinite}.dna-gone{transform:scale(0);animation:dnaGone 3.2s ease infinite}
.dna-slow{stroke-dasharray:.5 1;stroke-dashoffset:-.25;opacity:.7;animation:dnaSlow 3.2s ease infinite}.dna-fast{stroke-dasharray:1 1;opacity:.7;animation:dnaFast 3.2s ease infinite}
.dna-paint{stroke-dasharray:.72 1;stroke-dashoffset:-.28;animation:dnaPaint 1s .3s ease backwards}
.dna-flake{animation:dnaFlake .9s ease backwards}.dna-pop{transform-box:fill-box;transform-origin:center;animation:dnaPop .4s ease backwards}
@media (prefers-reduced-motion: reduce){.dna-flow *{animation:none!important;transition:none!important}}`;

// ── Drawings: one hair, one drop, one job each ──
const S = { fill: "none", stroke: INK, strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" };
const Art = ({ children }) => <svg viewBox="0 0 214 120" aria-hidden="true" style={{ flex: "0 1 214px", minWidth: 0, height: "100%", maxHeight: 120 }}>{children}</svg>;
const HAIR = "M8 74 C 52 58, 96 90, 140 72 S 196 66, 206 70";
const Water = ({ drop, soak }) => <Art>
  {soak && <path className={soak} d="M66 73 C 88 78, 108 84, 156 69" {...S} stroke="#8FA9B5" strokeWidth="7" pathLength="1" />}
  <path d={HAIR} {...S} /><path className={drop} d="M112 40 C 104 52, 100 58, 100 64 A 12 12 0 0 0 124 64 C 124 58, 120 52, 112 40 Z" fill="#8FA9B5" /></Art>;
const wave = (y) => `M10 ${y} C 50 ${y - 18}, 88 ${y + 18}, 128 ${y} S 188 ${y - 8}, 204 ${y}`;
const Lengths = ({ over }) => <Art>{[38, 60, 82].map((y, i) => <g key={y}><path d={wave(y)} {...S} />{over && <path className="dna-paint" style={{ animationDelay: `${0.3 + i * 0.12}s` }} d={wave(y)} {...S} stroke={over} strokeWidth="4" pathLength="1" />}</g>)}</Art>;
const Scalp = ({ kind }) => <Art>
  <path d="M10 92 Q 107 58 204 92" {...S} />
  {[[42, 82, -5], [75, 77, -3], [107, 75, 2], [139, 77, 4], [172, 82, 6]].map(([x, y, d]) => <path key={x} d={`M${x} ${y} c ${d * 2 - 9} -14, ${d * 2 + 11} -22, ${d * 2} -36 s ${d - 9} -16, ${d + 3} -30`} {...S} strokeWidth="2" />)}
  {kind === "dry" && [[56, 64], [90, 60], [122, 62], [155, 64]].map(([x, y], i) => <g key={x} className="dna-flake" style={{ animationDelay: `${i * 0.2}s` }}><rect x={x} y={y} width="11" height="6" rx="1.5" transform={`rotate(${(x % 3) * 14 - 12} ${x} ${y})`} fill="#B9A78F" /></g>)}
  {kind === "oily" && [[58, 73], [91, 69], [123, 69], [156, 73]].map(([x, y], i) => <circle key={x} className="dna-pop" style={{ animationDelay: `${0.2 + i * 0.15}s` }} cx={x} cy={y} r="6" fill="#D9BE86" />)}</Art>;
const strand = (turns, a, b) => Array.from({ length: 181 }, (_, i) => { const t = i / 180, q = t * turns * 2 * Math.PI; return `${i ? "L" : "M"}${(14 + 186 * t - a * Math.sin(q)).toFixed(1)} ${(60 - b * Math.cos(q)).toFixed(1)}`; }).join(" ");
const Curl = ({ of: [turns, a, b] }) => <Art><path d={strand(turns, a, b)} {...S} /></Art>;
const PATTERN = { Straight: [1, 0, 0], Wavy: [2.5, 0, 13], Curly: [6, 11, 18], Coily: [11, 9, 13] };
const EXACT = { Wavy: ["2", [[1.5, 0, 9], [2.5, 0, 13], [3.5, 2, 17]]], Curly: ["3", [[4, 10, 22], [6, 11, 18], [8, 10, 15]]], Coily: ["4", [[9, 9, 14], [12, 6, 12], [15, 4, 10]]] };

// Every question is one line and one tap. `art` ones are drawn; the rest are words.
const QUESTIONS = {
  type: { field: "skinType", title: () => "Your skin is mostly…", options: () => ["Normal", "Dry", "Oily", "Combination", "Sensitive"].map(x => [x, x]) },
  under: { field: "undertone", title: () => "What's your undertone?", options: () => [["Cool", "cool"], ["Neutral", "neutral"], ["Warm", "warm"], ["Olive", "olive"]] },
  pattern: { field: "hairType", title: () => "What's your hair pattern?", options: () => Object.keys(PATTERN).map(k => [k, k, <Curl of={PATTERN[k]} />]) },
  exact: { field: "hairSubtype", title: () => "Which is closest?", options: (v) => (EXACT[v.hairType]?.[1] || []).map((c, i) => { const n = EXACT[v.hairType][0] + "abc"[i]; return [n.toUpperCase(), n, <Curl of={c} />]; }) },
  water: { field: "hairPorosity", title: () => "When your hair gets wet, water…", options: () => [["Sits on top", "low", <Water drop="dna-sit" />], ["Sinks in slowly", "medium", <Water drop="dna-sink" soak="dna-slow" />], ["Soaks right in", "high", <Water drop="dna-gone" soak="dna-fast" />]] },
  color: { field: "hairColor", title: () => "Is your hair colored?", options: () => [["Natural", "natural", <Lengths />], ["Colored", "colored", <Lengths over="#A4573F" />], ["Bleached", "bleached", <Lengths over="#D9BE86" />]] },
  scalp: { field: "scalpType", title: () => "A few days after wash day, your scalp is…", options: () => [["Dry", "dry", <Scalp kind="dry" />], ["Just fine", "balanced", <Scalp />], ["Oily", "oily", <Scalp kind="oily" />]] },
};
// Only ask what we don't know yet; the four newest always show so they can be changed later.
const stepsFor = (user, v) => ["shade", !real(user.skinType) && "type", !real(user.undertone) && "under", !user.hairType && "pattern", !user.hairSubtype && EXACT[v.hairType] && "exact", "water", "color", "scalp"].filter(Boolean);
const progress = (v) => [v.skinTone || v.shade, real(v.skinType), real(v.undertone), v.hairType, v.hairPorosity, v.hairColor, v.scalpType].filter(Boolean).length / 7;

const tileLook = (on) => ({ border: `1.5px solid ${on ? "#8B7760" : "#FFF"}`, background: on ? "#EFE8DE" : "#FFF", borderRadius: 24, color: INK, cursor: "pointer" });
function WordTiles({ options, value, onPick }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
    {options.map(([label, val], i) => <button key={val} type="button" aria-pressed={value === val} onClick={() => onPick(val)} className="dna-card dna-in" style={{ ...tileLook(value === val), animationDelay: `${i * 0.03}s`, height: 88, padding: 0, ...serif, fontSize: 24 }}>{label}</button>)}
  </div>;
}
function Question({ q, v, onPick }) {
  const [tapped, setTapped] = useState(null);
  const options = q.options(v), value = tapped ?? v[q.field];
  const pick = (val) => { if (tapped !== null) return; setTapped(val); onPick(val); };
  if (!options[0]?.[2]) return <WordTiles options={options} value={value} onPick={pick} />;
  return <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12 }}>
    {options.map(([label, val, art], i) => <button key={val} type="button" aria-pressed={value === val} onClick={() => pick(val)} className="dna-card dna-in" style={{ ...tileLook(value === val), opacity: tapped !== null && tapped !== val ? 0.45 : 1, animationDelay: `${i * 0.05}s`, flex: "1 1 0", minHeight: 84, maxHeight: 176, padding: "10px 14px 10px 22px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, textAlign: "left", fontFamily: sans, fontSize: 18, lineHeight: 1.25 }}>
      <span style={{ width: 96, flexShrink: 0 }}>{label}</span>{art}</button>)}
  </div>;
}

// ── Saving: everything answered goes in together ──
async function saveAnswers(userId, v, toneChanged) {
  const patch = { skinType: v.skinType, undertone: v.undertone || "unknown", hairType: v.hairType, hairSubtype: v.hairSubtype, hairPorosity: v.hairPorosity, hairColor: v.hairColor, scalpType: v.scalpType };
  if (toneChanged) Object.assign(patch, { skinTone: v.skinTone, shade: v.shade, skinTonePublic: !!(v.skinTone && v.skinTonePublic), skinToneConsentAt: v.skinTone || v.shade ? v.skinToneConsentAt || new Date().toISOString() : null });
  if (DNA_PREVIEW) { try { localStorage.setItem(localKey(userId), JSON.stringify({ ...readLocal(userId), ...patch })); } catch {} return patch; }
  const { error } = await supabase.from("profiles").update({ skin_type: patch.skinType, undertone: patch.undertone, hair_type: patch.hairType, hair_subtype: patch.hairSubtype, hair_porosity: patch.hairPorosity, hair_color: patch.hairColor, scalp_type: patch.scalpType }).eq("id", userId);
  if (error) { console.warn("[dna]", error.message); return null; }
  if (toneChanged && !await saveTone(v, patch.skinTonePublic)) return null;
  return patch;
}
async function saveTone(v, show) {
  const { error } = await supabase.rpc("save_skin_tone", { p_tone: v.skinTone || null, p_line: v.shade?.lineId || null, p_shade: v.shade?.shade || null, p_show: show, p_consent: !!(v.skinTone || v.shade) });
  if (error) console.warn("[skin tone]", error.message);
  return !error;
}
async function loadMatches(userId, v) {
  if (DNA_PREVIEW) return previewMatches(userId, v);
  const { data, error } = await supabase.rpc("cabinets_like_mine", { p_limit: 500 });
  if (error) throw error;
  return data || [];
}
// Brands you share with each top match, the ones they own most of first
async function sharedBrands(userId, ids) {
  const { data, error } = await supabase.from("user_products").select("user_id, products ( product_lines ( brands ( name ) ) )").in("user_id", [userId, ...ids]).is("deleted_at", null).neq("status", "discontinued").limit(1000);
  if (error) throw error;
  const by = {};
  (data || []).forEach(r => { const b = r.products?.product_lines?.brands?.name; if (b) { const m = (by[r.user_id] ||= {}); m[b] = (m[b] || 0) + 1; } });
  return Object.fromEntries(ids.map(id => [id, Object.keys(by[id] || {}).filter(b => by[userId]?.[b]).sort((a, b) => by[id][b] - by[id][a] || a.localeCompare(b))]));
}
const pickTop = (people) => {   // new people first; then people you already follow, so the screen is never thin
  const good = people.filter(p => p.reason_kind !== "other" && p.product_count >= 3);
  return [...good.filter(p => !p.is_following), ...good.filter(p => p.is_following)].slice(0, 3);
};

// ── Your foundations and concealers ──
const CORRECTOR = /correct/i;   // correctors are peach or green on purpose, so they say nothing about skin tone
async function myShades(userId) {
  const { data, error } = await supabase.from("user_products").select("id, shade, products ( id, product_lines ( id, name, category, brands ( name ) ) )").eq("user_id", userId).is("deleted_at", null).neq("status", "discontinued");
  if (error) { console.warn("[my shades]", error.message); return []; }
  return (data || []).map(r => ({ key: r.id, id: r.products?.id, shade: r.shade, lineId: r.products?.product_lines?.id, name: r.products?.product_lines?.name || "", brand: r.products?.product_lines?.brands?.name || "", category: r.products?.product_lines?.category }))
    .filter(p => p.lineId && p.category === "makeup" && COMPLEXION.test(p.name) && !CORRECTOR.test(p.name)).sort((a, b) => !!b.shade - !!a.shade);
}
const sameShade = (a, b) => !!a && !!b && a.lineId === b.lineId && a.shade === b.shade;
function ShadeStep({ words, setWords, mine, v, choice, setChoice, onSearch, onAddShade, onUse, onRemove }) {
  const extra = choice?.shade || v.shade;
  const list = mine ? [...(extra && !mine.some(p => sameShade(p, extra)) ? [{ ...extra, key: "extra" }] : []), ...mine].slice(0, 4) : null;
  const picked = choice || (v.shade ? { shade: v.shade } : v.skinTone ? { tone: v.skinTone } : null);
  return <>
    <p style={{ margin: "2px 0 18px", display: "flex", alignItems: "center", gap: 7, fontSize: 15, color: GREY }}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke={GREY} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" /><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" /></svg>{v.skinTone && v.skinTonePublic ? "Your word shows on your cabinet" : "Only you see this"}</p>
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", margin: "0 -4px", padding: "0 4px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
      {words ? <WordTiles options={TONES} value={picked?.tone} onPick={t => setChoice({ tone: t })} />
        : !list ? <div role="status" aria-label="Loading your shades" style={{ display: "flex", flexDirection: "column", gap: 12 }}>{[0, 1].map(i => <div key={i} className="dna-sk" style={{ height: 88, animationDelay: `${i * 0.15}s` }} />)}</div>
        : list.length ? list.map((p, i) => { const on = !!p.shade && sameShade(p, picked?.shade); return (
          <button key={p.key} type="button" aria-pressed={on} onClick={() => p.shade ? setChoice({ shade: { lineId: p.lineId, name: p.name, brand: p.brand, shade: p.shade } }) : onAddShade(p)} className="dna-card dna-in" style={{ ...tileLook(on), animationDelay: `${i * 0.05}s`, minHeight: 88, flexShrink: 0, padding: "12px 22px", textAlign: "left", fontFamily: sans, display: "flex", flexDirection: "column", justifyContent: "center", gap: 3 }}>
            <span style={{ ...serif, fontSize: 24, lineHeight: 1.1, color: p.shade ? INK : "#7A5F3A" }}>{p.shade || "Add your shade"}</span><span style={{ fontSize: 14.5, lineHeight: 1.3, color: GREY }}>{p.brand} {p.name}</span></button>); })
        : <button type="button" onClick={onSearch} className="dna-card dna-in" style={{ ...tileLook(false), minHeight: 88, flexShrink: 0, padding: "12px 22px", textAlign: "left", ...serif, fontSize: 24 }}>Find yours</button>}
      <div style={{ display: "flex", flexWrap: "wrap", columnGap: 26 }}>
        {words ? <button type="button" onClick={() => { setWords(false); setChoice(null); }} style={linkStyle}>Pick a shade instead</button> : list && <>
          {!!list.length && <button type="button" onClick={onSearch} style={linkStyle}>Add another</button>}
          <button type="button" onClick={() => { setWords(true); setChoice(null); }} style={linkStyle}>I don't wear any</button></>}
        {(v.shade || v.skinTone) && !choice && <button type="button" onClick={onRemove} style={{ ...linkStyle, color: GREY }}>Remove</button>}
      </div>
    </div>
    {choice && <div className="dna-up" style={{ flexShrink: 0 }}><Main onClick={onUse}>Match me on this</Main></div>}
  </>;
}

// ── Pick a shade you wear: your cabinet first, then the whole library. Names only, no color dots. ──
function ShadeSheet({ mine, first, ui, onPick, onClose }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [product, setProduct] = useState(first || null);   // chosen, still needs its shade
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const term = q.trim(); if (term.length < 2) { setFound([]); setBusy(false); return; }
    let live = true; setBusy(true);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("search_products", { p_query: term, p_category: "makeup", p_limit: 60, p_offset: 0 });
      if (!live) return;
      if (error) console.warn("[shade search]", error.message);
      setFailed(!!error); setBusy(false);
      setFound((data || []).filter(p => COMPLEXION.test(p.line_name) && !CORRECTOR.test(p.line_name)).map(p => ({ key: p.product_id, id: p.product_id, name: p.line_name, brand: p.brand })));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const finish = async (p, shade) => {
    let lineId = p.lineId;
    if (!lineId) { const { data } = await supabase.from("products").select("product_line_id").eq("id", p.id).maybeSingle(); lineId = data?.product_line_id; }
    if (!lineId) { ui.toastError("Couldn't use that one. Try again"); return; }
    onPick({ lineId, name: p.name, brand: p.brand, shade });
  };
  const list = q.trim().length >= 2 ? found : mine || [];
  return (
    <div role="dialog" aria-modal="true" aria-label="Pick a shade you wear" style={{ position: "absolute", inset: 0, zIndex: 3, background: "#F7F5F2", display: "flex", flexDirection: "column", animation: "dnaIn .3s cubic-bezier(.22,1,.36,1)" }}>
      <div style={{ flexShrink: 0, padding: "calc(12px + env(safe-area-inset-top)) 20px 14px" }}>
        {!product && <>
          <BackButton onClick={onClose} />
          <h1 style={{ margin: "4px 0 14px", ...serif, fontSize: 30, lineHeight: 1.05 }}>A shade you wear</h1>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search foundations and concealers" aria-label="Search foundations and concealers" style={{ width: "100%", boxSizing: "border-box", height: 48, padding: "0 16px", border: "1px solid #DDD6CC", borderRadius: 14, background: "#FFF", fontFamily: sans, fontSize: 16, color: "#1A1A1A" }} />
        </>}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 20px calc(24px + env(safe-area-inset-bottom))" }}>
        {product
          ? <ui.ShadePicker product={product} mode="change" current={product.shade} dots={false} onCancel={() => first ? onClose() : setProduct(null)} onPick={([s]) => s && finish(product, s.name)} />
          : <>
            {q.trim().length < 2 && !!mine?.length && <p style={{ margin: "0 0 4px", fontSize: 13.5, color: GREY }}>In your cabinet</p>}
            {list.map(p => (
              <button key={p.key} type="button" onClick={() => p.shade ? finish(p, p.shade) : setProduct({ id: p.id, lineId: p.lineId, name: p.name, brand: p.brand })} style={{ width: "100%", minHeight: 68, padding: "10px 0", border: "none", borderBottom: "1px solid #E8E3DC", background: "none", display: "flex", alignItems: "center", gap: 14, textAlign: "left", fontFamily: sans, color: "#1A1A1A", cursor: "pointer" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.35 }}>{p.name}<span style={{ display: "block", fontSize: 13.5, color: GREY }}>{p.brand}</span></span>
                <span style={{ fontSize: 14.5, fontWeight: p.shade ? 500 : 400, color: p.shade ? "#1A1A1A" : "#7A5F3A", flexShrink: 0, maxWidth: "40%" }}>{p.shade || "Add shade"}</span>
              </button>
            ))}
            {!list.length && !failed && (busy || (mine === null && q.trim().length < 2)) && <div role="status" aria-label="Searching" style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6 }}>{[0, 1, 2, 3].map(i => <div key={i} className="dna-sk" style={{ height: 58, borderRadius: 16, animationDelay: `${i * 0.12}s` }} />)}</div>}
            {!list.length && (failed || !(busy || (mine === null && q.trim().length < 2))) && <p style={{ margin: "14px 0", fontSize: 14.5, lineHeight: 1.45, color: GREY }}>
              {failed ? "That didn't load. Check your connection and try again." : q.trim().length >= 2 ? "No match in our library yet. Try the brand name." : "Search for one you wear."}</p>}
          </>}
      </div>
    </div>
  );
}

const BackButton = ({ onClick, label = "Back" }) => (
  <button type="button" onClick={onClick} aria-label={label} style={{ width: 44, height: 44, marginLeft: -12, border: "none", background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4l-6 6 6 6" /></svg>
  </button>
);

// ── People ──
const nameOf = (p) => p.display_name || p.username || "Member";
const firstName = (p) => nameOf(p).split(" ")[0];
const initialsOf = (n) => String(n || "Me").split(/[\s._-]+/).map(w => [...w][0]).filter(c => /[\p{L}\p{N}]/u.test(c || "")).join("").slice(0, 2).toUpperCase();
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const TINTS = ["#E6D9CA", "#E9DCD5", "#DDE3DC", "#E8DEE4", "#E3DED2"];
function Face({ url, name, tint, size, ink }) {
  const [bad, setBad] = useState(false);
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", background: tint, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.33, fontWeight: 500, color: ink || "#4A4038" }}>
    {url && !bad ? <img src={url} alt="" onError={() => setBad(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initialsOf(name)}</span>;
}

// ── The strand: progress while you answer, the loading moment while we match, then your matches step off it ──
// It never waits for data. Faces join when they arrive; until then it turns on its own.
const RUNGS = 14, STARS = [9, 13, 18];   // the ends nearest the middle carry the matches
function Strand({ fill, mode, people, top, slots, header, onLanded }) {
  const canvas = useRef(null), now = useRef({});
  now.current = { fill, mode, people, top, slots, header, onLanded };
  const seats = useMemo(() => {
    if (!people) return [];
    const ids = new Set(top.map(p => p.user_id)), rest = people.filter(p => !ids.has(p.user_id)).sort((a, b) => hash(a.user_id) - hash(b.user_id));
    // middle seats first, so a small community still looks like one
    const out = []; [...Array(RUNGS * 2).keys()].filter(n => !STARS.includes(n) || STARS.indexOf(n) >= top.length).sort((a, b) => Math.abs(a - 13.5) - Math.abs(b - 13.5)).forEach((n, i) => { if (rest[i]) out[n] = rest[i]; });
    top.forEach((p, i) => { out[STARS[i]] = p; });
    return out.map(p => { if (!p) return null; let img = null; if (p.avatar_url) { img = new Image(); img.src = p.avatar_url; } return { img, text: initialsOf(nameOf(p)), tint: TINTS[hash(p.user_id) % 5] }; });
  }, [people, top]);
  const seatsRef = useRef(seats); seatsRef.current = seats;
  useEffect(() => {
    const el = canvas.current, g = el.getContext("2d"), calm = isCalm();
    const k = { fill: now.current.fill * RUNGS, big: 0, out: 0, faces: 0, spin: 0, landed: false };
    let last = performance.now(), raf;
    const mix = (a, b, q) => a + (b - a) * q;
    const draw = (t) => {
      raf = requestAnimationFrame(draw);
      const { fill, mode, top, slots, header, onLanded } = now.current, dt = Math.min(50, t - last); last = t;
      const box = el.getBoundingClientRect(), W = box.width, H = box.height, d = Math.min(3, window.devicePixelRatio || 1);
      if (!W) return;
      if (el.width !== Math.round(W * d) || el.height !== Math.round(H * d)) { el.width = Math.round(W * d); el.height = Math.round(H * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
      const ease = (ms) => calm ? 1 : 1 - Math.exp(-dt / ms), big = mode === "load" || mode === "message";
      if (mode === "ask" || mode === "load") { k.out = 0; k.landed = false; }
      k.fill += ((mode === "ask" ? fill * RUNGS : RUNGS) - k.fill) * ease(130);
      k.big += ((big ? 1 : 0) - k.big) * ease(210);
      k.out += ((mode === "done" ? 1 : 0) - k.out) * ease(190);
      k.faces += ((mode !== "ask" && mode !== "message" && seatsRef.current.length ? 1 : 0) - k.faces) * ease(320);
      k.spin += calm ? 0 : dt * (0.0006 + k.big * 0.0011);
      const B = k.big, head = header.current ? header.current.getBoundingClientRect() : null;
      const midY = mix(head ? head.top + head.height / 2 - box.top : 48, H * (mode === "message" ? 0.34 : 0.48), B), amp = mix(9, Math.min(104, H * 0.135), B), len = mix(Math.min(216, W - 170), 640, B), x0 = W / 2 - len / 2;
      const at = (i, side) => { const a = k.spin * 2 + i * mix(0.62, 0.5, B) + side * Math.PI; return { x: x0 + (len * i) / (RUNGS - 1), y: midY + Math.sin(a) * amp, z: Math.cos(a) }; };
      const line = (a, b, color, w) => { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.strokeStyle = color; g.lineWidth = w; g.stroke(); };
      g.lineCap = "round";
      for (let i = 0; i < RUNGS; i++) {
        const lit = Math.max(0, Math.min(1, k.fill - i)), a = at(i, 0), b = at(i, 1);
        g.globalAlpha = 1; line(a, b, "#DDD6CC", 1.5);
        if (lit > 0) { g.globalAlpha = lit * mix(1, 0.4, B); line(a, b, "#8B7760", mix(2, 1.5, B)); }
      }
      g.globalAlpha = 1;
      for (let e = 0; e < 2; e++) for (let i = 0; i < (RUNGS - 1) * 6; i++) line(at(i / 6, e), at((i + 1) / 6, e), k.fill - i / 6 > 0.4 ? INK : "#D3CABE", mix(1.8, 1.5, B));
      if (k.faces > 0.02) {
        const face = (x, y, r, s, alpha, ring) => {
          g.globalAlpha = 1; g.beginPath(); g.arc(x, y, r + 2, 0, 7); g.fillStyle = ring; g.globalAlpha = alpha; g.fill();
          g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = s.tint; g.fill();
          if (s.img?.complete && s.img.naturalWidth) { const q = Math.min(s.img.naturalWidth, s.img.naturalHeight); g.save(); g.clip(); g.drawImage(s.img, (s.img.naturalWidth - q) / 2, (s.img.naturalHeight - q) / 2, q, q, x - r, y - r, r * 2, r * 2); g.restore(); }
          else if (r > 9) { g.fillStyle = "#4A4038"; g.font = `500 ${r * 0.66}px Jost, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(s.text, x, y + r * 0.04); }
          g.globalAlpha = 1;
        };
        const o = k.out * k.out * (3 - 2 * k.out), all = [];
        for (let n = 0; n < RUNGS * 2; n++) if (seatsRef.current[n]) all.push({ n, ...at(n >> 1, n & 1) });
        all.sort((a, b) => a.z - b.z).forEach(p => {
          const s = seatsRef.current[p.n], r = (20 + p.z * 5) * k.faces, alpha = 0.55 + (p.z + 1) * 0.225, star = STARS.indexOf(p.n);
          if (star < 0 || star >= top.length) { const a = alpha * (1 - k.out) * B; if (a > 0.02) face(p.x, p.y, r, s, a, "#F7F5F2"); return; }
          if (k.landed) return;   // the real card has taken over
          const slot = slots.current[star]?.getBoundingClientRect();
          if (!slot) { if (B > 0.1) face(p.x, p.y, r, s, alpha, "#F7F5F2"); return; }
          face(mix(p.x, slot.left + slot.width / 2 - box.left, o), mix(p.y, slot.top + slot.height / 2 - box.top, o), mix(r, slot.width / 2, o), s, mix(alpha, 1, o), o > 0.5 ? "#FFF" : "#F7F5F2");
        });
      }
      if (mode === "done" && !k.landed && k.out > 0.992) { k.landed = true; onLanded(); }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={canvas} aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 1, width: "100%", height: "100%", pointerEvents: "none" }} />;
}

// ── Your closest matches ──
function Matches({ me, top, shared, following, landed, slots, onToggle, onOpen, onFollowAll, onSeeAll, onDone }) {
  const [hero, ...rest] = top, small = window.innerHeight < 740, size = small ? 64 : 80;
  const left = top.filter(p => !following.has(p.user_id)).length, n = top.length;
  const brands = (p) => shared[p.user_id] || [];
  const why = (p) => p.reason_kind === "brand" && brands(p).length > 1 ? `${brands(p).length} brands in common` : p.reason;
  const list = brands(hero), more = list.length - 2;
  const both = hero.reason_kind === "brand" && list.length < 2 ? "" : list.length > 2 ? `You both own ${list.slice(0, 2).join(", ")} and ${more} more ${more === 1 ? "brand" : "brands"}` : list.length ? `You both own ${list.join(" and ")}` : "";
  const FollowBtn = ({ p, wide }) => { const on = following.has(p.user_id); return <button type="button" onClick={() => onToggle(p)} aria-pressed={on} aria-label={`${on ? "Following" : "Follow"} ${nameOf(p)}`} style={{ height: wide ? 48 : 44, width: wide ? "100%" : undefined, minWidth: 92, flexShrink: 0, padding: "0 18px", border: `1.5px solid ${on ? "#EFE8DE" : "#CFC6BA"}`, borderRadius: 24, background: on ? "#EFE8DE" : "#FFF", fontFamily: sans, fontSize: 16, color: INK, cursor: "pointer", transition: "background .25s, border-color .25s" }}>{on ? "Following" : "Follow"}</button>; };
  const heroOn = landed && following.has(hero.user_id), meName = me.displayName || me.username, slide = "transform .45s cubic-bezier(.34,1.4,.5,1), opacity .2s";
  return <>
    <h1 tabIndex={-1} data-dna-title className="dna-in" style={{ ...h1Style, animationDelay: ".55s", flexShrink: 0, textAlign: "center", margin: "2px 0 14px" }}>{n > 1 ? "Your closest matches" : "Your closest match"}</h1>
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, paddingBottom: 12 }}>
      <section aria-label={nameOf(hero)} className="dna-in" style={{ animationDelay: ".1s", flexShrink: 0, padding: small ? "16px 18px" : "22px 20px 18px", borderRadius: 28, background: "#FFF", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
        <div style={{ position: "relative", width: size, height: size }}>
          <span ref={el => { slots.current[0] = el; }} style={{ position: "absolute", inset: 0 }} />
          <span style={{ position: "absolute", inset: 0, opacity: heroOn ? 1 : 0, transform: heroOn ? `translateX(${size * 0.41}px)` : "translateX(0) scale(.5)", transition: slide }}><Face url={me.avatarUrl} name={meName} tint={INK} ink="#FFF" size={size} /></span>
          <span style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: "0 0 0 3px #FFF", opacity: landed ? 1 : 0, transform: heroOn ? `translateX(${-size * 0.41}px)` : "none", transition: "transform .45s cubic-bezier(.34,1.4,.5,1)" }}><Face url={hero.avatar_url} name={nameOf(hero)} tint={TINTS[hash(hero.user_id) % 5]} size={size} /></span>
        </div>
        <button type="button" onClick={() => onOpen(hero)} style={{ minHeight: 44, margin: "8px 0 0", padding: "4px 12px 0", border: "none", background: "none", ...serif, fontSize: 28, lineHeight: 1.1, color: INK, cursor: "pointer" }}>{nameOf(hero)}</button>
        <p style={{ margin: 0, fontSize: 16.5, lineHeight: 1.35 }}>{why(hero)}</p>
        {both && <p style={{ margin: "6px 0 0", maxWidth: 270, fontSize: 14.5, lineHeight: 1.4, color: GREY, textWrap: "balance" }}>{both}</p>}
        <div style={{ width: "100%", marginTop: 16 }}><FollowBtn p={hero} wide /></div>
      </section>
      {rest.map((p, i) => { const on = landed && following.has(p.user_id); return (
        <section key={p.user_id} aria-label={nameOf(p)} className="dna-in" style={{ animationDelay: `${0.2 + i * 0.08}s`, flexShrink: 0, minHeight: 86, boxSizing: "border-box", padding: "8px 14px 8px 18px", borderRadius: 24, background: "#FFF", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ position: "relative", width: 52, height: 52, flexShrink: 0 }}>
            <span ref={el => { slots.current[i + 1] = el; }} style={{ position: "absolute", inset: 0, opacity: landed ? 1 : 0 }}><Face url={p.avatar_url} name={nameOf(p)} tint={TINTS[hash(p.user_id) % 5]} size={52} /></span>
            <span style={{ position: "absolute", right: -5, bottom: -5, borderRadius: "50%", boxShadow: "0 0 0 2px #FFF", transform: on ? "scale(1)" : "scale(0)", transition: slide }}><Face url={me.avatarUrl} name={meName} tint={INK} ink="#FFF" size={22} /></span>
          </span>
          <button type="button" onClick={() => onOpen(p)} style={{ flex: 1, minWidth: 0, minHeight: 52, padding: 0, border: "none", background: "none", textAlign: "left", fontFamily: sans, color: INK, cursor: "pointer" }}>
            <span style={{ display: "block", ...serif, fontSize: 21, lineHeight: 1.15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(p)}</span>
            <span style={{ display: "block", marginTop: 2, fontSize: 14.5, lineHeight: 1.25, color: GREY }}>{why(p)}</span></button>
          <FollowBtn p={p} />
        </section>); })}
    </div>
    <div className="dna-in" style={{ flexShrink: 0, animationDelay: ".5s" }}>
      {left > 1 ? <Main onClick={onFollowAll}>{left === 3 ? "Follow all three" : left === n ? "Follow both" : `Follow the other ${left === 2 ? "two" : left}`}</Main> : <Main onClick={onDone}>Done</Main>}
      {left > 1 ? <Quiet onClick={onDone}>Not now</Quiet> : <Quiet onClick={onSeeAll}>See everyone like me</Quiet>}
    </div>
  </>;
}

// ── The flow ──
// Events say which question and what happened, never the answer.
export function BeautyDnaFlow({ user, ui, via = "feed", onSaved, onClose, onDiscover }) {
  const [started] = useState(user);
  const [v, setV] = useState(() => ({
    skinType: real(user.skinType), undertone: real(user.undertone), skinTone: user.skinTone || null, shade: user.shade || null, skinTonePublic: !!user.skinTonePublic, skinToneConsentAt: user.skinToneConsentAt || null,
    hairType: user.hairType || null, hairSubtype: user.hairSubtype || null, hairPorosity: user.hairPorosity || null, hairColor: user.hairColor || null, scalpType: user.scalpType || null }));
  const latest = useRef(v), dirty = useRef(false), toneChanged = useRef(false), moving = useRef(false), opened = useRef(false), timers = useRef([]), run = useRef(0);
  const [step, setStep] = useState("shade");
  const [mode, setMode] = useState("ask");          // ask → load → done, or message
  const [message, setMessage] = useState(null);     // none | failed | unsaved
  const [slow, setSlow] = useState(false);
  const [mine, setMine] = useState(null);
  const [choice, setChoice] = useState(null);
  const [words, setWords] = useState(!!v.skinTone && !v.shade);
  const [sheet, setSheet] = useState(null);         // { first? }
  const [people, setPeople] = useState(null);
  const [shared, setShared] = useState({});
  const [following, setFollowing] = useState(() => new Set());
  const [landed, setLanded] = useState(false);
  const [word, setWord] = useState(0);
  const slots = useRef([]), header = useRef(null), root = useRef(null);
  const top = useMemo(() => people ? pickTop(people) : [], [people]);
  const log = (name, q) => ui.logEvent?.(name, { via, step: q });

  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; if (!opened.current) { opened.current = true; log("dna_opened"); } return () => { document.body.style.overflow = prev; run.current++; timers.current.forEach(clearTimeout); }; }, []);
  useEffect(() => { let live = true; myShades(user.id).then(r => { if (live) setMine(r); }, () => { if (live) setMine([]); }); return () => { live = false; }; }, []);
  useEffect(() => { root.current?.querySelector("[data-dna-title]")?.focus({ preventScroll: true }); }, [step, mode]);

  const set = (patch) => { latest.current = { ...latest.current, ...patch }; dirty.current = true; setV(latest.current); };
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
  const steps = stepsFor(started, v), at = steps.indexOf(step);
  const advance = () => { moving.current = false; const list = stepsFor(started, latest.current), i = list.indexOf(step); if (list[i + 1]) setStep(list[i + 1]); else finish(); };
  const answer = (q, val) => {
    if (moving.current) return; moving.current = true;
    set({ [q.field]: val, ...(q.field === "hairType" && val !== latest.current.hairType ? { hairSubtype: null } : {}) });
    log("dna_answered", step); later(advance, 620);
  };
  const useShade = () => {
    set(choice.shade ? { shade: choice.shade } : { skinTone: choice.tone, shade: null });
    toneChanged.current = true; setChoice(null); log("dna_answered", "shade"); advance();
  };
  const skip = () => { if (moving.current) return; setChoice(null); if (!answered) log("dna_skipped", step); advance(); };
  const answered = step === "shade" ? !!(v.shade || v.skinTone) : !!v[QUESTIONS[step].field];

  const save = async () => {
    if (!dirty.current) return true;
    const patch = await saveAnswers(user.id, latest.current, toneChanged.current).catch(() => null);
    if (!patch) return false;
    dirty.current = false; toneChanged.current = false; onSaved(patch); return true;
  };
  const leave = async () => { log("dna_left", step); const pending = dirty.current; onClose(); if (pending && !await save()) ui.toastError(); };   // closing early keeps what you answered
  const finish = async () => {
    const id = ++run.current, live = () => run.current === id, wait = (ms) => new Promise(r => setTimeout(r, ms));
    setMode("load"); setMessage(null); setSlow(false); setPeople(null); setLanded(false); setWord(0);
    const min = wait(isCalm() ? 900 : 3600);
    const tick = setInterval(() => { if (live()) setWord(w => w + 1); else clearInterval(tick); }, 1000);
    const slowTimer = setTimeout(() => { if (live()) setSlow(true); }, 6500);
    const end = () => { clearInterval(tick); clearTimeout(slowTimer); };
    const say = (m) => { end(); if (live()) { setMessage(m); setMode("message"); } };
    if (!await save()) { await min; return say("unsaved"); }
    let found, brands = {};
    try {
      found = await Promise.race([loadMatches(user.id, latest.current), wait(15000).then(() => { throw new Error("timed out"); })]);
      if (!live()) return end();
      setPeople(found);
      const ids = pickTop(found).map(p => p.user_id);
      if (ids.length) brands = await Promise.race([sharedBrands(user.id, ids), wait(4000).then(() => ({}))]).catch(() => ({}));
    } catch (e) { console.warn("[dna matches]", e?.message); if (live()) log("dna_failed"); await min; return say("failed"); }
    await min; if (!live()) return end();
    const best = pickTop(found);
    if (!best.length) { log("dna_no_match"); return say("none"); }
    end(); setShared(brands); setFollowing(new Set(best.filter(p => p.is_following).map(p => p.user_id))); setMode("done"); log("dna_matched");
  };

  const follow = async (p, on) => {
    const flip = (x) => setFollowing(prev => { const s = new Set(prev); x ? s.add(p.user_id) : s.delete(p.user_id); return s; });
    flip(on); if (on) log("dna_followed");
    if (DNA_PREVIEW) return;   // previews don't change who you follow
    const { error } = on ? await supabase.from("follows").insert({ follower_id: user.id, following_id: p.user_id })
      : await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", p.user_id);
    if (error && error.code !== "23505") { flip(!on); ui.toastError(on ? "Couldn't follow. Try again" : "Couldn't unfollow. Try again"); return; }
    ui.followsChanged?.();
  };
  const followAll = () => top.filter(p => !following.has(p.user_id)).forEach((p, i) => later(() => follow(p, true), i * 140));
  const seeAll = () => { onClose(); onDiscover(); };

  const cap = (s) => s && s[0].toUpperCase() + s.slice(1);
  const about = [v.hairSubtype ? `${v.hairSubtype.toUpperCase()} hair` : v.hairType && `${v.hairType} hair`, real(v.skinType) && `${v.skinType} skin`, real(v.undertone) && `${cap(v.undertone)} undertone`, "Your brands"].filter(Boolean);
  const q = QUESTIONS[step];
  const TEXT = {
    none: ["You're one of the first", "Nobody close yet. New people join every week."],
    failed: ["Your matches didn't load", "Your answers are saved."],
    unsaved: ["That didn't save", "Check your connection and try again."],
  };
  return createPortal(
    <div ref={root} className="dna-flow" role="dialog" aria-modal="true" aria-label="Update your Beauty DNA" style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10010, background: "#F7F5F2", color: INK, fontFamily: sans }}>
      <style>{CSS}</style>
      <div style={{ position: "relative", maxWidth: 480, height: "100%", margin: "0 auto", overflow: "hidden", display: "flex", flexDirection: "column", boxSizing: "border-box", padding: "calc(14px + env(safe-area-inset-top)) 20px calc(16px + env(safe-area-inset-bottom))" }}>
        <Strand fill={progress(v)} mode={mode} people={people} top={top} slots={slots} header={header} onLanded={() => setLanded(true)} />
        <div ref={header} style={{ position: "relative", zIndex: 2, height: 44, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {mode === "ask" && <>
            <BackButton onClick={at > 0 ? () => { if (!moving.current) { setChoice(null); setStep(steps[at - 1]); } } : leave} label={at > 0 ? "Back" : "Close"} />
            <button type="button" onClick={skip} style={{ height: 44, minWidth: 44, marginRight: -8, padding: "0 8px", border: "none", background: "none", fontFamily: sans, fontSize: 16, color: GREY, cursor: "pointer" }}>{answered && !choice ? "Next" : "Skip"}</button></>}
        </div>
        {mode === "ask" && <div key={step} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <h1 tabIndex={-1} data-dna-title className="dna-in" style={{ ...h1Style, flexShrink: 0, minHeight: step === "shade" ? 48 : 68, display: "flex", alignItems: "center", margin: step === "shade" ? "10px 0 0" : "10px 0 14px" }}>{step === "shade" ? (words ? "Which word fits you?" : "Which shade matches you?") : q.title(v)}</h1>
          {step === "shade"
            ? <ShadeStep words={words} setWords={setWords} mine={mine} v={v} choice={choice} setChoice={setChoice} onSearch={() => setSheet({})} onAddShade={p => setSheet({ first: p })} onUse={useShade} onRemove={() => { set({ skinTone: null, shade: null, skinTonePublic: false, skinToneConsentAt: null }); toneChanged.current = true; }} />
            : <Question q={q} v={v} onPick={val => answer(q, val)} />}
          {DNA_PREVIEW && <p style={{ flexShrink: 0, margin: "10px 0 0", textAlign: "center", fontSize: 12.5, color: "#7A5F3A" }}>Preview: stays on this device</p>}
        </div>}
        {mode === "load" && <>
          <h1 tabIndex={-1} data-dna-title role="status" key={String(slow)} className="dna-in" style={{ ...h1Style, marginTop: "7vh", textAlign: "center", fontSize: 34 }}>{slow ? "Still looking" : "Finding your people"}</h1>
          <p key={word % about.length} aria-hidden="true" className="dna-in" style={{ position: "absolute", left: 0, right: 0, top: "74%", margin: 0, textAlign: "center", fontSize: 18, color: GREY }}>{about[word % about.length]}</p></>}
        {mode === "done" && <Matches me={user} top={top} shared={shared} following={following} landed={landed} slots={slots} onToggle={p => follow(p, !following.has(p.user_id))} onOpen={p => { onClose(); ui.openProfile(p.user_id); }} onFollowAll={followAll} onSeeAll={seeAll} onDone={onClose} />}
        {mode === "message" && <>
          <div className="dna-in" style={{ position: "absolute", left: 20, right: 20, top: "58%", textAlign: "center" }}><h1 tabIndex={-1} data-dna-title style={h1Style}>{TEXT[message][0]}</h1><p style={{ margin: "10px 0 0", fontSize: 16.5, lineHeight: 1.45, color: GREY }}>{TEXT[message][1]}</p></div>
          <div style={{ position: "relative", zIndex: 2, marginTop: "auto" }}>{message === "none" ? <Main onClick={seeAll}>Look around</Main> : <Main onClick={finish}>Try again</Main>}<Quiet onClick={onClose}>{message === "unsaved" ? "Close" : "Done"}</Quiet></div></>}
        {DNA_PREVIEW && (mode === "done" || mode === "message") && <button type="button" onClick={() => window.location.replace(RESET_URL)} style={{ position: "relative", zIndex: 2, flexShrink: 0, minHeight: 44, marginBottom: -12, border: "none", background: "none", fontFamily: sans, fontSize: 13.5, color: "#7A5F3A", cursor: "pointer" }}>Preview only: start over</button>}
        {sheet && <ShadeSheet mine={mine} first={sheet.first} ui={ui} onClose={() => setSheet(null)} onPick={s => { setChoice({ shade: s }); setSheet(null); }} />}
      </div>
    </div>, document.body);
}

// ── Edit profile: choose whether the word shows on your cabinet (off unless you turn it on) ──
export function SkinToneVisibility({ user, onSaved, toastError }) {
  const [busy, setBusy] = useState(false);
  if (!user?.skinTone) return null;
  const change = async (show) => {
    setBusy(true);
    let ok = true;
    if (DNA_PREVIEW) { try { localStorage.setItem(localKey(user.id), JSON.stringify({ ...readLocal(user.id), skinTonePublic: show })); } catch {} }
    else ok = await saveTone(user, show);
    setBusy(false);
    ok ? onSaved({ skinTonePublic: show }) : toastError();
  };
  return <label style={{ minHeight: 56, padding: "0 16px 0 60px", borderTop: "1px solid #F0EBE4", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, fontFamily: sans, fontSize: 15, cursor: "pointer" }}>Show my skin tone on my cabinet
    <input type="checkbox" checked={!!user.skinTonePublic} disabled={busy} onChange={e => change(e.target.checked)} style={{ width: 24, height: 24, accentColor: INK, flexShrink: 0 }} /></label>;
}

// ── Feed card ──
const snoozeKey = (id) => `cabinet_dna_new_later_${id}`;
export const showNewDnaCard = (u) => {
  if (!u?.extrasLoaded || answeredNewDna(u)) return false;
  try { return Number(localStorage.getItem(snoozeKey(u.id)) || 0) < Date.now(); } catch { return true; }
};
const cardSeen = new Set();   // count the card once per visit
export function NewDnaCard({ user, onOpen, onLater, logEvent }) {
  useEffect(() => { if (!cardSeen.has(user.id)) { cardSeen.add(user.id); logEvent?.("dna_shown", { via: "feed" }); } }, []);
  const later = () => { try { localStorage.setItem(snoozeKey(user.id), String(Date.now() + 7 * 864e5)); } catch {} logEvent?.("dna_later", { via: "feed" }); onLater(); };
  return (
    <section aria-labelledby="new-dna-title" style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 20, padding: 18, marginBottom: 12, fontFamily: sans, color: "#1A1A1A" }}>
      <h2 id="new-dna-title" style={{ margin: 0, ...serif, fontSize: 25, lineHeight: 1.08 }}>Your Beauty DNA has new questions</h2>
      <p style={{ margin: "8px 0 14px", fontSize: 14.5, lineHeight: 1.45, color: GREY }}>A few taps, then meet your closest matches.</p>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <button onClick={onOpen} style={{ minHeight: 44, padding: "0 20px", border: "none", borderRadius: 22, background: "#1A1A1A", color: "#FFF", fontFamily: sans, fontSize: 15, cursor: "pointer" }}>Update mine</button>
        <button onClick={later} style={{ minHeight: 44, padding: 0, border: "none", background: "none", color: GREY, fontFamily: sans, fontSize: 15, cursor: "pointer" }}>Later</button>
      </div>
    </section>
  );
}
