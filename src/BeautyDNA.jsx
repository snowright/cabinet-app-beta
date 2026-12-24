// Beauty DNA (Dec 23): the same flow for new and existing members. Shade, skin, pattern, hair, what you're working on,
// then the strand becomes the loading moment and your closest matches step off it. Existing members only see what we don't know yet.
// Order matters when this ships: run supabase/migrations/20261223_beauty_dna_barometer.sql BEFORE merging.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./lib/supabase";
import { previewMatches } from "./lib/dnaPreview";

// Preview links share the live database, so there nothing in this flow is written to it: answers stay on this device.
export const DNA_PREVIEW = /\.vercel\.app$|^localhost$|^127\.0\.0\.1$/.test(window.location.hostname);
export const DNA_EXTRA_COLS = DNA_PREVIEW ? "" : ", shade_consent_at, foundation_shade, hair_porosity, hair_color, scalp_type, foundation_line:product_lines!profiles_foundation_line_id_fkey ( id, name, brands ( name ) )";
// Preview: opening the app with ?dna=reset clears this device's test answers, so the flow can be run again from the start
const RESET_URL = "/?dna=reset";
const askedFor = new URLSearchParams(window.location.search).get("dna");
// ?dna=start opens the questions (for a text or a push). ?dna=signup, previews only, walks through signup without saving anything.
if (askedFor === "start" || (askedFor === "signup" && DNA_PREVIEW)) {
  try { sessionStorage.setItem("cabinet_dna_start", askedFor); } catch {}   // kept through signing in
  window.history.replaceState(null, "", "/");
}
export const takeDnaStart = () => { try { const v = sessionStorage.getItem("cabinet_dna_start"); sessionStorage.removeItem("cabinet_dna_start"); return v; } catch { return null; } };
if (askedFor === "reset" && DNA_PREVIEW) {
  try { Object.keys(localStorage).filter(k => k.startsWith("cabinet_dna_preview_") || k.startsWith("cabinet_dna_new_later_") || k.startsWith("cabinet_dna_bell_")).forEach(k => localStorage.removeItem(k)); } catch {}
  window.history.replaceState(null, "", "/");
}
const localKey = (id) => `cabinet_dna_preview_${id}`;
const readLocal = (id) => { try { return JSON.parse(localStorage.getItem(localKey(id)) || "{}"); } catch { return {}; } };
export const dnaExtras = (d, userId) => DNA_PREVIEW ? readLocal(userId) : {
  shadeConsentAt: d.shade_consent_at || null,
  shade: d.foundation_line && d.foundation_shade ? { lineId: d.foundation_line.id, name: d.foundation_line.name, brand: d.foundation_line.brands?.name || "", shade: d.foundation_shade } : null,
  hairPorosity: d.hair_porosity || null, hairColor: d.hair_color || null, scalpType: d.scalp_type || null,
};
export const answeredNewDna = (u) => !!(u?.shade || u?.hairPorosity || u?.hairColor || u?.scalpType);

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
@keyframes dnaFade{from{opacity:0}}
@media (prefers-reduced-motion: reduce){.dna-flow *{transition-property:opacity,background-color,border-color!important;animation:none!important}.dna-flow .dna-in,.dna-flow .dna-up{animation:dnaFade .6s ease backwards!important}.dna-flow .dna-sk{animation:dnaSk 1.6s ease infinite!important}}`;

// ── Drawings: one hair, one drop, one job each ──
const S = { fill: "none", stroke: INK, strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" };
const Art = ({ children, crop }) => <svg viewBox={crop || "0 0 214 120"} aria-hidden="true" style={crop ? { width: "100%", flex: "1 1 0", minHeight: 0, maxHeight: 76 } : { flex: "0 1 214px", minWidth: 0, height: "100%", maxHeight: 120 }}>{children}</svg>;
const HAIR = "M8 74 C 52 58, 96 90, 140 72 S 196 66, 206 70";
const Water = ({ drop, soak }) => <Art crop="56 18 112 84">
  {soak && <path className={soak} d="M66 73 C 88 78, 108 84, 156 69" {...S} stroke="#8FA9B5" strokeWidth="7" pathLength="1" />}
  <path d={HAIR} {...S} /><path className={drop} d="M112 40 C 104 52, 100 58, 100 64 A 12 12 0 0 0 124 64 C 124 58, 120 52, 112 40 Z" fill="#8FA9B5" /></Art>;
const wave = (y) => `M10 ${y} C 50 ${y - 18}, 88 ${y + 18}, 128 ${y} S 188 ${y - 8}, 204 ${y}`;
const Lengths = ({ over }) => <Art crop="14 14 124 92">{[38, 60, 82].map((y, i) => <g key={y}><path d={wave(y)} {...S} />{over && <path className="dna-paint" style={{ animationDelay: `${0.3 + i * 0.12}s` }} d={wave(y)} {...S} stroke={over} strokeWidth="4" pathLength="1" />}</g>)}</Art>;
const Scalp = ({ kind }) => <Art crop="52 10 112 88">
  <path d="M10 92 Q 107 58 204 92" {...S} />
  {[[42, 82, -5], [75, 77, -3], [107, 75, 2], [139, 77, 4], [172, 82, 6]].map(([x, y, d]) => <path key={x} d={`M${x} ${y} c ${d * 2 - 9} -14, ${d * 2 + 11} -22, ${d * 2} -36 s ${d - 9} -16, ${d + 3} -30`} {...S} strokeWidth="2" />)}
  {kind === "dry" && [[56, 64], [90, 60], [122, 62], [155, 64]].map(([x, y], i) => <g key={x} className="dna-flake" style={{ animationDelay: `${i * 0.2}s` }}><rect x={x} y={y} width="11" height="6" rx="1.5" transform={`rotate(${(x % 3) * 14 - 12} ${x} ${y})`} fill="#B9A78F" /></g>)}
  {kind === "oily" && [[58, 73], [91, 69], [123, 69], [156, 73]].map(([x, y], i) => <circle key={x} className="dna-pop" style={{ animationDelay: `${0.2 + i * 0.15}s` }} cx={x} cy={y} r="6" fill="#D9BE86" />)}</Art>;
const strand = (turns, a, b) => Array.from({ length: 181 }, (_, i) => { const t = i / 180, q = t * turns * 2 * Math.PI; return `${i ? "L" : "M"}${(14 + 186 * t - a * Math.sin(q)).toFixed(1)} ${(60 - b * Math.cos(q)).toFixed(1)}`; }).join(" ");
const Curl = ({ of: [turns, a, b], small }) => <Art crop={small && "4 14 206 92"}><path d={strand(turns, a, b)} {...S} strokeWidth={small ? 4.5 : 2.5} /></Art>;
const PATTERN = { Straight: [1, 0, 0], Wavy: [2.5, 0, 13], Curly: [6, 11, 18], Coily: [11, 9, 13] };
const EXACT = { Wavy: ["2", [[1.5, 0, 9], [2.5, 0, 13], [3.5, 2, 17]]], Curly: ["3", [[4, 10, 22], [6, 11, 18], [8, 10, 15]]], Coily: ["4", [[9, 9, 14], [12, 6, 12], [15, 4, 10]]] };

// ── The questions ──
const FIELDS = { skinType: "type", undertone: "under", hairType: "pattern", hairSubtype: "exact", hairPorosity: "water", hairColor: "color", scalpType: "scalp" };   // field → its name in events
const SKIN_ROWS = [["skinType", "Mostly", ["Normal", "Dry", "Oily", "Combination", "Sensitive"].map(x => [x, x])], ["undertone", "Undertone", [["Cool", "cool"], ["Neutral", "neutral"], ["Warm", "warm"], ["Olive", "olive"]]]];
const HAIR_ROWS = [
  ["hairPorosity", "When it gets wet, water…", [["Sits on top", "low", <Water drop="dna-sit" />], ["Sinks in", "medium", <Water drop="dna-sink" soak="dna-slow" />], ["Soaks right in", "high", <Water drop="dna-gone" soak="dna-fast" />]]],
  ["hairColor", "Color", [["Natural", "natural", <Lengths />], ["Colored", "colored", <Lengths over="#A4573F" />], ["Bleached", "bleached", <Lengths over="#D9BE86" />]]],
  ["scalpType", "Scalp, a few days after wash day", [["Dry", "dry", <Scalp kind="dry" />], ["Just fine", "balanced", <Scalp />], ["Oily", "oily", <Scalp kind="oily" />]]],
];
const CONCERNS = [["Acne"], ["Dryness"], ["Dark spots", "Hyperpigmentation"], ["Fine lines"], ["Redness"], ["Sensitivity"], ["Texture", "Uneven texture"], ["Pores"]].map(([a, b]) => [a, b || a]);   // label, saved value
const GOALS = ["Definition", "Moisture", "Less frizz", "Volume", "Heat protection", "Color care", "Protective styles"].map(x => [x, x]);
const TITLES = { skin: "What's your skin like?", pattern: "What's your hair pattern?", hair: "What's your hair like?", work: "Working on anything?" };
// New members see all five screens. Existing members see shade and hair, plus any basics they skipped.
const skinRows = (user, signup) => signup ? SKIN_ROWS : SKIN_ROWS.filter(([f]) => !real(user[f]));
const stepsFor = (user, signup) => ["shade", skinRows(user, signup).length && "skin", (signup || !user.hairType) && "pattern", "hair", signup && "work"].filter(Boolean);
const COUNT = ["", "One quick question", "Two quick questions", "Three quick questions", "Four quick questions", "Five quick questions"];
export const dnaAsk = (user) => ({ title: "See who your closest matches are", sub: `${COUNT[stepsFor(user, false).length]} first` });   // same words in the Feed, the bell and the push
const START = 3 / 14;   // signup: the first three products already light the first rungs
const progress = (v, signup) => {
  const n = [v.shade, real(v.skinType), real(v.undertone), v.hairType, v.hairPorosity, v.hairColor, v.scalpType, ...(signup ? [v.concerns.length || v.goals.length] : [])], p = n.filter(Boolean).length / n.length;
  return signup ? START + (1 - START) * p : p;
};

const tileLook = (on) => ({ border: `1.5px solid ${on ? "#8B7760" : "#FFF"}`, background: on ? "#EFE8DE" : "#FFF", borderRadius: 24, color: INK, cursor: "pointer" });
const Label = ({ children }) => <h2 style={{ flexShrink: 0, margin: 0, fontSize: 15, fontWeight: 400, lineHeight: 1.3, color: GREY }}>{children}</h2>;
const Private = ({ children = "Only you see this" }) => <p style={{ flexShrink: 0, margin: "2px 0 18px", display: "flex", alignItems: "center", gap: 7, fontSize: 15, color: GREY }}>
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke={GREY} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" /><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" /></svg>{children}</p>;
// What people agree to, next to the button that says yes. Keep it true: change the words here if what we do changes.
const Small = ({ children }) => <p style={{ flexShrink: 0, margin: "8px 0 12px", fontSize: 12.5, lineHeight: 1.45, color: GREY }}>{children}</p>;
const FADE = "linear-gradient(#000 calc(100% - 22px), transparent)";   // soft edge, so a list that scrolls looks like it does
const Body = ({ children, gap = 10 }) => <div style={{ flex: 1, minHeight: 0, overflowY: "auto", margin: "0 -4px", padding: "0 4px 22px", display: "flex", flexDirection: "column", gap, WebkitMaskImage: FADE, maskImage: FADE }}>{children}</div>;
function WordTiles({ options, value, onPick, height = 88, dim }) {
  return <div style={{ flexShrink: 0, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
    {options.map(([label, val], i) => <button key={val} type="button" aria-pressed={value === val} onClick={() => onPick(val)} className="dna-card dna-in" style={{ ...tileLook(value === val), opacity: dim && value && value !== val ? 0.5 : 1, animationDelay: `${i * 0.03}s`, height, padding: 0, ...serif, fontSize: 23 }}>{label}</button>)}
  </div>;
}
const SkinStep = ({ rows, v, onPick }) => <Body>{rows.map(([field, label, options], i) => <div key={field} role="group" aria-label={label} style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 10, marginTop: i ? 16 : 0 }}><Label>{label}</Label><WordTiles options={options} value={v[field]} onPick={x => onPick(field, x)} height="clamp(54px, 8.6vh, 72px)" dim /></div>)}</Body>;
const HairStep = ({ v, onPick }) => <><Body gap={8}>{HAIR_ROWS.map(([field, label, options], i) => <div key={field} role="group" aria-label={label} style={{ flex: "1 1 0", minHeight: 122, maxHeight: 158, display: "flex", flexDirection: "column", gap: 8, marginTop: i ? 8 : 0 }}><Label>{label}</Label>
  <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>{options.map(([text, val, art], k) => { const on = v[field] === val; return (
    <button key={val} type="button" aria-pressed={on} onClick={() => onPick(field, val)} className="dna-card dna-in" style={{ ...tileLook(on), borderRadius: 22, opacity: v[field] && !on ? 0.5 : 1, animationDelay: `${(i + k) * 0.04}s`, minHeight: 0, padding: "4px 7px 8px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, overflow: "hidden", fontFamily: sans, fontSize: 15.5, lineHeight: 1.2 }}>{art}{text}</button>); })}</div></div>)}</Body>
  <Small>Other members can't see these. We save them to help find people like you. Change them anytime in Edit profile.</Small></>;
// The pattern you tap opens to show the exact one, so it's one screen instead of two
const PatternStep = ({ v, onPick }) => <Body gap={12}>{Object.keys(PATTERN).map((name, i) => { const on = v.hairType === name, exact = on && EXACT[name]; return (
  <div key={name} className="dna-card dna-in" style={{ ...tileLook(on), flexShrink: 0, overflow: "hidden", animationDelay: `${i * 0.05}s` }}>
    <button type="button" aria-pressed={on} aria-expanded={EXACT[name] ? !!exact : undefined} onClick={() => onPick("hairType", name)} style={{ width: "100%", height: EXACT[v.hairType] ? "min(92px, 10.5vh)" : "min(134px, 15vh)", padding: "0 14px 0 22px", border: "none", background: "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, textAlign: "left", fontFamily: sans, fontSize: 18, color: INK, cursor: "pointer", transition: "height .35s cubic-bezier(.22,1,.36,1)" }}><span style={{ width: 90, flexShrink: 0 }}>{name}</span><Curl of={PATTERN[name]} /></button>
    {exact && <div role="group" aria-label={`Exact pattern, ${name}`} className="dna-in" style={{ padding: "0 12px 12px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
      {exact[1].map((shape, k) => { const val = exact[0] + "abc"[k], sel = v.hairSubtype === val; return <button key={val} type="button" aria-pressed={sel} onClick={() => onPick("hairSubtype", val)} style={{ height: "min(108px, 13vh)", padding: "6px 6px 8px", border: `1.5px solid ${sel ? "#8B7760" : "#F9F6F1"}`, borderRadius: 16, background: sel ? "#FFF" : "#F9F6F1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, fontFamily: sans, fontSize: 17, color: INK, cursor: "pointer" }}><Curl of={shape} small />{val.toUpperCase()}</button>; })}</div>}
  </div>); })}</Body>;
const Chips = ({ label, options, picked, max, onChange }) => <div role="group" aria-label={label} style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}><Label>{label}</Label>
  <div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>{options.map(([text, val], i) => { const on = picked.includes(val), full = !on && max && picked.length >= max; return (
    <button key={val} type="button" aria-pressed={on} disabled={full} onClick={() => onChange(on ? picked.filter(x => x !== val) : [...picked, val])} className="dna-card dna-in" style={{ ...tileLook(on), borderRadius: 26, opacity: full ? 0.45 : 1, animationDelay: `${i * 0.02}s`, height: 45, padding: "0 16px", ...serif, fontSize: 20 }}>{text}</button>); })}</div></div>;
const WorkStep = ({ v, onChange, onUse }) => <><Private /><Body gap={18}>
  <Chips label="Skin, up to three" options={CONCERNS} picked={v.concerns} max={3} onChange={concerns => onChange({ concerns })} />
  <Chips label="Hair" options={GOALS} picked={v.goals} onChange={goals => onChange({ goals })} /></Body>
  <Small>When you tap “Match me on these,” you agree we can save your skin concerns and hair goals and use them to suggest people like you. Skin concerns can be health information, so we keep them private: other members can't see them, and we never sell them or share them with brands. Change or delete them anytime in Edit profile.</Small>
  {!!(v.concerns.length || v.goals.length) && <div className="dna-up" style={{ flexShrink: 0 }}><Main onClick={onUse}>Match me on these</Main></div>}</>;

// ── Saving: everything answered goes in together ──
async function saveAnswers(userId, v, shadeChanged, work) {
  const patch = { skinType: v.skinType, undertone: v.undertone || "unknown", hairType: v.hairType, hairSubtype: v.hairSubtype, hairPorosity: v.hairPorosity, hairColor: v.hairColor, scalpType: v.scalpType };
  if (shadeChanged) Object.assign(patch, { shade: v.shade, shadeConsentAt: v.shade ? v.shadeConsentAt || new Date().toISOString() : null });
  if (work) Object.assign(patch, { skinConcerns: v.concerns, hairGoals: v.goals, ...(v.concerns.length && { concernsConsentAt: new Date().toISOString() }) });
  if (DNA_PREVIEW) { try { localStorage.setItem(localKey(userId), JSON.stringify({ ...readLocal(userId), ...patch })); } catch {} return patch; }
  const { error } = await supabase.from("profiles").update({ ...(work && { skin_concerns: v.concerns, hair_goals: v.goals }), skin_type: patch.skinType, undertone: patch.undertone, hair_type: patch.hairType, hair_subtype: patch.hairSubtype, hair_porosity: patch.hairPorosity, hair_color: patch.hairColor, scalp_type: patch.scalpType }).eq("id", userId);
  if (error) { console.warn("[dna]", error.message); return null; }
  if (shadeChanged) {
    const { error: e1 } = await supabase.rpc("save_shade", { p_line: v.shade?.lineId || null, p_shade: v.shade?.shade || null, p_consent: !!v.shade });
    if (e1) { console.warn("[shade]", e1.message); return null; }
  }
  if (work && v.concerns.length) {   // "Match me on these" under "Only you see this" is the yes; the server stamps when
    const { error: e2 } = await supabase.rpc("record_consent", { p_terms_version: null, p_concerns: true });
    if (e2) { console.warn("[concerns consent]", e2.message); return null; }
  }
  return patch;
}
async function loadMatches(userId, v, brands) {
  if (DNA_PREVIEW) return previewMatches(userId, v, brands);
  const { data, error } = await supabase.rpc("cabinets_like_mine", { p_limit: 500 });
  if (error) throw error;
  return data || [];
}
// Brands you share with each top match, the ones they own most of first
async function sharedBrands(userId, ids, brands) {
  const { data, error } = await supabase.from("user_products").select("user_id, products ( product_lines ( brands ( name ) ) )").in("user_id", [userId, ...ids]).is("deleted_at", null).neq("status", "discontinued").limit(1000);
  if (error) throw error;
  const by = {};
  (data || []).forEach(r => { const b = r.products?.product_lines?.brands?.name; if (b) { const m = (by[r.user_id] ||= {}); m[b] = (m[b] || 0) + 1; } });
  if (brands) by[userId] = Object.fromEntries(brands.map(b => [b, 1]));   // signup walk-through: the shelf only exists on this screen
  return Object.fromEntries(ids.map(id => [id, Object.keys(by[id] || {}).filter(b => by[userId]?.[b]).sort((a, b) => by[id][b] - by[id][a] || a.localeCompare(b))]));
}
// New people first, then people you already follow, so the screen is never thin. The founder is always suggested at signup,
// but last and in her own words, never as a "closest match". Your inviter is followed for you, so they get a line instead.
const pickTop = (people, signup) => {
  const good = people.filter(p => p.reason_kind !== "other" && p.product_count >= 3 && !(signup && (p.is_inviter || p.is_featured)));
  const known = (p) => p.is_inviter || p.is_featured;   // the list puts them first; that isn't the same as being a close match
  const fresh = good.filter(p => !p.is_following), best = [...fresh.filter(p => !known(p)), ...fresh.filter(known), ...good.filter(p => p.is_following)], founder = signup && people.find(p => p.is_featured && !p.is_inviter && !p.is_following);
  return founder && best.length ? [...best.slice(0, 2), { ...founder, reason: founder.featured_note || founder.reason, reason_kind: "featured" }] : best.slice(0, 3);
};

// ── Your foundations and concealers ──
const CORRECTOR = /correct/i;   // correctors are peach or green on purpose, so they say nothing about skin tone
async function myShades(userId, added) {
  if (added && !added.length) return [];
  const { data, error } = added ? await supabase.from("products").select("id, product_lines ( id, name, category, brands ( name ) )").in("id", added.map(p => p.id)).then(r => ({ ...r, data: (r.data || []).map(p => ({ id: p.id, shade: added.find(a => a.id === p.id)?.shade || null, products: p })) }))
    : await supabase.from("user_products").select("id, shade, products ( id, product_lines ( id, name, category, brands ( name ) ) )").eq("user_id", userId).is("deleted_at", null).neq("status", "discontinued");
  if (error) { console.warn("[my shades]", error.message); return []; }
  return (data || []).map(r => ({ key: r.id, id: r.products?.id, shade: r.shade, lineId: r.products?.product_lines?.id, name: r.products?.product_lines?.name || "", brand: r.products?.product_lines?.brands?.name || "", category: r.products?.product_lines?.category }))
    .filter(p => p.lineId && p.category === "makeup" && COMPLEXION.test(p.name) && !CORRECTOR.test(p.name)).sort((a, b) => !!b.shade - !!a.shade);
}
const sameShade = (a, b) => !!a && !!b && a.lineId === b.lineId && a.shade === b.shade;
// Every shade we know for a product line. Most lines have few or none yet, so typing always works and is never a dead end.
const shadeLists = new Map();
const tidy = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
async function knownShades(p) {
  let lineId = p.lineId;
  if (!lineId) { const { data, error } = await supabase.from("products").select("product_line_id").eq("id", p.id).maybeSingle(); if (error) throw error; lineId = data?.product_line_id; }
  if (!lineId) throw new Error("no product line");
  if (!shadeLists.has(lineId)) {
    const { data, error } = await supabase.from("products").select("metadata, product_shades ( name, status )").eq("product_line_id", lineId);
    if (error) throw error;
    const out = new Map();
    (data || []).forEach(x => [...(x.metadata?.shades || []), ...(x.product_shades || []).filter(y => y.status === "found")].forEach(y => { if (y?.name && !out.has(tidy(y.name))) out.set(tidy(y.name), y.name); }));
    shadeLists.set(lineId, [...out.values()]);
  }
  return { lineId, shades: shadeLists.get(lineId) };
}
// Type it as it's written on the product; anything we already know narrows as you type
function ShadeEntry({ p, onPick }) {
  const [known, setKnown] = useState(null), [text, setText] = useState(""), [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); setKnown(null); return knownShades(p).then(setKnown, e => { console.warn("[shades]", e?.message); setFailed(true); }); };
  const box = useRef(null);
  useEffect(() => { load(); }, [p.id, p.lineId]);
  useEffect(() => { if (known) box.current?.scrollIntoView({ block: "nearest", behavior: isCalm() ? "auto" : "smooth" }); }, [known]);   // small phones and the keyboard
  const typed = text.trim(), shades = known?.shades || [], hits = shades.filter(x => !tidy(typed) || tidy(x).includes(tidy(typed))).slice(0, 60);
  const use = (shade) => { const name = shade.slice(0, 60); if (known && tidy(name)) onPick({ lineId: known.lineId, name: p.name, brand: p.brand, shade: shades.find(x => tidy(x) === tidy(name)) || name }); };   // same spelling as ours when we have it
  if (failed) return <div style={{ fontSize: 15, lineHeight: 1.45, color: GREY }}>That didn't load. <button type="button" onClick={load} style={linkStyle}>Try again</button></div>;
  return <div ref={box} className="dna-in" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    <form onSubmit={e => { e.preventDefault(); use(typed); }} style={{ display: "flex", gap: 8 }}>
      <input value={text} onChange={e => setText(e.target.value)} maxLength={60} autoComplete="off" autoCapitalize="words" enterKeyHint="done" placeholder="Like 330N or Flax 8" aria-label={`Your shade of ${p.brand} ${p.name}`} style={{ flex: 1, minWidth: 0, height: 50, boxSizing: "border-box", padding: "0 16px", border: "1px solid #DDD6CC", borderRadius: 16, background: "#FFF", fontFamily: sans, fontSize: 17, color: INK }} />
      <button type="submit" disabled={!known || !tidy(typed)} style={{ height: 50, padding: "0 20px", border: "none", borderRadius: 16, background: known && tidy(typed) ? INK : "#D8D1C7", color: "#FFF", fontFamily: sans, fontSize: 16, cursor: "pointer" }}>Use</button>
    </form>
    {!known ? <div role="status" aria-label="Loading shades" style={{ display: "flex", gap: 8 }}>{[0, 1, 2, 3].map(i => <div key={i} className="dna-sk" style={{ width: 66, height: 44, borderRadius: 22, animationDelay: `${i * 0.12}s` }} />)}</div>
      : hits.length ? <div role="group" aria-label="Shades" style={{ display: "flex", flexWrap: "wrap", gap: 8, maxHeight: 208, overflowY: "auto" }}>{hits.map(x => <button key={x} type="button" onClick={() => use(x)} style={{ minHeight: 44, padding: "6px 15px", border: "1px solid #DDD6CC", borderRadius: 22, background: "#FFF", fontFamily: sans, fontSize: 15.5, color: INK, cursor: "pointer" }}>{x}</button>)}</div>
      : <p style={{ margin: 0, fontSize: 14, lineHeight: 1.4, color: GREY }}>Use what's printed on the bottle or tube.</p>}
  </div>;
}
function ShadeStep({ mine, v, choice, setChoice, onSearch, onUse, onNone, onRemove }) {
  const [open, setOpen] = useState(null);   // the product whose shade you're adding
  const picked = choice || v.shade;
  const list = mine ? [...(picked && !mine.some(p => sameShade(p, picked)) ? [{ ...picked, key: "picked" }] : []), ...mine.filter(p => p.shade || p.lineId !== picked?.lineId)].slice(0, 5) : null;
  return <>
    <Private />
    <Body gap={10}>
      {!list ? <div role="status" aria-label="Loading your shades" style={{ display: "flex", flexDirection: "column", gap: 12 }}>{[0, 1].map(i => <div key={i} className="dna-sk" style={{ height: 88, animationDelay: `${i * 0.15}s` }} />)}</div>
        : list.map((p, i) => { const on = !!p.shade && sameShade(p, picked), opened = open === p.key; return (
          <div key={p.key} className="dna-card dna-in" style={{ ...tileLook(on), flexShrink: 0, animationDelay: `${i * 0.05}s`, cursor: "default" }}>
            <button type="button" aria-pressed={p.shade ? on : undefined} aria-expanded={p.shade ? undefined : opened} onClick={() => { if (p.shade) { setOpen(null); setChoice({ lineId: p.lineId, name: p.name, brand: p.brand, shade: p.shade }); } else setOpen(opened ? null : p.key); }} style={{ width: "100%", minHeight: 70, padding: "10px 20px", border: "none", background: "none", textAlign: "left", fontFamily: sans, color: INK, display: "flex", flexDirection: "column", justifyContent: "center", gap: 3, cursor: "pointer" }}>
              <span style={{ ...serif, fontSize: 24, lineHeight: 1.1, color: p.shade ? INK : "#7A5F3A" }}>{p.shade || "Add your shade"}</span><span style={{ fontSize: 14.5, lineHeight: 1.3, color: GREY }}>{p.brand} {p.name}</span></button>
            {opened && <div style={{ padding: "0 16px 16px" }}><ShadeEntry p={p} onPick={x => { setOpen(null); setChoice(x); }} /></div>}
          </div>); })}
      {list && !list.length && <button type="button" onClick={onSearch} className="dna-card dna-in" style={{ ...tileLook(false), minHeight: 88, flexShrink: 0, padding: "12px 22px", textAlign: "left", fontFamily: sans, display: "flex", flexDirection: "column", justifyContent: "center", gap: 3 }}><span style={{ ...serif, fontSize: 24, lineHeight: 1.1 }}>Find yours</span><span style={{ fontSize: 14.5, color: GREY }}>Search foundations and concealers</span></button>}
      {list && <div style={{ display: "flex", flexWrap: "wrap", columnGap: 26 }}>
        {!!list.length && <button type="button" onClick={onSearch} style={linkStyle}>Find another</button>}
        {!picked && <button type="button" onClick={onNone} style={linkStyle}>I don't wear any</button>}
        {v.shade && !choice && <button type="button" onClick={onRemove} style={{ ...linkStyle, color: GREY }}>Delete my shade</button>}
      </div>}
    </Body>
    {open === null && <Small>When you tap “Match me on this,” you agree we can save your shade and use it to suggest people who wear it too. A shade can hint at your skin tone, so we keep your answer private: other members can't see it, and we never sell it or share it with brands. Change or delete it anytime in Edit profile.</Small>}
    {choice && <div className="dna-up" style={{ flexShrink: 0 }}><Main onClick={onUse}>Match me on this</Main></div>}
  </>;
}

// ── Pick a shade you wear: your cabinet first, then the whole library. Names only, no color dots. ──
function ShadeSheet({ mine, onPick, onClose }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [product, setProduct] = useState(null);   // chosen, still needs its shade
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
  const list = q.trim().length >= 2 ? found : mine || [];
  return (
    <div role="dialog" aria-modal="true" aria-label="Find your shade" style={{ position: "absolute", inset: 0, zIndex: 3, background: "#F7F5F2", display: "flex", flexDirection: "column", animation: "dnaIn .3s cubic-bezier(.22,1,.36,1)" }}>
      <div style={{ flexShrink: 0, padding: "calc(12px + env(safe-area-inset-top)) 20px 14px" }}>
        {!product && <>
          <BackButton onClick={onClose} />
          <h1 style={{ margin: "4px 0 14px", ...serif, fontSize: 30, lineHeight: 1.05 }}>Find yours</h1>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search foundations and concealers" aria-label="Search foundations and concealers" style={{ width: "100%", boxSizing: "border-box", height: 48, padding: "0 16px", border: "1px solid #DDD6CC", borderRadius: 14, background: "#FFF", fontFamily: sans, fontSize: 16, color: "#1A1A1A" }} />
        </>}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 20px calc(24px + env(safe-area-inset-bottom))" }}>
        {product
          ? <><BackButton onClick={() => setProduct(null)} /><h1 style={{ ...h1Style, margin: "4px 0 4px", fontSize: 30 }}>Your shade</h1><p style={{ margin: "0 0 18px", fontSize: 15, lineHeight: 1.35, color: GREY }}>{product.brand} {product.name}</p><ShadeEntry p={product} onPick={onPick} /></>
          : <>
            {q.trim().length < 2 && !!mine?.length && <p style={{ margin: "0 0 4px", fontSize: 13.5, color: GREY }}>In your cabinet</p>}
            {list.map(p => (
              <button key={p.key} type="button" onClick={() => p.shade ? onPick({ lineId: p.lineId, name: p.name, brand: p.brand, shade: p.shade }) : setProduct({ id: p.id, lineId: p.lineId, name: p.name, brand: p.brand })} style={{ width: "100%", minHeight: 68, padding: "10px 0", border: "none", borderBottom: "1px solid #E8E3DC", background: "none", display: "flex", alignItems: "center", gap: 14, textAlign: "left", fontFamily: sans, color: "#1A1A1A", cursor: "pointer" }}>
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
// With Reduce Motion on it still turns, gently, and things fade instead of flying: a still loading screen looks broken.
// It never waits for data. Faces join when they arrive; until then it turns on its own.
const RUNGS = 14, STARS = [9, 13, 18];   // the ends nearest the middle carry the matches
function Strand({ fill, mode, people = null, top = [], slots, header, onLanded, wide = false, narrow = false }) {
  const canvas = useRef(null), now = useRef({});
  now.current = { narrow, fill, mode, people, top, slots, header, onLanded };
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
    const k = { fill: now.current.fill * RUNGS, big: 0, out: 0, faces: 0, spin: 0, near: 0, joined: 0, landed: false, show: 1, mode: null, line: 1, from: null };
    let last = performance.now(), raf;
    const mix = (a, b, q) => a + (b - a) * q;
    const draw = (t) => {
      raf = requestAnimationFrame(draw);
      const { narrow, fill, mode, top, slots, header, onLanded } = now.current, dt = Math.min(50, t - last); last = t;
      const box = el.getBoundingClientRect(), W = box.width, H = box.height, d = Math.min(3, window.devicePixelRatio || 1);
      if (!W) return;
      if (el.width !== Math.round(W * d) || el.height !== Math.round(H * d)) { el.width = Math.round(W * d); el.height = Math.round(H * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
      const fade = (ms) => 1 - Math.exp(-dt / ms), ease = (ms) => calm ? 1 : fade(ms), big = mode === "load" || mode === "message";
      if (calm && k.mode !== null && k.mode !== mode && mode !== "done") k.show = 0;   // fade between places
      k.mode = mode; k.show += (1 - k.show) * fade(450); if (calm) el.style.opacity = k.show;
      if (mode === "ask" || mode === "load") { k.out = 0; k.landed = false; }
      const leaving = mode === "done" && !calm && k.big > 0.05;
      if (mode !== "done") k.from = null;
      k.line += ((leaving ? 0 : 1) - k.line) * fade(leaving ? 130 : 260);
      if (leaving && k.line < 0.04) k.big = 0;
      k.fill += ((mode === "ask" ? fill * RUNGS : RUNGS) - k.fill) * ease(130);
      if (!leaving) k.big += ((big ? 1 : 0) - k.big) * ease(mode === "load" ? 520 : 330);
      k.out += ((mode === "done" ? 1 : 0) - k.out) * ease(270);
      k.near += ((narrow && mode === "load" ? 1 : 0) - k.near) * fade(mode === "load" ? 420 : 200);
      k.joined = mode === "ask" || !seatsRef.current.length ? 0 : k.joined + dt;   // ms since the faces arrived
      k.faces += ((mode !== "ask" && mode !== "message" && seatsRef.current.length ? 1 : 0) - k.faces) * fade(320);
      k.spin += dt * (calm ? 0.0002 + k.big * 0.0004 : 0.00035 + k.big * 0.0006);   // loading: a turn every 3.3s, or 5.2s with Reduce Motion
      const B = k.big, head = header.current ? header.current.getBoundingClientRect() : null;
      const midY = mix(head ? head.top + head.height / 2 - box.top : 48, H * (mode === "message" ? 0.34 : 0.48), B), amp = mix(9, Math.min(104, H * 0.135), B), len = mix(Math.min(216, W - (wide ? 0 : 170)), 640, B), x0 = W / 2 - len / 2;
      const at = (i, side) => { const a = k.spin * 2 + i * mix(0.62, 0.5, B) + side * Math.PI; return { x: x0 + (len * i) / (RUNGS - 1), y: midY + Math.sin(a) * amp, z: Math.cos(a) }; };
      const line = (a, b, color, w) => { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.strokeStyle = color; g.lineWidth = w; g.stroke(); };
      g.lineCap = "round";
      for (let i = 0; i < RUNGS; i++) {
        const lit = Math.max(0, Math.min(1, k.fill - i)), a = at(i, 0), b = at(i, 1);
        g.globalAlpha = k.line; line(a, b, "#DDD6CC", 1.5);
        if (lit > 0) { g.globalAlpha = k.line * lit * mix(1, 0.4, B); line(a, b, "#8B7760", mix(2, 1.5, B)); }
      }
      g.globalAlpha = k.line;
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
        if (leaving && !k.from) k.from = Object.fromEntries(all.map(p => [p.n, p]));   // matches fly from where they were
        all.sort((a, b) => a.z - b.z).forEach(p => {
          const s = seatsRef.current[p.n], late = Math.max(0, Math.min(1, (k.joined - Math.abs(p.n - 13.5) * 130) / 420)), pop = late * (2 - late), r = (20 + p.z * 5) * k.faces * pop, alpha = 0.55 + (p.z + 1) * 0.225, star = STARS.indexOf(p.n);
          if (star < 0 || star >= top.length) { const a = alpha * pop * (1 - k.out) * (1 - 0.82 * k.near) * B * k.line; if (a > 0.02) face(p.x, p.y, r, s, a, "#F7F5F2"); return; }
          if (k.landed) return;   // the real card has taken over
          const slot = slots.current[star]?.getBoundingClientRect();
          if (!slot) { if (B > 0.1) face(p.x, p.y, r * (1 + 0.3 * k.near), s, mix(alpha * pop, 1, k.near), "#F7F5F2"); return; }
          const at0 = k.from?.[p.n] || p;
          face(mix(at0.x, slot.left + slot.width / 2 - box.left, o), mix(at0.y, slot.top + slot.height / 2 - box.top, o), mix(r * (1 + 0.3 * k.near), slot.width / 2, o), s, 1, o > 0.5 ? "#FFF" : "#F7F5F2");
        });
      }
      if (mode === "done" && !k.landed && k.out > 0.992) { k.landed = true; onLanded(); }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={canvas} aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 1, width: "100%", height: "100%", pointerEvents: "none" }} />;
}

// The strand on its own, for the other signup screens and the Feed card
export function StrandBar({ fill, style }) {
  const box = useRef(null);
  return <div ref={box} role="progressbar" aria-label="Your progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill * 100)} style={{ position: "relative", height: 28, width: 216, maxWidth: "100%", ...style }}><Strand fill={fill} mode="ask" header={box} wide /></div>;
}
export const signupFill = (added) => START * Math.min(3, added) / 3;

// ── Your closest matches ──
function Matches({ me, top, shared, following, landed, slots, onToggle, onOpen, onFollowAll, onSeeAll, onDone, signup, inviter }) {
  const [hero, ...rest] = top, small = window.innerHeight < 740, size = small ? 56 : 80;
  const left = top.filter(p => !following.has(p.user_id)).length, n = top.length;
  const brands = (p) => shared[p.user_id] || [];
  const why = (p) => p.reason_kind === "brand" && brands(p).length > 1 ? `${brands(p).length} brands in common` : p.reason;
  const list = brands(hero), more = list.length - 2;
  const both = hero.reason_kind === "brand" && list.length < 2 ? "" : list.length > 2 ? `You both own ${list.slice(0, 2).join(", ")} and ${more} more` : list.length ? `You both own ${list.join(" and ")}` : "";
  const FollowBtn = ({ p, wide }) => { const on = following.has(p.user_id); return <button type="button" onClick={() => onToggle(p)} aria-pressed={on} aria-label={`${on ? "Following" : "Follow"} ${nameOf(p)}`} style={{ height: wide && !small ? 48 : 44, width: wide ? "100%" : undefined, minWidth: 92, flexShrink: 0, padding: "0 18px", border: `1.5px solid ${on ? "#EFE8DE" : "#CFC6BA"}`, borderRadius: 24, background: on ? "#EFE8DE" : "#FFF", fontFamily: sans, fontSize: 16, color: INK, cursor: "pointer", transition: "background .25s, border-color .25s" }}>{on ? "Following" : "Follow"}</button>; };
  const heroOn = landed && following.has(hero.user_id), meName = me.displayName || me.username, slide = "transform .45s cubic-bezier(.34,1.4,.5,1), opacity .2s";
  return <>
    <h1 tabIndex={-1} data-dna-title className="dna-in" style={{ ...h1Style, animationDelay: ".75s", flexShrink: 0, textAlign: "center", margin: small ? "0 0 10px" : "2px 0 14px" }}>{n > 1 ? "Your closest matches" : "Your closest match"}</h1>
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: small ? 10 : 12, paddingBottom: small ? 8 : 12 }}>
      <section aria-label={nameOf(hero)} className="dna-in" style={{ animationDelay: ".45s", flexShrink: 0, padding: small ? "14px 14px 12px" : "22px 20px 18px", borderRadius: 28, background: "#FFF", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
        <div style={{ position: "relative", width: size, height: size }}>
          <span ref={el => { slots.current[0] = el; }} style={{ position: "absolute", inset: 0 }} />
          <span style={{ position: "absolute", inset: 0, opacity: heroOn ? 1 : 0, transform: heroOn ? `translateX(${size * 0.41}px)` : "translateX(0) scale(.5)", transition: slide }}><Face url={me.avatarUrl} name={meName} tint={INK} ink="#FFF" size={size} /></span>
          <span style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: "0 0 0 3px #FFF", opacity: landed ? 1 : 0, transform: heroOn ? `translateX(${-size * 0.41}px)` : "none", transition: "transform .45s cubic-bezier(.34,1.4,.5,1)" }}><Face url={hero.avatar_url} name={nameOf(hero)} tint={TINTS[hash(hero.user_id) % 5]} size={size} /></span>
        </div>
        <button type="button" disabled={signup} onClick={() => onOpen(hero)} style={{ minHeight: small ? 40 : 44, margin: small ? "2px 0 0" : "8px 0 0", padding: "4px 12px 0", border: "none", background: "none", ...serif, fontSize: 28, lineHeight: 1.1, color: INK, cursor: "pointer" }}>{nameOf(hero)}</button>
        <p style={{ margin: 0, fontSize: 16.5, lineHeight: 1.35 }}>{why(hero)}</p>
        {both && <p style={{ margin: small ? "3px 0 0" : "6px 0 0", maxWidth: small ? 330 : 270, fontSize: small ? 14 : 14.5, lineHeight: 1.4, color: GREY, textWrap: "balance" }}>{both}</p>}
        <div style={{ width: "100%", marginTop: small ? 10 : 16 }}><FollowBtn p={hero} wide /></div>
      </section>
      {rest.map((p, i) => { const on = landed && following.has(p.user_id); return (
        <section key={p.user_id} aria-label={nameOf(p)} className="dna-in" style={{ animationDelay: `${0.55 + i * 0.08}s`, flexShrink: 0, minHeight: small ? 68 : 86, boxSizing: "border-box", padding: small ? "6px 12px 6px 14px" : "8px 14px 8px 18px", borderRadius: 24, background: "#FFF", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ position: "relative", width: 52, height: 52, flexShrink: 0 }}>
            <span ref={el => { slots.current[i + 1] = el; }} style={{ position: "absolute", inset: 0, opacity: landed ? 1 : 0 }}><Face url={p.avatar_url} name={nameOf(p)} tint={TINTS[hash(p.user_id) % 5]} size={52} /></span>
            <span style={{ position: "absolute", right: -5, bottom: -5, borderRadius: "50%", boxShadow: "0 0 0 2px #FFF", transform: on ? "scale(1)" : "scale(0)", transition: slide }}><Face url={me.avatarUrl} name={meName} tint={INK} ink="#FFF" size={22} /></span>
          </span>
          <button type="button" disabled={signup} onClick={() => onOpen(p)} style={{ flex: 1, minWidth: 0, minHeight: 52, padding: 0, border: "none", background: "none", textAlign: "left", fontFamily: sans, color: INK, cursor: "pointer" }}>
            <span style={{ display: "block", ...serif, fontSize: 21, lineHeight: 1.15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(p)}</span>
            <span style={{ display: "block", marginTop: 2, fontSize: 14.5, lineHeight: 1.25, color: GREY }}>{why(p)}</span></button>
          <FollowBtn p={p} />
        </section>); })}
      {inviter && <p className="dna-in" style={{ flexShrink: 0, animationDelay: ".9s", margin: "4px 0 0", textAlign: "center", fontSize: 15, lineHeight: 1.35, color: GREY }}>{firstName(inviter)} invited you, so you follow them already</p>}
    </div>
    <div className="dna-in" style={{ flexShrink: 0, animationDelay: ".8s" }}>
      {left > 1 ? <Main onClick={onFollowAll}>{left === 3 ? "Follow all three" : left === n ? "Follow both" : `Follow the other ${left === 2 ? "two" : left}`}</Main> : <Main onClick={onDone}>{signup ? "Continue" : "Done"}</Main>}
      {left > 1 ? <Quiet onClick={onDone}>Not now</Quiet> : signup ? <div style={{ height: 44 }} /> : <Quiet onClick={onSeeAll}>See everyone like me</Quiet>}
    </div>
  </>;
}

// ── The flow ──
// Events say which question and what happened, never the answer.
// signup: { demo, added, onBack, onFinish, notify: { needed, on, off } }. demo walks through it without saving anything.
export function BeautyDnaFlow({ user, ui, via = "feed", onSaved, onClose, onDiscover, signup = null }) {
  const demo = !!signup?.demo, [started] = useState(() => signup ? { id: user.id } : user), brandNames = demo ? [...new Set(signup.added.map(p => p.brand).filter(Boolean))] : null;
  const [v, setV] = useState(() => ({
    skinType: real(started.skinType), undertone: real(started.undertone), shade: started.shade || null, shadeConsentAt: started.shadeConsentAt || null,
    hairType: started.hairType || null, hairSubtype: started.hairSubtype || null, hairPorosity: started.hairPorosity || null, hairColor: started.hairColor || null, scalpType: started.scalpType || null, concerns: [], goals: [] }));
  const latest = useRef(v), dirty = useRef(false), shadeChanged = useRef(false), workDone = useRef(false), next = useRef(null), opened = useRef(false), timers = useRef([]), run = useRef(0);
  const [step, setStep] = useState("shade");
  const [mode, setMode] = useState("ask");          // ask → load → done, or message
  const [message, setMessage] = useState(null);     // none | failed | unsaved
  const [slow, setSlow] = useState(false);
  const [mine, setMine] = useState(null);
  const [choice, setChoice] = useState(null);
  const [sheet, setSheet] = useState(false);        // searching for a foundation or concealer
  const [people, setPeople] = useState(null);
  const [shared, setShared] = useState({});
  const [following, setFollowing] = useState(() => new Set());
  const [landed, setLanded] = useState(false);
  const [word, setWord] = useState(0);
  const [narrow, setNarrow] = useState(false);      // loading, second half: your matches stand out
  const [ask, setAsk] = useState(false);            // signup: notifications, over your matches
  const slots = useRef([]), header = useRef(null), root = useRef(null);
  const top = useMemo(() => people ? pickTop(people, !!signup) : [], [people]);
  const inviter = signup && people?.find(p => p.is_inviter);
  const log = (name, q) => ui.logEvent?.(name, { via, step: q });

  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; if (!opened.current) { opened.current = true; log("dna_opened"); } return () => { document.body.style.overflow = prev; run.current++; clearTimeout(next.current); timers.current.forEach(clearTimeout); }; }, []);
  useEffect(() => { let live = true; myShades(user.id, demo ? signup.added : null).then(r => { if (live) setMine(r); }, () => { if (live) setMine([]); }); return () => { live = false; }; }, []);
  useEffect(() => { root.current?.querySelector("[data-dna-title]")?.focus({ preventScroll: true }); }, [step, mode]);

  const set = (patch) => { latest.current = { ...latest.current, ...patch }; dirty.current = true; setV(latest.current); };
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
  const steps = stepsFor(started, !!signup), at = steps.indexOf(step), rows = skinRows(started, !!signup);
  const fieldsOf = { skin: rows.map(r => r[0]), pattern: ["hairType"], hair: HAIR_ROWS.map(r => r[0]) }[step] || [];
  const answered = step === "shade" ? !!v.shade : step === "work" ? false : fieldsOf.every(f => v[f]);
  const advance = () => { clearTimeout(next.current); if (steps[at + 1]) setStep(steps[at + 1]); else finish(); };
  const back = () => { clearTimeout(next.current); setChoice(null); if (at > 0) setStep(steps[at - 1]); else if (signup) signup.onBack(); else leave(); };
  // One tap per answer. When the screen is complete it moves on by itself; a second tap before that just changes the answer.
  const answer = (field, val) => {
    clearTimeout(next.current);
    set({ [field]: val, ...(field === "hairType" && val !== latest.current.hairType ? { hairSubtype: null } : {}) });
    log("dna_answered", FIELDS[field]);
    const now = latest.current, done = step === "pattern" ? !EXACT[now.hairType] || (field === "hairSubtype" && now.hairSubtype) : fieldsOf.every(f => now[f]);
    if (done) next.current = setTimeout(advance, 620);
  };
  const useShade = () => {
    set({ shade: choice });
    shadeChanged.current = true; setChoice(null); log("dna_answered", "shade"); advance();
  };
  const useWork = () => { workDone.current = true; if (v.concerns.length) log("dna_answered", "concerns"); if (v.goals.length) log("dna_answered", "goals"); advance(); };
  const skip = () => {
    setChoice(null);
    if (step === "work") { set({ concerns: [], goals: [] }); workDone.current = false; log("dna_skipped", "concerns"); }   // not used unless they said so
    else if (step === "shade") { if (!answered) log("dna_skipped", "shade"); }
    else fieldsOf.filter(f => !v[f]).forEach(f => log("dna_skipped", FIELDS[f]));
    advance();
  };

  const save = async () => {
    if (!dirty.current || demo) return true;
    const patch = await saveAnswers(user.id, latest.current, shadeChanged.current, workDone.current).catch(() => null);
    if (!patch) return false;
    dirty.current = false; shadeChanged.current = false; workDone.current = false; onSaved(patch); return true;
  };
  const leave = async () => { log("dna_left", step === "skin" ? "type" : step === "hair" ? "water" : step); const pending = dirty.current; onClose(); if (pending && !await save()) ui.toastError(); };   // closing early keeps what you answered
  const finish = async () => {
    const id = ++run.current, live = () => run.current === id, wait = (ms) => new Promise(r => setTimeout(r, ms));
    setMode("load"); setMessage(null); setSlow(false); setPeople(null); setLanded(false); setWord(0); setNarrow(false);
    const min = wait(6800), search = wait(4600);   // long enough to see it happen, however fast the matching is
    const tick = setInterval(() => { if (live()) setWord(w => w + 1); else clearInterval(tick); }, 1700);
    const slowTimer = setTimeout(() => { if (live()) setSlow(true); }, 9000);
    const end = () => { clearInterval(tick); clearTimeout(slowTimer); };
    const say = (m) => { end(); if (live()) { setMessage(m); setMode("message"); } };
    if (!await save()) { await min; return say("unsaved"); }
    let found, brands = {}, faces = null;
    try {
      found = await Promise.race([loadMatches(user.id, latest.current, brandNames), wait(15000).then(() => { throw new Error("timed out"); })]);
      if (!live()) return end();
      setPeople(found); faces = wait(4600);   // from here: faces join one by one, then your matches stand out
      if (pickTop(found, !!signup).length) Promise.all([search, wait(2700)]).then(() => { if (live()) { clearTimeout(slowTimer); setSlow(false); setNarrow(true); } });
      const invitedBy = signup && found.find(p => p.is_inviter && !p.is_following);
      if (invitedBy && !DNA_PREVIEW) supabase.from("follows").insert({ follower_id: user.id, following_id: invitedBy.user_id }).then(({ error }) => { if (error && error.code !== "23505") console.warn("[inviter follow]", error.message); else ui.followsChanged?.(); });
      const ids = pickTop(found, !!signup).map(p => p.user_id);
      if (ids.length) brands = await Promise.race([sharedBrands(user.id, ids, brandNames), wait(4000).then(() => ({}))]).catch(() => ({}));
    } catch (e) { console.warn("[dna matches]", e?.message); if (live()) log("dna_failed"); await min; return say("failed"); }
    await Promise.all([min, faces]); if (!live()) return end();
    const best = pickTop(found, !!signup);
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
  const seeAll = () => { if (signup) { endSignup(); return; } onClose(); onDiscover(); };
  const endSignup = () => { if (signup.notify.needed()) setAsk(true); else signup.onFinish(); };
  const close = signup ? endSignup : onClose;
  const [asking, setAsking] = useState(false);
  const allow = async (yes) => { setAsking(true); if (!demo) await (yes ? signup.notify.on() : signup.notify.off()); signup.onFinish(); };

  const cap = (s) => s && s[0].toUpperCase() + s.slice(1);
  const about = [v.hairSubtype ? `${v.hairSubtype.toUpperCase()} hair` : v.hairType && `${v.hairType} hair`, real(v.skinType) && `${v.skinType} skin`, real(v.undertone) && `${cap(v.undertone)} undertone`, "Your brands"].filter(Boolean);
  const TEXT = {
    none: ["You're one of the first", "Nobody close yet. New people join every week."],
    failed: ["Your matches didn't load", "Your answers are saved."],
    unsaved: ["That didn't save", "Check your connection and try again."],
  };
  return createPortal(
    <div ref={root} className="dna-flow" role="dialog" aria-modal="true" aria-label="Update your Beauty DNA" style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10010, background: "#F7F5F2", color: INK, fontFamily: sans }}>
      <style>{CSS}</style>
      <div style={{ position: "relative", maxWidth: 480, height: "100%", margin: "0 auto", overflow: "hidden", display: "flex", flexDirection: "column", boxSizing: "border-box", padding: "calc(14px + env(safe-area-inset-top)) 20px calc(16px + env(safe-area-inset-bottom))" }}>
        <Strand fill={progress(v, !!signup)} mode={mode} narrow={narrow} people={people} top={top} slots={slots} header={header} onLanded={() => setLanded(true)} />
        <div ref={header} style={{ position: "relative", zIndex: 2, height: 44, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {mode === "ask" && <>
            <BackButton onClick={back} label={at > 0 || signup ? "Back" : "Close"} />
            <button type="button" onClick={skip} style={{ height: 44, minWidth: 44, marginRight: -8, padding: "0 8px", border: "none", background: "none", fontFamily: sans, fontSize: 16, color: GREY, cursor: "pointer" }}>{answered && !choice ? "Next" : "Skip"}</button></>}
        </div>
        {mode === "ask" && <div key={step} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <h1 tabIndex={-1} data-dna-title className="dna-in" style={{ ...h1Style, flexShrink: 0, minHeight: 48, display: "flex", alignItems: "center", margin: step === "shade" || step === "work" ? "10px 0 0" : step === "pattern" ? "10px 0 14px" : "10px 0 6px" }}>{step === "shade" ? "Which shade matches you?" : TITLES[step]}</h1>
          {step === "shade"
            ? <ShadeStep mine={mine} v={v} choice={choice} setChoice={setChoice} onSearch={() => setSheet(true)} onUse={useShade} onNone={skip} onRemove={() => { set({ shade: null, shadeConsentAt: null }); shadeChanged.current = true; }} />
            : step === "skin" ? <SkinStep rows={rows} v={v} onPick={answer} />
            : step === "pattern" ? <PatternStep v={v} onPick={answer} />
            : step === "hair" ? <HairStep v={v} onPick={answer} />
            : <WorkStep v={v} onChange={set} onUse={useWork} />}
          {DNA_PREVIEW && <p style={{ flexShrink: 0, margin: "10px 0 0", textAlign: "center", fontSize: 12.5, color: "#7A5F3A" }}>{demo ? "Preview: nothing here is saved" : "Preview: stays on this device"}</p>}
        </div>}
        {mode === "load" && <>
          <h1 tabIndex={-1} data-dna-title role="status" key={`${slow}${narrow}`} className="dna-in" style={{ ...h1Style, animationDelay: narrow || slow ? "0s" : ".8s", marginTop: "7vh", textAlign: "center", fontSize: 34 }}>{narrow ? "Found them" : slow ? "Still looking" : "Finding your people"}</h1>
          {!narrow && <p key={word % about.length} aria-hidden="true" className="dna-in" style={{ position: "absolute", left: 0, right: 0, top: "74%", margin: 0, textAlign: "center", fontSize: 18, color: GREY }}>{about[word % about.length]}</p>}</>}
        {mode === "done" && <Matches me={user} top={top} shared={shared} following={following} landed={landed} slots={slots} onToggle={p => follow(p, !following.has(p.user_id))} onOpen={p => { onClose(); ui.openProfile(p.user_id); }} onFollowAll={followAll} onSeeAll={seeAll} onDone={close} signup={!!signup} inviter={inviter} />}
        {mode === "message" && <>
          <div className="dna-in" style={{ position: "absolute", left: 20, right: 20, top: "58%", textAlign: "center" }}><h1 tabIndex={-1} data-dna-title style={h1Style}>{TEXT[message][0]}</h1><p style={{ margin: "10px 0 0", fontSize: 16.5, lineHeight: 1.45, color: GREY }}>{TEXT[message][1]}</p></div>
          <div style={{ position: "relative", zIndex: 2, marginTop: "auto" }}>{message === "none" ? <Main onClick={seeAll}>{signup ? "Continue" : "Look around"}</Main> : <Main onClick={finish}>Try again</Main>}{!(signup && message === "none") && <Quiet onClick={close}>{signup ? "Continue" : message === "unsaved" ? "Close" : "Done"}</Quiet>}</div></>}
        {DNA_PREVIEW && !demo && (mode === "done" || mode === "message") && <button type="button" onClick={() => window.location.replace(RESET_URL)} style={{ position: "relative", zIndex: 2, flexShrink: 0, minHeight: 44, marginBottom: -12, border: "none", background: "none", fontFamily: sans, fontSize: 13.5, color: "#7A5F3A", cursor: "pointer" }}>Preview only: start over</button>}
        {ask && <>
          <div className="dna-in" style={{ position: "absolute", inset: 0, zIndex: 5, background: "rgba(26,20,15,.45)" }} />
          <div className="dna-up" role="dialog" aria-label="Notifications" style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 6, padding: "30px 20px calc(16px + env(safe-area-inset-bottom))", borderRadius: "28px 28px 0 0", background: "#F7F5F2", textAlign: "center" }}>
            <div aria-hidden="true" style={{ borderRadius: 20, background: "#FFF", padding: "14px 16px", display: "flex", gap: 12, alignItems: "flex-start", textAlign: "left", fontSize: 15, lineHeight: 1.35 }}><span style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 10, background: INK, color: "#FFF", ...serif, fontSize: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>c.</span><span style={{ flex: 1 }}>{top[0] ? firstName(top[0]) : "Someone"} added {signup.added[0]?.brand ? `your ${signup.added[0].brand}` : "something of yours"} to their cabinet</span><span style={{ fontSize: 13, color: GREY }}>now</span></div>
            <h2 style={{ ...h1Style, marginTop: 28 }}>Know when they react</h2><p style={{ margin: "10px 0 26px", fontSize: 16.5, lineHeight: 1.4, color: GREY }}>No promos. Never late at night.</p>
            <Main disabled={asking} onClick={() => allow(true)}>Turn on notifications</Main><Quiet disabled={asking} onClick={() => allow(false)}>Not now</Quiet>
          </div></>}
        {sheet && <ShadeSheet mine={mine} onClose={() => setSheet(false)} onPick={x => { setChoice(x); setSheet(false); }} />}
      </div>
    </div>, document.body);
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
    <section aria-labelledby="new-dna-title" style={{ background: "#FFF", borderRadius: 28, padding: "26px 22px 10px", marginBottom: 12, fontFamily: sans, color: INK }}>
      <StrandBar fill={progress({ ...user, shade: null }, false)} style={{ margin: "0 auto 18px" }} />
      <h2 id="new-dna-title" style={{ margin: 0, ...serif, fontSize: 28, lineHeight: 1.08, letterSpacing: "-0.01em", textWrap: "balance" }}>{dnaAsk(user).title}</h2>
      <p style={{ margin: "8px 0 18px", fontSize: 16, lineHeight: 1.4, color: GREY }}>{dnaAsk(user).sub}</p>
      <Main onClick={onOpen}>Show me</Main><Quiet onClick={later}>Later</Quiet>
    </section>
  );
}

// ── In the bell ──
const bellSeen = (id) => `cabinet_dna_bell_${id}`;
export const dnaBell = (u) => { if (!u?.extrasLoaded || answeredNewDna(u)) return null; let seen = false; try { seen = !!localStorage.getItem(bellSeen(u.id)); } catch {} return { ...dnaAsk(u), fresh: !seen }; };
export const seeDnaBell = (id) => { try { localStorage.setItem(bellSeen(id), "1"); } catch {} };
export function DnaBellRow({ item, onOpen, logEvent }) {
  useEffect(() => { logEvent?.("dna_shown", { via: "bell" }); }, []);
  return <button type="button" onClick={onOpen} style={{ width: "100%", minHeight: 80, marginBottom: 14, padding: "14px 16px", border: "1.5px solid #EDE9E3", borderRadius: 22, background: "#FFF", fontFamily: sans, color: INK, textAlign: "left", display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
    <svg width="40" height="40" viewBox="0 0 44 44" fill="none" strokeLinecap="round" aria-hidden="true" style={{ flexShrink: 0 }}><path d="M14 4C14 16 30 28 30 40M30 4C30 16 14 28 14 40" stroke={INK} strokeWidth="2" /><path d="M16 11h12M16 33h12" stroke="#8B7760" strokeWidth="2" /></svg>
    <span style={{ flex: 1 }}><span style={{ display: "block", fontSize: 16, lineHeight: 1.3 }}>{item.title}</span><span style={{ display: "block", marginTop: 2, fontSize: 14, color: GREY }}>{item.sub}</span></span>
    {item.fresh && <span style={{ width: 9, height: 9, flexShrink: 0, borderRadius: "50%", background: "#D4006A" }} />}</button>;
}
