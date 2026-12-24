// Beauty DNA, new questions (Dec 23): skin tone from a shade you wear, hair condition, and the "updating" moment.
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
const UNDER = [["Cool", "cool"], ["Neutral", "neutral"], ["Warm", "warm"], ["Olive", "olive"]];
const TYPES = ["Normal", "Dry", "Oily", "Combination", "Sensitive"].map(x => [x, x]);
const PATTERNS = ["Straight", "Wavy", "Curly", "Coily"].map(x => [x, x]);
const POROSITY = [["Beads up", "low"], ["Soaks in slowly", "medium"], ["Soaks in fast", "high"]];
const COLOR = [["Natural", "natural"], ["Colored", "colored"], ["Bleached", "bleached"]];
const SCALP = [["Dry", "dry"], ["Balanced", "balanced"], ["Oily", "oily"]];
const real = (x) => (x && x !== "unknown" ? x : null);
const COMPLEXION = /(foundation|concealer|skin tint|complexion|cushion|tinted moist|bb cream|cc cream)/i;   // same rule as is_complexion() in the database

const serif = { fontFamily: "'Cormorant Garamond', serif", fontWeight: 600 };
const sans = "'Jost', sans-serif";
const GREY = "#6B6B6B";
const linkStyle = { minHeight: 44, padding: 0, border: "none", background: "none", fontFamily: sans, fontSize: 14.5, color: "#1A1A1A", textDecoration: "underline", textUnderlineOffset: 3, cursor: "pointer", textAlign: "left" };

function Pills({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {options.map(([text, val]) => {
        const on = value === val;
        return <button key={val} type="button" aria-pressed={on} onClick={() => onChange(on ? null : val)} style={{ height: 44, padding: "0 15px", borderRadius: 22, border: `1px solid ${on ? "#8B7760" : "#DDD6CC"}`, background: on ? "#E9E2D8" : "#FFF", color: "#1A1A1A", fontFamily: sans, fontSize: 14.5, cursor: "pointer", transition: "background .15s, border-color .15s" }}>{text}</button>;
      })}
    </div>
  );
}
const Section = ({ title, hint, children }) => (
  <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>{title}</h2>
      {hint && <span style={{ fontSize: 13, color: GREY }}>{hint}</span>}
    </div>
    {children}
  </section>
);
const Check = ({ checked, onChange, title, sub }) => (
  <label style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, cursor: "pointer" }}>
    <span style={{ fontSize: 14.5, lineHeight: 1.35 }}>{title}<span style={{ display: "block", fontSize: 13, color: GREY }}>{sub}</span></span>
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 24, height: 24, accentColor: "#1A1A1A", flexShrink: 0 }} />
  </label>
);
const Main = ({ children, ...p }) => <button {...p} style={{ width: "100%", minHeight: 52, border: "none", borderRadius: 26, background: p.disabled ? "#C8BFB5" : "#1A1A1A", color: "#FFF", fontFamily: sans, fontSize: 16, cursor: p.disabled ? "default" : "pointer" }}>{children}</button>;

// ── Saving ──
async function saveAnswers(userId, step, v) {
  const patch = step === "skin"
    ? { skinType: v.skinType, undertone: v.undertone || "unknown", skinTone: v.skinTone, shade: v.shade, skinTonePublic: !!(v.skinTone && v.skinTonePublic), skinToneConsentAt: v.skinTone || v.shade ? v.skinToneConsentAt || new Date().toISOString() : null }
    : { hairType: v.hairType, hairSubtype: v.hairSubtype, hairPorosity: v.hairPorosity, hairColor: v.hairColor, scalpType: v.scalpType };
  if (DNA_PREVIEW) { try { localStorage.setItem(localKey(userId), JSON.stringify({ ...readLocal(userId), ...patch })); } catch {} return patch; }
  const row = step === "skin" ? { skin_type: patch.skinType, undertone: patch.undertone }
    : { hair_type: patch.hairType, hair_subtype: patch.hairSubtype, hair_porosity: patch.hairPorosity, hair_color: patch.hairColor, scalp_type: patch.scalpType };
  const { error } = await supabase.from("profiles").update(row).eq("id", userId);
  if (error) { console.warn("[dna]", error.message); return null; }
  if (step === "skin") {
    const { error: e2 } = await supabase.rpc("save_skin_tone", { p_tone: v.skinTone, p_line: v.shade?.lineId || null, p_shade: v.shade?.shade || null, p_show: patch.skinTonePublic, p_consent: !!v.consent });
    if (e2) { console.warn("[skin tone]", e2.message); return null; }
  }
  return patch;
}
async function loadMatches(userId, v) {
  if (DNA_PREVIEW) return previewMatches(userId, v);
  const { data, error } = await supabase.rpc("cabinets_like_mine", { p_limit: 500 });
  if (error) throw error;
  return data || [];
}

