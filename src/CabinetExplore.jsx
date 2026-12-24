// PREVIEW ONLY (I40): four ways to dig through someone's cabinet, one kind of product at a time.
// Canvas: https://claude.ai/artifact/P4PmiruuV6nDc6dsmdwtLX. Reads what the profile already loaded; writes nothing.
import { useState, useMemo } from "react";
import { createPortal } from "react-dom";

const SER = "'Cormorant Garamond', serif", INK = "#1A1A1A", G = "#6B6560";
const bare = { border: "none", background: "none", padding: 0, fontFamily: "'Jost', sans-serif", color: INK, textAlign: "left", cursor: "pointer" };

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
const NAME = { Eyes: "Shadow + liner", Lips: "Lipstick + liner" };
const ASK = { Eyes: "eyeshadow", Lips: "lipstick", Brows: "brow product", Fragrance: "perfume", "Bronzer + contour": "bronzer", "Masks + patches": "mask", "Toner + mist": "toner", "Lip care": "lip care", "Wash + scrub": "body wash", Tools: "tools", "Hand + foot": "hand cream" };
const kindName = (k) => NAME[k] || k;
const askName = (k) => ASK[k] || k.toLowerCase();
const PLACES = [["Face", "#F1E3D3"], ["Cheeks", "#F6DCD9"], ["Eyes", "#E5DEEA"], ["Lips", "#F1CFCC"], ["Skin", "#D9E7E3"], ["Hair", "#EADDC6"], ["Body", "#DEE7D3"], ["Scent", "#F4E7C3"], ["Tools", "#E2E1DD"]];

function sortOut(products) {
  const items = products.filter(p => p.status !== "discontinued").map(p => {
    const n = (p.name || "").toLowerCase(), rules = RULES[p.category] || RULES.tools;
    const kind = rules.find(([re]) => new RegExp(re).test(n))[1];
    return { ...p, kind, place: p.category === "makeup" ? PLACE[kind] : CAT_PLACE[p.category] || "Tools", key: p.user_product_id || p.id };
  });
  // Products with a photo first, so the front of a drawer or stack is never blank
  items.sort((a, b) => (b.image_url ? 1 : 0) - (a.image_url ? 1 : 0));
  const kinds = new Map(); items.forEach(i => kinds.set(i.kind, [...(kinds.get(i.kind) || []), i]));
  const byPlace = Object.fromEntries(PLACES.map(([p]) => [p, [...kinds].filter(([, l]) => l[0].place === p).sort((a, b) => b[1].length - a[1].length)]));
  const ranked = [...kinds].sort((a, b) => b[1].length - a[1].length);
  return { items, kinds, byPlace, ranked, count: (p) => byPlace[p].reduce((n, [, l]) => n + l.length, 0) };
}

const CSS = `
@keyframes cxDrop { from { transform: translateY(-22px); opacity: .2 } }
@keyframes cxDeal { from { transform: translate(-20px, -60px) rotate(10deg); opacity: .2 } }
@keyframes cxUp { from { transform: translateY(28px); opacity: .2 } }
.cx-drop { animation: cxDrop .42s cubic-bezier(.34,1.4,.64,1) backwards }
.cx-deal { animation: cxDeal .42s cubic-bezier(.22,1.2,.36,1) backwards }
.cx-up { animation: cxUp .36s cubic-bezier(.22,1,.36,1) backwards }
.cx button:active { transform: scale(.97) }
@media (prefers-reduced-motion: reduce) { .cx-drop, .cx-deal, .cx-up { animation: none } }`;

