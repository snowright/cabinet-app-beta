// PREVIEW ONLY (I40): the cabinet still opens on every product. One line of words narrows the same grid in place.
// Canvas: https://claude.ai/artifact/P4PmiruuV6nDc6dsmdwtLX. Reads what the profile already loaded; writes nothing.
import { useMemo, useState } from "react";

// The catalog only knows broad categories, so the kind is read from the product's name. First match wins.
const RULES = {
  makeup: [["setting (spray|mist)|flash mist", "Setting spray"], ["brow", "Brows"], ["mascara|lash ", "Mascara"], ["\\blip|pout|tinted balm|butter gloss|gloss bomb", "Lips"], ["conceal|correct", "Concealer"], ["under eye powder|setting powder|finishing powder|baking", "Powder"],
    ["eyeliner|eye ?shadow|eye |eyes|eyepaint|kajal|shadow|quad|palette|colorfix|color tattoo|mattes", "Eyes"], ["blush|cheek|cloud paint", "Blush"], ["foundation|tint|complexion|cover drops|cc\\+", "Foundation"], ["bronz|contour|lowlight|sculpt", "Bronzer + contour"], ["highlight|luminizer|shimmer|glow", "Highlighter"], ["primer", "Primer"], ["powder", "Powder"], [".", "Other makeup"]],
  skincare: [["\\blip|lippe", "Lip care"], ["sunscreen|spf|sun serum|relief sun|screen", "Sunscreen"], ["\\beye", "Eye care"], ["cleans|wash|micellar", "Cleanser"], ["mask|masque|patch", "Masks + patches"], ["toner|toning|mist|spray", "Toner + mist"], ["exfoli|peel|\\bpads?\\b|bha", "Exfoliant"], ["cream|creme|moistur|lotion|milk|emulsion|émulsion|balm|ointment", "Moisturizer"], ["serum|ampoule|essence|booster|concentrate|solution|niacinamide|acid|ferulic|vitamin", "Serum"], [".", "Other skincare"]],
  haircare: [["shampoo|hairbath", "Shampoo"], ["mask", "Hair mask"], ["conditioner|leave", "Conditioner"], ["oil|serum|drops|concentrate|treatment|perfector", "Hair treatment"], [".", "Styling"]],
  bodycare: [["hand|foot", "Hand + foot"], ["wash|shower|scrub|\\bbar\\b", "Wash + scrub"], [".", "Body lotion"]],
  fragrance: [[".", "Fragrance"]], supplements: [[".", "Wellness"]], tools: [[".", "Tools"]],
};
const PLACE = { Foundation: "Face", Concealer: "Face", Powder: "Face", "Setting spray": "Face", Primer: "Face", "Other makeup": "Face", Blush: "Cheeks", "Bronzer + contour": "Cheeks", Highlighter: "Cheeks", Eyes: "Eyes", Brows: "Eyes", Mascara: "Eyes", Lips: "Lips" };
const CAT_PLACE = { skincare: "Skin", haircare: "Hair", bodycare: "Body", supplements: "Body", fragrance: "Scent" };
const MAKEUP = ["Face", "Cheeks", "Eyes", "Lips"];
const WORDS = [["All", null], ["Makeup", "makeup"], ["Skin", "Skin"], ["Hair", "Hair"], ["Body", "Body"], ["Scent", "Scent"], ["Tools", "Tools"]];

function Word({ label, on, onClick }) {
  return (
    <button onClick={onClick} aria-pressed={on} style={{ background: "none", border: "none", minHeight: 44, padding: "0 4px", fontFamily: "'Jost', sans-serif", fontSize: 15, fontWeight: on ? 500 : 400, color: on ? "#1A1A1A" : "#6B6560", cursor: "pointer" }}>
      <span style={{ paddingBottom: 3, borderBottom: `1.5px solid ${on ? "#1A1A1A" : "transparent"}`, transition: "border-color .2s" }}>{label}</span>
    </button>
  );
}

// children(list, withNotes) draws the grid, so the cards are the app's own
export default function CabinetBrowse({ products, children }) {
  const [at, setAt] = useState(null);
  const [notes, setNotes] = useState(() => { try { return localStorage.getItem("cabinet_browse_preview") === "notes"; } catch { return false; } });
  const pickNotes = (v) => { setNotes(v); try { localStorage.setItem("cabinet_browse_preview", v ? "notes" : "grid"); } catch {} };
  const items = useMemo(() => products.map(p => {
    const kind = (RULES[p.category] || RULES.tools).find(([re]) => new RegExp(re).test((p.name || "").toLowerCase()))[1];
    return { p, kind, place: p.category === "makeup" ? PLACE[kind] : CAT_PLACE[p.category] || "Tools" };
  }), [products]);
  const current = items.filter(i => i.p.status !== "discontinued");
  const has = (w) => w === null || current.some(i => w === "makeup" ? MAKEUP.includes(i.place) : i.place === w);
  const words = WORDS.filter(([, w]) => has(w));
  const inMakeup = at === "makeup" || MAKEUP.includes(at);
  let list = items.filter(i => at === null || (at === "makeup" ? MAKEUP.includes(i.place) : i.place === at));
  if (at && at !== "makeup") {   // same kinds sit together: all the blushes, then the bronzers
    const n = {}; list.forEach(i => { n[i.kind] = (n[i.kind] || 0) + 1; });
    list = [...list].sort((a, b) => n[b.kind] - n[a.kind] || a.kind.localeCompare(b.kind));
  }
  return (<>
    <div role="group" aria-label="Preview only: switch versions" style={{ margin: "0 16px 6px", padding: 3, borderRadius: 12, border: "1.5px dashed #C8B8A2", display: "grid", gridTemplateColumns: "1fr 1fr" }}>
      {[["1. Just the grid", false], ["2. With notes", true]].map(([t, v]) => <button key={t} onClick={() => pickNotes(v)} aria-pressed={notes === v} style={{ height: 36, border: "none", borderRadius: 9, fontFamily: "'Jost', sans-serif", fontSize: 13, color: "#1A1A1A", background: notes === v ? "#EADFD0" : "none", cursor: "pointer" }}>{t}</button>)}
    </div>
    {words.length > 2 && (   // everything is one category: nothing to narrow
      <div style={{ padding: "0 16px" }}>
        <div style={{ display: "flex", justifyContent: words.length > 5 ? "space-between" : "flex-start", gap: words.length > 5 ? 0 : 14 }}>
          {words.map(([l, w]) => <Word key={l} label={l} on={w === "makeup" ? inMakeup : at === w} onClick={() => setAt(w)} />)}
        </div>
        {inMakeup && <div style={{ display: "flex", gap: 18, marginTop: -6, animation: "fadeUp .25s ease" }}>{MAKEUP.filter(has).map(m => <Word key={m} label={m} on={at === m} onClick={() => setAt(at === m ? "makeup" : m)} />)}</div>}
      </div>
    )}
    <div key={at || "all"} style={{ paddingTop: 6 }}>{children(list.map(i => i.p), notes)}</div>
  </>);
}