// ── Pick a shade you wear: your cabinet first, then the whole library. Names only, no color dots. ──
function ShadeSheet({ userId, ui, onPick, onClose }) {
  const [mine, setMine] = useState(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [product, setProduct] = useState(null);   // chosen, still needs its shade
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    supabase.from("user_products").select("id, shade, products ( id, product_lines ( id, name, category, brands ( name ) ) )").eq("user_id", userId).is("deleted_at", null).neq("status", "discontinued").then(({ data, error }) => {
      if (!live) return;
      if (error) { console.warn("[my shades]", error.message); setFailed(true); }
      setMine((data || []).map(r => ({ key: r.id, id: r.products?.id, shade: r.shade, lineId: r.products?.product_lines?.id, name: r.products?.product_lines?.name || "", brand: r.products?.product_lines?.brands?.name || "", category: r.products?.product_lines?.category }))
        .filter(p => p.lineId && p.category === "makeup" && COMPLEXION.test(p.name)));
    });
    return () => { live = false; };
  }, [userId]);
  useEffect(() => {
    const term = q.trim(); if (term.length < 2) { setFound([]); setBusy(false); return; }
    let live = true; setBusy(true);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("search_products", { p_query: term, p_category: "makeup", p_limit: 60, p_offset: 0 });
      if (!live) return;
      if (error) console.warn("[shade search]", error.message);
      setFailed(!!error); setBusy(false);
      setFound((data || []).filter(p => COMPLEXION.test(p.line_name)).map(p => ({ key: p.product_id, id: p.product_id, name: p.line_name, brand: p.brand })));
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
          ? <ui.ShadePicker product={product} mode="change" current={product.shade} dots={false} onCancel={() => setProduct(null)} onPick={([s]) => s && finish(product, s.name)} />
          : <>
            {q.trim().length < 2 && !!mine?.length && <p style={{ margin: "0 0 4px", fontSize: 13.5, color: GREY }}>In your cabinet</p>}
            {list.map(p => (
              <button key={p.key} type="button" onClick={() => p.shade ? finish(p, p.shade) : setProduct({ id: p.id, lineId: p.lineId, name: p.name, brand: p.brand })} style={{ width: "100%", minHeight: 68, padding: "10px 0", border: "none", borderBottom: "1px solid #E8E3DC", background: "none", display: "flex", alignItems: "center", gap: 14, textAlign: "left", fontFamily: sans, color: "#1A1A1A", cursor: "pointer" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.35 }}>{p.name}<span style={{ display: "block", fontSize: 13.5, color: GREY }}>{p.brand}</span></span>
                <span style={{ fontSize: 14.5, fontWeight: p.shade ? 500 : 400, color: p.shade ? "#1A1A1A" : "#7A5F3A", flexShrink: 0, maxWidth: "40%" }}>{p.shade || "Add shade"}</span>
              </button>
            ))}
            {!list.length && <p style={{ margin: "14px 0", fontSize: 14.5, lineHeight: 1.45, color: GREY }}>
              {failed ? "That didn't load. Check your connection and try again." : busy || (mine === null && q.trim().length < 2) ? "Loading…" : q.trim().length >= 2 ? "No match in our library yet. Try the brand name, or go back and choose a word." : "Nothing in your cabinet to pick from yet. Search for one you wear."}</p>}
          </>}
      </div>
    </div>
  );
}
const BackButton = ({ onClick, label = "Back" }) => (
  <button type="button" onClick={onClick} aria-label={label} style={{ width: 44, height: 44, marginLeft: -12, border: "none", background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4l-6 6 6 6" /></svg>
  </button>
);

// ── Updating: answers land, the crowd narrows, matches step forward ──
// It runs while the real matching runs, and waits for it. The fade follows the same order Discover shows,
// so it never hints at anyone's private answers.
const nameOf = (p) => p.display_name || p.username || "Member";
const initials = (p) => nameOf(p).split(/[\s._-]+/).map(w => w[0]).filter(Boolean).join("").slice(0, 2).toUpperCase();
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const TINTS = ["#E6D9CA", "#E9DCD5", "#DDE3DC", "#E8DEE4", "#E3DED2"];
function Face({ p, size = 46 }) {
  const [bad, setBad] = useState(false);
  return <span style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", background: TINTS[hash(p.user_id) % 5], display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 500, color: "#4A4038" }}>
    {p.avatar_url && !bad ? <img src={p.avatar_url} alt="" onError={() => setBad(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initials(p)}</span>;
}
function Updating({ userId, v, ui, onSeeAll, onDone }) {
  const [people, setPeople] = useState(null);   // null = still matching, false = failed
  const [phase, setPhase] = useState(1);        // 1–3 answers, 4 narrowing, 5 matches
  const [following, setFollowing] = useState(() => new Set());
  const calm = useMemo(() => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const minDone = useRef(false);
  const [ready, setReady] = useState(false);
  const width = Math.min(480, window.innerWidth) - 40;

  useEffect(() => {
    let live = true;
    const settle = (r) => { if (live) setPeople(cur => cur === null ? r : cur); };
    loadMatches(userId, v).then(settle).catch(e => { console.warn("[dna matches]", e?.message); settle(false); });
    const steps = calm ? [] : [[500, 2], [950, 3], [1700, 4]];
    const timers = steps.map(([ms, p]) => setTimeout(() => setPhase(p), ms));
    timers.push(setTimeout(() => { minDone.current = true; setReady(true); }, calm ? 0 : 2700));
    timers.push(setTimeout(() => settle(false), 10000));
    return () => { live = false; timers.forEach(clearTimeout); };
  }, []);
  useEffect(() => { if (ready && people !== null) setPhase(5); }, [ready, people]);

  // New people first; fill with people you already follow so the screen is never thin
  const top = useMemo(() => {
    const good = (people || []).filter(p => p.reason_kind !== "other" && p.product_count >= 3);
    return [...good.filter(p => !p.is_following), ...good.filter(p => p.is_following)].slice(0, 3);
  }, [people]);
  const crowd = useMemo(() => {
    const ids = new Set(top.map(p => p.user_id));
    const rest = (people || []).filter(p => !ids.has(p.user_id));
    return [...top.map((p, i) => ({ ...p, slot: i })), ...rest.slice(0, 30 - top.length).map((p, i) => ({ ...p, slot: -1, near: i < 7 }))].sort((a, b) => hash(a.user_id) - hash(b.user_id));
  }, [people, top]);
  useEffect(() => { setFollowing(new Set(top.filter(p => p.is_following).map(p => p.user_id))); }, [top]);

  const toggle = async (p) => {
    const on = !following.has(p.user_id);
    const flip = (x) => setFollowing(prev => { const s = new Set(prev); x ? s.add(p.user_id) : s.delete(p.user_id); return s; });
    flip(on);
    if (DNA_PREVIEW) return;   // previews don't change who you follow
    const { error } = on ? await supabase.from("follows").insert({ follower_id: userId, following_id: p.user_id })
      : await supabase.from("follows").delete().eq("follower_id", userId).eq("following_id", p.user_id);
    if (error && error.code !== "23505") { flip(!on); ui.toastError(on ? "Couldn't follow. Try again" : "Couldn't unfollow. Try again"); return; }
    ui.followsChanged?.();
  };

  const end = phase === 5, n = top.length;
  const words = ["", "One cabinet", "Two cabinets", "Three cabinets"];
  const title = end ? (n ? `${words[n]} for you` : "Your Beauty DNA is saved") : phase === 4 ? "Finding people like you" : "Updating your Beauty DNA";
  const sub = end ? (n ? "Matched on your hair, skin and shelf" : people === false ? "Your matches didn't load. You'll find them in Discover." : "No close matches yet. New people join every week, so check Discover again soon.")
    : phase === 4 ? "Checking who shares your hair, skin and brands" : "Saving what you told us";
  const cap = (s) => s && s[0].toUpperCase() + s.slice(1);
  const traits = [v.hairSubtype ? v.hairSubtype.toUpperCase() : v.hairType, cap(real(v.undertone)), real(v.skinType)].filter(Boolean);
  const gap = (width - 46) / 5;
  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "calc(56px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))" }}>
      <div aria-live="polite">
        <h1 style={{ margin: 0, ...serif, fontSize: 30, lineHeight: 1.05 }}>{title}</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.4, color: GREY }}>{sub}</p>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0, marginTop: 24, overflowY: end ? "auto" : "visible" }}>
        <div aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, display: "flex", gap: 18, fontSize: 15, opacity: end ? 0 : 1, transition: "opacity .4s" }}>
          {traits.map((t, i) => <span key={t} style={{ color: phase > i ? "#1A1A1A" : "#8C857D", borderBottom: `1.5px solid ${phase > i ? "#8B7760" : "transparent"}`, paddingBottom: 5, transition: "color .35s, border-color .35s" }}>{t}</span>)}
        </div>
        {crowd.map((p, i) => {
          const k = p.slot >= 0;
          return <span key={p.user_id} aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none",
            transform: `translate(${end && k ? 0 : (i % 6) * gap}px, ${end && k ? p.slot * 78 : 60 + Math.floor(i / 6) * 62}px) scale(${end && !k ? 0.8 : phase === 4 && k ? 1.08 : 1})`,
            opacity: end ? (k ? 1 : 0) : phase === 4 ? (k ? 1 : p.near ? 0.5 : 0.16) : 1, animation: calm ? "none" : `dnaFace .4s ease ${i * 0.012}s backwards`,
            transition: calm ? "none" : `transform .7s cubic-bezier(.22,1,.36,1), opacity .5s ease ${phase === 4 ? (i % 6) * 0.05 : 0}s` }}><Face p={p} /></span>;
        })}
        {end && top.map((p, i) => (
          <div key={p.user_id} style={{ position: "absolute", left: 0, right: 0, top: i * 78, height: 46, display: "flex", alignItems: "center", gap: 10, animation: calm ? "none" : `dnaIn .45s ease ${0.3 + i * 0.08}s both` }}>
            <button type="button" onClick={() => ui.openProfile?.(p.user_id)} style={{ flex: 1, minWidth: 0, minHeight: 46, padding: "0 0 0 60px", border: "none", background: "none", textAlign: "left", fontFamily: sans, color: "#1A1A1A", cursor: "pointer" }}>
              <span style={{ display: "block", fontSize: 16, fontWeight: 500, lineHeight: 1.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(p)}</span>
              <span style={{ display: "block", fontSize: 14, color: GREY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.reason}</span>
            </button>
            <button type="button" onClick={() => toggle(p)} aria-pressed={following.has(p.user_id)} aria-label={`${following.has(p.user_id) ? "Following" : "Follow"} ${nameOf(p)}`} style={{ height: 44, padding: 0, border: "none", background: "none", fontFamily: sans, flexShrink: 0, cursor: "pointer" }}>
              <span style={{ display: "flex", alignItems: "center", height: 34, boxSizing: "border-box", padding: "0 16px", border: "1px solid #C9C1B7", borderRadius: 17, fontSize: 14, background: following.has(p.user_id) ? "#E9E2D8" : "transparent", color: "#1A1A1A" }}>{following.has(p.user_id) ? "Following" : "Follow"}</span></button>
          </div>
        ))}
      </div>
      {end && <div style={{ flexShrink: 0, animation: calm ? "none" : "dnaIn .45s ease .5s both" }}>
        <Main onClick={onSeeAll}>{n ? "See everyone like me" : "Go to Discover"}</Main>
        <button type="button" onClick={onDone} style={{ width: "100%", minHeight: 44, marginTop: 4, border: "none", background: "none", fontFamily: sans, fontSize: 15, color: GREY, cursor: "pointer" }}>Done</button>
        {DNA_PREVIEW && <button type="button" onClick={() => window.location.replace(RESET_URL)} style={{ width: "100%", minHeight: 44, border: "none", background: "none", fontFamily: sans, fontSize: 14, color: "#7A5F3A", cursor: "pointer" }}>Preview only: start over</button>}
      </div>}
    </div>
  );
}