// Real photos sit on white. On a colored drawer, "multiply" makes that white disappear.
function Free({ Photo, item, size, tilt = 0 }) {
  return <span style={{ display: "block", width: size, height: size, mixBlendMode: "multiply", transform: `rotate(${tilt}deg)`, pointerEvents: "none" }}><Photo product={item} /></span>;
}
const two = { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };
function KindRow({ list, value, onPick }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", marginLeft: -8 }}>
      {list.map(([k, l]) => <button key={k} onClick={() => onPick(k)} aria-pressed={k === value} style={{ ...bare, minHeight: 44, padding: "0 8px", fontSize: 16, fontWeight: k === value ? 500 : 400, color: k === value ? INK : G }}>{kindName(k)} {l.length}</button>)}
    </div>
  );
}
const X = ({ onClick, label = "Close" }) => (
  <button onClick={onClick} aria-label={label} style={{ ...bare, width: 44, height: 44, borderRadius: 22, background: "rgba(255,255,255,.75)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
    <svg width="18" height="18" viewBox="0 0 20 20" stroke={INK} strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>
  </button>
);
// Above the profile, under the app's own product sheet
const Full = ({ bg, children }) => createPortal(
  <div className="cx" style={{ position: "fixed", inset: 0, zIndex: 9999, maxWidth: 480, margin: "0 auto", background: bg, display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top)", isolation: "isolate" }}>{children}</div>, document.body);

function Grid({ Photo, list, onOpen, card = false }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "18px 10px" }}>
      {list.map((i, n) => (
        <button key={i.key} onClick={() => onOpen(i)} aria-label={`${i.brand} ${i.name}`} className={card ? "cx-deal" : "cx-up"} style={{ ...bare, minWidth: 0, textAlign: "center", animationDelay: `${Math.min(n, 12) * 0.03}s` }}>
          <span style={{ height: 118, display: "flex", alignItems: "center", justifyContent: "center", ...(card ? { background: "#FFF", borderRadius: 14, boxShadow: "0 2px 10px rgba(60,40,20,.10)" } : {}) }}><Free Photo={Photo} item={i} size={96} /></span>
          <span style={{ ...two, marginTop: 7, fontSize: 13, lineHeight: 1.25 }}>{i.name}</span>
        </button>
      ))}
    </div>
  );
}

// ─── 1. DRAWERS ─────────────────────────────────────────────────────────────
function Drawers({ d, Photo, onOpen }) {
  const [place, setPlace] = useState(null), [kind, setKind] = useState(null);
  const open = PLACES.filter(([p]) => d.byPlace[p].length);
  const at = open.findIndex(([p]) => p === place), next = open[(at + 1) % open.length]?.[0];
  const go = (p) => { setPlace(p); setKind(null); };
  const kinds = place ? d.byPlace[place] : [], k = kind || kinds[0]?.[0];
  return (<>
    <div style={{ padding: "0 16px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
      {open.map(([p, bg]) => (
        <button key={p} onClick={() => go(p)} aria-label={`Open ${p}, ${d.count(p)} products`} style={{ ...bare, height: 148, minWidth: 0, borderRadius: 18, background: bg, position: "relative", overflow: "hidden", isolation: "isolate" }}>
          <span style={{ position: "absolute", left: 12, top: 8, fontSize: 17, fontWeight: 500 }}>{p}</span>
          <span style={{ position: "absolute", right: 12, top: 10, fontSize: 14, color: "#5B544D" }}>{d.count(p)}</span>
          <span style={{ position: "absolute", left: 0, right: 0, bottom: 4, display: "flex", justifyContent: "center" }}><Free Photo={Photo} item={d.byPlace[p][0][1][0]} size={98} tilt={6} /></span>
        </button>
      ))}
    </div>
    {place && (
      <Full bg={PLACES.find(([p]) => p === place)[1]}>
        <header style={{ flexShrink: 0, padding: "14px 14px 0 20px", display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
          <div><h2 style={{ margin: 0, fontFamily: SER, fontSize: 48, fontWeight: 600, lineHeight: 1 }}>{place}</h2><KindRow list={kinds} value={k} onPick={setKind} /></div>
          <X onClick={() => setPlace(null)} />
        </header>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 14px 24px", isolation: "isolate", background: "inherit" }}>
          <div key={place + k} style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "10px 0" }}>
            {(d.kinds.get(k) || []).map((i, n) => (
              <button key={i.key} onClick={() => onOpen(i)} aria-label={`${i.brand} ${i.name}`} className="cx-drop" style={{ ...bare, height: 142, display: "flex", alignItems: "center", justifyContent: "center", animationDelay: `${Math.min(n, 14) * 0.035}s`, mixBlendMode: "multiply" }}>
                <Free Photo={Photo} item={i} size={112} tilt={[-5, 3, 6, 4, -4, -6, 2, 5, -3][n % 9]} />
              </button>
            ))}
          </div>
        </div>
        {open.length > 1 && <button onClick={() => go(next)} style={{ ...bare, flexShrink: 0, padding: "14px 20px calc(18px + env(safe-area-inset-bottom))", fontSize: 16, fontWeight: 500 }}>Next: {next} ›</button>}
      </Full>
    )}
  </>);
}

// ─── 2. TAP WHERE IT GOES ───────────────────────────────────────────────────
const SPOTS = [["Hair", 92, 58, "l"], ["Skin", 196, 100, "r"], ["Eyes", 246, 170, "r"], ["Cheeks", 150, 214, "l"], ["Lips", 198, 254, "r"], ["Face", 166, 284, "l"], ["Scent", 222, 336, "r"], ["Body", 92, 388, "l"]];
const ZOOM = { Hair: [195, 90, 1.3], Skin: [196, 120, 1.9], Eyes: [196, 165, 2.3], Cheeks: [196, 212, 2.3], Lips: [196, 254, 2.8], Face: [196, 200, 1.25], Scent: [196, 335, 1.9], Body: [196, 330, 1.2], Tools: [196, 200, 1] };
// The hair follows their own Beauty DNA. The face has no skin color on purpose.
function FaceArt({ hairType }) {
  const curls = /curl|coil/i.test(hairType || "");
  const puffs = [[196, 58, 46], [142, 66, 42], [250, 66, 42], [104, 102, 38], [288, 102, 38], [88, 150, 36], [304, 150, 36], [96, 200, 34], [296, 200, 34], [116, 240, 28], [276, 240, 28]];
  const hair = "#EBDDC9", line = { stroke: "#3A332D", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" };
  return (
    <svg width="390" height="430" viewBox="0 0 390 430" fill="none" {...line} aria-hidden="true" style={{ position: "absolute", left: 0, top: 0 }}>
      <path d="M170 288v46c-4 24-70 26-100 58-8 9-12 22-14 42h278c-2-20-6-33-14-42-30-32-96-34-100-58v-46" fill="#FBF8F3" />
      {curls ? <><g fill={hair}>{puffs.map(([x, y, r]) => <circle key={x + "-" + y} cx={x} cy={y} r={r} />)}</g><g fill={hair} stroke="none">{puffs.map(([x, y, r]) => <circle key={x + "-" + y} cx={x} cy={y} r={r - 1.2} />)}<ellipse cx="196" cy="150" rx="96" ry="96" /></g></>
        : <path d="M196 26C130 22 90 68 86 130c-4 58-32 86-24 140 6 34 36 46 62 36 14-6 20-20 16-36l112 0c-4 16 2 30 16 36 26 10 56-2 62-36 8-54-20-82-24-140C302 68 262 22 196 26z" fill={hair} />}
      <path d="M196 72c-46 0-72 36-72 92 0 72 34 134 72 134s72-62 72-134c0-56-26-92-72-92z" fill="#FBF8F3" />
      {curls ? <path d="M124 150c-2-14 10-26 22-24 0-16 18-26 30-16 8-12 30-12 38 0 12-10 32 0 30 16 14-2 26 10 24 24 4-60-28-96-72-96s-76 36-72 96z" fill={hair} />
        : <path d="M122 160c8-46 34-78 74-92 40 14 66 46 74 92-26-14-54-40-74-74-20 34-48 60-74 74z" fill={hair} />}
      <path d="M144 150c9-7 21-8 32-3M216 147c11-5 23-4 32 3M146 171c8 8 22 8 30 0M216 171c8 8 22 8 30 0M148 176l-4 5M161 179v6M174 176l4 5M218 176l-4 5M231 179v6M244 176l4 5" />
      <path d="M198 176c-2 14-8 26-6 34 1 4 8 5 12 3" strokeWidth="1.8" />
      <circle cx="152" cy="214" r="14" fill="#F0B9B4" stroke="none" /><circle cx="240" cy="214" r="14" fill="#F0B9B4" stroke="none" />
      <path d="M176 250c8-8 14-8 20-4 6-4 12-4 20 4-6 12-12 16-20 16s-14-4-20-16z" fill="#C9696B" strokeWidth="1.8" />
    </svg>
  );
}
function FaceMap({ d, Photo, onOpen, hairType }) {
  const [place, setPlace] = useState(null), [kind, setKind] = useState(null);
  const go = (p) => { setPlace(p); setKind(null); };
  const kinds = place ? d.byPlace[place] : [], k = kind || kinds[0]?.[0];
  const [cx, cy, z] = ZOOM[place] || ZOOM.Tools;
  const title = (p) => p === "Face" ? "Base" : p;
  return (<>
    <div style={{ position: "relative", width: 390, height: 430, left: "50%", marginLeft: -195 }}>
      <FaceArt hairType={hairType} />
      {SPOTS.filter(([p]) => d.byPlace[p].length).map(([p, x, y, side]) => {
        const dot = <span aria-hidden="true" style={{ width: 16, height: 16, boxSizing: "border-box", borderRadius: 8, background: INK, border: "3px solid #FFF", flexShrink: 0 }} />;
        const lab = <span style={{ fontSize: 16, fontWeight: 500, background: "#FFF", borderRadius: 13, padding: "2px 10px", boxShadow: "0 1px 5px rgba(60,40,20,.14)", whiteSpace: "nowrap" }}>{title(p)} <span style={{ fontWeight: 400, color: G }}>{d.count(p)}</span></span>;
        return <button key={p} onClick={() => go(p)} style={{ ...bare, position: "absolute", top: y - 22, height: 44, display: "flex", alignItems: "center", gap: 4, ...(side === "r" ? { left: x - 8 } : { right: 390 - x - 8 }) }}>{side === "r" ? <>{dot}{lab}</> : <>{lab}{dot}</>}</button>;
      })}
      {d.byPlace.Tools.length > 0 && <button onClick={() => go("Tools")} style={{ ...bare, position: "absolute", right: 24, top: 0, height: 44, fontSize: 16, fontWeight: 500 }}>Tools <span style={{ fontWeight: 400, color: G }}>{d.count("Tools")}</span></button>}
    </div>
    {place && (
      <Full bg="#F7F5F2">
        <header style={{ flexShrink: 0, height: 270, position: "relative", overflow: "hidden", background: "#F1EBE2" }}>
          <div style={{ position: "absolute", left: "50%", marginLeft: -195, top: 0, width: 390, height: 430, transformOrigin: "0 0", transform: `translate(${195 - cx * z}px, ${135 - cy * z}px) scale(${z})` }}><FaceArt hairType={hairType} /></div>
          <span style={{ position: "absolute", right: 12, top: 12 }}><X onClick={() => setPlace(null)} label="Back to the face" /></span>
        </header>
        <div className="cx-up" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 16px 32px" }}>
          <h2 style={{ margin: "0 4px", fontFamily: SER, fontSize: 38, fontWeight: 600, lineHeight: 1 }}>{title(place)}</h2>
          <div style={{ margin: "0 4px 10px" }}><KindRow list={kinds} value={k} onPick={setKind} /></div>
          <Grid key={place + k} Photo={Photo} list={d.kinds.get(k) || []} onOpen={onOpen} />
        </div>
      </Full>
    )}
  </>);
}

// ─── 3. SHOW ME HER… ────────────────────────────────────────────────────────
function ShowMe({ d, Photo, onOpen, name }) {
  const [kind, setKind] = useState(null), [n, setN] = useState(0), [menu, setMenu] = useState(false);
  const noted = [...d.ranked].sort((a, b) => b[1].filter(i => i.note).length - a[1].filter(i => i.note).length);   // start where they've said the most
  const k = kind || noted[0]?.[0];
  const list = useMemo(() => [...(d.kinds.get(k) || [])].sort((a, b) => (b.note ? 1 : 0) - (a.note ? 1 : 0)), [d, k]);
  if (!list.length) return null;
  const at = n % list.length, i = list[at];
  return (
    <div style={{ padding: "0 20px" }}>
      <p style={{ margin: 0, fontFamily: SER, fontSize: 29, fontWeight: 600, lineHeight: 1.2 }}>Show me {name}’s <button onClick={() => setMenu(true)} aria-haspopup="dialog" style={{ ...bare, font: "inherit", color: "#A83C60", borderBottom: "2px solid #C4577A" }}>{askName(k)}</button></p>
      <button key={i.key} onClick={() => onOpen(i)} style={{ ...bare, display: "block", width: "100%", textAlign: "center", marginTop: 10 }}>
        <span className="cx-drop" style={{ display: "flex", justifyContent: "center", mixBlendMode: "multiply" }}><Free Photo={Photo} item={i} size={190} tilt={[-4, 3, -2, 5][at % 4]} /></span>
        <span className="cx-up" style={{ display: "block", marginTop: 8 }}>
          <span style={{ display: "block", fontSize: 14, color: G }}>{i.brand}</span>
          <span style={{ display: "block", fontSize: 18, fontWeight: 500, lineHeight: 1.25 }}>{i.name}</span>
          {i.note && <span style={{ display: "block", marginTop: 8, fontSize: 16, lineHeight: 1.4 }}>“{i.note}”</span>}
        </span>
      </button>
      {list.length > 1 && <button onClick={() => setN(at + 1)} style={{ ...bare, width: "100%", height: 50, marginTop: 16, borderRadius: 25, background: INK, color: "#FFF", fontSize: 16, fontWeight: 500, textAlign: "center" }}>{at === list.length - 1 ? "Back to the first" : `What else? ${list.length - at - 1} more`}</button>}
      {menu && (
        <Full bg="#F6DFE2">
          <header style={{ padding: "14px 14px 0 20px", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <h2 style={{ margin: 0, fontFamily: SER, fontSize: 38, fontWeight: 600, lineHeight: 1.05 }}>Show me {name}’s…</h2><X onClick={() => setMenu(false)} />
          </header>
          <div className="cx-up" style={{ padding: "18px 11px 24px", overflowY: "auto", display: "flex", flexWrap: "wrap", rowGap: 4 }}>
            {PLACES.flatMap(([p]) => d.byPlace[p]).map(([x]) => <button key={x} onClick={() => { setKind(x); setN(0); setMenu(false); }} style={{ ...bare, minHeight: 44, padding: "0 9px", fontFamily: SER, fontSize: 25, fontWeight: 600, lineHeight: 1 }}>{askName(x)}</button>)}
          </div>
        </Full>
      )}
    </div>
  );
}

// ─── 4. STACKS ──────────────────────────────────────────────────────────────
function Stacks({ d, Photo, onOpen }) {
  const [kind, setKind] = useState(null);
  const top = d.ranked.slice(0, 6), rest = d.ranked.slice(6);
  if (kind) return (
    <div style={{ padding: "0 16px" }}>
      <div style={{ margin: "0 4px 12px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ margin: 0, fontFamily: SER, fontSize: 38, fontWeight: 600, lineHeight: 1.1 }}>{kindName(kind)}</h2>
        <button onClick={() => setKind(null)} style={{ ...bare, minHeight: 48, fontSize: 15, color: G, whiteSpace: "nowrap" }}>Stack them up</button>
      </div>
      <Grid card Photo={Photo} list={d.kinds.get(kind)} onOpen={onOpen} />
    </div>
  );
  const card = (r, x) => ({ position: "absolute", left: "50%", top: 8, width: 116, height: 136, marginLeft: -58, borderRadius: 14, background: "#FFF", boxShadow: "0 2px 10px rgba(60,40,20,.13)", transform: `translateX(${x}px) rotate(${r}deg)`, display: "flex", alignItems: "center", justifyContent: "center" });
  return (
    <div style={{ padding: "0 16px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "18px 8px" }}>
        {top.map(([k, l]) => (
          <button key={k} onClick={() => setKind(k)} style={{ ...bare, minWidth: 0 }}>
            <span style={{ position: "relative", display: "block", height: 158 }}>
              {l.length > 2 && <span style={card(9, 9)} />}{l.length > 1 && <span style={card(-7, -8)} />}<span style={card(1, 0)}><Free Photo={Photo} item={l[0]} size={100} /></span>
            </span>
            <span style={{ display: "block", textAlign: "center", fontSize: 16, fontWeight: 500 }}>{kindName(k)} <span style={{ fontWeight: 400, color: G }}>{l.length}</span></span>
          </button>
        ))}
      </div>
      {rest.length > 0 && <>
        <p style={{ margin: "18px 4px 0", fontSize: 16, fontWeight: 500 }}>And a little of</p>
        <div style={{ margin: "0 -4px", display: "flex", flexWrap: "wrap" }}>{rest.map(([k, l]) => <button key={k} onClick={() => setKind(k)} style={{ ...bare, minHeight: 44, padding: "0 8px", fontSize: 16 }}>{k} <span style={{ color: G }}>{l.length}</span></button>)}</div>
      </>}
    </div>
  );
}

const VIEWS = [["Drawers", Drawers], ["Face", FaceMap], ["Show me", ShowMe], ["Stacks", Stacks]];
export default function CabinetExplore({ products, onProductClick, Photo, name, hairType }) {
  const [view, setView] = useState(() => { try { return Number(localStorage.getItem("cabinet_explore_preview")) || 0; } catch { return 0; } });
  const d = useMemo(() => sortOut(products), [products]);
  const pick = (n) => { setView(n); try { localStorage.setItem("cabinet_explore_preview", String(n)); } catch {} };
  const View = (VIEWS[view] || VIEWS[0])[1];
  if (!d.items.length) return <div style={{ textAlign: "center", padding: "40px 0", fontSize: 15, color: G }}>Nothing here yet</div>;
  return (
    <div className="cx" style={{ isolation: "isolate", background: "#F7F5F2" }}>
      <style>{CSS}</style>
      <div role="group" aria-label="Preview only: switch designs" style={{ margin: "0 16px 18px", padding: 4, borderRadius: 14, border: "1.5px dashed #C8B8A2", display: "grid", gridTemplateColumns: "repeat(4, 1fr)" }}>
        {VIEWS.map(([t], n) => <button key={t} onClick={() => pick(n)} aria-pressed={n === view} style={{ ...bare, height: 40, borderRadius: 10, textAlign: "center", fontSize: 14, fontWeight: n === view ? 500 : 400, background: n === view ? "#EADFD0" : "none" }}>{t}</button>)}
      </div>
      <View key={view} d={d} Photo={Photo} onOpen={onProductClick} name={name} hairType={hairType} />
    </div>
  );
}
