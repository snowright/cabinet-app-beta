// PREVIEW ONLY (I40): the category pills, the same on every cabinet, with a lighter row of sub-pills for what's inside.
// Canvas: https://claude.ai/artifact/P4PmiruuV6nDc6dsmdwtLX. Reads what's already loaded; writes nothing.
import { useEffect, useMemo, useRef, useState } from "react";

// The catalog only knows broad categories, so the kind is read from the product's name. First match wins.
const RULES = {
  makeup: [["setting (spray|mist)|flash mist", "Setting spray"], ["brow", "Brows"], ["mascara|lash ", "Mascara"], ["\\blip|pout|tinted balm|butter gloss|gloss bomb", "Lips"], ["conceal|correct", "Concealer"], ["under eye powder|setting powder|finishing powder|baking", "Powder"],
    ["eyeliner|eye ?shadow|eye |eyes|eyepaint|kajal|shadow|quad|palette|colorfix|color tattoo|mattes", "Eyes"], ["blush|cheek|cloud paint", "Blush"], ["foundation|tint|complexion|cover drops|cc\\+", "Foundation"], ["bronz|contour|lowlight|sculpt", "Bronzer + contour"], ["highlight|luminizer|shimmer|glow", "Highlighter"], ["primer", "Primer"], ["powder", "Powder"], [".", "Other makeup"]],
  skincare: [["\\blip|lippe", "Lip care"], ["sunscreen|spf|sun serum|relief sun|screen", "Sunscreen"], ["\\beye", "Eye care"], ["cleans|wash|micellar", "Cleanser"], ["mask|masque|patch", "Masks + patches"], ["toner|toning|mist|spray", "Toner + mist"], ["exfoli|peel|\\bpads?\\b|bha", "Exfoliant"], ["cream|creme|moistur|lotion|milk|emulsion|émulsion|balm|ointment", "Moisturizer"], ["serum|ampoule|essence|booster|concentrate|solution|niacinamide|acid|ferulic|vitamin", "Serum"], [".", "Other skincare"]],
  haircare: [["shampoo|hairbath", "Shampoo"], ["mask", "Hair mask"], ["conditioner|leave", "Conditioner"], ["oil|serum|drops|concentrate|treatment|perfector", "Hair treatment"], [".", "Styling"]],
  bodycare: [["hand|foot", "Hand + foot"], ["wash|shower|scrub|\\bbar\\b", "Wash + scrub"], [".", "Body lotion"]],
  fragrance: [[".", "Fragrance"]], supplements: [[".", "Wellness"]], tools: [[".", "Tools"]],
};
const kindName = (k) => ({ Eyes: "Shadow + liner", Lips: "Lipstick + liner" })[k] || k;
const kindOf = (p) => (RULES[p.category] || RULES.tools).find(([re]) => new RegExp(re).test((p.name || "").toLowerCase()))[1];

function Pill({ label, on, sub, onClick }) {
  const ref = useRef(null);
  // A pill half hidden at the edge slides into view when picked
  useEffect(() => { if (on) ref.current?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }, [on]);
  // Same look as the pills on your own cabinet today; the button around each is taller, so it's easier to tap
  const look = sub ? { background: on ? "#E3D3BD" : "#EFE9E0", border: `1.5px solid ${on ? "#8B6F47" : "#EFE9E0"}`, color: on ? "#1A1A1A" : "#6B5F56" }
    : { background: on ? "#1A1A1A" : "transparent", border: `1.5px solid ${on ? "#1A1A1A" : "#E5E0D8"}`, color: on ? "#FFF" : "#888" };
  return (
    <button ref={ref} onClick={onClick} aria-pressed={on} style={{ background: "none", border: "none", padding: 0, height: 40, flexShrink: 0, display: "flex", alignItems: "center", cursor: "pointer" }}>
      <span style={{ boxSizing: "border-box", display: "flex", alignItems: "center", borderRadius: 20, padding: "5px 12px", fontFamily: "'DM Mono', monospace", fontSize: 10, fontWeight: 500, whiteSpace: "nowrap", transition: "background .2s, border-color .2s, color .2s", ...look }}>{label}</span>
    </button>
  );
}
const Row = ({ children, style }) => (
  <div style={{ position: "relative", ...style }}>
    <div style={{ display: "flex", gap: 6, overflowX: "auto", scrollbarWidth: "none", padding: "0 40px 0 16px" }}>{children}</div>
    <span aria-hidden="true" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 40, background: "linear-gradient(to right, rgba(247,245,242,0), #F7F5F2)", pointerEvents: "none" }} />
  </div>
);

// children(list) draws the grid, so the cards are the app's own
export default function CabinetBrowse({ products, categories, style, children }) {
  const [cat, setCat] = useState(null), [kind, setKind] = useState(null);
  const items = useMemo(() => products.map(p => ({ p, kind: kindOf(p) })), [products]);
  const current = items.filter(i => i.p.status !== "discontinued");
  const cats = categories.map(c => ({ ...c, n: current.filter(i => i.p.category === c.id).length })).filter(c => c.n);
  const at = cats.some(c => c.id === cat) ? cat : null;                       // the last one in a category was removed
  const counts = {}; if (at) current.filter(i => i.p.category === at).forEach(i => { counts[i.kind] = (counts[i.kind] || 0) + 1; });
  const kinds = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const k = counts[kind] ? kind : null;
  const list = items.filter(i => (!at || i.p.category === at) && (!k || i.kind === k)).map(i => i.p);
  return (<>
    {cats.length > 1 || kinds.length > 1 ? (
      <div style={style}>
        <Row>
          <Pill label={`All · ${current.length}`} on={!at} onClick={() => { setCat(null); setKind(null); }} />
          {cats.map(c => <Pill key={c.id} label={`${c.label} · ${c.n}`} on={at === c.id} onClick={() => { setCat(c.id); setKind(null); }} />)}
        </Row>
        {kinds.length > 1 && <Row key={at} style={{ marginTop: -10, animation: "fadeUp .25s ease" }}>{kinds.map(([x, n]) => <Pill key={x} sub label={`${kindName(x)} · ${n}`} on={k === x} onClick={() => setKind(k === x ? null : x)} />)}</Row>}
      </div>
    ) : null}
    <div key={`${at}-${k}`} style={{ paddingTop: 6 }}>{children(list)}</div>
  </>);
}