// ── The flow: skin → hair → updating ──
export function BeautyDnaFlow({ user, ui, onSaved, onClose, onDiscover }) {
  const [step, setStep] = useState("skin");
  const [v, setV] = useState(() => ({
    skinType: real(user.skinType), undertone: real(user.undertone), skinTone: user.skinTone || null, shade: user.shade || null, skinTonePublic: !!user.skinTonePublic, skinToneConsentAt: user.skinToneConsentAt || null, consent: !!user.skinToneConsentAt,
    hairType: user.hairType || null, hairSubtype: user.hairSubtype || null, hairPorosity: user.hairPorosity || null, hairColor: user.hairColor || null, scalpType: user.scalpType || null }));
  const [words, setWords] = useState(!!user.skinTone);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const body = useRef(null);
  const set = (patch) => setV(x => ({ ...x, ...patch }));
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, []);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [step]);
  const toneGiven = !!(v.skinTone || v.shade);
  const blocked = step === "skin" && toneGiven && !v.consent;
  const next = async () => {
    if (saving || blocked) return;
    setSaving(true);
    const patch = await saveAnswers(user.id, step, v);
    setSaving(false);
    if (!patch) { ui.toastError(); return; }
    onSaved(patch);
    setStep(step === "skin" ? "hair" : "updating");
  };
  const num = { Straight: "1", Wavy: "2", Curly: "3", Coily: "4" }[v.hairType];
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Update your Beauty DNA" style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10010, background: "#F7F5F2", color: "#1A1A1A", fontFamily: sans }}>
      <style>{`@keyframes dnaIn{from{opacity:0;transform:translateY(8px)}} @keyframes dnaFace{from{opacity:0}} @media (prefers-reduced-motion: reduce){.dna-step{animation:none!important}}`}</style>
      <div style={{ position: "relative", maxWidth: 480, height: "100%", margin: "0 auto", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {DNA_PREVIEW && <div style={{ position: "absolute", zIndex: 4, right: 20, top: "calc(20px + env(safe-area-inset-top))", fontSize: 12.5, color: "#7A5F3A", pointerEvents: "none" }}>Preview: stays on this device</div>}
        {step === "updating"
          ? <Updating userId={user.id} v={v} ui={{ ...ui, openProfile: (id) => { onClose(); ui.openProfile(id); } }} onDone={onClose} onSeeAll={() => { onClose(); onDiscover(); }} />
          : <>
            <div ref={body} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "calc(12px + env(safe-area-inset-top)) 20px 24px" }}>
              <div key={step} className="dna-step" style={{ animation: "dnaIn .3s ease" }}>
                <BackButton onClick={step === "hair" ? () => setStep("skin") : onClose} label={step === "hair" ? "Back" : "Close"} />
                <h1 style={{ margin: "4px 0 0", ...serif, fontSize: 30, lineHeight: 1.05 }}>{step === "skin" ? "Your skin" : "A little more about your hair"}</h1>
                <p style={{ margin: "6px 0 22px", fontSize: 14.5, lineHeight: 1.4, color: GREY }}>{step === "skin" ? "What works on you depends on these." : "Only your pattern shows on your cabinet. The rest stays private."}</p>
                {step === "skin" ? <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
                  <Section title="Skin tone" hint="Optional">
                    <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.45, color: GREY }}>Tell us a foundation or concealer that matches you. The shade says it better than we can.</p>
                    <button type="button" onClick={() => setPicking(true)} style={{ minHeight: 56, padding: "10px 16px", border: `1px solid ${v.shade ? "#8B7760" : "#DDD6CC"}`, borderRadius: 14, background: v.shade ? "#E9E2D8" : "#FFF", fontFamily: sans, fontSize: 15, color: "#1A1A1A", textAlign: "left", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer" }}>
                      {v.shade ? <span style={{ lineHeight: 1.35 }}><b style={{ fontWeight: 500 }}>{v.shade.shade}</b><span style={{ display: "block", fontSize: 13.5, color: "#5B534B" }}>{v.shade.brand} {v.shade.name}</span></span> : "Pick a shade you wear"}
                      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="#6B6B6B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}><path d="M8 5l5 5-5 5" /></svg>
                    </button>
                    {words ? <div style={{ display: "flex", flexDirection: "column", gap: 10, animation: "dnaIn .25s ease" }}>
                        <span style={{ fontSize: 14.5, color: GREY }}>{v.shade ? "And the word that fits best" : "Pick the word that fits best"}</span>
                        <Pills label="Skin tone" options={TONES} value={v.skinTone} onChange={x => set({ skinTone: x, ...(x ? {} : { skinTonePublic: false }) })} />
                      </div>
                      : <button type="button" onClick={() => setWords(true)} style={{ ...linkStyle, alignSelf: "flex-start" }}>{v.shade ? "Add a word too, for more matches" : "I don't wear any. Let me choose a word"}</button>}
                    {toneGiven && <div style={{ display: "flex", flexDirection: "column", gap: 10, animation: "dnaIn .25s ease" }}>
                      <Check checked={v.consent} onChange={x => set({ consent: x })} title="Use my skin tone to find my matches" sub="Never sold or shared with brands. We'll start using it once enough people add theirs." />
                      {v.skinTone && <Check checked={v.skinTonePublic} onChange={x => set({ skinTonePublic: x })} title="Show the word on my cabinet" sub="Off means other members can't see it" />}
                      <button type="button" onClick={() => { set({ skinTone: null, shade: null, skinTonePublic: false, consent: false, skinToneConsentAt: null }); setWords(false); }} style={{ ...linkStyle, alignSelf: "flex-start", color: GREY }}>Remove my skin tone</button>
                    </div>}
                  </Section>
                  <Section title="Undertone"><Pills label="Undertone" options={UNDER} value={v.undertone} onChange={x => set({ undertone: x })} /></Section>
                  <Section title="Skin type"><Pills label="Skin type" options={TYPES} value={v.skinType} onChange={x => set({ skinType: x })} /></Section>
                </div> : <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
                  <Section title="Pattern"><Pills label="Hair pattern" options={PATTERNS} value={v.hairType} onChange={x => set({ hairType: x, hairSubtype: null })} />
                    {num && <Pills label="Exact pattern" options={["a", "b", "c"].map(l => [(num + l).toUpperCase(), num + l])} value={v.hairSubtype} onChange={x => set({ hairSubtype: x })} />}</Section>
                  <Section title="When you wet your hair, water…"><Pills label="Porosity" options={POROSITY} value={v.hairPorosity} onChange={x => set({ hairPorosity: x })} /></Section>
                  <Section title="Color"><Pills label="Hair color treatment" options={COLOR} value={v.hairColor} onChange={x => set({ hairColor: x })} /></Section>
                  <Section title="Your scalp is usually…"><Pills label="Scalp" options={SCALP} value={v.scalpType} onChange={x => set({ scalpType: x })} /></Section>
                </div>}
              </div>
            </div>
            <div style={{ flexShrink: 0, padding: "10px 20px calc(20px + env(safe-area-inset-bottom))", background: "#F7F5F2" }}>
              <Main onClick={next} disabled={saving || blocked}>{blocked ? "Tick the box to use your skin tone" : saving ? "Saving…" : step === "skin" ? "Next" : "Save and update my matches"}</Main>
            </div>
          </>}
        {picking && <ShadeSheet userId={user.id} ui={ui} onClose={() => setPicking(false)} onPick={(s) => { set({ shade: s }); setPicking(false); }} />}
      </div>
    </div>, document.body);
}

// ── Feed card ──
const snoozeKey = (id) => `cabinet_dna_new_later_${id}`;
export const showNewDnaCard = (u) => {
  if (!u?.extrasLoaded || answeredNewDna(u)) return false;
  try { return Number(localStorage.getItem(snoozeKey(u.id)) || 0) < Date.now(); } catch { return true; }
};
export function NewDnaCard({ user, onOpen, onLater }) {
  const later = () => { try { localStorage.setItem(snoozeKey(user.id), String(Date.now() + 7 * 864e5)); } catch {} onLater(); };
  return (
    <section aria-labelledby="new-dna-title" style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 20, padding: 18, marginBottom: 12, fontFamily: sans, color: "#1A1A1A" }}>
      <h2 id="new-dna-title" style={{ margin: 0, ...serif, fontSize: 25, lineHeight: 1.08 }}>Your Beauty DNA has new questions</h2>
      <p style={{ margin: "8px 0 14px", fontSize: 14.5, lineHeight: 1.45, color: GREY }}>Answer a few about your skin and hair, and meet people whose picks could work on you.</p>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <button onClick={onOpen} style={{ minHeight: 44, padding: "0 20px", border: "none", borderRadius: 22, background: "#1A1A1A", color: "#FFF", fontFamily: sans, fontSize: 15, cursor: "pointer" }}>Update mine</button>
        <button onClick={later} style={{ minHeight: 44, padding: 0, border: "none", background: "none", color: GREY, fontFamily: sans, fontSize: 15, cursor: "pointer" }}>Later</button>
      </div>
    </section>
  );
}
