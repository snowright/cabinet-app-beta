import { useState, useRef, useEffect, useMemo, Fragment } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./lib/supabase";
import { BeautyDnaFlow, NewDnaCard, showNewDnaCard, DNA_PREVIEW, StrandBar, signupFill, takeDnaStart, dnaBell, seeDnaBell, DnaBellRow, answeredNewDna, dnaExtras, DNA_EXTRA_COLS } from "./BeautyDNA";
import CabinetBrowse from "./CabinetBrowse.jsx";

// ─── FONTS & GLOBAL STYLES ───────────────────────────────────────────────────
const GlobalStyles = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=Jost:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');

    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    body { background: #F7F5F2; font-family: 'Jost', sans-serif; }
    ::-webkit-scrollbar { display: none; }
    * { scrollbar-width: none; }

    @keyframes fadeUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
    @keyframes shimmer { 0% { background-position: -400px 0; } 100% { background-position: 400px 0; } }
    @keyframes popIn { 0% { transform: scale(0.8); opacity: 0; } 70% { transform: scale(1.05); } 100% { transform: scale(1); opacity: 1; } }
    @keyframes doorOpen { from { transform: perspective(800px) rotateY(-90deg); opacity: 0; } to { transform: perspective(800px) rotateY(0deg); opacity: 1; } }
    @keyframes cabinetReveal { from { opacity: 0; transform: scaleY(0.95); } to { opacity: 1; transform: scaleY(1); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes dnaRing { 0% { transform: scale(.8); opacity: .7; } 100% { transform: scale(1.7); opacity: 0; } }
    .consent-check input:focus-visible + span { outline: 2px solid #8B6F47; outline-offset: 2px; }

    .fade-up { animation: fadeUp 0.45s ease forwards; }
    .pop-in { animation: popIn 0.35s cubic-bezier(0.34,1.56,0.64,1) forwards; }
    .door-open { animation: doorOpen 0.6s cubic-bezier(0.25,0.46,0.45,0.94) forwards; transform-origin: left center; }
    .cabinet-reveal { animation: cabinetReveal 0.5s ease forwards; transform-origin: top center; }

    .product-slot:hover .product-label { opacity: 1; transform: translateY(0); }
    .product-slot:active { transform: scale(0.93); }
    .product-slot { transition: transform 0.15s ease; }
    .shelf-item { transition: transform 0.2s ease, box-shadow 0.2s ease; }
    /* Mouse only: on phones :hover sticks after a tap and left the last-tapped card sitting 3px high */
    @media (hover: hover) and (pointer: fine) { .shelf-item:hover { transform: translateY(-3px); } }
    .shelf-item:active { transform: scale(0.95); }
    .tab-btn { transition: all 0.25s ease; }
    .tab-btn.active { color: #1A1A1A; }
    .search-result:active { background: #F0EDE8; }
    .add-method-btn:active { transform: scale(0.97); }
    .skeleton {
      background: linear-gradient(90deg, #EDE9E3 25%, #E5E0D8 50%, #EDE9E3 75%);
      background-size: 400px 100%;
      animation: shimmer 1.4s infinite;
      border-radius: 8px;
    }
    input:focus { outline: none; }
    /* iOS zooms the page when a field's text is under 16px — keep every field at 16px+ on phones */
    @media (max-width: 768px) { input, textarea, select { font-size: 16px !important; } }
    input[type="search"]::-webkit-search-cancel-button, input[type="search"]::-webkit-search-decoration { -webkit-appearance: none; display: none; }
    textarea:focus { outline: none; }
    button { font-family: 'Jost', sans-serif; cursor: pointer; }

    /* Pill scroll — no visible scrollbar, fade-right peek signals more content */
    .pill-row { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none; padding-right: 40px; }
    .pill-row::-webkit-scrollbar { display: none; }
    .pill-scroll-wrap { position: relative; overflow: hidden; }
  `}</style>
);

// ─── DATA ────────────────────────────────────────────────────────────────────

// MOVE 3: Enrich CATEGORIES with emoji + color — single source of truth
const CATEGORIES = [
  { id: "skincare",  label: "Skincare",   icon: "✦", color: "#C8B8A2", emoji: "🧴", cardColor: "#B8D4E8" },
  { id: "makeup",    label: "Makeup",     icon: "◈", color: "#D4A5A5", emoji: "💄", cardColor: "#D4A0A0" },
  { id: "haircare",  label: "Haircare",   icon: "◉", color: "#A5B8C8", emoji: "💇🏽", cardColor: "#C8B8E8" },
  { id: "fragrance", label: "Fragrance",  icon: "◇", color: "#B8A5C8", emoji: "🌸", cardColor: "#E8D4F0" },
  // ids must match the product_lines.category enum in Supabase
  { id: "bodycare",  label: "Body & Bath",icon: "○", color: "#A5C8B8", emoji: "🌺", cardColor: "#FFD4A0" },
  { id: "tools",     label: "Tools",      icon: "◬", color: "#B8B8B8", emoji: "🪮", cardColor: "#E0DCD6" },
  { id: "supplements", label: "Wellness", icon: "◎", color: "#C8C4A5", emoji: "💛", cardColor: "#FFF0A0" },
];

const CABINET_THEMES = [
  { id: "wood",        label: "Warm Wood",      emoji: "🪵", shelfBg: "linear-gradient(180deg, #C4956A 0%, #A67C52 60%, #8B6340 100%)", shelfShadow: "inset 0 -3px 6px rgba(0,0,0,0.25), inset 0 2px 3px rgba(255,200,140,0.3)", cabinetBg: "linear-gradient(160deg, #2C1810 0%, #3D2314 50%, #2A1508 100%)", cabinetBorder: "#1A0D06", mirrorBg: "linear-gradient(135deg, #F5ECD7 0%, #EDE0C4 40%, #F0E8D0 100%)", edgeBg: "#5C3D1E" },
  { id: "glass",       label: "Glass & Chrome", emoji: "🪟", shelfBg: "linear-gradient(180deg, rgba(200,220,240,0.6) 0%, rgba(180,205,230,0.4) 60%, rgba(160,190,220,0.5) 100%)", shelfShadow: "inset 0 -2px 4px rgba(100,150,200,0.2), 0 1px 0 rgba(255,255,255,0.8)", cabinetBg: "linear-gradient(160deg, #B8C8D8 0%, #C5D5E5 50%, #A8BCCF 100%)", cabinetBorder: "#8AA0B5", mirrorBg: "linear-gradient(135deg, #E8F0F8 0%, #F5F8FC 40%, #EAF2FA 100%)", edgeBg: "#9EB5C8" },
  { id: "maximalist",  label: "Maximalist",     emoji: "🌸", shelfBg: "linear-gradient(180deg, #E8A0BF 0%, #D4709A 60%, #C05080 100%)", shelfShadow: "inset 0 -3px 6px rgba(100,0,50,0.3), inset 0 2px 3px rgba(255,200,220,0.4)", cabinetBg: "linear-gradient(160deg, #2D0A1F 0%, #4A1535 50%, #1F0615 100%)", cabinetBorder: "#7A2050", mirrorBg: "linear-gradient(135deg, #FFE8F5 0%, #FFD0ED 40%, #FFE5F7 100%)", edgeBg: "#8B2060" },
  { id: "mirror",      label: "Mirror Cabinet", emoji: "🪞", shelfBg: "linear-gradient(180deg, rgba(220,230,240,0.7) 0%, rgba(200,215,230,0.5) 60%, rgba(185,205,225,0.65) 100%)", shelfShadow: "inset 0 -2px 4px rgba(80,100,130,0.15), 0 1px 0 rgba(255,255,255,0.9)", cabinetBg: "linear-gradient(160deg, #8090A0 0%, #9AAABB 50%, #788898 100%)", cabinetBorder: "#607080", mirrorBg: "linear-gradient(135deg, #E0E8F0 0%, #EEF4FA 30%, #DDE8F2 60%, #E8F0F8 100%)", edgeBg: "#7090A8" },
];

const MOCK_PRODUCTS = [
  { id: 1,  name: "Laneige Lip Sleeping Mask",             brand: "Laneige",          category: "skincare",  retailer: "Sephora", price: "$24",  emoji: "💊", color: "#FFB3C8" },
  { id: 2,  name: "Tatcha The Water Cream",                brand: "Tatcha",            category: "skincare",  retailer: "Sephora", price: "$68",  emoji: "🧴", color: "#B8D4E8" },
  { id: 3,  name: "Charlotte Tilbury Pillow Talk",         brand: "Charlotte Tilbury", category: "makeup",    retailer: "Sephora", price: "$35",  emoji: "💄", color: "#D4A0A0" },
  { id: 4,  name: "Olaplex No. 3",                         brand: "Olaplex",           category: "haircare",  retailer: "Ulta",    price: "$30",  emoji: "🧪", color: "#C8B8E8" },
  { id: 5,  name: "Sol de Janeiro Brazilian Bum Bum Cream", brand: "Sol de Janeiro",   category: "bodycare",  retailer: "Sephora", price: "$48",  emoji: "🌺", color: "#FFD4A0" },
  { id: 6,  name: "Maison Margiela Replica",               brand: "Maison Margiela",   category: "fragrance", retailer: "Sephora", price: "$165", emoji: "🌸", color: "#E8D4F0" },
  { id: 7,  name: "Glow Recipe Watermelon Toner",          brand: "Glow Recipe",       category: "skincare",  retailer: "Sephora", price: "$39",  emoji: "🍉", color: "#FFB3C0" },
  { id: 8,  name: "Rare Beauty Soft Pinch Blush",          brand: "Rare Beauty",       category: "makeup",    retailer: "Sephora", price: "$23",  emoji: "🌷", color: "#FFB8C8" },
  { id: 9,  name: "Briogeo Scalp Revival Scrub",           brand: "Briogeo",           category: "haircare",  retailer: "Ulta",    price: "$42",  emoji: "🫧", color: "#A8D4C0" },
  { id: 10, name: "Nécessaire Body Serum",                 brand: "Nécessaire",        category: "bodycare",  retailer: "Sephora", price: "$45",  emoji: "✨", color: "#D4E8D0" },
  { id: 11, name: "Le Labo Santal 33",                     brand: "Le Labo",           category: "fragrance", retailer: "Amazon",  price: "$220", emoji: "🕯️", color: "#D8C8B0" },
  { id: 12, name: "Ritual Multivitamin",                   brand: "Ritual",            category: "supplements", retailer: "Amazon",  price: "$35",  emoji: "💛", color: "#FFF0A0" },
];

const SEARCH_DB = [
  ...MOCK_PRODUCTS,
  { id: 13, name: "The Ordinary Niacinamide",          brand: "The Ordinary", category: "skincare",  retailer: "Ulta",    price: "$6",   emoji: "💧", color: "#C8D8E8" },
  { id: 14, name: "NARS Orgasm Blush",                 brand: "NARS",         category: "makeup",    retailer: "Sephora", price: "$32",  emoji: "🍑", color: "#FFD4C0" },
  { id: 15, name: "Dyson Airwrap",                     brand: "Dyson",        category: "haircare",  retailer: "Amazon",  price: "$599", emoji: "💨", color: "#E0D8F0" },
  { id: 16, name: "Cetaphil Gentle Skin Cleanser",     brand: "Cetaphil",     category: "skincare",  retailer: "Amazon",  price: "$14",  emoji: "🫙", color: "#E8EEF4" },
  { id: 17, name: "Fenty Beauty Pro Filt'r Foundation",brand: "Fenty Beauty", category: "makeup",    retailer: "Sephora", price: "$38",  emoji: "🎨", color: "#DEB887" },
  { id: 18, name: "Moroccanoil Treatment",             brand: "Moroccanoil",  category: "haircare",  retailer: "Ulta",    price: "$46",  emoji: "🥜", color: "#D4B896" },
];

const FEED_POSTS = [
  { id: 1, user: "Sofia Reyes",  handle: "@sofiabeauty", avatar: "SR", avatarColor: "#D4A5A5", product: MOCK_PRODUCTS[0], time: "3m ago",  likes: 42  },
  { id: 2, user: "Jade Williams",handle: "@jadewglow",   avatar: "JW", avatarColor: "#A5C8B8", product: MOCK_PRODUCTS[2], time: "17m ago", likes: 118 },
  { id: 3, user: "Priya Patel",  handle: "@priyaglows",  avatar: "PP", avatarColor: "#B8A5C8", product: MOCK_PRODUCTS[5], time: "1h ago",  likes: 204 },
  { id: 4, user: "Mia Chen",     handle: "@miaskincare", avatar: "MC", avatarColor: "#C8B8A2", product: MOCK_PRODUCTS[6], time: "2h ago",  likes: 88  },
  { id: 5, user: "Ava Johnson",  handle: "@avajbeauty",  avatar: "AJ", avatarColor: "#A5B8C8", product: MOCK_PRODUCTS[3], time: "3h ago",  likes: 55  },
];

const MOCK_USERS = [
  { id: "u1", name: "Sofia Reyes",   handle: "@sofiabeauty", avatar: "SR", avatarColor: "#D4A5A5", bio: "Skincare obsessed · Sephora Rouge · she/her",          followers: 1240, following: 380,  cabinetTheme: CABINET_THEMES[2], products: [MOCK_PRODUCTS[0], MOCK_PRODUCTS[1], MOCK_PRODUCTS[6], MOCK_PRODUCTS[7], MOCK_PRODUCTS[9]],          posts: [{ id: "s1", product: MOCK_PRODUCTS[0], time: "3m ago",  likes: 42  }, { id: "s2", product: MOCK_PRODUCTS[6], time: "2d ago", likes: 98 }] },
  { id: "u2", name: "Jade Williams", handle: "@jadewglow",   avatar: "JW", avatarColor: "#A5C8B8", bio: "Clean beauty convert · Haircare nerd",                  followers: 3870, following: 512,  cabinetTheme: CABINET_THEMES[1], products: [MOCK_PRODUCTS[2], MOCK_PRODUCTS[3], MOCK_PRODUCTS[8], MOCK_PRODUCTS[4]],                              posts: [{ id: "j1", product: MOCK_PRODUCTS[2], time: "17m ago", likes: 118 }, { id: "j2", product: MOCK_PRODUCTS[3], time: "5d ago", likes: 74 }] },
  { id: "u3", name: "Priya Patel",   handle: "@priyaglows",  avatar: "PP", avatarColor: "#B8A5C8", bio: "Fragrance collector · Skincare minimalist",              followers: 892,  following: 220,  cabinetTheme: CABINET_THEMES[3], products: [MOCK_PRODUCTS[5], MOCK_PRODUCTS[10], MOCK_PRODUCTS[1], MOCK_PRODUCTS[11]],                           posts: [{ id: "p1", product: MOCK_PRODUCTS[5], time: "1h ago",  likes: 204 }] },
  { id: "u4", name: "Mia Chen",      handle: "@miaskincare", avatar: "MC", avatarColor: "#C8B8A2", bio: "K-beauty enthusiast · 10-step routine advocate",         followers: 5100, following: 890,  cabinetTheme: CABINET_THEMES[0], products: [MOCK_PRODUCTS[6], MOCK_PRODUCTS[0], MOCK_PRODUCTS[1], MOCK_PRODUCTS[7], MOCK_PRODUCTS[9], MOCK_PRODUCTS[11]], posts: [{ id: "m1", product: MOCK_PRODUCTS[6], time: "2h ago",  likes: 88  }, { id: "m2", product: MOCK_PRODUCTS[0], time: "1w ago", likes: 211 }] },
  { id: "u5", name: "Ava Johnson",   handle: "@avajbeauty",  avatar: "AJ", avatarColor: "#A5B8C8", bio: "Makeup artist · Ulta enthusiast",                        followers: 2340, following: 670,  cabinetTheme: CABINET_THEMES[2], products: [MOCK_PRODUCTS[3], MOCK_PRODUCTS[7], MOCK_PRODUCTS[4], MOCK_PRODUCTS[8]],                              posts: [{ id: "a1", product: MOCK_PRODUCTS[3], time: "3h ago",  likes: 55  }] },
];

// ─── HELPERS ─────────────────────────────────────────────────────────────────

// MOVE 3: Single retailer map — replaces retailerColor() + retailerBg()
const RETAILERS = {
  Sephora: { color: "#D4006A", bg: "#FFF0F6" },
  Ulta:    { color: "#F0006E", bg: "#FFF0F8" },
  Amazon:  { color: "#FF9900", bg: "#FFF8EC" },
};
const retailerColor = (r) => RETAILERS[r]?.color || "#888";
const retailerBg    = (r) => RETAILERS[r]?.bg    || "#F5F5F5";

// MOVE 3: Derive emoji/color from CATEGORIES — no more separate functions
const CAT_MAP = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
const categoryEmoji = (cat) => CAT_MAP[cat]?.emoji     || "✨";
const categoryColor = (cat) => CAT_MAP[cat]?.cardColor || "#E8E8E8";

// ─── useCatalog — one paged product list for search and browse (B39, B40, 2026-12-22) ─
// Ranking, accents (Cecred = CÉCRED), typos and paging live in the search_products() DB function,
// so Discover, the + sheet and "Find the right one" always agree. 40 at a time, more on scroll.
const CATALOG_PAGE = 40;
const EMPTY_CATALOG = { key: null, items: [], total: 0, offset: 0, fuzzy: false, error: false };

function useCatalog({ query = "", category = null }) {
  const q = query.trim();
  const key = q || category ? `${category || ""}|${q.toLowerCase()}` : null;
  const [state, setState] = useState(EMPTY_CATALOG);
  const [loadingMore, setLoadingMore] = useState(false);
  const live = useRef(null);      // the list on screen now; late answers for an older one are dropped
  const fetching = useRef(false);

  const fetchPage = async (offset) => {
    const { data, error } = await supabase.rpc("search_products", { p_query: q, p_category: category, p_limit: CATALOG_PAGE, p_offset: offset });
    if (error) console.warn("[catalog]", error.message);
    return { rows: data || [], error: !!error };
  };

  useEffect(() => {
    live.current = key; fetching.current = false; setLoadingMore(false);
    if (!key) { setState(EMPTY_CATALOG); return; }
    const timer = setTimeout(async () => {
      const { rows, error } = await fetchPage(0);
      if (live.current !== key) return;
      setState({ key, items: rows.map(toCardProduct), total: Number(rows[0]?.total || 0), offset: rows.length, fuzzy: !!rows[0]?.fuzzy, error });
    }, q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [key]);

  const current = state.key === key;
  const hasMore = current && !!key && state.offset < state.total;
  const loadMore = async () => {
    if (!hasMore || fetching.current) return;
    fetching.current = true; setLoadingMore(true);
    const { rows, error } = await fetchPage(state.offset);
    if (live.current !== key) return;
    fetching.current = false; setLoadingMore(false);
    setState(s => {
      if (s.key !== key) return s;
      if (error) return { ...s, error: true };
      const have = new Set(s.items.map(p => p.id));
      return { ...s, error: false, items: [...s.items, ...rows.map(toCardProduct).filter(p => !have.has(p.id))],
        offset: rows.length ? s.offset + rows.length : s.total };   // an empty page means we reached the end
    });
  };

  // While typing, the last results stay up until the new ones land
  return { results: key ? state.items : [], total: current ? state.total : 0, fuzzy: current && state.fuzzy, error: current && state.error,
    searching: !!key && !current, hasMore, loadingMore, loadMore };
}
const useProductSearch = (query) => useCatalog({ query });

// Sits under a product list: loads the next page about two screens early, so a fast swipe doesn't hit the end.
// Rows after the first page skip the fade-in: fading while you scroll past looks like blank space.
function LoadMore({ list }) {
  const ref = useRef(null);
  const more = useRef(list.loadMore); more.current = list.loadMore;
  const { hasMore, loadingMore, error, results } = list;
  useEffect(() => {
    if (!hasMore || loadingMore || error || !ref.current) return;
    // Watch the element that actually scrolls (a tab or a sheet), or "just before" wouldn't work inside it
    let root = ref.current.parentElement;
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more.current(); }, { root, rootMargin: "2000px 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [hasMore, loadingMore, error, results.length]);
  if (error) return (
    <div style={{ textAlign: "center", padding: "14px 0", fontSize: 13, color: "#6F6F6F" }}>
      Couldn't load {results.length ? "more" : "products"}. {results.length > 0 && <button onClick={() => more.current()} style={{ minHeight: 44, padding: "0 6px", background: "none", border: "none", fontSize: 13, fontWeight: 600, color: "#8B6F47", cursor: "pointer" }}>Try again</button>}
    </div>
  );
  if (!hasMore) return null;
  return <div ref={ref} role="status" aria-label="Loading more products">{[0, 1].map(i => <div key={i} className="skeleton" style={{ height: 68, borderRadius: 14, marginBottom: 8 }} />)}</div>;
}
const countLabel = (list) => list.total > 0 ? `${list.total.toLocaleString()} ${list.total === 1 ? "product" : "products"}` : "";
const CountLine = ({ list, style = {} }) => {
  const label = countLabel(list);
  return label ? <div aria-live="polite" style={{ fontSize: 12, color: "#6F6F6F", marginBottom: 10, ...style }}>{list.fuzzy ? `No exact match. ${label} that look close` : label}</div> : null;
};

// ─── useKeyboardOpen — true while a text field has focus (mobile keyboard up) ─
// Used to get the bottom nav + FAB out of the way so results aren't buried.
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const isField = (el) => !!el && (el.tagName === "TEXTAREA" || el.isContentEditable ||
      (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "file", "range", "color"].includes(el.type)));
    const onIn  = (e) => { if (isField(e.target)) setOpen(true); };
    // Defer so focus moving between two fields doesn't flash the nav
    const onOut = () => setTimeout(() => setOpen(isField(document.activeElement)), 60);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); };
  }, []);
  return open;
}

// ─── TOASTS — one confirmation system for every action (2026-12-10) ──────────
// toast("Added to your cabinet ✓", { action: { label: "View", onClick } })
// toast("Couldn't save — try again", { error: true })
const toastListeners = new Set();
let toastSeq = 0;
function toast(message, opts = {}) {
  const t = { id: ++toastSeq, message, error: !!opts.error, action: opts.action || null, duration: opts.duration || (opts.action ? 4500 : 2800) };
  if (!t.error) { try { navigator.vibrate?.(8); } catch {} }   // light haptic where supported (Android)
  toastListeners.forEach(fn => fn(t));
}
const toastError = (msg = "Couldn't save — try again") => toast(msg, { error: true });
// submit_product errors: say when it's the daily limit instead of a generic failure
const addErrorMsg = (e, fallback = "Couldn't add that one — try again") =>
  /limit/i.test(e?.message || "") ? "You've added a lot today 🫶 New products open again at midnight" : fallback;

function ToastHost() {
  const [t, setT] = useState(null);
  const keyboardOpen = useKeyboardOpen();
  useEffect(() => {
    let timer;
    const on = (next) => { setT(next); clearTimeout(timer); timer = setTimeout(() => setT(cur => cur?.id === next.id ? null : cur), next.duration); };
    toastListeners.add(on);
    return () => { toastListeners.delete(on); clearTimeout(timer); };
  }, []);
  if (!t) return null;
  // Sits just above the bottom nav (or just above the keyboard while typing); above sheets too
  return createPortal(
    <div key={t.id} role="status" aria-live="polite" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", zIndex: 10001, pointerEvents: "none",
      top: `calc(var(--vvtop, 0px) + var(--vvh, 100dvh) - ${keyboardOpen ? 64 : 136}px - ${keyboardOpen ? "0px" : "env(safe-area-inset-bottom)"})`,
      maxWidth: 440, width: "calc(100% - 32px)", background: t.error ? "#8B2E2E" : "#1A140F", borderRadius: 14, padding: "12px 16px",
      display: "flex", alignItems: "center", gap: 10, animation: "fadeUp 0.22s ease", boxShadow: "0 8px 24px rgba(0,0,0,0.25)" }}>
      {t.error
        ? <span style={{ color: "#FFB4A8", fontSize: 14 }}>!</span>
        : <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="7" stroke="#7EC8A0" strokeWidth="1.2"/><path d="M5 8L7 10L11 6" stroke="#7EC8A0" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      <span style={{ flex: 1, fontSize: 13, color: "#FDFAF7", lineHeight: 1.4 }}>{t.message}</span>
      {t.action && <button onClick={() => { t.action.onClick?.(); setT(null); }} style={{ pointerEvents: "auto", background: "none", border: "none", color: "#C8B8A2", fontSize: 12, fontFamily: "'DM Mono', monospace", cursor: "pointer", padding: "2px 4px", flexShrink: 0 }}>{t.action.label}</button>}
    </div>,
    document.body
  );
}

// ─── useViewportSync — app-wide keyboard handling (2026-12-10) ────────────────
// iOS overlays the keyboard on top of the page instead of resizing it, so anything
// anchored to the bottom (sheets, sticky buttons, auth "Continue") ends up hidden.
// We track the *visible* viewport and expose it as CSS vars the layout uses:
//   --vvh   visible height (shrinks when the keyboard opens)
//   --vvtop how far iOS has panned the page
// Also: when any field gains focus, scroll it to the middle of its scroll container.
function useViewportSync() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const apply = () => {
      const h = vv ? vv.height : window.innerHeight;
      const top = vv ? vv.offsetTop : 0;
      root.style.setProperty("--vvh", `${Math.round(h)}px`);
      root.style.setProperty("--vvtop", `${Math.round(top)}px`);
    };
    apply();
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);

    const onFocus = (e) => {
      const el = e.target;
      if (!el?.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")) return;
      // Wait for the keyboard animation, then bring the field into view ONLY if the keyboard hides it.
      // Scrolling every focused field made screens jump back and forth (e.g. the 6 code boxes on
      // Verify your email, where focus hops box to box and each hop scrolled the page again).
      setTimeout(() => {
        try {
          const vv = window.visualViewport;
          const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
          const r = el.getBoundingClientRect();
          if (r.top >= top + 8 && r.bottom <= top + h - 8) return;   // already visible: leave the page still
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch {}
      }, 320);
    };
    document.addEventListener("focusin", onFocus);
    return () => {
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
}

// ─── MOVE 2: BottomSheet — shared wrapper for all slide-up modals ─────────────
function BottomSheet({ onClose, children, footer = null, keepFooter = false, maxHeight = "88dvh", padding = "20px 20px 40px" }) {
  const keyboardOpen = useKeyboardOpen();
  // Lock the page behind the sheet so drags don't scroll the background or trigger pull-to-refresh
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Rendered into <body> via a portal: a sheet opened inside another layer (e.g. someone
  // else's cabinet, z-index 80) would otherwise be trapped under the bottom nav (z 9999)
  // and its footer button (+ Add to my cabinet) hidden. Portal = always on top, everywhere.
  return createPortal(
    <div
      // Pinned to the VISIBLE viewport, so the sheet sits on top of the keyboard, not behind it
      style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10000, background: "rgba(26,20,15,0.6)", backdropFilter: "blur(8px)", display: "flex", alignItems: "flex-end", overscrollBehavior: "contain" }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div style={{ width: "100%", maxWidth: 480, margin: "0 auto", background: "#FDFAF7", borderRadius: "24px 24px 0 0", animation: "slideUp 0.38s cubic-bezier(0.25,0.46,0.45,0.94)",
        maxHeight: keyboardOpen ? "calc(var(--vvh, 100dvh) - 12px)" : "min(88dvh, calc(var(--vvh, 100dvh) - 24px))",
        display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" }}>
        {/* Fixed header (close button) */}
        <div style={{ flexShrink: 0, background: "rgba(253,250,247,0.97)", backdropFilter: "blur(12px)", padding: "18px 16px 12px", display: "flex", alignItems: "center", justifyContent: "flex-end", borderBottom: "0.5px solid rgba(237,233,227,0.8)" }}>
          <button onClick={onClose} aria-label="Close" style={{ width: 32, height: 32, borderRadius: "50%", background: "#F0EDE8", border: "none", fontSize: 14, color: "#888", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>✕</button>
        </div>
        {/* Scrollable body */}
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding }}>
          {children}
        </div>
        {/* Sticky footer (optional) — always visible, never scrolls away.
            Hidden while typing: it would steal space above the keyboard, and a
            destructive button (Remove) shouldn't sit next to where you're typing. */}
        {footer && (!keyboardOpen || keepFooter) && (
          <div style={{ flexShrink: 0, borderTop: "0.5px solid #EDE9E3", background: "rgba(253,250,247,0.98)", backdropFilter: "blur(12px)", padding: `12px 20px calc(12px + env(safe-area-inset-bottom))` }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  , document.body);
}

// ─── SIGNAL DATA ──────────────────────────────────────────────────────────────
// UX3 (2026-12-10): mock friend avatars + repurchase % removed — they showed fake
// data as real. These return nothing until real signals are computed from user_products.
const friendAvatarsFor  = (_id) => [];
const repurchaseRateFor = (_id) => null;

// ─── SHADE PHOTOS ────────────────────────────────────────────────────────────
// A cabinet entry with a shade ("Colorfix · Nude 8") shows THAT shade's photo and color, from
// product_shades (filled by api/find-shade.js). Lookups are batched and cached; no row / no photo yet →
// the product photo, as before. requestShadePhoto() asks the server to find one (fire-and-forget).
const shadeKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const shadeStore = {
  rows: new Map(),            // `${productId}|${key}` → { image_url, hex, family } | null (checked, none)
  loaded: new Set(),          // productIds already fetched
  queue: new Set(), timer: null, listeners: new Set(),
  get(productId, shade) { return this.rows.get(`${productId}|${shadeKey(shade)}`); },
  emit() { this.listeners.forEach(fn => fn()); },
  want(productId) {
    if (!productId || this.loaded.has(productId) || this.queue.has(productId)) return;
    this.queue.add(productId);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 40);        // one query for every thumb on screen
  },
  async flush() {
    const ids = [...this.queue].filter(id => /^[0-9a-f-]{36}$/.test(id)); this.queue.clear();
    if (!ids.length) return;
    ids.forEach(id => this.loaded.add(id));
    const { data } = await supabase.from("product_shades").select("product_id, key, image_url, hex, family, status").in("product_id", ids);
    (data || []).forEach(r => this.rows.set(`${r.product_id}|${r.key}`, r.status === "found" ? { image_url: r.image_url, hex: r.hex, family: r.family } : null));
    this.emit();
  },
  set(productId, shade, row) { this.rows.set(`${productId}|${shadeKey(shade)}`, row); this.emit(); },
};
function useShadePhoto(productId, shade) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!productId || !shade) return;
    const fn = () => bump(n => n + 1);
    shadeStore.listeners.add(fn); shadeStore.want(productId);
    return () => shadeStore.listeners.delete(fn);
  }, [productId, shade]);
  return productId && shade ? shadeStore.get(productId, shade) || null : null;
}
// A cabinet item is one row of user_products: the same product can be in a cabinet once per shade
// ("Colorfix · Nude 8" and "Colorfix · Nude 11" are two items). sameItem compares rows; ownsShade asks
// whether this exact product + shade is already there (no shade counts as its own "shade").
const sameItem = (a, b) => a && b && (a.user_product_id && b.user_product_id ? a.user_product_id === b.user_product_id : a.id === b.id && shadeKey(a.shade) === shadeKey(b.shade));
const ownsShade = (list, p) => (list || []).some(m => m.id === p.id && shadeKey(m.shade) === shadeKey(p.shade));
const itemKey = (p) => p.user_product_id || `${p.id}|${shadeKey(p.shade)}`;
// For add screens: product ids owned + which shades of each (Set API kept so existing checks still work)
function ownedIndex(list) {
  const ids = new Set(list.map(p => p.id));
  ids.shades = new Map();
  list.forEach(p => { if (!ids.shades.has(p.id)) ids.shades.set(p.id, new Set()); ids.shades.get(p.id).add(shadeKey(p.shade)); });
  ids.hasShade = (id, shade) => !!ids.shades.get(id)?.has(shadeKey(shade));
  return ids;
}
// "You have this too": exact shade when we know it, otherwise the product
const ownsItem = (ids, p) => !!ids && (ids.hasShade && p.shade ? ids.hasShade(p.id, p.shade) : ids.has(p.id));
const shadeRequested = new Set();
async function requestShadePhoto(productId, shade) {
  const k = `${productId}|${shadeKey(shade)}`;
  if (!productId || !shade || !String(shade).trim() || shadeRequested.has(k)) return;
  shadeRequested.add(k);
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch("/api/find-shade", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ productId, shade: String(shade).trim() }) });
    const d = await r.json().catch(() => ({}));
    if (d.found && d.image_url) shadeStore.set(productId, shade, { image_url: d.image_url, hex: d.hex || null });
  } catch {}
}

// ─── PRODUCT THUMB ───────────────────────────────────────────────────────────
// One source of truth for product imagery. Real image → white background
// (transparent PNGs no longer show the colored placeholder through them).
// No image, or image fails to load → colored gradient + category emoji.
function ProductThumb({ product, width = "100%", height = "100%", radius = 0, fontSize = 28, fit = "contain", style = {} }) {
  const [failed, setFailed] = useState(false);
  const shadePhoto = useShadePhoto(product.id, product.shade);
  const src = shadePhoto?.image_url || product.image_url;
  useEffect(() => { setFailed(false); }, [src]);
  const showImg = src && !failed;
  return (
    <div style={{ width, height, borderRadius: radius, flexShrink: 0, position: "relative", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center",
      background: showImg ? "#FFFFFF" : `linear-gradient(145deg, ${product.color}FF, ${product.color}88)`, ...style }}>
      {showImg
        ? <img src={src} alt={product.shade ? `${product.name}, ${product.shade}` : product.name} loading="lazy" onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: fit, position: "absolute", inset: 0 }} />
        : <>
            <div style={{ position: "absolute", top: 0, left: "12%", width: "28%", height: "55%", background: "linear-gradient(180deg,rgba(255,255,255,0.45),transparent)", borderRadius: "50%", transform: "skewX(-10deg)", pointerEvents: "none" }} />
            <span style={{ fontSize, position: "relative", zIndex: 1 }}>{product.emoji}</span>
          </>}
    </div>
  );
}

// ─── COMPACT PRODUCT CARD ────────────────────────────────────────────────────
// Shades: saved on the cabinet item. The list to pick from is the brand's own (from its site via the brand
// backfill → products.metadata.shades, plus shades our finder has photographed → product_shades).
// A dot only shows when we know the real color; no generic swatches.
const brandShadeCache = new Map();
function useBrandShades(productId) {
  const [list, setList] = useState(() => brandShadeCache.get(productId) || null);
  useEffect(() => {
    if (!productId || brandShadeCache.has(productId)) { setList(brandShadeCache.get(productId) || null); return; }
    let live = true;
    Promise.all([
      supabase.from("products").select("metadata").eq("id", productId).maybeSingle(),
      supabase.from("product_shades").select("name, hex, status").eq("product_id", productId),
    ]).then(([a, b]) => {
      const out = new Map();
      (a?.data?.metadata?.shades || []).forEach(x => x?.name && out.set(shadeKey(x.name), { name: x.name, hex: x.hex || null }));
      (b?.data || []).filter(x => x.name && x.status === "found").forEach(x => {
        const k = shadeKey(x.name); out.set(k, { name: out.get(k)?.name || x.name, hex: x.hex || out.get(k)?.hex || null });
      });
      const arr = [...out.values()];
      brandShadeCache.set(productId, arr);
      if (live) setList(arr);
    }).catch(() => live && setList([]));
    return () => { live = false; };
  }, [productId]);
  return list;   // null while loading
}

// Change your shade (one) or add other shades you own (several). Brand list when we have it, typing when we don't.
function ShadePicker({ product, mode, current, owned = [], dots = true, onPick, onCancel }) {
  const shades = useBrandShades(product.id);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState(null);         // null = list; string = typing
  const [picked, setPicked] = useState(() => new Set());
  const multi = mode === "add";
  const ownedKeys = new Set(owned.map(shadeKey));
  const list = (shades || []).filter(s => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const typing = typed !== null || (shades && shades.length === 0);
  const togglePick = (s) => setPicked(prev => { const n = new Set(prev); n.has(s.name) ? n.delete(s.name) : n.add(s.name); return n; });
  const submitTyped = () => { const n = (typed || "").trim().slice(0, 60); if (n) onPick([{ name: n, hex: null }]); };
  const title = multi ? "Add another shade" : (current ? "Change shade" : "Your shade");
  const inputStyle = { flex: 1, minWidth: 0, height: 44, padding: "0 12px", border: "1.5px solid #E5E0D8", borderRadius: 10, fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A", background: "#FFF" };
  return (
    <div style={{ animation: "fadeUp 0.22s ease" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
        <button onClick={onCancel} aria-label="Back" style={{ border: "none", background: "none", fontSize: 13, color: "#8B6F47", padding: "6px 0", cursor: "pointer" }}>← Back</button>
        {multi && picked.size > 0 && <span style={{ fontSize: 12, color: "#999" }}>{picked.size} picked</span>}
      </div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A" }}>{title}</div>
      <div style={{ fontSize: 12, color: "#AAA", marginBottom: 14 }}>{product.brand} {product.name}</div>
      {shades === null ? (
        <div style={{ fontSize: 13, color: "#AAA", padding: "18px 0" }}>Loading shades…</div>
      ) : typing ? (
        <>
          {shades.length === 0 && <div style={{ fontSize: 13, color: "#888", marginBottom: 10 }}>We don't have this one's shades yet — type yours as it's written on the product.</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <input autoFocus value={typed || ""} onChange={e => setTyped(e.target.value)} onKeyDown={e => e.key === "Enter" && submitTyped()} maxLength={60}
              placeholder="e.g. Nude Lace, 220N, Espresso" aria-label="Shade name" style={inputStyle} />
            <button onClick={submitTyped} disabled={!(typed || "").trim()} style={{ padding: "0 16px", borderRadius: 10, border: "none", background: (typed || "").trim() ? "#1A1A1A" : "#CCC", color: "#FFF", fontSize: 14 }}>{multi ? "Add" : "Save"}</button>
          </div>
          {shades.length > 0 && <button onClick={() => setTyped(null)} style={{ marginTop: 12, border: "none", background: "none", padding: 0, color: "#8B6F47", fontSize: 13, cursor: "pointer" }}>Pick from the list instead</button>}
        </>
      ) : (
        <>
          {shades.length > 8 && <input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${shades.length} shades`} aria-label="Search shades" style={{ ...inputStyle, width: "100%", flex: "none", marginBottom: 8, boxSizing: "border-box" }} />}
          <div role="listbox" aria-multiselectable={multi} style={{ maxHeight: "42dvh", overflowY: "auto", margin: "0 -4px" }}>
            {list.map(s => {
              const isCurrent = !multi && shadeKey(s.name) === shadeKey(current);
              const have = multi && ownedKeys.has(shadeKey(s.name));
              const on = multi ? picked.has(s.name) : isCurrent;
              return (
                <button key={s.name} role="option" aria-selected={on} disabled={have}
                  onClick={() => multi ? togglePick(s) : onPick([s])}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "11px 8px", border: "none", borderBottom: "0.5px solid #F3F0EB", background: on ? "#FAF6F0" : "none", textAlign: "left", cursor: have ? "default" : "pointer", opacity: have ? 0.45 : 1, transition: "background 0.15s" }}>
                  <span style={{ width: 22, display: "flex", justifyContent: "center" }}>{dots && s.hex ? <ShadeDot hex={s.hex} size={18} ring /> : null}</span>
                  <span style={{ flex: 1, fontSize: 15, color: "#1A1A1A" }}>{s.name}</span>
                  {have ? <span style={{ fontSize: 11, color: "#999" }}>in your cabinet</span>
                    : on ? <span aria-hidden="true" style={{ fontSize: 14, color: "#1A1A1A", animation: "popIn 0.2s ease" }}>✓</span> : null}
                </button>
              );
            })}
            {!list.length && <div style={{ fontSize: 13, color: "#AAA", padding: "14px 8px" }}>No shade matches "{q}"</div>}
          </div>
          <button onClick={() => setTyped(q)} style={{ marginTop: 12, border: "none", background: "none", padding: 0, color: "#8B6F47", fontSize: 13, cursor: "pointer" }}>Not listed? Type it</button>
          {multi && (
            <button onClick={() => onPick((shades || []).filter(s => picked.has(s.name)))} disabled={!picked.size}
              style={{ width: "100%", marginTop: 16, padding: 14, borderRadius: 12, border: "none", background: picked.size ? "#1A1A1A" : "#CCC", color: "#FFF", fontSize: 14, fontWeight: 500, transition: "background 0.2s" }}>
              {picked.size ? `Add ${picked.size} shade${picked.size === 1 ? "" : "s"}` : "Pick the shades you have"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
// Shades: all makeup, but only hair COLOR products in haircare (a mousse or shampoo has no shade)
const HAIR_COLOR = /\b(dye|hair colou?r|root (touch|cover)|toner|colou?ring|henna|bleach|lightener|tint|semi-permanent|demi-permanent|colou?r[- ]depositing|hair gloss|gloss\+)\b/i;
const HAIR_CARE_FOR_COLOR = /\bcolou?r[- ]?(safe|protect|care|treated)|for colou?r/i;   // shampoo FOR colored hair has no shade
const needsShade = (p) => {
  const cat = p?.category;
  if (cat === "makeup") return true;
  const text = `${p?.name || ""} ${p?.product || ""} ${p?.type || ""}`;
  return cat === "haircare" && HAIR_COLOR.test(text) && !HAIR_CARE_FOR_COLOR.test(text);
};
function ShadeDot({ hex, size = 10, ring = false }) {
  if (!hex) return null;
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: "50%", background: hex, flexShrink: 0, display: "inline-block", boxShadow: ring ? "0 0 0 2px #FFF, 0 0 0 3px #E5E0D8" : "none" }} />;
}
function ShadeChip({ shade, hex }) {
  if (!shade) return null;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, background: "#F5EEE4", borderRadius: 12, padding: "3px 10px", color: "#1A1A1A" }}><ShadeDot hex={hex} />{shade}</span>;
}

// Drawn, never typed: iPhones turn the text heart and arrow characters into emoji (B56). Takes the text color around it.
const Heart = ({ filled = false, size = 14, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true" style={{ display: "inline-block", flexShrink: 0, verticalAlign: "-0.12em", ...style }}>
    <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.7C19.5 15.4 12 20 12 20z" />
  </svg>
);
const SaveLabel = ({ saved }) => <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Heart filled={saved} />{saved ? "Saved" : "Save"}</span>;

// Your own shade on an item sheet (cabinet and wishlist): tap to change it, dashed when there isn't one yet.
function ShadeButton({ shade, hex, onClick, emptyLabel = "+ Add your shade" }) {
  return (
    <button onClick={onClick} aria-label={shade ? `Shade: ${shade}. Change shade` : emptyLabel.replace("+ ", "")}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, background: shade ? "#F5EEE4" : "none", border: shade ? "none" : "1.5px dashed #D9CFC2", borderRadius: 14, padding: "5px 12px", color: shade ? "#1A1A1A" : "#8B6F47", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
      <ShadeDot hex={hex} />{shade || emptyLabel}
      {shade && <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ marginLeft: 2 }}><path d="M2.5 4l2.5 2.5L7.5 4" stroke="#8B6F47" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
    </button>
  );
}

function CardShadeDot({ product }) {
  const shadePhoto = useShadePhoto(product.id, product.shade);
  const hex = product.shadeHex || shadePhoto?.hex;
  return hex ? <span style={{ position: "absolute", right: 6, bottom: 6, display: "flex" }}><ShadeDot hex={hex} size={14} ring /></span> : null;
}

// ─── SHARED PRODUCT PARTS (2026-12-22, card unification) ─────────────────────
// Every place a product shows up is built from these. Change one here and it changes everywhere.
//   ProductText  brand above name, shade with its dot below
//   ProductRow   list row: Discover, Trending, search, swap, prompts
//   CompactCard  grid tile: cabinet, wishlist, prompt answer picker
const tapProps = (fn) => fn ? { role: "button", tabIndex: 0, onClick: fn, onKeyDown: e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); fn(e); } } } : {};
const oneLine = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const clampTo = (n) => n === 1 ? { display: "block", ...oneLine } : { display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical", overflow: "hidden" };

function ProductText({ product, shade = product.shade, lines = 2, size = 14, children = null }) {
  const shadePhoto = useShadePhoto(product.id, shade);
  const tile = size < 13;
  return (
    <span style={{ display: "block", minWidth: 0 }}>
      {product.brand && <span style={{ display: "block", fontFamily: "'DM Mono', monospace", fontSize: tile ? 9 : 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#767676", lineHeight: 1.4, ...oneLine }}>{product.brand}</span>}
      <span style={{ fontSize: size, fontWeight: 500, color: "#1A1A1A", lineHeight: 1.3, ...clampTo(lines) }}>{product.name}</span>
      {shade && <span style={{ display: "flex", alignItems: "center", gap: tile ? 4 : 6, fontSize: tile ? 11 : 12, color: "#333", lineHeight: 1.4, minWidth: 0 }}>
        <ShadeDot hex={product.shadeHex || shadePhoto?.hex} size={tile ? 7 : 8} /><span style={{ ...oneLine, minWidth: 0 }}>{shade}</span>
      </span>}
      {children}
    </span>
  );
}

// One plain line on what a product does (F47). Its home is the item sheet, under category and price.
// HIDDEN until the wording is reviewed: set SHOW_DESCRIPTIONS to true to release it.
// To preview with the descriptions already in the library, open the app with ?descriptions=1
const SHOW_DESCRIPTIONS = false;
const descriptionsOn = SHOW_DESCRIPTIONS || new URLSearchParams(window.location.search).get("descriptions") === "1";
function ProductDescription({ productId }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText("");
    if (!descriptionsOn || !productId) return;
    let live = true;
    supabase.from("products").select("product_lines ( description )").eq("id", productId).maybeSingle()
      .then(({ data }) => { if (live) setText((data?.product_lines?.description || "").trim()); });
    return () => { live = false; };
  }, [productId]);
  return text ? <div style={{ fontSize: 14, color: "#4F4840", lineHeight: 1.45, marginTop: 8 }}>{text}</div> : null;
}

// lead = before the photo (rank), sub = a line under the text, right = the action
function ProductRow({ product, onClick, lead = null, sub = null, right = null, lines = 2, selected, bare = false, index = null, photoOverlay = null }) {
  const anim = index !== null;
  return (
    <div {...tapProps(onClick)} aria-pressed={selected} className={anim ? "fade-up" : undefined}
      style={{ display: "flex", alignItems: "center", gap: 12, textAlign: "left", fontFamily: "'Jost', sans-serif", boxSizing: "border-box", width: "100%", cursor: onClick ? "pointer" : "default",
        ...(bare ? { padding: "8px 0", borderBottom: "0.5px solid #F0EDE8" } : { background: "#FFF", border: `1px solid ${selected ? "#1A1A1A" : "#EDE9E3"}`, borderRadius: 16, padding: "12px 14px", marginBottom: 8 }),
        ...(anim ? { animationDelay: `${Math.min(index, 10) * 0.04}s`, opacity: 0 } : {}) }}>
      {lead}
      <span style={{ position: "relative", flexShrink: 0 }}>
        <ProductThumb product={product} width={40} height={50} radius={8} fontSize={18} style={{ border: "1px solid #EDE9E3", boxSizing: "border-box" }} />
        {photoOverlay}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}><ProductText product={product} lines={lines}>{sub}</ProductText></span>
      {right}
    </div>
  );
}

// owned = you have it too (shown on other people's cabinets and wishlists). selected = picker mode.
function CompactCard({ product, onClick, isOwn, repurchaseStatus, badge = null, owned = false, selected }) {
  const picking = selected !== undefined;
  const corner = { position: "absolute", top: 6, right: 6, width: 20, height: 20, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" };
  return (
    <div {...tapProps(() => onClick(product))} aria-pressed={selected} style={{ background: "#FFF", borderRadius: 12, overflow: "hidden", border: "1px solid #EDE9E3", boxShadow: selected ? "0 0 0 2px #1A1A1A" : "none", transition: "box-shadow 0.15s", cursor: "pointer", width: "100%", boxSizing: "border-box" }} className="shelf-item">
      <div style={{ width: "100%", height: 120, position: "relative", overflow: "hidden" }}>
        <ProductThumb product={product} height={120} style={{ borderBottom: "1px solid #F4F1EC", boxSizing: "border-box" }} />
        {badge && (badge.comments || badge.likes || badge.adds) > 0 && (
          <span aria-label="New activity" style={{ position: "absolute", top: 6, left: 6, display: "flex", alignItems: "center", gap: 4, background: "#D4006A", color: "#FFF", borderRadius: 10, padding: "2px 7px", fontFamily: "'DM Mono', monospace", fontSize: 10, fontWeight: 500, zIndex: 2, animation: "popIn 0.3s ease" }}>
            {badge.comments > 0
              ? <><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>{badge.comments} new</>
              : badge.likes > 0 ? <><Heart filled size={10} />{badge.likes}</> : <>+{badge.adds} added</>}
          </span>
        )}
        {owned && <span role="img" aria-label="In your cabinet" style={{ ...corner, right: "auto", left: 6, background: "#E8F3EC", border: "1px solid #9DBFA6" }}><CheckMark size={11} color="#1F5C38" /></span>}
        {picking
          ? selected && <span aria-hidden="true" style={{ ...corner, width: 22, height: 22, background: "#1A1A1A", animation: "popIn 0.2s ease" }}><CheckMark size={12} color="#FFF" /></span>
          : repurchaseStatus === "repurchased"
          ? <div style={{ ...corner, background: "rgba(74,124,89,0.18)", border: "1px solid rgba(74,124,89,0.3)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", fontSize: 10, color: "#4A7C59" }}>↻</div>
          : repurchaseStatus === "discontinued"
          ? <div style={{ ...corner, background: "rgba(160,140,128,0.15)", border: "1px solid rgba(160,140,128,0.25)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", fontSize: 9, color: "#A08C80" }}>✕</div>
          : isOwn && <div style={{ ...corner, background: "rgba(160,140,128,0.06)", border: "1px dashed rgba(160,140,128,0.25)", fontSize: 9, color: "#C8C0B8", opacity: 0.5 }}>?</div>}
        <CardShadeDot product={product} />
      </div>
      <div style={{ padding: "6px 8px 8px", height: 60, boxSizing: "border-box", overflow: "hidden" }}>
        <ProductText product={product} size={12} lines={product.shade ? 1 : 2} />
      </div>
    </div>
  );
}

// The one grid. Cabinet and Wishlist both use it, so switching tabs never changes the layout.
function TileGrid({ items, keyOf = itemKey, tile, style = {} }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, ...style }}>
      {items.map((p, i) => (
        <div key={keyOf(p)} className="fade-up" style={{ animationDelay: `${Math.min(i, 10) * 0.04}s`, opacity: 0, minWidth: 0 }}>{tile(p)}</div>
      ))}
    </div>
  );
}

// ─── CABINET GRID ────────────────────────────────────────────────────────────
function CabinetGrid({ products, onProductClick, isOwn = true, activeFilter = "all", badges = null, ownedIds = null }) {
  const tile = (p) => <CompactCard product={p} onClick={onProductClick} isOwn={isOwn} repurchaseStatus={p.status} badge={badges?.[p.id] || null} owned={!isOwn && ownsItem(ownedIds, p)} />;
  const activeProducts   = products.filter(p => p.status !== "discontinued");
  const archivedProducts = products.filter(p => p.status === "discontinued");
  const [showArchive, setShowArchive] = useState(false);

  const filteredActive   = activeFilter === "all" ? activeProducts   : activeProducts.filter(p => p.category === activeFilter);
  const filteredArchived = activeFilter === "all" ? archivedProducts : archivedProducts.filter(p => p.category === activeFilter);

  return (
    <div style={{ padding: "0 16px", overflowX: "hidden", width: "100%", boxSizing: "border-box" }}>
      {filteredActive.length === 0 ? (
        <div style={{ textAlign: "center", padding: "40px 0", color: "#CCC" }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>✦</div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 16, color: "#BBB" }}>{activeFilter !== "all" ? "Nothing in this category yet" : isOwn ? "Your cabinet is empty" : "Nothing here yet"}</div>
          {isOwn && <div style={{ fontSize: 12, color: "#CCC", marginTop: 4 }}>Tap + to add your first product</div>}
        </div>
      ) : (
        <TileGrid items={filteredActive} tile={tile} />
      )}

      {filteredArchived.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <div onClick={() => setShowArchive(!showArchive)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: showArchive ? 12 : 0 }}>
            <div style={{ flex: 1, height: 0.5, background: "#E8E2D9" }} />
            <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#C8C0B8", fontFamily: "'DM Mono', monospace", display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
              Tried & moved on
              <span style={{ fontSize: 9, background: "#FFF", border: "1px solid #EDE9E3", borderRadius: 10, padding: "1px 6px" }}>{filteredArchived.length}</span>
              <span style={{ fontSize: 8, transition: "transform 0.2s", display: "inline-block", transform: showArchive ? "rotate(180deg)" : "none" }}>▼</span>
            </div>
            <div style={{ flex: 1, height: 0.5, background: "#E8E2D9" }} />
          </div>
          {showArchive && <TileGrid items={filteredArchived} tile={tile} style={{ opacity: 0.65, filter: "saturate(0.4)" }} />}
        </div>
      )}
    </div>
  );
}

// ─── PRODUCT DETAIL MODAL ────────────────────────────────────────────────────
const NOTE_MAX = 280;

// ─── SOMETHING'S WRONG? (Dec 16) ─────────────────────────────────────────────
// From your own product sheet: swap in the right product (keeps date, verdict, note,
// shade, likes, comments; swap_cabinet_product), or fix brand / name / category
// (fix_product_details: applies now on your own unverified submission, else a suggestion).
function FixMenu({ onPick, onCancel }) {
  const rows = [
    { id: "swap",    label: "It's the wrong product", desc: "Swap in the right one" },
    { id: "photo",   label: "The photo is wrong",     desc: "Shows a different product, shade or a bad shot" },
    { id: "details", label: "Brand or name is off",   desc: "Typo, wrong brand, missing words" },
    { id: "details", label: "Wrong category",         desc: "Like makeup filed as skincare" },
    { id: "shade",   label: "Wrong shade",            desc: "Pick yours from the shade list" },
  ];
  return (
    <div style={{ animation: "fadeUp 0.2s ease" }}>
      <button onClick={onCancel} style={{ background: "none", border: "none", padding: "0 0 10px", fontSize: 13, color: "#8B6F47", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>‹ Back</button>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>What's off?</div>
      <div style={{ fontSize: 13, color: "#6F6F6F", marginTop: 4, marginBottom: 12 }}>Fixing it keeps your date, verdict, note and likes.</div>
      {rows.map((r, i) => (
        <button key={i} onClick={() => onPick(r.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "14px 0", minHeight: 44, background: "none", border: "none", borderBottom: "0.5px solid #EDE9E3", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
          <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 15, color: "#1A1A1A" }}>{r.label}</span>
            <span style={{ fontSize: 12, color: "#6F6F6F" }}>{r.desc}</span>
          </span>
          <span aria-hidden="true" style={{ color: "#9A9188", fontSize: 16 }}>›</span>
        </button>
      ))}
    </div>
  );
}

function SwapProductView({ product, onSwap, onCancel }) {
  const [q, setQ] = useState(product?.name || "");
  const found = useProductSearch(q);
  const { results, searching } = found;
  const [shown, setShown] = useState(8);   // short list + "Show more": the Swap button sits right below it
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const [addOwn, setAddOwn] = useState(false);
  const list = results.filter(r => r.id !== product.id);
  const go = async (target) => {
    if (!target) return;
    setBusy(true);
    const ok = await onSwap(product, target);
    setBusy(false);
    if (ok) onCancel(true);
  };
  return (
    <div style={{ animation: "fadeUp 0.2s ease" }}>
      <button onClick={() => onCancel(false)} style={{ background: "none", border: "none", padding: "0 0 10px", fontSize: 13, color: "#8B6F47", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>‹ Back</button>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A", marginBottom: 10 }}>Find the right one</div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 12px", background: "#F3EEE7", borderRadius: 12, marginBottom: 14 }}>
        <ProductThumb product={product} width={36} height={36} radius={8} fontSize={16} />
        <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <span style={{ fontSize: 11, color: "#6F6F6F" }}>Replacing</span>
          <span style={{ fontSize: 13, color: "#1A1A1A", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{product.brand} · {product.name}</span>
        </span>
      </div>
      <label htmlFor="swap-q" style={{ display: "block", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#737373", marginBottom: 6 }}>Search the library</label>
      <input id="swap-q" value={q} onChange={e => { setQ(e.target.value); setPick(null); setShown(8); }} placeholder="Brand or product name" autoComplete="off"
        style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: "1.5px solid #1A1A1A", background: "#FFF", fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A" }} />
      <div style={{ marginTop: 6 }}>
        {searching && <div style={{ fontSize: 12, color: "#6F6F6F", padding: "10px 0" }}>Searching…</div>}
        {!searching && !found.error && q.trim().length > 0 && list.length === 0 && <div style={{ fontSize: 13, color: "#6F6F6F", padding: "10px 0" }}>No matches in the library.</div>}
        {list.slice(0, shown).map(r => {
          const on = pick?.id === r.id;
          return (
            <ProductRow key={r.id} product={r} onClick={() => setPick(r)} selected={on} right={
              <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", border: on ? "2px solid #1A1A1A" : "1.5px solid #BDB4A8", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {on && <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#1A1A1A" }} />}
              </span>} />
          );
        })}
        {found.error && <div style={{ fontSize: 13, color: "#6F6F6F", padding: "10px 0" }}>Couldn't load products. Try again in a moment.</div>}
        {(shown < list.length || found.hasMore) && (
          <button disabled={found.loadingMore} onClick={() => { if (shown + 20 > list.length) found.loadMore(); setShown(shown + 20); }}
            style={{ width: "100%", minHeight: 44, marginTop: 4, background: "none", border: "1.5px solid #E5E0D8", borderRadius: 12, fontSize: 13, color: "#555", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
            {found.loadingMore ? "Loading…" : `Show more (${found.total.toLocaleString()} in the library)`}
          </button>
        )}
      </div>
      <button onClick={() => setAddOwn(true)} style={{ background: "none", border: "none", padding: "10px 0", fontSize: 13, color: "#8B6F47", textDecoration: "underline", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>Not here? Add it yourself</button>
      <div style={{ fontSize: 12, color: "#4F4F4F", lineHeight: 1.45, margin: "8px 0 12px" }}>✓ Swaps in place. Keeps your added date, verdict, note, likes and comments.</div>
      <button disabled={!pick || busy} onClick={() => go(pick)} style={{ width: "100%", padding: 15, borderRadius: 12, border: "none", background: !pick || busy ? "#BDB4A8" : "#1A1A1A", color: "#FFF", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: pick ? "pointer" : "default" }}>
        {busy ? "Swapping…" : pick ? `Swap to ${pick.brand} ${pick.name}`.slice(0, 60) : "Pick the right product"}
      </button>
      {addOwn && <AddItYourselfSheet initialBrand={product.brand || ""} initialName={q} initialCat={product.category || "makeup"} onClose={() => setAddOwn(false)} onAdded={(p) => go(p)} />}
    </div>
  );
}

function PhotoFlagView({ product, onFlag, onCancel }) {
  const [reason, setReason] = useState(null);
  const [busy, setBusy] = useState(false);
  const reasons = [
    { id: "different_product", label: "It's a different product" },
    ...(product.shade ? [{ id: "wrong_shade", label: `It's not ${product.shade}` }] : []),
    { id: "bad_photo", label: "Blurry, cropped or not the product alone" },
    { id: "other", label: "Something else" },
  ];
  const send = async () => {
    setBusy(true);
    const ok = await onFlag(product, reason);
    setBusy(false);
    if (ok) onCancel(true);
  };
  return (
    <div style={{ animation: "fadeUp 0.2s ease" }}>
      <button onClick={() => onCancel(false)} style={{ background: "none", border: "none", padding: "0 0 10px", fontSize: 13, color: "#8B6F47", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>‹ Back</button>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>What's wrong with the photo?</div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "12px 0 14px" }}>
        <ProductThumb product={product} width={72} height={72} radius={12} fontSize={26} />
        <div style={{ fontSize: 13, color: "#4F4F4F", lineHeight: 1.45 }}>We'd rather show no photo than the wrong one. We'll take it down and find a better one.</div>
      </div>
      {reasons.map(r => {
        const on = reason === r.id;
        return (
          <button key={r.id} onClick={() => setReason(r.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "13px 14px", marginBottom: 8, minHeight: 44, borderRadius: 12, background: on ? "#FFF" : "#F7F3EE", border: on ? "1.5px solid #1A1A1A" : "1px solid #E5DDD2", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif", fontSize: 15, color: "#1A1A1A" }}>
            <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", border: on ? "2px solid #1A1A1A" : "1.5px solid #BDB4A8", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {on && <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#1A1A1A" }} />}
            </span>
            {r.label}
          </button>
        );
      })}
      <button disabled={!reason || busy} onClick={send} style={{ marginTop: 8, width: "100%", padding: 15, borderRadius: 12, border: "none", background: !reason || busy ? "#BDB4A8" : "#1A1A1A", color: "#FFF", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif" }}>
        {busy ? "Sending…" : "Flag this photo"}
      </button>
    </div>
  );
}

function FixDetailsView({ product, onFix, onCancel }) {
  const [info, setInfo] = useState(null);   // { own, verified }
  const [brand, setBrand] = useState(product.brand || "");
  const [name, setName] = useState(product.name || "");
  const [cat, setCat] = useState(product.category || "makeup");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const [{ data: s }, { data: row }] = await Promise.all([
        supabase.auth.getSession(),
        supabase.from("products").select("product_lines ( created_by, is_verified )").eq("id", product.id).maybeSingle(),
      ]);
      const pl = row?.product_lines;
      if (live) setInfo({ own: !!pl && pl.created_by === s?.session?.user?.id && !pl.is_verified, verified: !!pl?.is_verified });
    })();
    return () => { live = false; };
  }, [product.id]);
  const own = !!info?.own;
  const changed = brand.trim() !== (product.brand || "") || name.trim() !== (product.name || "") || cat !== product.category || note.trim().length > 0;
  const save = async () => {
    setBusy(true);
    const res = await onFix(product, {
      brand: brand.trim() !== (product.brand || "") ? brand.trim() : null,
      name: name.trim() !== (product.name || "") ? name.trim() : null,
      category: cat !== product.category ? cat : null,
      note: note.trim() || null,
    });
    setBusy(false);
    if (res) onCancel(true);
  };
  const field = { width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: "1px solid #D9D2C8", background: "#FFF", fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A" };
  const lab = { display: "block", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#737373", margin: "14px 0 6px" };
  return (
    <div style={{ animation: "fadeUp 0.2s ease" }}>
      <button onClick={() => onCancel(false)} style={{ background: "none", border: "none", padding: "0 0 10px", fontSize: 13, color: "#8B6F47", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>‹ Back</button>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>{own ? "Fix the details" : "Suggest a fix"}</div>
      {info && <div style={{ marginTop: 10, padding: "12px 14px", borderRadius: 12, background: "#F3EEE7", fontSize: 13, color: "#333", lineHeight: 1.45 }}>
        {own ? "You added this one, so your fix applies right away. We'll double-check it later." : "This product is shared by everyone who has it, so changes get a quick check first."}
      </div>}
      <label htmlFor="fix-brand" style={lab}>Brand</label>
      <input id="fix-brand" value={brand} onChange={e => setBrand(e.target.value.slice(0, 80))} style={field} />
      <label htmlFor="fix-name" style={lab}>Product name</label>
      <input id="fix-name" value={name} onChange={e => setName(e.target.value.slice(0, 120))} style={field} />
      <div style={lab}>Category</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {CATEGORIES.map(c => {
          const on = cat === c.id;
          return <button key={c.id} onClick={() => setCat(c.id)} style={{ padding: "10px 14px", minHeight: 44, borderRadius: 22, fontSize: 14, fontFamily: "'Jost', sans-serif", background: on ? "#1A1A1A" : "#FFF", color: on ? "#FFF" : "#1A1A1A", border: on ? "1px solid #1A1A1A" : "1px solid #D9D2C8", cursor: "pointer" }}>{c.label}</button>;
        })}
      </div>
      <div style={{ fontSize: 12, color: "#6F6F6F", marginTop: 8 }}>If it adds color, it's makeup.</div>
      {!own && <>
        <label htmlFor="fix-note" style={lab}>Anything else? (optional)</label>
        <input id="fix-note" value={note} onChange={e => setNote(e.target.value.slice(0, 280))} placeholder="What's wrong with it" style={field} />
      </>}
      <button disabled={!changed || busy || !info} onClick={save} style={{ marginTop: 18, width: "100%", padding: 15, borderRadius: 12, border: "none", background: !changed || busy ? "#BDB4A8" : "#1A1A1A", color: "#FFF", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif" }}>
        {busy ? "Saving…" : own ? "Save fix" : "Send suggestion"}
      </button>
    </div>
  );
}

function ProductDetailModal({ product, onClose, onRemove, onRepurchaseChange, isOwn, onAdd, onSaveNote, onSaveShade, onAddShade, onSwapProduct, onFixDetails, onFlagPhoto, ownedShades = [], owned = false, ownerName = "", ownerId = null, ownerHandle = "", openComments = false }) {
  const [shade, setShade]       = useState(product?.shade || "");
  const [shadeHex, setShadeHex] = useState(product?.shadeHex || "");
  const sheetShade = useShadePhoto(product?.id, shade);
  const [shadePicker, setShadePicker] = useState(null);   // null | "change" | "add"
  const [fixView, setFixView] = useState(null);           // null | "menu" | "swap" | "photo" | "details"
  const saveShade = async (name, hex) => {
    const n = (name || "").trim().slice(0, 60), h = hex || "";
    if (n === shade && h === shadeHex) { setShadePicker(null); return; }
    const ok = await onSaveShade?.(product, n || null, n ? (h || null) : null);
    if (ok === false) { toastError("Couldn't save the shade — try again"); return; }
    setShade(n); setShadeHex(n ? h : ""); setShadePicker(null);
    toast(n ? "Shade saved" : "Shade removed");
  };
  const addShades = (list) => { list.forEach(s => onAddShade?.(product, s.name)); setShadePicker(null); onClose?.(); };
  const canEditShade = isOwn && !!onSaveShade;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving]           = useState(false);
  const [note, setNote]                   = useState(product?.note || "");

  const [commentCount, setCommentCount] = useState(0);
  const notes = useItemNotes({ itemId: isOwn || ownerId ? product?.user_product_id : null, userId: ownerId, productId: product?.id, own: isOwn, latest: note,
    onLatest: async (text, opts) => { const ok = await onSaveNote?.(product, text, note, opts); if (ok === false) return false; setNote(text); return true; } });
  const ownerFirst = ownerName ? ownerName.split(" ")[0] : "Their";

  const openUser = (username) => { onClose?.(); openProfile({ username }); };
  if (!product) return null;

  const isArchived   = product.status === "discontinued";
  const isRepurchase = product.status === "repurchased";
  const repurchaseRate = repurchaseRateFor(product.id);
  const friends        = friendAvatarsFor(product.id);
  const categoryLabel  = CATEGORIES.find(c => c.id === product.category)?.label || product.category;

  const handleRemove = () => { setRemoving(true); setTimeout(() => onRemove?.(product), 250); };
  const handleRepurchase = (status) => {
    onRepurchaseChange?.(product, status);   // the sheet stays open, so you can still say why
  };

  return (
    <BottomSheet
      onClose={onClose}
      maxHeight="88dvh"
      footer={confirmRemove || fixView ? null : (
        !isOwn
          ? <div style={{ display: "flex", gap: 8 }}>
              {owned
                ? <div style={{ flex: 1, padding: "14px 0", background: "#E8F3EC", color: "#1F5C38", borderRadius: 12, fontSize: 14, fontWeight: 500, textAlign: "center" }}>✓ In your cabinet</div>
                : <button onClick={() => { onAdd?.(product); onClose(); }} style={{ flex: 1, padding: "14px 0", background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>+ Add to cabinet</button>}
              <SavePill ownerId={ownerId} productId={product.id} fromLibrary={!ownerId} block />
            </div>
          : <button onClick={() => setConfirmRemove(true)} style={{ width: "100%", padding: "12px", background: "none", border: "none", minHeight: 44, color: "#A84848", fontSize: 13, fontWeight: 500, cursor: "pointer" }}>Remove from cabinet</button>
      )}
    >
      {fixView === "menu" ? (
        <FixMenu onCancel={() => setFixView(null)} onPick={(id) => { if (id === "shade") { setFixView(null); if (canEditShade) setShadePicker("change"); } else setFixView(id); }} />
      ) : fixView === "swap" ? (
        <SwapProductView product={{ ...product, shade }} onSwap={onSwapProduct} onCancel={(done) => { if (done) onClose?.(); else setFixView("menu"); }} />
      ) : fixView === "photo" ? (
        <PhotoFlagView product={{ ...product, shade }} onFlag={onFlagPhoto} onCancel={(done) => { if (done) onClose?.(); else setFixView("menu"); }} />
      ) : fixView === "details" ? (
        <FixDetailsView product={product} onFix={onFixDetails} onCancel={(done) => { if (done) onClose?.(); else setFixView("menu"); }} />
      ) : shadePicker ? (
        <ShadePicker product={product} mode={shadePicker} current={shade} owned={[shade, ...(ownedShades || [])].filter(Boolean)}
          onCancel={() => setShadePicker(null)}
          onPick={(list) => shadePicker === "add" ? addShades(list) : saveShade(list[0]?.name, list[0]?.hex)} />
      ) : confirmRemove ? (
        <div style={{ animation: "fadeUp 0.25s ease" }}>
          <div style={{ textAlign: "center", marginBottom: 24 }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#FFF0EB", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path d="M6 7V20C6 20.6 6.4 21 7 21H17C17.6 21 18 20.6 18 20V7" stroke="#D47070" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M4 7H20" stroke="#D47070" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M9 7V4C9 3.4 9.4 3 10 3H14C14.6 3 15 3.4 15 4V7" stroke="#D47070" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
            </div>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>Remove this product?</div>
            <div style={{ fontSize: 13, color: "#AAA", lineHeight: 1.6 }}>{product.name} will be removed entirely.</div>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => setConfirmRemove(false)} style={{ flex: 1, padding: "14px", background: "#F0EDE8", color: "#555", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>Keep it</button>
            <button onClick={handleRemove} disabled={removing} style={{ flex: 1, padding: "14px", background: removing ? "#E0A0A0" : "#D47070", color: "#FFF", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>{removing ? "Removing…" : "Remove"}</button>
          </div>
        </div>
      ) : (
        <>
          {(isOwn || ownerName) && <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: isOwn && !isArchived ? "#1F5C38" : "#555", marginBottom: 10 }}>{isOwn ? (isArchived ? "In Tried & moved on" : "In your cabinet") : `In ${ownerName.split(" ")[0]}'s cabinet`}</div>}
          <ProductThumb product={{ ...product, shade }} height={ownerId ? 120 : 160} radius={16} fontSize={56} style={{ border: "1px solid #EDE9E3", marginBottom: 12, filter: isArchived ? "saturate(0.4)" : "none" }} />

          <div style={{ marginBottom: 14, position: "relative", paddingRight: ownerId ? 44 : 0 }}>
            {ownerId && <ShareIcon onClick={() => shareLink({ handle: ownerHandle, productId: product.id, title: product.name, text: `${product.name} on cabinet.` })} />}
            <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#767676", fontFamily: "'DM Mono', monospace", marginBottom: 3 }}>{product.brand}</div>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: isArchived ? "#888" : "#1A1A1A", lineHeight: 1.2, marginBottom: 4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{product.name}</div>
            <div style={{ fontSize: 12, color: "#767676" }}>{categoryLabel}{product.price ? ` · ${product.price}` : ""}</div>
            <ProductDescription productId={product.id} />
            {(shade || (canEditShade && needsShade(product))) && (
              <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                {canEditShade
                  ? <ShadeButton shade={shade} hex={shadeHex || sheetShade?.hex} onClick={() => setShadePicker("change")} />
                  : <ShadeChip shade={shade} hex={shadeHex || sheetShade?.hex} />}
                {canEditShade && shade && onAddShade && (
                  <button onClick={() => setShadePicker("add")} style={{ border: "none", background: "none", padding: 0, color: "#8B6F47", fontSize: 13, cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>+ Another shade</button>
                )}
                {canEditShade && product.shadeFromScan && shade && <span style={{ fontSize: 11, color: "#999" }}>from your photo</span>}
              </div>
            )}
          </div>

          {isOwn && <>
            <NoteField placeholder="Write a note" draftKey={`cab-${itemKey(product)}`} place="cabinet" onSave={async (t) => { const ok = await notes.add(t); if (ok) toast("Note saved · visible on your cabinet"); return ok; }} />
            <div style={{ display: "flex", gap: 8, margin: "10px 0 18px" }}>
              {[
                { on: isRepurchase, label: "↻ Would rebuy", next: isRepurchase ? "using" : "repurchased", c: "#2F6340", bg: "#EAF3EC" },
                { on: isArchived, label: "✕ Wouldn't rebuy", next: isArchived ? "using" : "discontinued", c: "#5F554C", bg: "#F0EAE3" },
              ].map(v => (
                <button key={v.label} onClick={() => handleRepurchase(v.next)} aria-pressed={v.on} style={{ flex: 1, minHeight: 52, padding: "0 4px", borderRadius: 12, border: `1.5px solid ${v.on ? v.c : "#CFC6BB"}`, background: v.on ? v.bg : "#FFF", color: v.on ? v.c : "#1A1A1A", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer", transition: "all 0.2s" }}>{v.label}</button>
              ))}
            </div>
          </>}
          {!isOwn && ownerId && (isRepurchase || isArchived) && <div style={{ fontSize: 16, fontWeight: 600, color: isRepurchase ? "#2F6340" : "#5F554C", marginBottom: 14 }}>{isRepurchase ? "↻" : "✕"} {ownerFirst === "Their" ? "They" : ownerFirst} {isRepurchase ? "would" : "wouldn't"} rebuy</div>}
          {(isOwn || ownerId) && <NoteList notes={notes} own={isOwn} onOpenUser={openUser} tight={commentCount > 0} />}
          {ownerId && <SocialBar card onCount={setCommentCount} ownerId={ownerId} productId={product.id} ownerHandle={ownerHandle} ownerFirst={ownerFirst} productName={product.name} product={{ ...product, shade, shadeHex }} mine={isOwn} showSave={false} autoOpenComments={openComments}
            onMakeNote={isOwn && !notes.list.length ? notes.add : null} />}

          {isOwn && onSwapProduct && (
            <button onClick={() => setFixView("menu")} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, marginBottom: 6, background: "none", border: "none", fontFamily: "'Jost', sans-serif", fontSize: 13, color: "#8B6F47", cursor: "pointer" }}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" stroke="#8B6F47" strokeWidth="1.2" fill="none"/><path d="M7 4v3.5M7 9.6v.1" stroke="#8B6F47" strokeWidth="1.4" strokeLinecap="round"/></svg>
              Something's wrong with this product?
            </button>
          )}

          {!isOwn && friends.length > 0 && (
            <div style={{ borderTop: "0.5px solid #F0EDE8", paddingTop: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#BBB", fontFamily: "'DM Mono', monospace", marginBottom: 10 }}>Friends who have this</div>
              {friends.map((f, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <div style={{ width: 26, height: 26, borderRadius: "50%", background: f.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 600, color: "#FFF", fontFamily: "'DM Mono', monospace" }}>{f.initials}</div>
                  <span style={{ fontSize: 12, color: "#555" }}>{f.initials}</span>
                  <span style={{ fontSize: 10, color: "#4A7C59" }}>↻</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </BottomSheet>
  );
}

// ─── ADD PRODUCT — search, scan (shelf / product / order), browse, add-it-yourself ─
// 2026-12-10: replaces the fake email + barcode screens. One pipeline: photo → /api/scan
// (Claude reads it) → match_catalog (fuzzy) → review → add. Photos are never stored.

const toCardProduct = (p) => {
  const pl = p.product_lines; const cat = pl?.category || p.category || "other";
  // catalog matches (match_catalog) call it product_id, table rows call it id
  return { id: p.id ?? p.product_id, name: pl?.name || p.line_name || p.name, brand: pl?.brands?.name || p.brand || "", category: cat,
    price: p.price_usd ? `$${p.price_usd}` : "", image_url: p.image_url || null, emoji: categoryEmoji(cat), color: categoryColor(cat) };
};

// Photos for new products are found in the background (2026-12-11). Nothing waits on them:
// findImageFor() announces "pending", then the url when it lands, and every screen showing
// that product (scan review, onboarding row, your cabinet) swaps the photo in on its own.
// The server saves the photo either way, so a closed app shows it on the next load.
const imageStore = {
  pending: new Set(), listeners: new Set(),
  emit(evt) { this.listeners.forEach(fn => fn(evt)); },
};
function useImageUpdates(onFound) {
  const [, bump] = useState(0);
  const ref = useRef(onFound); ref.current = onFound;
  useEffect(() => {
    const fn = (evt) => { if (evt.url) ref.current?.(evt.productId, evt.url); bump(n => n + 1); };
    imageStore.listeners.add(fn);
    return () => imageStore.listeners.delete(fn);
  }, []);
  return (productId) => imageStore.pending.has(productId);   // isPending(id)
}
// A product from a brand new to the catalog: ask the server to bring in the rest of that brand's lineup
// (server checks the brand is new and hasn't been filled yet, so calling this for any add is cheap).
const brandFillAsked = new Set();
async function fillBrandFor(productId) {
  if (!productId || brandFillAsked.has(productId)) return;
  brandFillAsked.add(productId);
  try {
    const { data: { session } } = await supabase.auth.getSession();
    fetch("/api/backfill-brands", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ productId }) }).catch(() => {});
  } catch {}
}
async function findImageFor(productId) {
  if (!productId || imageStore.pending.has(productId)) return null;
  imageStore.pending.add(productId); imageStore.emit({ productId, pending: true });
  let url = null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch("/api/find-image", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ productId }) });
    const d = await r.json().catch(() => ({}));
    url = d.found ? d.image_url : null;
  } catch {}
  imageStore.pending.delete(productId); imageStore.emit({ productId, url });
  return url;
}
const withImage = (id, url) => (p) => p?.id === id && !p.image_url ? { ...p, image_url: url } : p;

// Small "photo on the way" shimmer laid over a product thumbnail
const PhotoPendingOverlay = () => (
  <span aria-label="Photo on the way" className="skeleton" style={{ position: "absolute", inset: 0, opacity: 0.55, borderRadius: "inherit" }} />
);

// Shrink the photo on the phone before upload (fast, cheap, under Vercel's body limit)
async function photoToBase64(file, maxDim = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82).split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}

function AddProductModal({ onClose, onAdd, onBulkAdd, ownedIds = new Set(), userId = null, initialMode = "cabinet" }) {
  const [mode, setMode]                         = useState(initialMode === "wishlist" ? "wishlist" : "cabinet");   // where a pick goes
  const wish = mode === "wishlist";
  const myWishlist = useWishlist(userId);
  const wishedIds = new Set(myWishlist.items.map(i => i.id));
  const [searchQuery, setSearchQuery]           = useState("");
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [scan, setScan]                         = useState(null);   // { mode, file }
  const [manual, setManual]                     = useState(false);
  const [listOpen, setListOpen]                 = useState(false);   // Add a list (type, paste, dictate)
  const pickers = { shelf: useRef(null), product: useRef(null), order: useRef(null) };
  const found = useProductSearch(searchQuery);
  const { results, searching } = found;
  const browse = useCatalog({ category: selectedCategory });

  const [shadeFor, setShadeFor] = useState(null);   // product id whose "another shade" box is open
  const [shadeText, setShadeText] = useState("");
  const handleWish = async (product) => {
    if (wishedIds.has(product.id)) { toast("Already on your wishlist"); return; }
    const ok = await saveToWishlist(null, product.id);
    if (!ok) { toastError("Couldn't save that one — try again"); return; }
    toast("Saved to your wishlist", { action: { label: "View", onClick: openMyWishlist } });
    onClose();
  };
  const handleAdd = (product) => {
    if (wish) { handleWish(product); return; }
    if (ownedIds.has(product.id)) {
      if (needsShade(product) && !product.shade) { setShadeFor(product.id); setShadeText(""); return; }   // another shade of it
      if (!ownedIds.hasShade || ownedIds.hasShade(product.id, product.shade)) { toast("Already in your cabinet ✓"); return; }
    }
    onAdd(product); onClose();
  };
  const addShade = (product) => {
    const shade = shadeText.trim().slice(0, 60);
    if (!shade) return;
    if (ownedIds.hasShade?.(product.id, shade)) { toast(`${shade} is already in your cabinet ✓`); return; }
    onAdd({ ...product, shade }); onClose();
  };
  const startScan = (mode, e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) setScan({ mode, file }); };

  if (listOpen) return <AddListSheet onClose={() => setListOpen(false)} onFind={(text) => { lastListText = text; setListOpen(false); setScan({ mode: "list", text }); }} />;
  if (scan) return <ScanFlow mode={scan.mode} file={scan.file} text={scan.text} onRetry={scan.mode === "list" ? () => { setScan(null); setListOpen(true); } : null} ownedIds={ownedIds} onClose={() => setScan(null)} onDone={(list) => { onBulkAdd(list); onClose(); }} />;
  // B38 (2026-12-17): the "Add it yourself" path decides everything here and always closes. It used
  // to go through handleAdd, which for a product you already own (another shade) opened a shade box
  // that only exists in search results, so "Yes, that's it" just dropped you back on this page.
  const addManual = (p) => {
    if (wish) { if (wishedIds.has(p.id)) { toast("Already on your wishlist"); onClose(); return; } handleWish(p); return; }
    const owned = ownedIds.hasShade ? ownedIds.hasShade(p.id, p.shade) : ownedIds.has(p.id);
    if (owned) { toast(p.shade ? `${p.shade} is already in your cabinet ✓` : "Already in your cabinet ✓"); onClose(); return; }
    onAdd(p); onClose();
  };
  if (manual) return <AddItYourselfSheet initialName={searchQuery} toWishlist={wish} askShade onClose={() => setManual(false)} onAdded={addManual} />;

  const searchRow = (product) => {
    const have = ownedIds.has(product.id), wished = wishedIds.has(product.id);
    return <ProductRow product={product} onClick={() => handleAdd(product)}
      sub={!wish && have && <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 3 }}><InCabinetChip />{needsShade(product) && <span style={{ fontSize: 12, color: "#8B6F47" }}>+ another shade</span>}</span>}
      right={wish
        ? <span style={{ flexShrink: 0, minHeight: 36, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 20, fontSize: 13, fontWeight: 600, boxSizing: "border-box", border: `1.5px solid ${wished ? "#D4006A" : "#1A1A1A"}`, background: wished ? "#D4006A" : "#FFF", color: wished ? "#FFF" : "#1A1A1A" }}><SaveLabel saved={wished} /></span>
        : have ? null : <span style={{ flexShrink: 0, minHeight: 36, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 20, fontSize: 13, fontWeight: 600, boxSizing: "border-box", border: "1.5px solid #1A1A1A", color: "#1A1A1A" }}>+ Add</span>} />;
  };
  const shadeBox = (product) => shadeFor === product.id ? (
    <div style={{ display: "flex", gap: 8, margin: "-2px 0 10px 58px" }}>
      <input autoFocus value={shadeText} onChange={e => setShadeText(e.target.value)} onKeyDown={e => e.key === "Enter" && addShade(product)} maxLength={60}
        placeholder="Which shade?" aria-label={`Shade of ${product.name} to add`} style={{ flex: 1, minWidth: 0, height: 40, padding: "0 12px", borderRadius: 10, border: "1.5px solid #E5E0D8", fontSize: 16, fontFamily: "'Jost', sans-serif" }} />
      <button onClick={() => addShade(product)} disabled={!shadeText.trim()} style={{ height: 40, padding: "0 14px", borderRadius: 10, border: "none", background: shadeText.trim() ? "#1A1A1A" : "#CCC", color: "#FFF", fontFamily: "'Jost', sans-serif", fontSize: 14 }}>Add</button>
    </div>
  ) : null;
  const tile = { background: "#F7F4F0", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: "16px 14px", textAlign: "left", display: "flex", flexDirection: "column", gap: 10, cursor: "pointer", fontFamily: "'Jost', sans-serif" };

  return (
    <BottomSheet onClose={onClose} maxHeight="88dvh" padding="4px 20px 32px">
      {/* Hidden pickers: camera for shelf/product, photo library for order screenshots */}
      <input ref={pickers.shelf}   type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => startScan("shelf", e)} />
      <input ref={pickers.product} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => startScan("product", e)} />
      <input ref={pickers.order}   type="file" accept="image/*" style={{ display: "none" }} onChange={e => startScan("order", e)} />

      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A", marginBottom: 12 }}>
        {selectedCategory ? CATEGORIES.find(c => c.id === selectedCategory)?.label : wish ? "Add to wishlist" : "Add to cabinet"}
      </div>

      <div role="tablist" aria-label="Where it goes" style={{ display: "flex", background: "#F0EDE8", borderRadius: 12, padding: 3, marginBottom: 14 }}>
        {[{ id: "cabinet", label: "I own it" }, { id: "wishlist", label: <><Heart /> I want it</> }].map(m => (
          <button key={m.id} role="tab" aria-selected={mode === m.id} onClick={() => setMode(m.id)}
            style={{ flex: 1, minHeight: 40, border: "none", borderRadius: 10, background: mode === m.id ? "#FFF" : "transparent", boxShadow: mode === m.id ? "0 1px 3px rgba(0,0,0,0.08)" : "none", fontSize: 13, fontWeight: mode === m.id ? 500 : 400, color: mode === m.id ? (m.id === "wishlist" ? "#D4006A" : "#1A1A1A") : "#767676", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>{m.label}</button>
        ))}
      </div>

      {!selectedCategory && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, background: "#F0EDE8", border: "1.5px solid #E5E0D8", borderRadius: 12, padding: "0 14px", height: 48, marginBottom: 14 }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.5" stroke="#8B6F47" strokeWidth="1.5"/><path d="M11 11L14 14" stroke="#8B6F47" strokeWidth="1.5" strokeLinecap="round"/></svg>
          <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search by brand or product…" type="search" enterKeyHint="search" autoCorrect="off" style={{ border: "none", background: "none", fontSize: 16, fontFamily: "'Jost', sans-serif", flex: 1, outline: "none", color: "#1A1A1A" }} />
        </label>
      )}

      {searchQuery.trim().length > 0 ? (
        <div>
          {searching && results.length === 0 && [1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 76, marginBottom: 6 }} />)}
          <CountLine list={found} />
          {found.hasMore && (
            <button onClick={() => setManual(true)} style={{ display: "block", minHeight: 44, margin: "-14px 0 0", padding: 0, background: "none", border: "none", fontSize: 13, color: "#8B6F47", cursor: "pointer", textAlign: "left" }}>
              Can't see it? <b style={{ fontWeight: 600 }}>Add it yourself</b>
            </button>
          )}
          {results.map(p => <Fragment key={p.id}>{searchRow(p)}{shadeBox(p)}</Fragment>)}
          <LoadMore list={found} />
          {!searching && !found.hasMore && (
            <button onClick={() => setManual(true)} style={{ width: "100%", marginTop: 8, padding: 14, background: "none", border: "1.5px dashed #D8D2CA", borderRadius: 12, fontSize: 13, color: "#555", cursor: "pointer" }}>
              {results.length ? "Not here? " : "No match. "}<b style={{ fontWeight: 600 }}>Add "{searchQuery.trim()}" yourself</b>
            </button>
          )}
        </div>
      ) : selectedCategory ? (
        <div>
          <button onClick={() => setSelectedCategory(null)} style={{ background: "none", border: "none", color: "#8B6F47", fontSize: 13, marginBottom: 12, padding: 0, cursor: "pointer" }}>← Back</button>
          <CountLine list={browse} />
          {browse.searching && [1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 76, marginBottom: 6 }} />)}
          {!browse.searching && browse.results.map(p => <Fragment key={p.id}>{searchRow(p)}{shadeBox(p)}</Fragment>)}
          <LoadMore list={browse} />
        </div>
      ) : wish ? (
        <>
          <div style={{ fontSize: 13, color: "#888", lineHeight: 1.5, marginBottom: 16 }}>Search for something you want to try. It goes on your wishlist, and when you buy it, one tap moves it into your cabinet.</div>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#888", marginBottom: 10 }}>Or browse</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 20 }}>
            {CATEGORIES.map(c => <button key={c.id} onClick={() => setSelectedCategory(c.id)} style={{ border: "1.5px solid #E5E0D8", background: "#FFF", borderRadius: 20, padding: "8px 14px", fontSize: 12, color: "#555", cursor: "pointer" }}>{c.label}</button>)}
          </div>
          <div style={{ textAlign: "center", fontSize: 13, color: "#888" }}>Can't find it? <button onClick={() => setManual(true)} style={{ background: "none", border: "none", padding: 0, color: "#8B6F47", fontWeight: 500, fontSize: 13, cursor: "pointer", textDecoration: "underline" }}>Add it yourself</button></div>
        </>
      ) : (
        <>
          <button onClick={() => pickers.shelf.current?.click()} style={{ width: "100%", background: "#1A140F", border: "none", borderRadius: 20, padding: 20, textAlign: "left", display: "flex", alignItems: "center", gap: 16, cursor: "pointer", marginBottom: 12 }}>
            <span aria-hidden="true" style={{ width: 60, height: 60, borderRadius: 14, background: "#2C1810", display: "flex", flexDirection: "column", justifyContent: "space-around", padding: 8, boxSizing: "border-box", flexShrink: 0 }}>
              {[["#FFB3C8", "#B8D4E8", "#D4A0A0"], ["#B8D4E8", "#D4A0A0", "#FFB3C8"]].map((row, r) => (
                <span key={r} style={{ display: "flex", gap: 4, alignItems: "flex-end", borderBottom: "3px solid #A67C52", paddingBottom: 1 }}>
                  {row.map((c, i) => <span key={i} style={{ width: 9, height: [13, 9, 12][(i + r) % 3], borderRadius: 3, background: c }} />)}
                </span>
              ))}
            </span>
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#FDFAF7", lineHeight: 1.1 }}>Snap your shelf</span>
              <span style={{ display: "block", fontSize: 13, color: "#C8B8A2", marginTop: 4, lineHeight: 1.4 }}>One photo, your whole cabinet. We'll find every product.</span>
            </span>
          </button>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginBottom: 18 }}>
            <button onClick={() => pickers.product.current?.click()} style={tile}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="7" width="8" height="15" rx="2"/><path d="M10 7V4h4v3"/></svg>
              <span><span style={{ display: "block", fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>One product</span><span style={{ display: "block", fontSize: 11, color: "#888", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>Snap the label</span></span>
            </button>
            <button onClick={() => pickers.order.current?.click()} style={tile}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>
              <span><span style={{ display: "block", fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>Order screenshot</span><span style={{ display: "block", fontSize: 11, color: "#888", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>Sephora, Ulta, Amazon</span></span>
            </button>
          </div>
          <button onClick={() => setListOpen(true)} style={{ ...tile, flexDirection: "row", alignItems: "center", gap: 12, width: "100%", marginTop: -6, marginBottom: 18 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h7"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>
            <span style={{ flex: 1 }}><span style={{ display: "block", fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>Add a list</span><span style={{ display: "block", fontSize: 11, color: "#888", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>Type, paste or say it</span></span>
            <span aria-hidden="true" style={{ color: "#B5A898", fontSize: 18 }}>›</span>
          </button>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#888", marginBottom: 10 }}>Or browse</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 20 }}>
            {CATEGORIES.map(c => <button key={c.id} onClick={() => setSelectedCategory(c.id)} style={{ border: "1.5px solid #E5E0D8", background: "#FFF", borderRadius: 20, padding: "8px 14px", fontSize: 12, color: "#555", cursor: "pointer" }}>{c.label}</button>)}
          </div>
          <div style={{ textAlign: "center", fontSize: 13, color: "#888" }}>Can't find it? <button onClick={() => setManual(true)} style={{ background: "none", border: "none", padding: 0, color: "#8B6F47", fontWeight: 500, fontSize: 13, cursor: "pointer", textDecoration: "underline" }}>Add it yourself</button></div>
        </>
      )}
    </BottomSheet>
  );
}

// ─── ADD A LIST (2026-12-18) ── type, paste or dictate several products; opens the same review list as a scan.
// Dictation is the phone keyboard's own mic: nothing to install or allow, works in Safari and the Home Screen app.
const LIST_MAX = 30;   // api/scan.js keeps at most 30 products a read
const listCount = (t) => {
  const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
  if (lines.length > 1) return lines.length;
  return lines.length ? lines[0].split(/,|;|\band\b/i).map(l => l.trim()).filter(l => l.length > 2).length : 0;
};
let lastListText = "";   // kept if a read fails, so "Try again" doesn't lose what they typed or said
function AddListSheet({ onClose, onFind }) {
  const [text, setText] = useState(lastListText);
  const box = useRef(null);
  const n = listCount(text);
  // A comma = the next product (2026-12-18): say "comma", or pause and let voice typing add one, and it starts a new line.
  // Only a comma followed by a space or a new word counts, so "No.3," mid-typing waits for what comes next. Cursor stays put.
  const onType = (e) => {
    const v = e.target.value.slice(0, 4000), pos = e.target.selectionStart ?? v.length;
    const split = (t) => t.replace(/,[ \t]+/g, "\n");
    const next = split(v);
    setText(next);
    if (next !== v) { const at = split(v.slice(0, pos)).length; requestAnimationFrame(() => { try { box.current?.setSelectionRange(at, at); } catch {} }); }
  };
  return (
    <BottomSheet onClose={onClose} maxHeight="92dvh" padding="4px 20px 16px" keepFooter footer={<>
      <AuthBtn label={n ? `Find ${Math.min(n, LIST_MAX)} product${n === 1 ? "" : "s"}` : "Find products"} onClick={() => onFind(text.trim())} disabled={text.trim().length < 3} />
      <div style={{ textAlign: "center", fontSize: 12, color: "#999", marginTop: 10 }}>{n > LIST_MAX ? `We'll read the first ${LIST_MAX}, then you can add more` : "You'll check them before anything is added"}</div>
    </>}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A", marginBottom: 4 }}>Add a list</div>
      <div style={{ fontSize: 13, color: "#767676", lineHeight: 1.5, marginBottom: 12 }}>One product per line, or separate them with commas. Brand first helps, but we'll figure it out.</div>
      <textarea ref={box} autoFocus value={text} onChange={onType} aria-label="Your products, one per line"
        placeholder={"Rare Beauty Soft Pinch in Hope\nFenty Gloss Bomb Hot Chocolit\nOlaplex No. 3"}
        style={{ width: "100%", boxSizing: "border-box", minHeight: 240, border: "1.5px solid #1A1A1A", borderRadius: 16, background: "#FFF", padding: "14px 16px", fontSize: 16, lineHeight: 1.7, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", outline: "none", resize: "none" }} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
        <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: "50%", background: "#FCEFF5", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <svg width="16" height="16" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" fill="#B0145A"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="#B0145A" strokeWidth="1.8" fill="none" strokeLinecap="round"/></svg>
        </span>
        <span style={{ fontSize: 12, color: "#767676", lineHeight: 1.4 }}>Rather say it? Tap the mic on your keyboard and say “comma” between products. Each one gets its own line.</span>
      </div>
    </BottomSheet>
  );
}

// Add a product that isn't in the catalog. Checks for a close match first ("Did you mean…?"),
// then submit_product() creates it — visible to everyone, unverified until approved.
function AddItYourselfSheet({ initialName = "", initialBrand = "", initialCat = "skincare", toWishlist = false, askShade = false, onClose, onAdded }) {
  const [brand, setBrand] = useState(initialBrand);
  const [name, setName]   = useState(initialName);
  const [cat, setCat]     = useState(CATEGORIES.some(c => c.id === initialCat) ? initialCat : "skincare");
  const [busy, setBusy]   = useState(false);
  const [suggest, setSuggest] = useState(null);
  const [brandAsk, setBrandAsk] = useState(null);   // the brand looks misspelled: the spelling we'd suggest
  const [shadeFor, setShadeFor] = useState(null);   // picked product that takes a shade: ask which one before adding
  const [shade, setShade] = useState("");
  const finish = (p) => { if (askShade && !toWishlist && needsShade(p)) { setShadeFor(p); return; } onAdded(p); onClose(); };
  const addWithShade = () => { const s = shade.trim().slice(0, 60); onAdded(s ? { ...shadeFor, shade: s } : shadeFor); onClose(); };
  const field = { width: "100%", padding: "12px 14px", background: "#FFF", border: "1.5px solid #E5E0D8", borderRadius: 12, fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A", boxSizing: "border-box" };
  const label = { display: "block", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#888", margin: "0 0 6px" };

  const loadProduct = async (id) => {
    const { data } = await supabase.from("products").select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )").eq("id", id).maybeSingle();
    return data ? toCardProduct(data) : null;
  };
  // chosenBrand = they answered "Is the brand…?": save exactly that spelling
  const create = async (chosenBrand = null) => {
    setBusy(true);
    const { data, error } = await supabase.rpc("submit_product", { p_brand: chosenBrand || brand, p_name: name, p_category: cat, ...(chosenBrand ? { p_brand_exact: true } : {}) });
    if (error) { setBusy(false); toastError(addErrorMsg(error, "Couldn't add — try again")); return; }
    const p = await loadProduct(data?.[0]?.product_id);
    setBusy(false);
    if (p) {
      finish(p);
      if (!data?.[0]?.matched && !p.image_url) findImageFor(p.id);   // fills in the photo shortly after
      if (!data?.[0]?.matched) fillBrandFor(p.id);
    }
  };
  // A brand that's new to us might be a typo: ask before it becomes a brand for everyone. Never blocks adding.
  const checkBrand = async () => {
    setBusy(true);
    let ask = null;
    try {
      const { data: hits, error } = await supabase.rpc("resolve_brand", { p_brand: brand.trim() });
      const hit = hits?.[0];
      if (hit?.how === "fuzzy") ask = hit.name;
      else if (!hit && !error) {
        const { data: { session } } = await supabase.auth.getSession();
        const r = await fetch("/api/check-brand", { method: "POST", signal: AbortSignal.timeout(8000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ brand, product: name }) });
        if (r.ok) ask = (await r.json()).suggestion || null;
      }
    } catch {}
    if (ask) { setBusy(false); setSuggest(null); setBrandAsk(ask); return; }
    create();
  };
  const submit = async () => {
    if (brand.trim().length < 2 || name.trim().length < 2) { toastError("Add the brand and product name"); return; }
    setBusy(true);
    const { data } = await supabase.rpc("match_catalog", { p_brand: brand, p_name: name, p_limit: 1 });
    setBusy(false);
    const top = data?.[0];
    const bk = (b) => String(b || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    // likely already exists — ask first. Another brand's product only when the names are close (≥ 0.6), same rule as scans
    if (top && top.score >= (bk(top.brand) === bk(brand) ? 0.5 : 0.6)) { setSuggest(top); return; }
    checkBrand();
  };

  return (
    <BottomSheet onClose={onClose} padding="4px 20px 28px" footer={
      shadeFor
        ? <button onClick={addWithShade} style={{ width: "100%", height: 50, background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 500 }}>{shade.trim() ? `Add ${shade.trim()}` : "Add without a shade"}</button>
      : brandAsk
        ? <div style={{ display: "flex", gap: 8 }}>
            <button disabled={busy} onClick={() => create(brandAsk)} style={{ flex: 1, minHeight: 50, padding: "8px 12px", background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>{busy ? "Adding…" : "Yes, use that"}</button>
            <button disabled={busy} onClick={() => create(brand.trim())} style={{ flex: 1, minHeight: 50, padding: "8px 12px", background: "#F0EDE8", color: "#555", border: "none", borderRadius: 12, fontSize: 14 }}>No, keep mine</button>
          </div>
      : suggest
        ? <div style={{ display: "flex", gap: 8 }}>
            <button disabled={busy} onClick={async () => { setBusy(true); const p = await loadProduct(suggest.product_id); setBusy(false); if (p) finish(p); else toastError("Couldn't load that one — try again"); }} style={{ flex: 1, height: 50, background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>Yes, that's it</button>
            <button disabled={busy} onClick={checkBrand} style={{ flex: 1, height: 50, background: "#F0EDE8", color: "#555", border: "none", borderRadius: 12, fontSize: 14 }}>No, add mine</button>
          </div>
        : <button disabled={busy} onClick={submit} style={{ width: "100%", height: 50, background: busy ? "#AAA" : "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 500 }}>{busy ? "Checking…" : toWishlist ? "Save to my wishlist" : "Add to my cabinet"}</button>
    } keepFooter>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A", marginBottom: 4 }}>Add it yourself</div>
      <div style={{ fontSize: 13, color: "#888", marginBottom: 18, lineHeight: 1.5 }}>It goes {toWishlist ? "on your wishlist" : "in your cabinet"} now and into the catalog for everyone.</div>
      {shadeFor ? (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#F7F4F0", borderRadius: 14, padding: 14, marginBottom: 14 }}>
            <ProductThumb product={shadeFor} width={40} height={50} radius={8} fontSize={18} style={{ border: "1px solid #EDE9E3" }} />
            <ProductText product={shadeFor} />
          </div>
          <label style={{ display: "block" }}><span style={label}>Which shade?</span><input autoFocus value={shade} onChange={e => setShade(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addWithShade(); }} placeholder="e.g. Chestnut" style={field} /></label>
        </div>
      ) : brandAsk ? (
        <div style={{ background: "#F7F4F0", borderRadius: 14, padding: 14 }}>
          <div style={{ fontSize: 13, color: "#555", marginBottom: 6 }}>Is the brand…</div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>{brandAsk}?</div>
          <div style={{ fontSize: 13, color: "#6F6F6F", marginTop: 6 }}>You typed “{brand.trim()}”.</div>
        </div>
      ) : suggest ? (
        <div style={{ background: "#F7F4F0", borderRadius: 14, padding: 14 }}>
          <div style={{ fontSize: 13, color: "#555", marginBottom: 10 }}>Did you mean…</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <ProductThumb product={{ ...toCardProduct(suggest), name: suggest.line_name }} width={40} height={50} radius={8} fontSize={18} style={{ border: "1px solid #EDE9E3" }} />
            <ProductText product={{ ...toCardProduct(suggest), name: suggest.line_name }} />
          </div>
        </div>
      ) : (
        <>
          <label style={{ display: "block", marginBottom: 14 }}><span style={label}>Brand</span><input value={brand} onChange={e => setBrand(e.target.value)} placeholder="e.g. Topicals" style={field} /></label>
          <label style={{ display: "block", marginBottom: 14 }}><span style={label}>Product</span><input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Slather Body Serum" style={field} /></label>
          <span style={label}>Category</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {CATEGORIES.map(c => <button key={c.id} onClick={() => setCat(c.id)} style={{ border: `1.5px solid ${cat === c.id ? "#1A1A1A" : "#E5E0D8"}`, background: cat === c.id ? "#1A1A1A" : "#FFF", color: cat === c.id ? "#FFF" : "#555", borderRadius: 20, padding: "8px 14px", fontSize: 12, cursor: "pointer" }}>{c.label}</button>)}
          </div>
        </>
      )}
    </BottomSheet>
  );
}

// ─── SCAN FLOW — reading → review → add ──────────────────────────────────────
// One list: every product the scan saw appears once. Rows that need the person show ONE next step in place:
// "Is this…?" (confirm), "Add it" (new to the catalog) or "Flip it" (brand-only: read the back label).
function scanRow(it, key, ownedIds, seen, typed = false) {
  const top = it.candidates?.[0];
  const base = { key, brand: it.brand, product: it.product, category: it.category, type: it.type, shade: it.shade || "",
    named: !it.partial && !!it.product && (typed || it.confidence !== "low") };   // typed: a list has no back label to flip to   // the label gave a real name: "No" = a different product, add it as new
  if (it.partial) return it.candidates?.length
    ? { ...base, kind: "confirm", flippable: true, options: it.candidates.slice(0, 2).map(toCardProduct) }   // a guess from its look
    : { ...base, kind: "partial" };
  if (top && top.score >= 0.8) {
    const sk = `${top.product_id}|${shadeKey(it.shade)}`;
    if (seen?.has(sk)) return null; seen?.add(sk);
    const owned = ownedIds.hasShade ? ownedIds.hasShade(top.product_id, it.shade) : ownedIds.has(top.product_id);
    return { ...base, kind: owned ? "owned" : "ready", checked: !owned, chosen: { ...toCardProduct(top), shade: it.shade || "", shadeFromScan: !!it.shade } };
  }
  if (top && top.score >= 0.5) return { ...base, kind: "confirm", flippable: true, options: it.candidates.filter(c => c.score >= 0.45).slice(0, 2).map(toCardProduct) };
  return { ...base, kind: "new" };
}

function FlipOverScreen({ row, onShoot, onType, onClose }) {
  return createPortal(
    <div style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10002, background: "#0F0D0B", color: "#FDFAF7", display: "flex", flexDirection: "column", fontFamily: "'Jost', sans-serif", animation: "fadeUp 0.2s ease" }}>
      <div style={{ width: "100%", maxWidth: 480, margin: "0 auto", flex: 1, minHeight: 0, display: "flex", flexDirection: "column", boxSizing: "border-box" }}>
        <div style={{ padding: "calc(16px + env(safe-area-inset-top)) 20px 0", display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={onClose} aria-label="Back to the list" style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(255,255,255,0.12)", border: "none", color: "#FDFAF7", fontSize: 18, flexShrink: 0 }}>←</button>
          <span style={{ fontSize: 12, color: "#E9DCC8", background: "rgba(255,255,255,0.1)", borderRadius: 12, padding: "8px 12px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{[row.brand, row.type].filter(Boolean).join(" · ") || "This product"}</span>
        </div>
        <div style={{ padding: "18px 24px 0" }}>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1.1 }}>Flip it over</div>
          <div style={{ fontSize: 14.5, lineHeight: 1.45, color: "#D8D2CA", marginTop: 8 }}>The name and shade are usually on the back or the sticker underneath. Fit the label in the photo.</div>
        </div>
        <div aria-hidden="true" style={{ flex: 1, minHeight: 0, margin: "20px 24px 0", borderRadius: 22, background: "#2C241E", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: 70, height: 170, borderRadius: "10px 10px 18px 18px", background: "#3A3029", border: "2px dashed #C8B8A2", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
            {[46, 38, 42, 30].map((w, i) => <span key={i} style={{ width: w, height: i ? 4 : 5, borderRadius: 2, background: i ? "#8F8274" : "#E9DCC8" }} />)}
          </div>
        </div>
        <div style={{ padding: "18px 24px calc(24px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <button onClick={onShoot} aria-label="Take a photo of the label" style={{ width: 74, height: 74, borderRadius: "50%", border: "4px solid #FDFAF7", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>
            <span style={{ width: 56, height: 56, borderRadius: "50%", background: "#FDFAF7", display: "block" }} />
          </button>
          <div style={{ fontSize: 12, color: "#A89A8A" }}>Only used to read the label. Not saved.</div>
          <div style={{ display: "flex", gap: 24 }}>
            <button onClick={onType} style={{ background: "none", border: "none", color: "#E9DCC8", fontSize: 14, minHeight: 44, fontFamily: "'Jost', sans-serif" }}>Type the name</button>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "#E9DCC8", fontSize: 14, minHeight: 44, fontFamily: "'Jost', sans-serif" }}>Not now</button>
          </div>
        </div>
      </div>
    </div>, document.body);
}

function ScanFlow({ mode, file, text = "", ownedIds, onClose, onDone, onRetry = null }) {
  const isList = mode === "list";
  const [phase, setPhase]   = useState("reading");   // reading | lens | pick | review | error
  const [lensHint, setLensHint] = useState(null);    // { brand, type } from the label
  const [lensPicks, setLensPicks] = useState([]);
  const [manual, setManual] = useState(null);        // prefill for "Add it myself"
  const imageRef = useRef(null);
  const [error, setError]   = useState("");
  const [rows, setRows]     = useState([]);
  const [preview, setPreview] = useState(null);
  const title = { shelf: "Reading your shelf…", product: "Reading the label…", order: "Reading your order…", list: "Reading your list…" }[mode];

  useEffect(() => {
    const url = isList ? null : URL.createObjectURL(file); if (url) setPreview(url);
    let cancelled = false;
    const tStart = performance.now();   // scan speed (2026-12-16): photo picked → results on screen, as the person feels it
    let scanId = null;
    const reportTime = () => { if (scanId) supabase.rpc("log_scan_client_ms", { p_scan: scanId, p_ms: Math.round(performance.now() - tStart) }).then(() => {}, () => {}); };
    (async () => {
      try {
        const image = isList ? null : await photoToBase64(file);
        imageRef.current = image;
        const { data: { session } } = await supabase.auth.getSession();
        const r = await fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify(isList ? { mode, text } : { mode, image }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || "Scan failed — try again");
        if (cancelled) return;
        scanId = data.scan_id || null;
        const seen = new Set();
        const built = (data.items || []).map((it, i) => scanRow(it, i, ownedIds, seen, isList)).filter(Boolean);
        if (isList && !built.length) throw new Error("We couldn't find products in that list. Try brand + product, one per line");
        // One product and the label didn't name it (lipsticks, compacts…): look it up by photo
        if (mode === "product" && (!built.length || built.every(b => b.kind === "partial"))) {
          const hint = { brand: built[0]?.brand || "", type: built[0]?.type || "" };
          setLensHint(hint); setPhase("lens");
          try {
            const lr = await fetch("/api/lens", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ image, hint }) });
            const ld = await lr.json().catch(() => ({}));
            if (cancelled) return;
            if (lr.ok && ld.candidates?.length) { setLensPicks(ld.candidates); setPhase("pick"); reportTime(); return; }
            if (!lr.ok && ld.error) toastError(ld.error);
          } catch { /* fall through to "add it yourself" */ }
          if (cancelled) return;
          setManual({ brand: hint.brand, name: "", cat: "makeup" }); reportTime(); return;
        }
        if (isList) lastListText = "";   // read fine: next list starts empty
        setRows(built); setPhase("review"); reportTime();
      } catch (e) { if (!cancelled) { setError(e.message); setPhase("error"); } }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, []);

  const update = (key, patch) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r));
  const pick = (row, product) => {
    const shade = product.shade || row.shade || "";
    const owned = ownedIds.hasShade ? ownedIds.hasShade(product.id, shade) : ownedIds.has(product.id);
    // a row resolved from "Check these" stays where it is (green), so the list doesn't jump
    update(row.key, { kind: owned ? "owned" : "ready", checked: !owned, stay: row.stay || !["ready", "owned"].includes(row.kind), chosen: { ...product, shade: product.shade || row.shade || "" } });
  };
  const addNew = async (row) => {
    if (!row.brand || !row.product) { setTypeRow(row); return; }   // never save a product under "Unknown": ask for what's missing
    update(row.key, { busy: true });
    const { data, error } = await supabase.rpc("submit_product", { p_brand: row.brand, p_name: row.product, p_category: CATEGORIES.some(c => c.id === row.category) ? row.category : "other" });
    if (error) { update(row.key, { busy: false }); toastError(addErrorMsg(error)); return; }
    const { data: p } = await supabase.from("products").select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )").eq("id", data?.[0]?.product_id).maybeSingle();
    if (!p) { update(row.key, { busy: false }); return; }
    const card = toCardProduct(p);
    pick(row, card);
    if (!card.image_url) findImageFor(card.id);   // background: the row updates itself when the photo lands
    if (!data?.[0]?.matched) fillBrandFor(card.id);
  };
  const photoPending = useImageUpdates((id, url) => setRows(rs => rs.map(r => r.chosen?.id === id && !r.chosen.image_url ? { ...r, chosen: { ...r.chosen, image_url: url } } : r)));
  const [showReady, setShowReady] = useState(false);
  const [flipRow, setFlipRow]     = useState(null);   // the row whose back label we're photographing
  const [typeRow, setTypeRow]     = useState(null);   // the row being typed in by hand
  const flipPick = useRef(null);
  // "Flip it over": read the back label of ONE row and resolve that row where it sits
  const flipShot = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    const row = flipRow; setFlipRow(null);
    if (!f || !row) return;
    update(row.key, { reading: true });
    try {
      const image = await photoToBase64(f);
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify({ mode: "product", image, hint: { brand: row.brand || "", type: row.type || "" } }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Couldn't read that — try again");
      const it = data.items?.[0];
      // the back usually repeats less of the name than the front: never trade a fuller read for a thinner one
      const wc = (t) => (t || "").trim().split(/\s+/).filter(Boolean).length;
      if (row.product && it && wc(it.product) < wc(row.product)) { update(row.key, { reading: false }); toast("The front had the full name. Keeping that one"); return; }
      const next = it && scanRow({ ...it, brand: it.brand || row.brand }, row.key, ownedIds, null);
      if (!next || next.kind === "partial") { update(row.key, { reading: false, tried: true }); toast("Still couldn't read the name — try typing it"); return; }
      setRows(rs => rs.map(x => x.key === row.key ? { ...next, fromBack: true, stay: true } : x));
    } catch (err) { update(row.key, { reading: false }); toastError(err.message); }
  };
  const ready = rows.filter(r => r.kind === "ready" && r.checked);
  const toCheck = rows.filter(r => ["partial", "confirm", "new"].includes(r.kind) || (r.stay && r.kind !== "skipped"));
  const readyRows = rows.filter(r => (r.kind === "ready" || r.kind === "owned") && !r.stay);
  const counts = { ready: rows.filter(r => r.kind === "ready").length, owned: rows.filter(r => r.kind === "owned").length, look: rows.filter(r => ["partial", "confirm", "new"].includes(r.kind)).length };
  const readyOpen = showReady || !counts.look;   // nothing to check: just show the list

  if (manual) return <AddItYourselfSheet initialBrand={manual.brand} initialName={manual.name} initialCat={manual.cat} onClose={onClose} onAdded={(p) => onDone([p])} />;
  if (phase === "lens" || phase === "pick") return <LensSheet phase={phase} hint={lensHint} picks={lensPicks} preview={preview} ownedIds={ownedIds}
    onClose={onClose} onDone={onDone} onManual={() => setManual({ brand: lensHint?.brand || "", name: "", cat: "makeup" })} />;
  if (phase !== "review") return createPortal(
    <div style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10000, background: "#0F0D0B", color: "#FDFAF7", display: "flex", flexDirection: "column", alignItems: "center", fontFamily: "'Jost', sans-serif" }}>
      <style>{`@keyframes scanSweep { 0% { top: 0%; } 100% { top: 100%; } }`}</style>
      <div style={{ width: "100%", maxWidth: 480, display: "flex", justifyContent: "flex-start", padding: "calc(16px + env(safe-area-inset-top)) 20px 0", boxSizing: "border-box" }}>
        <button onClick={onClose} aria-label="Cancel" style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.12)", border: "none", color: "#FDFAF7", fontSize: 16 }}>✕</button>
      </div>
      <div style={{ position: "relative", width: "calc(100% - 40px)", maxWidth: 440, flex: 1, margin: "16px 0", borderRadius: 24, overflow: "hidden", background: "#1A140F" }}>
        {preview && <img src={preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", opacity: phase === "error" ? 0.35 : 0.85 }} />}
        {isList && <div aria-hidden="true" style={{ padding: "22px 22px", fontSize: 16, lineHeight: 1.8, color: "#E9DCC8", opacity: phase === "error" ? 0.35 : 0.85, whiteSpace: "pre-wrap", overflow: "hidden", height: "100%", boxSizing: "border-box" }}>{text}</div>}
        {phase === "reading" && <div style={{ position: "absolute", left: 0, right: 0, height: 3, background: "linear-gradient(90deg, transparent, #FDFAF7, transparent)", animation: "scanSweep 1.6s ease-in-out infinite alternate" }} />}
      </div>
      <div style={{ padding: "0 24px calc(32px + env(safe-area-inset-bottom))", textAlign: "center", maxWidth: 440 }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600 }}>{phase === "error" ? "Hmm, that didn't work" : title}</div>
        <div style={{ fontSize: 13, color: "#C8B8A2", marginTop: 6, lineHeight: 1.5 }}>{phase === "error" ? error : isList ? "Matching each one to the cabinet catalog." : "Matching labels to the cabinet catalog. Your photo isn't saved."}</div>
        {phase === "error" && <button onClick={isList ? onRetry || onClose : onClose} style={{ marginTop: 16, background: "#FDFAF7", color: "#1A1A1A", border: "none", borderRadius: 20, padding: "12px 22px", fontSize: 14, fontWeight: 500 }}>{isList ? "Edit the list" : "Try again"}</button>}
      </div>
    </div>, document.body);

  const card = { background: "#F7F4F0", borderRadius: 16, padding: 12, marginBottom: 8 };
  const mono = { fontFamily: "'DM Mono', monospace", fontSize: 9, letterSpacing: "0.06em", textTransform: "uppercase", color: "#6B5636" };
  const label = (t) => <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#767676", margin: "14px 0 8px" }}>{t}</div>;
  const solid = { height: 40, padding: "0 14px", borderRadius: 20, border: "none", background: "#1A1A1A", color: "#FDFAF7", fontSize: 13, fontFamily: "'Jost', sans-serif", flexShrink: 0 };
  const ghost = { height: 40, padding: "0 14px", borderRadius: 20, border: "1.5px solid #D8D2CA", background: "#FFF", color: "#1A1A1A", fontSize: 13, fontFamily: "'Jost', sans-serif", flexShrink: 0 };
  const skip = (r) => <button onClick={() => update(r.key, { kind: "skipped" })} aria-label="Skip this one" style={{ background: "none", border: "none", color: "#999", fontSize: 14, width: 32, height: 40, flexShrink: 0 }}>✕</button>;
  const head = (r, sub) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={mono}>{[r.brand, r.kind === "partial" || r.flippable ? r.type : ""].filter(Boolean).join(" · ") || "A product"}</div>
      <div style={{ fontSize: 14, lineHeight: 1.3, color: "#1A1A1A", marginTop: 2 }}>{sub}</div>
    </div>
  );
  const readyRow = (r) => {
    const askShade = r.kind === "ready" && r.checked && !r.chosen.shadeFromScan && needsShade({ ...r.chosen, category: r.chosen.category || r.category, type: r.chosen.type || r.type });
    return (<Fragment key={r.key}>
      <button onClick={() => r.kind === "ready" && update(r.key, { checked: !r.checked })} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "8px 0", border: "none", borderBottom: askShade ? "none" : "0.5px solid #F0EDE8", background: "none", textAlign: "left", opacity: r.kind === "owned" ? 0.55 : 1, cursor: r.kind === "ready" ? "pointer" : "default", fontFamily: "'Jost', sans-serif" }}>
        <span style={{ position: "relative", flexShrink: 0 }}>
          <ProductThumb product={r.chosen} width={40} height={50} radius={8} fontSize={16} style={{ border: "1px solid #EDE9E3" }} />
          {photoPending(r.chosen.id) && <PhotoPendingOverlay />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <ProductText product={r.chosen} shade={askShade ? "" : r.chosen.shade} />
          {r.fromBack && <span style={{ display: "block", fontSize: 11, color: "#3F6B4C", marginTop: 2 }}>Read from the back label</span>}
          {photoPending(r.chosen.id) && <span style={{ display: "block", fontSize: 10, color: "#8B6F47", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>Photo on the way · you can keep going</span>}
        </span>
        {r.kind === "owned"
          ? <InCabinetChip />
          : <span aria-label={r.checked ? "Selected" : "Not selected"} style={{ width: 24, height: 24, borderRadius: 7, background: r.checked ? "#1A1A1A" : "#FFF", border: r.checked ? "none" : "1.5px solid #D8D2CA", color: "#FFF", fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{r.checked ? "✓" : ""}</span>}
      </button>
      {askShade && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 0 10px 52px", borderBottom: "0.5px solid #F0EDE8" }}>
          <input value={r.chosen.shade || ""} maxLength={60} placeholder="What shade? (optional)" aria-label={`Shade for ${r.chosen.name}`}
            onChange={e => update(r.key, { chosen: { ...r.chosen, shade: e.target.value } })}
            style={{ flex: 1, minWidth: 0, height: 34, border: "1px solid #E5E0D8", borderRadius: 10, padding: "0 10px", fontSize: 16, fontFamily: "'Jost', sans-serif", background: "#FFF", color: "#1A1A1A", outline: "none" }} />
        </div>
      )}
    </Fragment>);
  };
  const checkCard = (r) => {
    if (r.stay && (r.kind === "ready" || r.kind === "owned")) return <div key={r.key} style={{ ...card, padding: "2px 12px", background: "#EEF4EF", border: "1.5px solid #9DBFA6", animation: "fadeUp 0.25s ease" }}>{readyRow(r)}</div>;
    if (r.reading) return (
      <div key={r.key} style={{ ...card, display: "flex", alignItems: "center", gap: 12 }}>
        {head(r, "Reading the label…")}<span className="skeleton" style={{ width: 60, height: 10, borderRadius: 5 }} />
      </div>);
    if (r.kind === "confirm") return (
      <div key={r.key} style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {head(r, r.options.length === 1 ? `Is this ${[r.options[0].brand, r.options[0].name].filter(Boolean).join(" ")}?` : "Which one is it?")}{skip(r)}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {r.options.length === 1
            ? <button onClick={() => pick(r, r.options[0])} style={{ ...solid, flex: 1 }}>Yes, add it</button>
            : r.options.map(o => <button key={o.id} onClick={() => pick(r, o)} style={{ ...ghost, height: 36, fontSize: 12, border: "1.5px solid #E5E0D8" }}>{[o.brand, o.name].filter(Boolean).join(" ")}</button>)}
          {r.named
            ? <button disabled={r.busy} onClick={() => addNew(r)} style={r.options.length === 1 ? { ...ghost, flex: 1 } : { background: "none", border: "none", color: "#6B5636", fontSize: 12, height: 36, padding: "0 6px" }}>{r.options.length === 1 ? "No, add as new" : "Neither · add as new"}</button>
            : <button onClick={() => setFlipRow(r)} style={r.options.length === 1 ? { ...ghost, flex: 1 } : { background: "none", border: "none", color: "#6B5636", fontSize: 12, height: 36, padding: "0 6px" }}>{r.options.length === 1 ? "No, flip it over" : "Neither · flip it"}</button>}
        </div>
      </div>);
    if (r.kind === "partial") return (
      <div key={r.key} style={{ ...card, display: "flex", alignItems: "center", gap: 8 }}>
        {head(r, <span style={{ color: "#555", fontSize: 13 }}>{r.tried ? "Still couldn't read it" : "The name isn't on the front"}</span>)}
        {r.tried
          ? <button onClick={() => setTypeRow(r)} style={solid}>Type it</button>
          : <button onClick={() => setFlipRow(r)} style={solid}>Flip it</button>}
        {skip(r)}
      </div>);
    return (   // new to the catalog
      <div key={r.key} style={{ ...card, display: "flex", alignItems: "center", gap: 8 }}>
        {head(r, <>{r.product}<span style={{ display: "block", fontSize: 11, color: "#767676" }}>New to cabinet.</span></>)}
        <button disabled={r.busy} onClick={() => addNew(r)} style={{ ...ghost, border: "1.5px solid #1A1A1A" }}>Add it</button>
        {skip(r)}
      </div>);
  };

  return (<>
    <BottomSheet onClose={onClose} maxHeight="94dvh" padding="4px 20px 20px" footer={
      <button disabled={!ready.length} onClick={() => onDone(ready.map(r => ({ ...r.chosen, shade: (r.chosen.shade || "").trim() })))} style={{ width: "100%", height: 52, background: ready.length ? "#1A1A1A" : "#D8D2CA", color: "#FFF", border: "none", borderRadius: 14, fontSize: 15, fontWeight: 500 }}>
        {ready.length ? `Add ${ready.length} to my cabinet` : counts.look ? "Check the ones above" : "Nothing selected"}
      </button>}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A" }}>{rows.length ? `We found ${rows.length} ${rows.length === 1 ? "product" : "products"}` : "No products found"}</div>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "#767676", margin: "4px 0 4px" }}>
        {rows.length ? [counts.ready && `${counts.ready} ready`, counts.owned && `${counts.owned} owned`, counts.look && `${counts.look} to check`].filter(Boolean).join(" · ") : "Try a closer photo with the labels facing you."}
      </div>
      {isList && onRetry && listCount(text) > rows.length && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#F5EEE4", borderRadius: 14, padding: "10px 12px", margin: "8px 0 2px" }}>
          <span style={{ flex: 1, fontSize: 13, color: "#1A1A1A", lineHeight: 1.4 }}>You listed {listCount(text)}, we found {rows.length}. Did we miss one?</span>
          <button onClick={() => { lastListText = text; onRetry(); }} style={{ height: 34, padding: "0 12px", borderRadius: 17, border: "1.5px solid #1A1A1A", background: "#FFF", fontSize: 12, fontWeight: 500, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", flexShrink: 0 }}>Edit the list</button>
        </div>
      )}

      {toCheck.length > 0 && label(counts.look ? `Check these · ${counts.look}` : "Checked ✓")}
      {toCheck.map(checkCard)}

      {readyRows.length > 0 && (counts.look ? label(`Ready · ${readyRows.length}`) : <div style={{ height: 8 }} />)}
      {readyRows.length > 0 && !readyOpen && (
        <button onClick={() => setShowReady(true)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 56, padding: "8px 12px", borderRadius: 16, border: "1px solid #E5E0D8", background: "#FFF", fontFamily: "'Jost', sans-serif", textAlign: "left" }}>
          <span style={{ display: "flex", gap: 4 }}>{readyRows.slice(0, 3).map(r => <ProductThumb key={r.key} product={r.chosen} width={28} height={34} radius={6} fontSize={12} style={{ border: "1px solid #EDE9E3" }} />)}</span>
          <span style={{ flex: 1, fontSize: 13, color: "#1A1A1A" }}>{counts.ready ? `${ready.length} matched and selected` : "Already in your cabinet"}</span>
          <span style={{ fontSize: 13, color: "#6B5636" }}>Review</span>
        </button>
      )}
      {readyOpen && readyRows.map(readyRow)}
    </BottomSheet>
    <input ref={flipPick} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={flipShot} />
    {flipRow && <FlipOverScreen row={flipRow} onShoot={() => flipPick.current?.click()} onClose={() => setFlipRow(null)} onType={() => { setTypeRow(flipRow); setFlipRow(null); }} />}
    {typeRow && <AddItYourselfSheet initialBrand={typeRow.brand || ""} initialName={typeRow.product || ""} initialCat={typeRow.category || "makeup"} onClose={() => setTypeRow(null)} onAdded={(p) => pick(typeRow, p)} />}
  </>);
}

// ─── PHOTO LOOKUP (Google Lens) ───────────────────────────────────────────────
function LensSheet({ phase, hint, picks, preview, ownedIds, onClose, onDone, onManual }) {
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const label = [hint?.brand, hint?.type].filter(Boolean).join(" · ") || "One product";
  const choice = picks[sel];
  const add = async () => {
    if (!choice || busy) return;
    setBusy(true);
    try {
      let card = null;
      if (choice.catalog) card = toCardProduct(choice.catalog);
      else {
        if (!choice.brand) { setBusy(false); onManual(); return; }   // no brand: let them type it rather than saving "Unknown"
        const { data, error } = await supabase.rpc("submit_product", { p_brand: choice.brand, p_name: choice.product, p_category: CATEGORIES.some(c => c.id === choice.category) ? choice.category : "makeup" });
        if (error) throw error;
        const { data: p } = await supabase.from("products").select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )").eq("id", data?.[0]?.product_id).maybeSingle();
        if (!p) throw new Error("not found");
        card = toCardProduct(p);
        if (!card.image_url) findImageFor(card.id);
        if (!data?.[0]?.matched) fillBrandFor(card.id);
      }
      if (ownedIds?.has(card.id)) { toast("Already in your cabinet"); onClose(); return; }
      onDone([{ ...card, shade: choice.shade || "" }]);
    } catch (e) { toastError(addErrorMsg(e)); setBusy(false); }
  };
  const thumb = (c, size) => (
    <span style={{ width: size, height: size, borderRadius: 12, background: "#F7F4F0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {c.thumbnail ? <img src={c.thumbnail} alt="" referrerPolicy="no-referrer" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ fontSize: size / 3 }}>💄</span>}
    </span>
  );
  const name = (c) => [c.catalog?.line_name || c.product].filter(Boolean)[0];

  if (phase === "lens") return (
    <BottomSheet onClose={onClose} padding="8px 20px 24px">
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <span style={{ width: 72, height: 72, borderRadius: 14, overflow: "hidden", background: "#EDE4D6", flexShrink: 0 }}>{preview && <img src={preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}</span>
        <div>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>READ THE LABEL</div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{label}</div>
          <div style={{ fontSize: 12, color: "#767676", marginTop: 2 }}>No product name on the outside</div>
        </div>
      </div>
      <div style={{ marginTop: 22, background: "#F5EEE4", borderRadius: 14, padding: 14 }}>
        <style>{`@keyframes lensSpin { to { transform: rotate(360deg) } } @keyframes lensPulse { 0%,100% { opacity: .35 } 50% { opacity: 1 } }`}</style>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: "50%", border: "2px solid #8B6F47", borderTopColor: "transparent", animation: "lensSpin 0.9s linear infinite" }} />
          <span style={{ fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>Matching your photo with products online…</span>
        </div>
        <div aria-hidden="true" style={{ display: "flex", gap: 6, marginTop: 12 }}>
          {[0, 1, 2, 3].map(i => <span key={i} style={{ flex: 1, height: 44, borderRadius: 8, background: "#EDE4D6", animation: `lensPulse 1.4s ease-in-out ${i * 0.2}s infinite` }} />)}
        </div>
      </div>
      <div style={{ fontSize: 12, color: "#999", textAlign: "center", marginTop: 12 }}>About 10 seconds</div>
    </BottomSheet>
  );

  return (
    <BottomSheet onClose={onClose} maxHeight="92dvh" padding="4px 20px 16px" keepFooter footer={<>
      <AuthBtn label={choice ? `Add ${[name(choice), choice.shade].filter(Boolean).join(" · ")}` : "Pick one"} onClick={add} loading={busy} disabled={!choice} />
      <div style={{ textAlign: "center", fontSize: 13, color: "#767676", marginTop: 10 }}>None of these? <button onClick={onManual} style={{ border: "none", background: "none", padding: 0, fontWeight: 600, color: "#1A1A1A", fontSize: 13, cursor: "pointer" }}>Add it myself</button></div>
    </>}>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>FOUND ONLINE</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, lineHeight: 1.1, margin: "2px 0 14px", color: "#1A1A1A" }}>Is this it?</div>
      {picks.map((c, i) => {
        const big = i === 0, on = sel === i;
        return (
          <Fragment key={i}>
            {i === 1 && <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: "#999", margin: "16px 0 8px" }}>OR ONE OF THESE</div>}
            <button onClick={() => setSel(i)} aria-pressed={on} style={{ display: "flex", gap: 12, alignItems: "center", width: "100%", textAlign: "left", background: "#FFF", border: `${on ? 2 : 1.5}px solid ${on ? "#1A140F" : "#EDE9E3"}`, borderRadius: 16, padding: big ? 12 : 10, marginBottom: 8, cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
              {thumb(c, big ? 90 : 52)}
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 9, fontFamily: "'DM Mono', monospace", color: "#999", textTransform: "uppercase" }}>{c.brand}</span>
                <span style={{ display: "block", fontFamily: "'Cormorant Garamond', serif", fontSize: big ? 20 : 16, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{name(c)}</span>
                {c.source && <span style={{ display: "block", fontSize: 12, color: "#767676", marginTop: 2 }}>Matched on {c.source}</span>}
                {c.shade && <span style={{ display: "inline-block", marginTop: 6, fontSize: 11, background: "#F5EEE4", borderRadius: 10, padding: "3px 8px", color: "#1A1A1A" }}>{c.shade}</span>}
              </span>
              {big && <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#1F5C38", background: "#E8F3EC", borderRadius: 10, padding: "3px 8px", alignSelf: "flex-start", whiteSpace: "nowrap" }}>Best match</span>}
            </button>
          </Fragment>
        );
      })}
    </BottomSheet>
  );
}

// ─── THEME PICKER ─────────────────────────────────────────────────────────────
function ThemePicker({ current, onSelect, onClose }) {
  return (
    <BottomSheet onClose={onClose} maxHeight="80vh" padding="24px 20px 48px">
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A", marginBottom: 20 }}>Cabinet Style</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {CABINET_THEMES.map(theme => (
          <button key={theme.id} onClick={() => { onSelect(theme); onClose(); }} style={{ background: theme.cabinetBg, border: current.id === theme.id ? "3px solid #1A1A1A" : "2px solid transparent", borderRadius: 16, padding: "16px 14px", display: "flex", flexDirection: "column", gap: 8, cursor: "pointer", position: "relative", overflow: "hidden" }}>
            {current.id === theme.id && <div style={{ position: "absolute", top: 8, right: 8, width: 20, height: 20, background: "#1A1A1A", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "#FFF" }}>✓</div>}
            <div style={{ height: 32, background: theme.mirrorBg, borderRadius: 6, display: "flex", alignItems: "flex-end", padding: "4px 8px", gap: 6 }}>
              {["💊","💄","🧴"].map((e,i) => <div key={i} style={{ width: 16, height: 22, background: ["#FFB3C8","#D4A0A0","#B8D4E8"][i], borderRadius: 3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 8 }}>{e}</div>)}
            </div>
            <div style={{ height: 6, background: theme.shelfBg, borderRadius: 2 }} />
            <div style={{ fontSize: 13, fontWeight: 500, color: "rgba(255,255,255,0.9)", textAlign: "left" }}>{theme.label}</div>
          </button>
        ))}
      </div>
    </BottomSheet>
  );
}

// Any follow/unfollow anywhere → the app re-reads your real follower/following counts
const followsChanged = () => { try { window.dispatchEvent(new Event("cabinet:follows")); } catch {} };

// ─── FOLLOW FROM THE FEED (2026-12-18) ─────────────────────────────────────────
// The Feed shows everyone in the beta (public cabinets). Posts from people you don't follow carry a Follow pill,
// so browsing the community turns into follows. One shared set, loaded once by FeedTab, refreshed on cabinet:follows.
const followStore = { uid: null, ids: new Set(), loaded: false, subs: new Set() };
const followEmit = () => followStore.subs.forEach(fn => fn());
async function loadFollowStore(uid) {
  if (!uid) return;
  const { data, error } = await supabase.from("follows").select("following_id").eq("follower_id", uid);
  if (error) return;
  followStore.uid = uid; followStore.ids = new Set((data || []).map(r => r.following_id)); followStore.loaded = true; followEmit();
}
function useFollowStore() {
  const [, bump] = useState(0);
  useEffect(() => { const fn = () => bump(n => n + 1); followStore.subs.add(fn); return () => followStore.subs.delete(fn); }, []);
  return followStore;
}
function FeedFollowPill({ ownerId, name = "" }) {
  const store = useFollowStore();
  const [just, setJust] = useState(false);   // stays "Following ✓" on this card after the tap, instead of vanishing
  const [busy, setBusy] = useState(false);
  if (!store.loaded || !ownerId || ownerId === store.uid || (store.ids.has(ownerId) && !just)) return null;
  const first = (name || "").split(" ")[0] || "them";
  const follow = async (e) => {
    e.stopPropagation();
    if (busy || just) return;
    setBusy(true); setJust(true);
    store.ids = new Set(store.ids).add(ownerId); followEmit();
    const { error } = await supabase.from("follows").insert({ follower_id: store.uid, following_id: ownerId });
    setBusy(false);
    if (error && error.code !== "23505") {
      const s2 = new Set(store.ids); s2.delete(ownerId); store.ids = s2; setJust(false); followEmit();
      toastError("Couldn't follow — try again"); return;
    }
    toast(`Following ${first} ✓`);
    followsChanged();
  };
  return (
    <button onClick={follow} aria-label={just ? `Following ${first}` : `Follow ${first}`} aria-pressed={just}
      style={{ flexShrink: 0, height: 30, padding: "0 12px", borderRadius: 15, fontSize: 12, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer",
        border: just ? "1.5px solid #EDE9E3" : "1.5px solid #1A1A1A", background: just ? "#F7F4F0" : "#FFF", color: just ? "#4A7C59" : "#1A1A1A", transition: "all 0.2s ease" }}>
      {just ? "Following ✓" : "Follow"}
    </button>
  );
}

// The beta community at a glance, top of the Feed: who's here and how much is happening. Taps through to People.
function CommunityStrip({ posts, onOpen }) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let alive = true;
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    Promise.all([
      supabase.from("profiles_public").select("id", { count: "exact", head: true }),
      supabase.from("user_products").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since),
    ]).then(([m, a]) => { if (alive && !m.error) setStats({ members: m.count || 0, adds: a.error ? 0 : (a.count || 0) }); }, () => {});
    return () => { alive = false; };
  }, []);
  const faces = [];
  for (const p of posts) { if (p.ownerId && !p.mine && !faces.some(f => f.ownerId === p.ownerId)) faces.push(p); if (faces.length >= 5) break; }
  if (!stats || stats.members < 3) return null;
  return (
    <button onClick={onOpen} className="fade-up" style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", marginBottom: 12, borderRadius: 16, border: "1.5px solid #EDE9E3", background: "#F7F4F0", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
      <span aria-hidden="true" style={{ display: "flex", flexShrink: 0 }}>
        {faces.map((f, i) => <span key={f.ownerId} style={{ marginLeft: i ? -10 : 0, borderRadius: "50%", boxShadow: "0 0 0 2px #F7F4F0" }}><Avatar avatarUrl={f.avatarUrl} initials={f.initials} size={28} /></span>)}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 13, fontWeight: 500, color: "#1A1A1A" }}>{stats.members} people in the beta</span>
        <span style={{ display: "block", fontSize: 11, color: "#767676", fontFamily: "'DM Mono', monospace", marginTop: 1 }}>{stats.adds} products added this week</span>
      </span>
      <span aria-hidden="true" style={{ color: "#B5A898", fontSize: 18 }}>›</span>
    </button>
  );
}

// ─── FEED HELPERS ────────────────────────────────────────────────────────────
// "In your cabinet" chip: shown on any Feed item about a product you own
function InCabinetChip({ label = "In your cabinet" }) {
  return <span style={{ background: "#E8F3EC", color: "#1F5C38", fontSize: 10, padding: "3px 8px", borderRadius: 20, fontFamily: "'DM Mono', monospace", whiteSpace: "nowrap" }}>{label}</span>;
}

// Bursts of adds: 3+ adds from one person in one session (a 45-min gap starts a new burst).
// Products with a note get their own card, then the newest adds fill up to 2 cards;
// the rest roll into one "added N more" card. The burst stays together as one unit in the Feed,
// sorted by its newest add, and every card in it shows that same time (time shown = time sorted by).
const BURST_MIN = 3, BURST_SINGLES = 2, BURST_GAP_MS = 45 * 60 * 1000;
function rollupAdds(posts) {
  const sorted = [...posts].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const groups = new Map();   // post id -> group array (only "added" posts), newest first
  const lastGroupByOwner = {};
  for (const p of sorted) {
    if (p.kind !== "added") continue;
    const g = lastGroupByOwner[p.ownerId];
    const prev = g?.[g.length - 1];
    if (g && new Date(prev.createdAt) - new Date(p.createdAt) <= BURST_GAP_MS) { g.push(p); groups.set(p.id, g); }
    else { const ng = [p]; lastGroupByOwner[p.ownerId] = ng; groups.set(p.id, ng); }
  }
  const out = [], done = new Set();
  for (const p of sorted) {
    const g = groups.get(p.id);
    if (!g || g.length < BURST_MIN) { out.push(p); continue; }
    if (done.has(g)) continue;
    done.add(g);
    const burstId = "burst-" + g[0].id, at = g[0].createdAt, time = timeAgo(at);   // g is newest first
    const noted = g.filter(x => x.note);
    const singles = [...noted, ...g.filter(x => !x.note)].slice(0, Math.max(BURST_SINGLES, noted.length));
    let rest = g.filter(x => !singles.includes(x));
    if (rest.length < 2) { singles.push(...rest); rest = []; }   // never "added 1 more"
    g.filter(x => singles.includes(x)).forEach(x => out.push({ ...x, burstId, createdAt: at, time }));
    if (rest.length) out.push({ ...rest[0], id: "rollup-" + g[0].id, kind: "rollup", burstId, createdAt: at, time,
      items: rest.map(x => x.product), count: rest.length, more: true });
  }
  return out;
}

// No more than `max` cards in a row from one person; a burst counts as one unit.
// Later cards slide down, nothing is dropped.
function capStreaks(stream, max = 2) {
  const units = [];
  for (const p of stream) {
    const last = units[units.length - 1];
    if (p.burstId && last && last.burstId === p.burstId) last.items.push(p);
    else units.push({ burstId: p.burstId, who: p.ownerId || p.answer?.user_id || p.id, items: [p] });
  }
  const out = [], waiting = [];
  const fits = (u) => { const n = out.length; if (n < max) return true; for (let i = n - max; i < n; i++) if (out[i].who !== u.who) return true; return false; };
  const drain = () => { let moved = true; while (moved) { moved = false; const i = waiting.findIndex(fits); if (i >= 0) { out.push(waiting.splice(i, 1)[0]); moved = true; } } };
  for (const u of units) { drain(); fits(u) ? out.push(u) : waiting.push(u); }
  drain();
  return out.concat(waiting).flatMap(u => u.items);   // leftovers only if nobody else is left to interleave
}

function RollupFeedCard({ post, index, ownedIds }) {
  const first = (post.user || "").split(" ")[0] || post.handle;
  const shown = post.items.slice(0, 5);
  const extra = post.count - shown.length;
  const ownedCount = post.items.filter(p => ownedIds.has(p.id)).length;
  return (
    <div className="fade-up" onClick={() => openProfile(post.ownerId)} style={{ background: "#FFF", borderRadius: 16, border: "1px solid #EDE9E3", padding: "16px 18px", marginBottom: 12, cursor: "pointer", animationDelay: `${index * 0.07}s`, opacity: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <Avatar avatarUrl={post.avatarUrl} initials={post.initials} size={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14, color: "#1A1A1A" }}>{post.user}</div>
          <div style={{ fontSize: 11, color: "#767676", fontFamily: "'DM Mono', monospace" }}>{post.handle} · {post.time}</div>
        </div>
        <FeedFollowPill ownerId={post.ownerId} name={post.user} />
      </div>
      <div style={{ fontSize: 13, color: "#555", marginBottom: 10 }}>added {post.count} more to their cabinet</div>
      <div aria-hidden="true" style={{ background: "#2C1810", borderRadius: 12, padding: "9px 9px 0" }}>
        <div style={{ display: "flex", gap: 7, alignItems: "flex-end", borderBottom: "3px solid #A67C52", padding: "0 4px 3px" }}>
          {shown.map(p => <ProductThumb key={p.id} product={p} width={40} height={50} radius={8} fontSize={18} />)}
          {extra > 0 && <span style={{ color: "#C8B8A2", fontSize: 12, fontFamily: "'DM Mono', monospace", padding: "0 4px 14px" }}>+{extra}</span>}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
        <span style={{ fontSize: 13, color: "#8B6F47" }}>See {first}'s cabinet →</span>
        {ownedCount > 0 && <InCabinetChip label={ownedCount === 1 ? "1 in your cabinet" : `${ownedCount} in your cabinet`} />}
      </div>
    </div>
  );
}

// ─── FEED POST CARD ──────────────────────────────────────────────────────────
function FeedPostCard({ post, index, owned = false }) {
  const mine = !!post.mine, wish = post.kind === "wish";
  const goProfile = () => post.ownerId && openProfile(post.ownerId);
  const goProduct = () => wish ? openWishItem(post.ownerId, post.product.id) : post.ownerId && openProfile(post.ownerId, { productId: post.product.id });
  return (
    <div className="fade-up" style={{ background: "#FFF", borderRadius: 16, border: "1px solid #EDE9E3", padding: "18px", marginBottom: 12, animationDelay: `${index * 0.07}s`, opacity: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div onClick={goProfile} style={{ cursor: "pointer" }}><Avatar avatarUrl={post.avatarUrl} initials={post.initials || post.avatar} size={40} /></div>
        <div style={{ flex: 1 }}>
          <div onClick={goProfile} style={{ fontWeight: 600, fontSize: 14, color: "#1A1A1A", cursor: "pointer", display: "inline-block" }}>{post.user}{mine && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 500, color: "#8B6F47", background: "#F5EEE4", borderRadius: 10, padding: "2px 7px", fontFamily: "'DM Mono', monospace", verticalAlign: "middle" }}>You</span>}</div>
          <div style={{ fontSize: 11, color: "#767676", fontFamily: "'DM Mono', monospace" }}>{post.handle} · {post.time}</div>
        </div>
        {!mine && <FeedFollowPill ownerId={post.ownerId} name={post.user} />}
      </div>
      <div style={{ fontSize: 13, color: "#555", marginBottom: 12 }}>{wish ? "wants to try" : post.kind === "note" ? "left a note on" : "added to their cabinet"}</div>
      <div onClick={goProduct} style={{ display: "flex", alignItems: "center", gap: 14, background: "#F7F4F0", borderRadius: 14, padding: "14px", marginBottom: 14, cursor: "pointer" }}>
        <ProductThumb product={post.product} width={56} height={70} radius={10} fontSize={26} style={{ border: "1px solid #EDE9E3", boxSizing: "border-box" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <ProductText product={post.product} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {post.product.retailer && <span style={{ background: retailerBg(post.product.retailer), color: retailerColor(post.product.retailer), fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 20, fontFamily: "'DM Mono', monospace" }}>{post.product.retailer}</span>}
            {post.product.price && <span style={{ background: "#F0EDE8", color: "#888", fontSize: 10, padding: "3px 8px", borderRadius: 20, fontFamily: "'DM Mono', monospace" }}>{post.product.price}</span>}
            {owned && !mine && <InCabinetChip />}
          </div>
        </div>
        {!mine && <SavePill ownerId={wish ? null : post.ownerId} productId={post.product.id} fromLibrary={wish} />}
      </div>
      {post.note && (
        <div style={{ fontSize: 14, color: "#333", lineHeight: 1.55, margin: "-2px 0 14px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}><CommentBody body={post.note} onOpenUser={(username) => openProfile({ username })} /></div>
      )}
      <SocialBar thread={wish ? "wishlist" : "cabinet"} likeable ownerId={post.ownerId} productId={post.product.id} ownerHandle={post.handle} productName={post.product.name} product={post.product} initial={post.social} mine={mine} showSave={false} />
    </div>
  );
}

// ─── AVATAR ──────────────────────────────────────────────────────────────────
function Avatar({ avatarUrl, initials, size = 60 }) {
  const [imgError, setImgError] = useState(false);
  const showImg = avatarUrl && !imgError;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, overflow: "hidden", background: "linear-gradient(135deg, #D4A5A5, #A5B8C8)", border: "2px solid #E8D5BC", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {showImg
        ? <img src={avatarUrl} alt="Profile" onError={() => setImgError(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : <span style={{ fontFamily: "'DM Mono', monospace", fontSize: size * 0.33, fontWeight: 700, color: "#FFF" }}>{initials}</span>
      }
    </div>
  );
}

// ─── PILL SCROLL ROW ─────────────────────────────────────────────────────────
function PillScrollRow({ children, fadeColor = "#FDFAF7" }) {
  return (
    <div className="pill-scroll-wrap">
      <div className="pill-row">{children}</div>
      <div style={{ position: "absolute", top: 0, right: 0, width: 44, height: "100%", background: `linear-gradient(to right, transparent, ${fadeColor})`, pointerEvents: "none" }} />
    </div>
  );
}

// ─── BEAUTY DNA PILLS ────────────────────────────────────────────────────────
const DNA_PILL_STYLES = {
  skinType:     { bg: "#FBF6F0", border: "#E8D5BC", color: "#8B6F47" },
  hairType:     { bg: "#F2F8F4", border: "#C0DBC8", color: "#4A7C59" },
  skinConcern:  { bg: "#FDF2F0", border: "#F5C6C0", color: "#C0392B" },
};

function BeautyDNA({ skinType: rawSkin, skinConcerns = [], hairType, undertone = null, concernsPrivate = false }) {
  const skinType = rawSkin === "unknown" ? null : rawSkin;   // DB default, not a real answer
  const tone = UNDERTONES.find(u => u[1] === undertone)?.[0];
  const hasDNA = skinType || hairType || skinConcerns.length > 0;
  if (!hasDNA) return null;
  const s = DNA_PILL_STYLES;
  return (
    <div style={{ background: "#F5F1EC", borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: "#AAA", marginBottom: 7 }}>Beauty DNA</div>
      <PillScrollRow fadeColor="#F5F1EC">
        {skinType && <span style={{ ...dnaPill(s.skinType) }}>✦ {skinType}</span>}
        {tone && <span style={{ ...dnaPill(s.skinType) }}>✦ {tone} undertone</span>}
        {hairType && <span style={{ ...dnaPill(s.hairType) }}>◉ {hairType}</span>}
        {skinConcerns.map((c, i) => <span key={i} title={concernsPrivate ? "Only you see this" : undefined} style={{ ...dnaPill(s.skinConcern), opacity: concernsPrivate ? 0.7 : 1 }}>{concernsPrivate ? "🔒" : "◈"} {c}</span>)}
      </PillScrollRow>
    </div>
  );
}

// One slim row (design #13 own cabinet, #17 someone else's). Skin + undertone dot, hair, and on your own
// cabinet a 🔒 count for private concerns and a dashed "+" pill for what's missing. Taps open Edit profile.
const dnaSkinLabel = (skin, tone) => [realSkin(skin), UNDERTONES.find(u => u[1] === tone)?.[0]].filter(Boolean).join(" · ");
const dnaHairLabel = (hair, sub, thick) => [[hair, (sub || "").toUpperCase()].filter(Boolean).join(" "), HAIR_THICKNESS.find(h => h[1] === thick)?.[0]].filter(Boolean).join(" · ");
function DNARow({ skinType, undertone, hairType, hairSubtype, hairThickness, privateCount = 0, own = false, onEdit }) {
  const skin = dnaSkinLabel(skinType, undertone), hair = hairType ? dnaHairLabel(hairType, hairSubtype, hairThickness) : "";
  const dot = UNDERTONE_DOTS[realTone(undertone)];
  if (!own && !skin && !hair) return null;
  const Tag = own ? "button" : "span";
  const base = { height: 28, padding: "0 10px", borderRadius: 14, fontFamily: "'DM Mono', monospace", fontSize: 10.5, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", flexShrink: 0, cursor: own ? "pointer" : "default" };
  const tap = own ? { onClick: onEdit } : {};
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
      {skin
        ? <Tag {...tap} style={{ ...base, background: "#FBF1E6", border: "1px solid #F0D9BF", color: "#8B6F47" }}>{dot && <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 5, background: dot }} />}{skin}</Tag>
        : own && <button onClick={onEdit} style={{ ...base, background: "transparent", border: "1px dashed #C8B8A2", color: "#8B6F47" }}>+ skin</button>}
      {own && privateCount > 0 && <button onClick={onEdit} aria-label={`${privateCount} private skin concerns, only you see these`} style={{ ...base, background: "#F5F1EC", border: "1px solid #E5E0D8", color: "#767676", gap: 4 }}>🔒 {privateCount}</button>}
      {hair
        ? <Tag {...tap} style={{ ...base, background: "#F2F8F4", border: "1px solid #C0DBC8", color: "#4A7C59" }}>◉ {hair}</Tag>
        : own && <button onClick={onEdit} style={{ ...base, background: "transparent", border: "1px dashed #C8B8A2", color: "#8B6F47" }}>+ hair</button>}
    </div>
  );
}

function dnaPill({ bg, border, color }) {
  return { display: "inline-flex", alignItems: "center", padding: "4px 10px", borderRadius: 20, fontSize: 10, fontFamily: "'DM Mono', monospace", letterSpacing: "0.04em", whiteSpace: "nowrap", flexShrink: 0, background: bg, border: `1px solid ${border}`, color };
}

// ─── EDIT PROFILE MODAL ──────────────────────────────────────────────────────
const SKIN_TYPES   = ["Normal", "Dry", "Oily", "Combination", "Sensitive"];
const HAIR_TYPES   = ["Straight", "Wavy", "Curly", "Coily"];   // profiles.hair_type = pattern (2026-12-15); detail in hair_subtype / hair_thickness / hair_goals
const SKIN_CONCERN_OPTIONS = ["Acne", "Dryness", "Hyperpigmentation", "Fine lines", "Redness", "Sensitivity", "Uneven texture", "Pores"];

// ─── EDIT PROFILE (designs #14–16, Dec 16) ───────────────────────────────────
// Full screen with grouped rows. The top Save covers name, handle, cabinet name, bio and photo.
// Skin and Hair open their own screens and save on their own button, then come back here with a
// toast and the row flashing green. Cancel asks first only when something was typed.
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); } catch { return ""; } };
const groupCard = { background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: "0 14px" };
const groupLabel = { margin: "0 0 8px 4px", fontFamily: "'DM Mono', monospace", fontSize: 10, fontWeight: 500, letterSpacing: "0.1em", color: "#767676" };
const chevron = <span aria-hidden="true" style={{ color: "#A8A097", fontSize: 18 }}>›</span>;

function EditProfileScreen({ user, onClose, onUpdate }) {
  const [moreDna, setMoreDna] = useState(false);   // the new Beauty DNA questions are open
  const userNow = useRef(user); userNow.current = user;
  const firstName = (n) => (n || "").split(" ")[0];
  const init = {
    displayName: user?.name?.includes("@") ? user.name.split("@")[0] : user?.name || "",
    username: (user?.handle || "").replace("@", ""),
    cabinetName: user?.cabinetName || "",
    bio: user?.bio || "",
    avatarUrl: user?.avatarUrl || null,
  };
  const [form, setForm]         = useState(init);
  const [view, setView]         = useState("hub");          // hub | skin | hair
  const [flash, setFlash]       = useState(null);           // "skin" | "hair" row that just saved
  const [confirm, setConfirm]   = useState(false);
  const [privacy, setPrivacy]   = useState(false);
  const [invite, setInvite]     = useState(false);
  const [invites, setInvites]   = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving]     = useState(false);
  const [errors, setErrors]     = useState({});
  const fileRef = useRef(null);
  const BIO_MAX = 120;
  const dirty = Object.keys(init).some(k => (form[k] || "") !== (init[k] || ""));
  const set = (k) => (val) => { setForm(f => ({ ...f, [k]: val })); setErrors(e => ({ ...e, [k]: null })); };

  // Back-swipe / browser back closes a sub-screen first, then the editor
  const viewRef = useRef("hub"); viewRef.current = view;
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    window.history.pushState({ cabinetEdit: true }, "");
    const onPop = () => {
      if (viewRef.current !== "hub") { window.history.pushState({ cabinetEdit: true }, ""); setView("hub"); return; }
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => { supabase.rpc("my_invites").then(({ data }) => data && setInvites(data)); }, []);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1700); return () => clearTimeout(t); }, [flash]);

  const close = () => { try { if (window.history.state?.cabinetEdit) window.history.back(); else onClose(); } catch { onClose(); } };
  const cancel = () => dirty ? setConfirm(true) : close();

  const pickAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    if (file.size > 2 * 1024 * 1024) { setErrors(p => ({ ...p, avatar: "Photos can be up to 2MB" })); return; }
    setUploading(true); setErrors(p => ({ ...p, avatar: null }));
    const { error } = await supabase.storage.from("avatars").upload(user.id, file, { upsert: true, contentType: file.type });
    if (error) { setErrors(p => ({ ...p, avatar: "Upload failed. Try again." })); setUploading(false); return; }
    const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(user.id);
    set("avatarUrl")(publicUrl + "?t=" + Date.now());
    setUploading(false);
  };

  const save = async () => {
    if (!dirty || saving) return;
    const e = {};
    if (!form.displayName.trim()) e.displayName = "Add your name";
    if (!form.username.trim()) e.username = "Add a handle";
    else if (!/^[a-z0-9_]+$/.test(form.username)) e.username = "Lowercase letters, numbers and _ only";
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    const cabinetName = form.cabinetName.trim() || `${firstName(form.displayName.trim())}'s Cabinet`;
    const { error } = await supabase.from("profiles").update({
      display_name: form.displayName.trim(), username: form.username.trim(), bio: form.bio.trim() || null,
      cabinet_name: cabinetName, avatar_url: form.avatarUrl,
    }).eq("id", user.id);
    setSaving(false);
    if (error) {
      if (error.code === "23505") setErrors({ username: `@${form.username} is taken` });
      else { console.warn("[EditProfile] save:", error.message); toastError(); }
      return;
    }
    onUpdate({ ...user, name: form.displayName.trim(), handle: "@" + form.username.trim(), cabinetName, bio: form.bio.trim() || null, avatarUrl: form.avatarUrl });
    toast("Profile updated");
    close();
  };

  const subSaved = (what, patch) => {
    onUpdate({ ...user, ...patch });
    setView("hub"); setFlash(what);
    toast(what === "hair" ? "Hair saved ✓" : "Skin saved ✓");
  };

  const skinLabel = dnaSkinLabel(user?.skinType, user?.undertone);
  const nConcerns = (user?.skinConcerns || []).length;
  const hairLabel = user?.hairType ? dnaHairLabel(user.hairType, user.hairSubtype, user.hairThickness) : "";
  const left = invites ? (invites.limit == null ? null : Math.max(0, invites.limit - invites.used)) : undefined;
  const initials = form.displayName.split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0, 2).toUpperCase() || "ME";
  const input = { flex: 1, minWidth: 0, border: "none", background: "none", fontFamily: "'Jost', sans-serif", fontSize: 15, color: "#1A1A1A", padding: 0, outline: "none" };
  const field = (label, key, extra = {}, last = false) => (
    <label key={key} style={{ display: "block", borderBottom: last ? "none" : "1px solid #F0EBE4" }}>
      <span style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 50 }}>
        <span style={{ width: 96, flexShrink: 0, fontSize: 13, color: "#767676" }}>{label}</span>
        {extra.prefix}
        <input value={form[key]} onChange={e => set(key)(extra.clean ? extra.clean(e.target.value) : e.target.value)} placeholder={extra.placeholder} maxLength={extra.max} autoCapitalize={extra.noCaps ? "none" : undefined} autoCorrect={extra.noCaps ? "off" : undefined} style={{ ...input, ...(extra.style || {}) }} />
      </span>
      {errors[key] && <span role="alert" style={{ display: "block", margin: "-6px 0 10px 108px", fontSize: 12, color: "#B0413E" }}>{errors[key]}</span>}
    </label>
  );
  const rowStyle = (what) => ({ display: "flex", alignItems: "center", gap: 12, minHeight: 62, width: "calc(100% + 28px)", margin: "0 -14px", padding: "0 14px", border: "none", background: "none", textAlign: "left", fontFamily: "'Jost', sans-serif", color: "#1A1A1A", cursor: "pointer", animation: flash === what ? "dnaFlash 1.6s ease" : "none" });

  const screen = (
    <div role="dialog" aria-modal="true" aria-label="Edit profile" style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 10000, background: "#FDFAF7", fontFamily: "'Jost', sans-serif", color: "#1A1A1A", display: "flex", flexDirection: "column", animation: "fadeUp 0.25s ease" }}>
      <style>{`@keyframes dnaFlash{0%{background:#F2F8F4}100%{background:transparent}} @keyframes fadeIn{from{opacity:0}to{opacity:1}} @keyframes pushIn{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}} .ep-row:active{background:#F5F1EC}`}</style>
      {view === "hub" && <>
        <div style={{ padding: "calc(10px + env(safe-area-inset-top)) 16px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "0.5px solid #EDE9E3", flexShrink: 0 }}>
          <button onClick={cancel} style={{ minWidth: 64, height: 44, border: "none", background: "none", padding: 0, fontFamily: "'Jost', sans-serif", fontSize: 15, color: "#666", textAlign: "left", cursor: "pointer" }}>Cancel</button>
          <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600 }}>Edit profile</h1>
          <button onClick={save} disabled={!dirty || saving} style={{ minWidth: 64, height: 44, border: "none", background: "none", padding: 0, fontFamily: "'Jost', sans-serif", fontSize: 15, fontWeight: 600, color: dirty ? "#1A1A1A" : "#B5ADA3", textAlign: "right", cursor: dirty ? "pointer" : "default" }}>{saving ? "Saving…" : "Save"}</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "18px 20px calc(34px + env(safe-area-inset-bottom))" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, marginBottom: 22 }}>
            <button onClick={() => fileRef.current?.click()} aria-label="Change photo" style={{ position: "relative", border: "none", background: "none", padding: 0, cursor: "pointer" }}>
              <Avatar avatarUrl={form.avatarUrl} initials={initials} size={84} />
              <span aria-hidden="true" style={{ position: "absolute", right: 0, bottom: 0, width: 26, height: 26, borderRadius: 13, background: uploading ? "#AAA" : "#1A1A1A", border: "2px solid #FDFAF7", color: "#FFF", fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {uploading ? <span style={{ width: 10, height: 10, border: "1.5px solid rgba(255,255,255,0.3)", borderTopColor: "#FFF", borderRadius: "50%", display: "inline-block", animation: "spin 0.7s linear infinite" }} /> : "✎"}
              </span>
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={pickAvatar} />
            <button onClick={() => fileRef.current?.click()} style={{ minHeight: 36, border: "none", background: "none", fontFamily: "'Jost', sans-serif", fontSize: 13.5, fontWeight: 500, color: "#8B6F47", cursor: "pointer" }}>Change photo</button>
            {errors.avatar && <span role="alert" style={{ fontSize: 12, color: "#B0413E" }}>{errors.avatar}</span>}
          </div>

          <h2 style={groupLabel}>PROFILE</h2>
          <div style={{ ...groupCard, marginBottom: 22 }}>
            {field("Name", "displayName", { placeholder: "Your name", max: 60 })}
            {field("Handle", "username", { noCaps: true, max: 30, placeholder: "yourhandle", clean: v => v.toLowerCase().replace(/[^a-z0-9_]/g, ""), prefix: <span style={{ color: "#C8B8A2", fontWeight: 600, marginRight: -8 }}>@</span> })}
            {field("Cabinet name", "cabinetName", { max: 40, placeholder: `${firstName(form.displayName) || "My"}'s Cabinet`, style: { fontFamily: "'Cormorant Garamond', serif", fontSize: 17, fontWeight: 600 } })}
            <label style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 0 12px" }}>
              <span style={{ width: 96, flexShrink: 0, fontSize: 13, color: "#767676", paddingTop: 2 }}>Bio</span>
              <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                <textarea rows={2} value={form.bio} onChange={e => set("bio")(e.target.value.slice(0, BIO_MAX))} placeholder="Skincare minimalist. Fragrance maximalist…" style={{ ...input, lineHeight: 1.45, resize: "none" }} />
                <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#A8A097", textAlign: "right" }}>{form.bio.length} / {BIO_MAX}</span>
              </span>
            </label>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 4px 8px" }}>
            <h2 style={{ ...groupLabel, margin: 0 }}>BEAUTY DNA</h2>
            <span style={{ fontSize: 11.5, color: "#8B6F47" }}>Shown on your cabinet</span>
          </div>
          <div style={{ ...groupCard, marginBottom: 8, overflow: "hidden" }}>
            <button className="ep-row" onClick={() => setView("skin")} style={{ ...rowStyle("skin"), borderBottom: "1px solid #F0EBE4" }}>
              <span aria-hidden="true" style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 10, background: "#F5F1EC", display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ width: 14, height: 14, borderRadius: 7, background: UNDERTONE_DOTS[realTone(user?.undertone)] || "#E5E0D8" }} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 500 }}>Skin {!skinLabel && <AddTag />}</span>
                <span style={{ display: "block", fontSize: 12.5, color: "#767676" }}>{[skinLabel || "Type and undertone", nConcerns ? `${nConcerns} private concern${nConcerns > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")}</span>
              </span>
              {chevron}
            </button>
            <button className="ep-row" onClick={() => setView("hair")} style={{ ...rowStyle("hair"), borderBottom: "1px solid #F0EBE4" }}>
              <span aria-hidden="true" style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 10, background: "#F5F1EC", display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="18" height="18" viewBox="0 0 28 28" fill="none" stroke="#8B6F47" strokeWidth="2" strokeLinecap="round"><path d={(HAIR_PATTERNS.find(p => p.label === user?.hairType) || HAIR_PATTERNS[2]).path} /></svg></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 500 }}>Hair {!hairLabel && <AddTag />}</span>
                <span style={{ display: "block", fontSize: 12.5, color: "#767676" }}>{hairLabel || "Find your hair twins"}</span>
              </span>
              {chevron}
            </button>
            <button className="ep-row" onClick={() => setMoreDna(true)} style={{ ...rowStyle("more"), paddingLeft: 60 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 500 }}>Shade and hair details {!answeredNewDna(user) && <AddTag />}</span>
                <span style={{ display: "block", fontSize: 12.5, color: "#767676" }}>Private, used only for matching</span>
              </span>
              {chevron}
            </button>
          </div>
          <p style={{ margin: "0 4px 22px", fontSize: 12, lineHeight: 1.45, color: "#767676" }}>Others see skin type, undertone and hair pattern. 🔒 Concerns and hair goals stay private, used only for matching.</p>

          <h2 style={groupLabel}>ACCOUNT</h2>
          <div style={{ ...groupCard, overflow: "hidden" }}>
            <button className="ep-row" onClick={() => setPrivacy(true)} style={{ ...rowStyle(), minHeight: 52, fontSize: 15, borderBottom: "1px solid #F0EBE4" }}><span aria-hidden="true">🔒</span><span style={{ flex: 1 }}>Privacy &amp; data</span>{chevron}</button>
            <button className="ep-row" onClick={() => setInvite(true)} style={{ ...rowStyle(), minHeight: 52, fontSize: 15 }}>
              <span aria-hidden="true">✉</span><span style={{ flex: 1 }}>Invite friends</span>
              {left !== undefined && <span style={{ fontSize: 12.5, color: "#767676" }}>{left === null ? "Unlimited" : `${left} left`}</span>}
              {chevron}
            </button>
          </div>
        </div>
      </>}

      {view === "skin" && <EditSkinView user={user} onBack={() => setView("hub")} onSaved={(p) => subSaved("skin", p)} onManage={() => setPrivacy(true)} />}
      {view === "hair" && <EditHairView user={user} onBack={() => setView("hub")} onSaved={(p) => subSaved("hair", p)} />}

      {confirm && (
        <div onClick={e => e.target === e.currentTarget && setConfirm(false)} style={{ position: "absolute", inset: 0, zIndex: 2, background: "rgba(26,20,15,0.32)", display: "flex", alignItems: "flex-end", animation: "fadeIn 0.2s ease" }}>
          <div role="alertdialog" aria-labelledby="discard-title" style={{ width: "100%", maxWidth: 480, margin: "0 auto", background: "#FDFAF7", borderRadius: "22px 22px 0 0", padding: "10px 24px calc(28px + env(safe-area-inset-bottom))", animation: "slideUp 0.3s cubic-bezier(.32,.72,0,1)" }}>
            <div aria-hidden="true" style={{ width: 36, height: 4, borderRadius: 2, background: "#E0D9CF", margin: "0 auto 18px" }} />
            <h2 id="discard-title" style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600 }}>Discard your changes?</h2>
            <p style={{ margin: "6px 0 18px", fontSize: 14, lineHeight: 1.45, color: "#666" }}>Your edits to your name, handle, cabinet name and bio won't be saved. Skin and Hair are already saved.</p>
            <button autoFocus onClick={() => setConfirm(false)} style={{ width: "100%", height: 52, borderRadius: 14, border: "none", background: "#1A1A1A", color: "#FFF", fontFamily: "'Jost', sans-serif", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>Keep editing</button>
            <button onClick={() => { setConfirm(false); close(); }} style={{ width: "100%", marginTop: 8, height: 48, border: "none", background: "none", fontFamily: "'Jost', sans-serif", fontSize: 15, fontWeight: 500, color: "#B0413E", cursor: "pointer" }}>Discard</button>
          </div>
        </div>
      )}
    </div>
  );
  return <>
    {createPortal(screen, document.body)}
    {moreDna && <BeautyDnaFlow user={user} via="settings" ui={{ ...dnaUi, openProfile: (id) => { onClose(); openProfile(id); } }} onSaved={(patch) => { onUpdate({ ...userNow.current, ...patch }); }} onClose={() => setMoreDna(false)}
      onDiscover={() => { onClose(); window.dispatchEvent(new Event("cabinet:discover-people")); }} />}
    {privacy && <PrivacySettingsSheet user={user} onClose={() => setPrivacy(false)} onUpdate={(patch) => onUpdate({ ...user, ...patch })} />}
    {invite && <InviteSheet user={user} data={invites} onClose={() => setInvite(false)} />}
  </>;
}

const AddTag = () => <span style={{ height: 20, padding: "0 8px", borderRadius: 10, background: "#FBF1E6", color: "#8B6F47", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>Add</span>;

function SubScreen({ title, sub, onBack, footer, children }) {
  return <>
    <div style={{ padding: "calc(10px + env(safe-area-inset-top)) 12px 10px", display: "flex", alignItems: "center", borderBottom: "0.5px solid #EDE9E3", flexShrink: 0 }}>
      <button onClick={onBack} style={{ height: 44, padding: "0 8px", display: "flex", alignItems: "center", gap: 4, border: "none", background: "none", fontFamily: "'Jost', sans-serif", fontSize: 15, color: "#666", cursor: "pointer" }}><span aria-hidden="true" style={{ fontSize: 20 }}>‹</span> Edit profile</button>
    </div>
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "18px 24px 20px", display: "flex", flexDirection: "column", gap: 20, animation: "pushIn 0.28s cubic-bezier(.22,1,.36,1)" }}>
      <div>
        <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, lineHeight: 1.05 }}>{title}</h1>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "#666" }}>{sub}</p>
      </div>
      {children}
    </div>
    <div style={{ padding: "10px 24px calc(20px + env(safe-area-inset-bottom))", borderTop: "0.5px solid #EDE9E3", flexShrink: 0 }}>{footer}</div>
  </>;
}

function EditSkinView({ user, onBack, onSaved, onManage }) {
  const [v, setV] = useState(() => dnaFromUser(user));
  const [saving, setSaving] = useState(false);
  const agreedAt = user?.concernsConsentAt || null;
  const needs = !agreedAt && v.concerns.length > 0;
  const blocked = needs && !v.consent;
  const save = async () => {
    if (blocked || saving) return;
    setSaving(true);
    const r = await saveSkinDNA(user?.id, agreedAt ? { ...v, consent: true, agreed: true } : v);
    setSaving(false);
    if (!r) { toastError(); return; }
    onSaved(r);
  };
  return (
    <SubScreen title="Skin" sub="Type and undertone show on your cabinet." onBack={onBack}
      footer={<>
        <AuthBtn label="Save skin" onClick={save} loading={saving} disabled={blocked} />
        {needs && <div style={{ marginTop: 8, textAlign: "center", fontSize: 11.5, color: "#767676" }}>{v.consent ? "Agreed. Your concerns stay private." : "Tick the box to save concerns, or clear them to save just type and undertone"}</div>}
      </>}>
      <SkinFields v={v} set={(p) => setV(x => ({ ...x, ...p }))} publicHints agreedAt={agreedAt} onManage={onManage} />
    </SubScreen>
  );
}

function EditHairView({ user, onBack, onSaved }) {
  const [v, setV] = useState(() => dnaFromUser(user));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const r = await saveHairDNA(user?.id, v);
    setSaving(false);
    if (!r) { toastError(); return; }
    onSaved(r);
  };
  const preview = [v.hairType && [v.hairType, (v.hairSubtype || "").toUpperCase()].filter(Boolean).join(" "), HAIR_THICKNESS.find(h => h[1] === v.hairThickness)?.[0] && `${HAIR_THICKNESS.find(h => h[1] === v.hairThickness)[0]} strands`].filter(Boolean);
  return (
    <SubScreen title="Hair" sub="Pattern, detail and thickness show on your cabinet, so hair twins can find you." onBack={onBack}
      footer={<AuthBtn label="Save hair" onClick={save} loading={saving} />}>
      <HairFields v={v} set={(p) => setV(x => ({ ...x, ...p }))} privateGoals />
      <div style={{ padding: "12px 14px", borderRadius: 14, background: "#F5F1EC" }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 9.5, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 6 }}>OTHERS WILL SEE</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {preview.length ? preview.map(t => <span key={t} style={{ height: 26, padding: "0 10px", borderRadius: 13, background: "#F2F8F4", border: "1px solid #C0DBC8", color: "#4A7C59", fontFamily: "'DM Mono', monospace", fontSize: 10, display: "inline-flex", alignItems: "center" }}>◉ {t}</span>)
            : <span style={{ fontSize: 12.5, color: "#767676" }}>Pick a pattern to show your hair on your cabinet.</span>}
        </div>
        <div style={{ marginTop: 8, fontSize: 11.5, color: "#767676" }}>🔒 Your goals stay private</div>
      </div>
    </SubScreen>
  );
}

// ─── INVITES (designs #18–19, Dec 16) ────────────────────────────────────────
// Every member who finished onboarding gets 5 invites per cohort (admins: no limit). An invite
// is used when someone creates an account from your link. Counted on the server (my_invites).
const inviteLink = (handle) => `https://my-cabinet.app/?u=${encodeURIComponent((handle || "").replace("@", ""))}`;
function InviteSheet({ user, data: initial, onClose }) {
  const [data, setData] = useState(initial || null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { supabase.rpc("my_invites").then(({ data: d, error }) => { if (error) console.warn("[invites]", error.message); if (d) setData(d); }); }, []);
  const handle = (user?.handle || "").replace("@", "");
  const link = inviteLink(handle);
  const shortLink = link.replace("https://", "");
  const message = `I've been putting everything I actually use in my cabinet. Come see mine and add yours (invite-only): ${link}`;
  const lim = data?.limit ?? null;
  const used = data?.used || 0;
  const left = lim == null ? null : Math.max(0, lim - used);
  const people = data?.invitees || [];
  const canInvite = data ? data.can_invite !== false : true;
  const out = left === 0;
  const first = (user?.name || "").split(" ")[0] || "your friend";
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { toastError("Couldn't copy. Press and hold the link instead."); } };
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: "cabinet.", text: message }); return; }
      await navigator.clipboard.writeText(message); toast("Invite copied");
    } catch {}
  };
  const slots = lim == null ? people.slice(-5) : [...people.slice(0, lim), ...Array(Math.max(0, lim - people.length)).fill(null)];
  return (
    <BottomSheet onClose={onClose} padding="4px 22px 34px">
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 6 }}>BETA{data?.cohort ? ` · ${data.cohort.toUpperCase()}` : ""}</div>
      <h2 style={{ margin: "0 0 6px", fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1.05 }}>Bring your people</h2>
      <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "#666" }}>
        {!canInvite ? "Finish setting up your cabinet, then you can invite friends."
          : lim == null ? "cabinet. is invite-only. You can invite as many people as you like. An invite counts when a friend creates an account."
          : `cabinet. is invite-only. You have ${lim} invites this cohort. One is used when a friend creates an account.`}
      </p>
      {canInvite && <>
        <div role="list" aria-label="Your invites" style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginBottom: 6 }}>
          {slots.map((p, i) => p ? (
            <div role="listitem" key={p.username || i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, minWidth: 0, animation: "popIn 0.4s cubic-bezier(.34,1.56,.64,1) both", animationDelay: `${i * 0.05}s` }}>
              <Avatar avatarUrl={p.avatar_url} initials={(p.display_name || p.username || "?").split(" ").map(s => s[0]).join("").slice(0, 2).toUpperCase()} size={52} />
              <span style={{ fontSize: 10.5, color: "#666", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>@{p.username || "new"}</span>
            </div>
          ) : (
            <div role="listitem" key={"open" + i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
              <span aria-hidden="true" style={{ width: 52, height: 52, boxSizing: "border-box", borderRadius: 26, border: "1.5px dashed #C8B8A2", display: "flex", alignItems: "center", justifyContent: "center", color: "#C8B8A2", fontSize: 20 }}>+</span>
              <span style={{ fontSize: 10.5, color: "#A8A097" }}>open</span>
            </div>
          ))}
        </div>
        <div aria-live="polite" style={{ textAlign: "center", fontSize: 12.5, fontWeight: 600, color: "#1A1A1A", margin: "6px 0 16px" }}>
          {!data ? " " : lim == null ? `${used} joined this cohort` : out ? `You've used all ${lim} invites` : `${left} of ${lim} invites left`}
        </div>
        {out ? (
          <p style={{ margin: "0 0 6px", padding: "12px 14px", borderRadius: 14, background: "#F5F1EC", fontSize: 13.5, lineHeight: 1.45, color: "#1A1A1A" }}>New invites open with the next cohort. Your friends can join the waitlist at my-cabinet.app in the meantime.</p>
        ) : <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 10px 10px 14px", borderRadius: 14, background: "#FFF", border: "1.5px solid #EDE9E3", marginBottom: 10 }}>
            <span style={{ flex: 1, minWidth: 0, fontFamily: "'DM Mono', monospace", fontSize: 12, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shortLink}</span>
            <button onClick={copy} style={{ height: 36, minWidth: 76, padding: "0 12px", borderRadius: 18, border: `1.5px solid ${copied ? "#C0DBC8" : "#E5E0D8"}`, background: copied ? "#F2F8F4" : "#FFF", color: copied ? "#4A7C59" : "#1A1A1A", fontFamily: "'Jost', sans-serif", fontSize: 13, fontWeight: 600, cursor: "pointer", transition: "all 0.2s" }}>{copied ? "Copied ✓" : "Copy"}</button>
          </div>
          <div style={{ padding: "12px 14px", borderRadius: 14, background: "#F5F1EC", marginBottom: 16 }}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 9.5, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 4 }}>YOUR MESSAGE</div>
            <div style={{ fontSize: 13.5, lineHeight: 1.45, color: "#1A1A1A", overflowWrap: "anywhere" }}>{message.replace(link, shortLink)}</div>
          </div>
          <AuthBtn label="Share invite" onClick={share} />
          <p style={{ margin: "10px 0 0", textAlign: "center", fontSize: 12, color: "#767676" }}>Friends you invite see “{first} invited you” and follow you automatically.</p>
        </>}
      </>}
    </BottomSheet>
  );
}

// Tappable stat (followers / following). Buttons center their content by default, which dropped
// these below the plain products stat; pin to the top so all three share a line. 44px tap area stays.
const statButton = { background: "none", border: "none", padding: 0, minHeight: 44, textAlign: "left", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "flex-start" };

// ─── PROFILE TAB ─────────────────────────────────────────────────────────────
function ProfileTab({ user, products, theme, onThemeChange, onAddProduct, onRemoveProduct, onRestoreProduct, onRepurchaseChange, onSaveNote, onSaveShade, onSwapProduct, onFixDetails, onFlagPhoto, onSignOut, onUpdateUser, loading, openProductId = null, openProductComments = false, onProductOpened }) {
  const [myFollowList, setMyFollowList] = useState(null);   // "followers" | "following" when your own list is open
  const { byProduct } = useActivity();
  const [showThemePicker,  setShowThemePicker]  = useState(false);
  const [showEditProfile,  setShowEditProfile]  = useState(false);
  const [selectedProduct,  setSelectedProduct]  = useState(null);
  const [commentsFor,      setCommentsFor]      = useState(null);   // opened from a comment alert: slide its comments open once
  const openOwnProduct = (p) => { setSelectedProduct(p); if (p) activityStore.markProduct(p.id); };
  useEffect(() => {
    if (!openProductId || !products.length) return;
    const hit = products.find(p => p.id === openProductId);
    if (hit) { setCommentsFor(openProductComments ? hit.id : null); openOwnProduct(hit); } else toast("That product isn't in your cabinet anymore");
    onProductOpened?.();
  }, [openProductId, products.length]);
  const [showSettings,     setShowSettings]     = useState(false);
  const [showPrivacy,      setShowPrivacy]      = useState(false);
  const [signingOut,       setSigningOut]       = useState(false);
  const [cabView,          setCabView]          = useState(() => { if (window.__openWishlist) { window.__openWishlist = false; return "wishlist"; } return "cabinet"; });
  const [wishItem,         setWishItem]         = useState(null);
  const myWishlist = useWishlist(user?.id);
  useEffect(() => { window.__wishlistTabOpen = cabView === "wishlist"; return () => { window.__wishlistTabOpen = false; }; }, [cabView]);
  useEffect(() => {
    const open = () => { window.__openWishlist = false; setCabView("wishlist"); };
    const openPosts = () => { window.__openPosts = false; setCabView("posts"); };
    if (window.__openPosts) openPosts();
    window.addEventListener("cabinet:open-wishlist", open);
    window.addEventListener("cabinet:open-posts", openPosts);
    return () => { window.removeEventListener("cabinet:open-wishlist", open); window.removeEventListener("cabinet:open-posts", openPosts); };
  }, []);

  const rawName     = user?.name || "";
  const displayName = rawName.includes("@") ? rawName.split("@")[0] : rawName || "User";
  const handle      = user?.handle || "@user";
  const cabinetName = user?.cabinetName || `${displayName.split(" ")[0]}'s Cabinet`;
  const initials    = displayName.split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0, 2).toUpperCase() || "ME";
  const isBeta      = user?.role === "beta" || user?.role === "admin";
  const activeProducts = products.filter(p => p.status !== "discontinued");

  const handleSignOut = async () => { setSigningOut(true); await supabase.auth.signOut({ scope: "local" }); onSignOut(); };   // this device only — the default signs you out everywhere

  const handleRemove = (product) => {
    const snapshot = { ...product };
    onRemoveProduct(product, false);   // remove from UI immediately
    onRemoveProduct(product, true);    // AND commit soft-delete to DB now (not on a timer)
    setSelectedProduct(null);
    toast(`${snapshot.name || "Product"} removed`, { action: { label: "Undo", onClick: () => onRestoreProduct(snapshot, true) } });
  };

  const handleRepurchase = (product, status) => {
    setSelectedProduct(prev => prev?.id === product.id ? { ...prev, status } : prev);
    onRepurchaseChange(product, status);
  };


  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", paddingBottom: 100 }}>
      <div style={{ padding: "20px 20px 14px", background: "#FDFAF7" }}>

        {/* Buttons sit beside the name when it fits, and drop to their own row when it doesn't */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
          <div style={{ flex: "1 1 auto", minWidth: 0, maxWidth: "100%", display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ position: "relative", flexShrink: 0 }}>
            <Avatar avatarUrl={user?.avatarUrl} initials={initials} size={60} />
            <div onClick={() => setShowEditProfile(true)} style={{ position: "absolute", bottom: 0, right: 0, width: 20, height: 20, background: "#1A1A1A", borderRadius: "50%", border: "2px solid #FDFAF7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: "#FFF", cursor: "pointer" }}>✎</div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, color: "#1A1A1A", lineHeight: 1.15, overflowWrap: "anywhere" }}>{cabinetName}</div>
            <div style={{ fontSize: 12, fontWeight: 500, color: "#555", marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{displayName}</div>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#AAA", marginTop: 1 }}>{handle}</div>
          </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <button onClick={() => shareLink({ handle, title: cabinetName, text: `See what's in my cabinet — ${cabinetName}` })} aria-label="Share my cabinet" style={{ background: "#F0EDE8", border: "1.5px solid #E5E0D8", borderRadius: 8, padding: "5px 10px", fontSize: 11, color: "#888", fontFamily: "'Jost', sans-serif" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><LineIcon size={13}>{ICON_SHARE}</LineIcon>Share</span></button>
            <button onClick={() => setShowEditProfile(true)} style={{ background: "#F0EDE8", border: "1.5px solid #E5E0D8", borderRadius: 8, padding: "5px 10px", fontSize: 11, color: "#888", fontFamily: "'Jost', sans-serif" }}>Edit</button>
            <button onClick={() => setShowSettings(s => !s)} style={{ background: "#F0EDE8", border: "1.5px solid #E5E0D8", borderRadius: 8, width: 32, height: 30, fontSize: 15, color: "#888", display: "flex", alignItems: "center", justifyContent: "center" }}>⚙</button>
          </div>
        </div>

        {user?.bio ? (
          <p style={{ fontSize: 12, color: "#666", lineHeight: 1.65, fontStyle: "italic", margin: "0 0 12px", paddingBottom: 12, borderBottom: "0.5px solid #EDE9E3" }}>"{user.bio}"</p>
        ) : null}

        <div style={{ display: "flex", gap: 20, marginBottom: 12 }}>
          <div><div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, fontWeight: 600, color: "#1A1A1A", lineHeight: 1, fontVariantNumeric: "lining-nums" }}>{activeProducts.length}</div><div style={{ fontFamily: "'DM Mono', monospace", fontSize: 8, color: "#BBB", textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 2 }}>products</div></div>
          {[["followers", user.followerCount || 0], ["following", user.followingCount || 0]].map(([k, n]) => (
            <button key={k} onClick={() => setMyFollowList(k)} aria-label={`See your ${n} ${k}`} style={statButton}>
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, fontWeight: 600, color: "#1A1A1A", lineHeight: 1, fontVariantNumeric: "lining-nums" }}>{n}</div>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 8, color: "#BBB", textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 2 }}>{k}</div>
            </button>
          ))}
        </div>
        {myFollowList && user?.id && <FollowListSheet userId={user.id} handle={user.handle} initialTab={myFollowList} counts={{ followers: user.followerCount || 0, following: user.followingCount || 0 }} onClose={() => setMyFollowList(null)} />}

        <DNARow own skinType={user?.skinType} undertone={user?.undertone} hairType={user?.hairType} hairSubtype={user?.hairSubtype} hairThickness={user?.hairThickness}
          privateCount={(user?.skinConcerns || []).length} onEdit={() => setShowEditProfile(true)} />

        {isBeta && (
          <div style={{ marginBottom: 12 }}>
            <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 10px", borderRadius: 20, fontSize: 9, fontFamily: "'DM Mono', monospace", letterSpacing: "0.08em", background: "#1A1A1A", color: "#C8B8A2" }}>◈ BETA MEMBER</span>
          </div>
        )}

        {showSettings && (
          <div style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 12, padding: "12px 14px", marginBottom: 12, animation: "fadeUp 0.2s ease" }}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 9, color: "#BBB", letterSpacing: "0.1em", marginBottom: 10, textTransform: "uppercase" }}>Settings</div>
            <button onClick={() => setShowPrivacy(true)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 0", minHeight: 44, background: "none", border: "none", borderBottom: "0.5px solid #EDE9E3", color: "#1A1A1A", fontSize: 13, textAlign: "left", cursor: "pointer" }}>
              <span style={{ fontSize: 15 }}>🔒</span><span style={{ flex: 1 }}>Privacy &amp; data</span><span aria-hidden="true" style={{ color: "#BBB" }}>›</span>
            </button>
            <button onClick={handleSignOut} disabled={signingOut} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 0", background: "none", border: "none", color: "#E07070", fontSize: 13, textAlign: "left", cursor: signingOut ? "default" : "pointer" }}>
              <span style={{ fontSize: 16 }}>↪</span><span>{signingOut ? "Signing out…" : "Sign Out"}</span>
            </button>
          </div>
        )}

        <div role="tablist" style={{ display: "flex", borderBottom: "1.5px solid #EDE9E3", marginBottom: 0 }}>
          {[{ id: "cabinet", label: `Cabinet · ${activeProducts.length}` }, { id: "wishlist", label: `Wishlist · ${myWishlist.items.length}` }, { id: "posts", label: "Posts" }].map(v => (
            <button key={v.id} role="tab" aria-selected={cabView === v.id} onClick={() => setCabView(v.id)}
              style={{ flex: 1, minHeight: 44, background: "none", border: "none", borderBottom: cabView === v.id ? "2px solid #1A1A1A" : "2px solid transparent", marginBottom: -1.5, fontSize: 14, fontWeight: cabView === v.id ? 500 : 400, color: cabView === v.id ? "#1A1A1A" : "#767676", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, transition: "all 0.2s", cursor: "pointer" }}>
              {v.id === "wishlist" && <Heart filled size={13} style={{ color: "#D4006A" }} />}{v.label}
            </button>
          ))}
        </div>

      </div>

      <div style={{ height: "0.5px", background: "#EDE9E3" }} />

      <div style={{ paddingTop: 12 }}>
        {cabView === "wishlist"
          ? <WishlistGrid userId={user?.id} own onOpen={setWishItem} />
          : cabView === "posts"
          ? <PostsList userId={user?.id} own />
          : <CabinetBrowse products={products} categories={CATEGORIES} style={{ marginTop: -6 }}>{(list) => <CabinetGrid products={list} onProductClick={openOwnProduct} isOwn={true} badges={byProduct} />}</CabinetBrowse>}
      </div>
      {wishItem && <WishlistItemSheet item={wishItem} own wisherId={user?.id} onClose={() => setWishItem(null)} onAddProduct={onAddProduct} />}


      {showEditProfile  && <EditProfileScreen user={user} onClose={() => setShowEditProfile(false)} onUpdate={onUpdateUser} />}
      {showPrivacy      && <PrivacySettingsSheet user={user} onClose={() => setShowPrivacy(false)} onUpdate={(patch) => onUpdateUser({ ...user, ...patch })} />}
      {selectedProduct  && <ProductDetailModal product={selectedProduct} onClose={() => { setSelectedProduct(null); setCommentsFor(null); }} openComments={commentsFor === selectedProduct.id} onRemove={handleRemove} onRepurchaseChange={handleRepurchase} onSaveNote={onSaveNote} onSaveShade={onSaveShade} onSwapProduct={onSwapProduct} onFixDetails={onFixDetails} onFlagPhoto={onFlagPhoto} onAddShade={(p, sh) => onAddProduct?.({ ...p, user_product_id: undefined, shade: sh, shadeHex: "", note: "" })} isOwn={true} ownedShades={products.filter(x => x.id === selectedProduct.id && x.shade).map(x => x.shade)} ownerId={user?.id} ownerHandle={handle} />}
    </div>
  );
}

// ─── PROMPTS (2026-12-11) ─────────────────────────────────────────────────────
// A new question every 2–3 days during the beta. Answer = 1–3 products from your own cabinet
// + one line. Answers show in Feed and in the prompt sheet; tapping a product opens it in
// their cabinet (where likes + comments already live).
function usePrompts(currentUserId) {
  const [state, setState] = useState({ prompts: null, answers: [], people: {}, products: {} });
  const load = async () => {
    const [{ data: recent, error }, { data: evergreen }] = await Promise.all([
      // Only live prompts (admins can also read drafts, which must never show in Feed)
      supabase.from("prompts").select("id, question, subtitle, starts_at, is_evergreen").eq("is_evergreen", false).eq("status", "scheduled").lte("starts_at", new Date().toISOString()).order("starts_at", { ascending: false }).limit(30),
      supabase.from("prompts").select("id, question, subtitle, starts_at, is_evergreen").eq("is_evergreen", true).limit(1),
    ]);
    if (error) console.warn("[prompts]", error.message);
    const prompts = [...(recent || []), ...(evergreen || [])];
    const ids = (prompts || []).map(p => p.id);
    const { data: answers } = ids.length ? await supabase.from("prompt_answers").select("id, prompt_id, user_id, product_ids, note, created_at, updated_at").in("prompt_id", ids).order("created_at", { ascending: false }).limit(600) : { data: [] };
    const uids = [...new Set((answers || []).map(a => a.user_id))];
    const pids = [...new Set((answers || []).flatMap(a => a.product_ids))];
    const [{ data: ppl }, { data: prods }, { data: shadeRows }] = await Promise.all([
      uids.length ? supabase.from("profiles_public").select("id, username, display_name, avatar_url, follower_count, following_count").in("id", uids) : Promise.resolve({ data: [] }),
      pids.length ? supabase.from("products").select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )").in("id", pids) : Promise.resolve({ data: [] }),
      uids.length && pids.length ? supabase.from("user_products").select("user_id, product_id, shade").in("user_id", uids).in("product_id", pids).is("deleted_at", null).not("shade", "is", null) : Promise.resolve({ data: [] }),
    ]);
    // Each answer shows the answerer's own shade ("Color Fetish · Nude Lace")
    const shadeOf = Object.fromEntries((shadeRows || []).map(r => [`${r.user_id}-${r.product_id}`, r.shade]));
    (answers || []).forEach(a => { a.shades = Object.fromEntries(a.product_ids.map(pid => [pid, shadeOf[`${a.user_id}-${pid}`]]).filter(x => x[1])); });
    setState({ prompts: prompts || [], answers: answers || [], people: Object.fromEntries((ppl || []).map(x => [x.id, x])), products: Object.fromEntries((prods || []).map(x => [x.id, toCardProduct(x)])) });
  };
  useEffect(() => { if (currentUserId) load(); }, [currentUserId]);
  return { ...state, reload: load };
}
const answersFor = (answers, promptId) => answers.filter(a => a.prompt_id === promptId);
// An answer to a past prompt (posted after the next prompt went live) stays on the prompt page;
// it doesn't go to the Feed, so new testers catching up on old prompts don't flood everyone's Feed.
const isLateAnswer = (a, prompts = []) => {
  const live = prompts.filter(p => !p.is_evergreen);   // newest first
  const i = live.findIndex(p => p.id === a.prompt_id);
  if (i <= 0) return false;
  return new Date(a.created_at) > new Date(live[i - 1].starts_at);
};
const SHOW_COUNT_AT = 5;   // beta: counts under 5 read as empty, so hide them
const handleOf = (p) => p?.username ? "@" + p.username : (p?.display_name || "someone");

function PromptCard({ prompt, answers, people, me, onOpen }) {
  const list = answersFor(answers, prompt.id);
  const mine = list.find(a => a.user_id === me);
  const others = list.filter(a => a.user_id !== me);
  const lead = others.find(a => people[a.user_id]?.username === "symone") || others[0];
  const isNew = !prompt.is_evergreen && Date.now() - new Date(prompt.starts_at).getTime() < 48 * 3600e3;
  const line = mine ? `You answered${others.length ? ` · ${others.length} ${others.length === 1 ? "other" : "others"}` : ""}`
    : lead ? `${handleOf(people[lead.user_id])}${others.length > 1 ? ` and ${others.length - 1} ${others.length === 2 ? "other" : "others"}` : ""} answered`
    : "Be the first to answer";
  return (
    <article onClick={onOpen} style={{ background: "#F5EEE4", borderRadius: 16, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, marginBottom: 12, cursor: "pointer" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>{prompt.is_evergreen ? "START HERE" : isNew ? "NEW PROMPT" : "PROMPT"}</div>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, lineHeight: 1.15, marginTop: 2, color: "#1A1A1A" }}>{prompt.question}</div>
        <div style={{ fontSize: 12, color: "#767676", marginTop: 2 }}>{line}</div>
      </div>
      <button onClick={(e) => { e.stopPropagation(); onOpen(mine ? "view" : "answer"); }} style={{ height: 38, padding: "0 14px", borderRadius: 19, background: mine ? "#FFF" : "#1A140F", color: mine ? "#1A1A1A" : "#FDFAF7", border: mine ? "1.5px solid #E5E0D8" : "none", fontSize: 13, fontWeight: 500, flexShrink: 0 }}>{mine ? "See all" : "Answer"}</button>
    </article>
  );
}

function AnswerRow({ answer, person, products, onClose, ownedIds = null, showSave = false }) {
  const items = answer.product_ids.map(id => products[id]).filter(Boolean);
  return (
    <div style={{ padding: "12px 0", borderBottom: "0.5px solid #F0EDE8" }}>
      <div onClick={() => { onClose?.(); openProfile(answer.user_id); }} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
        <Avatar avatarUrl={person?.avatar_url} initials={(person?.display_name || person?.username || "C").slice(0, 2).toUpperCase()} size={28} />
        <b style={{ fontSize: 13, fontWeight: 600 }}>{handleOf(person)}</b>
        <span style={{ fontSize: 11, color: "#767676", fontFamily: "'DM Mono', monospace" }}>{timeAgo(answer.created_at)}</span>
      </div>
      {answer.note && <div style={{ fontSize: 14, color: "#333", lineHeight: 1.5, margin: "6px 0 0 36px" }}>{answer.note}</div>}
      <div style={{ display: "flex", gap: 8, margin: "8px 0 0 36px", overflowX: "auto" }}>
        {items.map(p => (
          <span key={p.id} style={{ display: "flex", alignItems: "center", gap: 6, background: "#F7F4F0", borderRadius: 12, paddingRight: showSave ? 6 : 0, flexShrink: 0 }}>
            <button onClick={() => { onClose?.(); openProfile(answer.user_id, { productId: p.id }); }} style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", borderRadius: 12, padding: 6, paddingRight: showSave ? 2 : 10, maxWidth: 200, textAlign: "left", cursor: "pointer" }}>
              <ProductThumb product={p} width={40} height={50} radius={8} fontSize={14} style={{ border: "1px solid #EDE9E3" }} />
              <span style={{ minWidth: 0 }}>
                <ProductText product={p} shade={answer.shades?.[p.id]} lines={1} />
                {ownedIds?.has(p.id) && <span style={{ display: "block", marginTop: 3 }}><InCabinetChip /></span>}
              </span>
            </button>
            {showSave && !ownedIds?.has(p.id) && <SavePill ownerId={answer.user_id} productId={p.id} small />}
          </span>
        ))}
      </div>
    </div>
  );
}

function PromptSheet({ data, promptId, me, onClose, onAnswer, ownedIds = null, onAdd = null }) {
  const [current, setCurrent] = useState(promptId);
  const prompt = data.prompts?.find(p => p.id === current);
  if (!prompt) return null;
  const list = answersFor(data.answers, prompt.id);
  const mine = list.find(a => a.user_id === me);
  const others = list.filter(a => a.user_id !== me);
  const earlier = (data.prompts || []).filter(p => p.id !== prompt.id);
  const tally = {}; list.forEach(a => a.product_ids.forEach(id => { tally[id] = (tally[id] || 0) + 1; }));
  const mostPicked = Object.entries(tally).filter(([id, n]) => n > 1 && data.products[id]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return (
    <BottomSheet onClose={() => { if (!mine) logEvent("prompt_dismissed", { via: promptVia, promptId: prompt.id }); onClose(); }} padding="4px 20px 20px" keepFooter footer={
      <AuthBtn label={mine ? "Edit your answer" : "Answer"} onClick={() => onAnswer(prompt)} />}>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>PROMPT</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A", marginTop: 2 }}>{prompt.question}</div>
      {prompt.subtitle && <div style={{ fontSize: 13, color: "#888", marginTop: 4 }}>{prompt.subtitle}</div>}
      {mostPicked.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#888", marginBottom: 4 }}>MOST PICKED</div>
          {mostPicked.map(([id, n]) => { const p = data.products[id]; const have = ownedIds?.has(id); return (
            <ProductRow key={id} product={p} bare lines={1}
              sub={<span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 3 }}><span style={{ fontSize: 10, color: "#767676", fontFamily: "'DM Mono', monospace" }}>picked by {n}</span>{have && <InCabinetChip />}</span>}
              right={!have && onAdd ? <AddButton onAdd={() => onAdd(p)} name={p.name} /> : null} />); })}
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#888", margin: "16px 0 0" }}>ANSWERS</div>
        </div>
      )}
      <div style={{ marginTop: 10 }}>
        {mine && <AnswerRow answer={mine} person={data.people[me]} products={data.products} onClose={onClose} />}
        {others.map(a => <AnswerRow key={a.id} answer={a} person={data.people[a.user_id]} products={data.products} onClose={onClose} />)}
        {!list.length && <div style={{ textAlign: "center", padding: "28px 0", color: "#999", fontSize: 13 }}>No answers yet. Yours could be the first.</div>}
      </div>
      {earlier.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#888", marginBottom: 8 }}>EARLIER PROMPTS</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {earlier.map(p => <button key={p.id} onClick={() => setCurrent(p.id)} style={{ border: "1.5px solid #E5E0D8", background: "#FFF", borderRadius: 18, padding: "8px 12px", fontSize: 12, color: "#555", textAlign: "left" }}>{p.question}</button>)}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

const ANSWER_NOTE_MAX = 140;
function AnswerSheet({ prompt, existing, myProducts, onAddProduct, onClose, onPosted, me }) {
  const [selected, setSelected] = useState(existing?.product_ids || []);
  const [note, setNote]         = useState(existing?.note || "");
  const [filter, setFilter]     = useState("");
  const [adding, setAdding]     = useState(false);
  const [posting, setPosting]   = useState(false);
  const pending = useRef([]);   // products added from here: select them once they're in the cabinet
  useEffect(() => {
    if (!pending.current.length) return;
    const have = new Set(myProducts.map(p => p.id));
    const ready = pending.current.filter(id => have.has(id));
    if (ready.length) { pending.current = pending.current.filter(id => !ready.includes(id)); setSelected(s => [...new Set([...s, ...ready])].slice(0, 3)); }
  }, [myProducts]);

  const started = useRef(false);
  useEffect(() => {   // first product picked or first word typed on a new answer
    if (existing || started.current || !(selected.length || note.trim())) return;
    started.current = true; logEvent("answer_started", { via: promptVia, promptId: prompt.id });
  }, [selected, note]);
  const toggle = (id) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : s.length < 3 ? [...s, id] : (toast("Pick up to 3"), s));
  const q = filter.trim().toLowerCase();
  const shown = myProducts.filter(p => p.status !== "discontinued" && (!q || `${p.brand} ${p.name}`.toLowerCase().includes(q)));
  const post = async () => {
    if (!selected.length || posting) return;
    setPosting(true);
    const { error } = await supabase.from("prompt_answers").upsert({ prompt_id: prompt.id, user_id: me, product_ids: selected, note: note.trim() || null, updated_at: new Date().toISOString() }, { onConflict: "prompt_id,user_id" });
    setPosting(false);
    if (error) { console.warn("[answer]", error.message); toastError("Couldn't post — try again"); return; }
    if (!existing) logEvent("answer_posted", { via: promptVia, promptId: prompt.id });
    toast(existing ? "Answer updated ✓" : "Answer posted ✓");
    onPosted();
  };
  const remove = async () => {
    const { error } = await supabase.from("prompt_answers").delete().eq("id", existing.id);
    if (error) { toastError(); return; }
    toast("Answer removed"); onPosted();
  };

  if (adding) return <AddProductModal onClose={() => setAdding(false)} ownedIds={ownedIndex(myProducts)}
    onAdd={(p) => { pending.current.push(p.id); onAddProduct(p); setAdding(false); }}
    onBulkAdd={(list) => { list.forEach(p => { pending.current.push(p.id); onAddProduct(p); }); setAdding(false); }} />;

  return (
    <BottomSheet onClose={onClose} maxHeight="94dvh" padding="4px 20px 16px" footer={
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <AuthBtn label={selected.length ? (existing ? "Update answer" : `Post answer · ${selected.length}`) : "Pick 1 to 3 products"} onClick={post} loading={posting} disabled={!selected.length} />
        {existing && <button onClick={remove} style={{ height: 40, border: "none", background: "none", color: "#C0392B", fontSize: 13 }}>Remove my answer</button>}
      </div>}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{prompt.question}</div>
      <div style={{ fontSize: 13, color: "#888", margin: "4px 0 12px" }}>Pick up to 3 from your cabinet · {selected.length}/3</div>
      <textarea value={note} onChange={e => setNote(e.target.value.slice(0, ANSWER_NOTE_MAX))} placeholder="Add a line (optional)" rows={2}
        style={{ width: "100%", resize: "none", border: "1.5px solid #E5E0D8", borderRadius: 12, padding: "10px 12px", fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A", background: "#FFF", boxSizing: "border-box" }} />
      <div style={{ fontSize: 10, color: "#BBB", fontFamily: "'DM Mono', monospace", textAlign: "right", margin: "2px 0 10px" }}>{note.length}/{ANSWER_NOTE_MAX}</div>
      {myProducts.length > 6 && <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search your cabinet" type="search"
        style={{ width: "100%", border: "1.5px solid #E5E0D8", borderRadius: 12, padding: "10px 12px", fontSize: 16, fontFamily: "'Jost', sans-serif", background: "#F7F4F0", boxSizing: "border-box", marginBottom: 10 }} />}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {shown.map(p => {
          const on = selected.includes(p.id);
          return (
            <CompactCard key={itemKey(p)} product={p} onClick={() => toggle(p.id)} selected={on} />
          );
        })}
      </div>
      <button onClick={() => setAdding(true)} style={{ width: "100%", marginTop: 12, padding: 14, background: "none", border: "1.5px dashed #D8D2CA", borderRadius: 12, fontSize: 13, color: "#555" }}>Not in your cabinet? <b style={{ fontWeight: 600 }}>Add it</b></button>
    </BottomSheet>
  );
}

// Feed card for someone's answer
function AnswerFeedCard({ post, index, ownedIds }) {
  const mine = !!post.mine;
  return (
    <div className="fade-up" style={{ background: "#FFF", borderRadius: 16, border: "1px solid #EDE9E3", padding: "14px 18px 6px", marginBottom: 12, animationDelay: `${index * 0.07}s`, opacity: 0 }}>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>{mine ? "YOU ANSWERED" : "ANSWERED"}</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, fontWeight: 600, lineHeight: 1.15, color: "#1A1A1A", margin: "2px 0 0" }}>{post.question}</div>
      <AnswerRow answer={post.answer} person={post.person} products={post.products} ownedIds={mine ? null : ownedIds} showSave={!mine} />
      <div style={{ marginLeft: 36, paddingBottom: 4 }}><AnswerLikeBar answerId={post.answer.id} mine={mine} /></div>
    </div>
  );
}

// ─── POSTS TAB (Dec 17) ──────────────────────────────────────────────────────
// A profile's Feed history as compact cards: prompt answers, notes and rebuys, newest first.
// One source, two views: a note lives on the product; a removed product takes its note card with it.
function usePosts(userId) {
  const [st, setSt] = useState({ items: [], loaded: false });
  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      const [{ data: notes }, { data: answers }, { data: owned }, wishes] = await Promise.all([
        supabase.from("feed_posts").select("id, product_id, note, created_at").eq("user_id", userId).eq("post_type", "note").order("created_at", { ascending: false }).limit(60),
        supabase.from("prompt_answers").select("id, prompt_id, product_ids, note, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(60),
        supabase.from("user_products").select("product_id, status, updated_at, shade, shade_hex").eq("user_id", userId).is("deleted_at", null),
        loadWishPosts(userId, 60),
      ]);
      const ownedIds = new Set((owned || []).map(r => r.product_id));
      const rebuys = (owned || []).filter(r => r.status === "repurchased");
      const promptIds = [...new Set((answers || []).map(a => a.prompt_id))];
      const pids = [...new Set([...(notes || []).map(n => n.product_id), ...rebuys.map(r => r.product_id), ...(answers || []).flatMap(a => a.product_ids || [])])];
      const [{ data: prompts }, { data: prods }] = await Promise.all([
        promptIds.length ? supabase.from("prompts").select("id, question").in("id", promptIds) : Promise.resolve({ data: [] }),
        pids.length ? supabase.from("products").select("id, name, image_url, product_lines ( name, category, brands ( name ) )").in("id", pids) : Promise.resolve({ data: [] }),
      ]);
      const qBy = Object.fromEntries((prompts || []).map(p => [p.id, p.question]));
      const prBy = Object.fromEntries((prods || []).map(pr => { const pl = pr.product_lines, cat = pl?.category || "other";
        return [pr.id, { id: pr.id, name: pl?.name || pr.name, brand: pl?.brands?.name || "", image_url: pr.image_url || null, category: cat, emoji: categoryEmoji(cat), color: categoryColor(cat) }]; }));
      // Show the shade, but only when they own one shade of it (a note doesn't say which)
      const rowsBy = {}; (owned || []).forEach(r => (rowsBy[r.product_id] ||= []).push(r));
      Object.values(prBy).forEach(p => { const r = rowsBy[p.id]; if (r?.length === 1 && r[0].shade) { p.shade = r[0].shade; p.shadeHex = r[0].shade_hex || ""; } });
      const items = [
        ...(answers || []).map(a => ({ kind: "answer", id: "a-" + a.id, answerId: a.id, at: a.created_at, title: qBy[a.prompt_id] || "Prompt", text: a.note || "",
          products: (a.product_ids || []).map(id => prBy[id]).filter(Boolean) })),
        ...(notes || []).filter(n => n.note && ownedIds.has(n.product_id) && prBy[n.product_id]).map(n => ({ kind: "note", id: "n-" + n.id, at: n.created_at, product: prBy[n.product_id], text: n.note })),
        ...rebuys.filter(r => prBy[r.product_id]).map(r => ({ kind: "rebuy", id: "r-" + r.product_id, at: r.updated_at, product: prBy[r.product_id], text: "" })),
        ...wishes.map(w => ({ kind: "wish", id: wishPostKey(userId, w.product_id), at: w.note_at, product: w.product, text: w.note, comments: w.comments })),
      ].sort((x, y) => new Date(y.at) - new Date(x.at));
      // Like + comment counts in two batch calls
      const prodItems = items.filter(i => i.product);
      const ansItems = items.filter(i => i.kind === "answer");
      const [{ data: social }, { data: aSocial }] = await Promise.all([
        prodItems.length ? supabase.rpc("item_social", { p_owner_ids: prodItems.map(() => userId), p_product_ids: prodItems.map(i => i.product.id) }) : Promise.resolve({ data: [] }),
        ansItems.length ? supabase.rpc("answer_social", { p_answer_ids: ansItems.map(i => i.answerId) }) : Promise.resolve({ data: [] }),
      ]);
      const sBy = Object.fromEntries((social || []).map(r => [r.product_id, r]));
      const aBy = Object.fromEntries((aSocial || []).map(r => [r.answer_id, r]));
      items.forEach(i => {
        const r = i.product ? sBy[i.product.id] : aBy[i.answerId];
        i.likes = Number(r?.likes || 0); if (i.kind !== "wish") i.comments = Number(r?.comments || 0);
      });
      if (live) setSt({ items, loaded: true });
    })().catch(e => { console.warn("[posts]", e); if (live) setSt({ items: [], loaded: true }); });
    return () => { live = false; };
  }, [userId]);
  return st;
}

function PostsList({ userId, own = false, theirName = "They" }) {
  const { items, loaded } = usePosts(userId);
  if (!loaded) return <div style={{ padding: "0 16px" }}>{[1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 84, borderRadius: 14, marginBottom: 10 }} />)}</div>;
  if (!items.length) return (
    <div style={{ textAlign: "center", padding: "48px 24px", color: "#888" }}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, color: "#1A1A1A", marginBottom: 6 }}>No posts yet</div>
      <div style={{ fontSize: 13, lineHeight: 1.5 }}>{own ? "Answer a prompt, or add a note to something in your cabinet or on your wishlist, and it shows up here." : `When ${theirName} answers a prompt or leaves a note, it shows up here.`}</div>
    </div>
  );
  const open = (i) => { if (!i.product) return; i.kind === "wish" ? openWishItem(userId, i.product.id) : own ? appActions.openOwnProduct?.(i.product.id) : openProfile(userId, { productId: i.product.id }); };
  const label = { answer: "Prompt", note: "Note", wish: "Wishlist", rebuy: "↻ Rebuy" };
  const mono = { fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" };
  return (
    <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, color: "#888" }}>{own ? "Everything you've shared to the Feed, newest first" : "Everything they've shared to the Feed, newest first"}</div>
      {items.map(i => {
        const Tag = i.product ? "button" : "div";
        const meta = [i.likes > 0 ? `${i.likes} like${i.likes === 1 ? "" : "s"}` : "", i.comments > 0 ? `${i.comments} comment${i.comments === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
        return (
          <Tag key={i.id} {...(i.product ? { onClick: () => open(i) } : {})}
            style={{ display: "flex", gap: 12, width: "100%", textAlign: "left", background: "#FFF", border: "1px solid #EDE9E3", borderRadius: 16, padding: 14, cursor: i.product ? "pointer" : "default", fontFamily: "'Jost', sans-serif", boxSizing: "border-box" }}>
            {i.product && <ProductThumb product={i.product} width={40} height={50} radius={8} fontSize={16} style={{ border: "1px solid #EDE9E3", flexShrink: 0 }} />}
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ ...mono, color: i.kind === "rebuy" ? "#1F5C38" : "#8B6F47" }}>{label[i.kind]}</span>
                <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#888" }}>{timeAgo(i.at)}</span>
              </span>
              {i.product ? <ProductText product={i.product} /> : <span style={{ fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>{i.title}</span>}
              {i.text && <span style={{ fontSize: 14, color: "#333", lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word" }}><CommentBody body={i.text} onOpenUser={(username) => openProfile({ username })} /></span>}
              {i.kind === "answer" && i.products.length > 0 && <span style={{ fontSize: 12, color: "#767676" }}>{i.products.map(p => p.name).join(", ")}</span>}
              {meta && <span style={{ fontSize: 12, color: "#767676" }}>{meta}</span>}
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

// ♡ on a prompt answer (prompt_answer_likes). Your own answer shows the count only.
function AnswerLikeBar({ answerId, mine = false }) {
  const [likes, setLikes] = useState(0);
  const [liked, setLiked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!answerId) return;
    let live = true;
    supabase.rpc("answer_social", { p_answer_ids: [answerId] }).then(({ data }) => {
      const r = data?.[0]; if (!live || !r) return;
      setLikes(Number(r.likes)); setLiked(!!r.liked_by_me);
    });
    return () => { live = false; };
  }, [answerId]);
  const toggle = async () => {
    if (busy) return;
    const me = await myId(); if (!me) return;
    setBusy(true);
    const next = !liked; setLiked(next); setLikes(n => Math.max(0, n + (next ? 1 : -1)));
    const { error } = next
      ? await supabase.from("prompt_answer_likes").insert({ answer_id: answerId })
      : await supabase.from("prompt_answer_likes").delete().eq("answer_id", answerId).eq("user_id", me);
    if (error && error.code !== "23505") { setLiked(!next); setLikes(n => Math.max(0, n + (next ? -1 : 1))); toastError("Couldn't like that — try again"); }
    setBusy(false);
  };
  if (mine) return likes > 0
    ? <span aria-label={`${likes} likes`} style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 40, fontSize: 14, fontWeight: 500, color: "#D4006A" }}><HeartIcon on size={18} />{likes}</span>
    : null;
  return (
    <button onClick={toggle} aria-label={liked ? "Unlike answer" : "Like answer"} aria-pressed={liked}
      style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 44, minWidth: 44, padding: 0, background: "none", border: "none", fontSize: 14, fontWeight: 500, color: liked ? "#D4006A" : "#888", cursor: "pointer" }}>
      <HeartIcon on={liked} />{likes > 0 ? likes : ""}
    </button>
  );
}

// ─── BETA SURVEYS ────────────────────────────────────────────────────────────
// Questions live in the surveys table (edit in quick-add). A survey shows in Feed once it's live
// and the person has been here `show_after_days` days. "Later" hides it until tomorrow.
// Admins can preview any survey with ?survey=<key> (answers aren't saved for drafts).
const SURVEY_SNOOZE_MS = 20 * 3600e3;
const surveySnoozeKey = (key) => `cabinet_survey_snooze_${key}`;
function useSurvey(userId) {
  const [state, setState] = useState({ due: null, preview: null, loaded: false });
  const load = async () => {
    if (!userId) return;
    const previewKey = new URLSearchParams(location.search).get("survey");
    const [{ data: me }, { data: surveys }, { data: mine }] = await Promise.all([
      supabase.from("profiles").select("created_at").eq("id", userId).maybeSingle(),
      supabase.from("surveys").select("*"),
      supabase.from("survey_responses").select("survey_id, completed_at").eq("user_id", userId),
    ]);
    const done = new Set((mine || []).filter(r => r.completed_at).map(r => r.survey_id));
    const days = me?.created_at ? (Date.now() - new Date(me.created_at).getTime()) / 864e5 : 0;
    let snoozed = (k) => false;
    try { snoozed = (k) => Date.now() - Number(localStorage.getItem(surveySnoozeKey(k)) || 0) < SURVEY_SNOOZE_MS; } catch {}
    const due = (surveys || []).filter(s => s.status === "live" && days >= s.show_after_days && !done.has(s.id) && !snoozed(s.key))
      .sort((a, b) => b.show_after_days - a.show_after_days)[0] || null;   // only the latest one that's due
    const preview = previewKey ? (surveys || []).find(s => s.key === previewKey) || null : null;
    setState({ due, preview, loaded: true });
  };
  useEffect(() => { load(); }, [userId]);
  return { ...state, reload: load, clearPreview: () => setState(s => ({ ...s, preview: null })) };
}

function SurveyCard({ survey, onOpen, onLater }) {
  return (
    <article onClick={onOpen} style={{ background: "#FFF", border: "1.5px solid #E8D5BC", borderRadius: 16, padding: "14px 16px", marginBottom: 12, cursor: "pointer" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>BETA CHECK-IN · {survey.questions.length} QUESTIONS</div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, lineHeight: 1.15, marginTop: 2, color: "#1A1A1A" }}>{survey.title}</div>
          {survey.intro && <div style={{ fontSize: 12, color: "#767676", marginTop: 2 }}>{survey.intro}</div>}
        </div>
        <button onClick={(e) => { e.stopPropagation(); onOpen(); }} style={{ height: 38, padding: "0 14px", borderRadius: 19, background: "#1A140F", color: "#FDFAF7", border: "none", fontSize: 13, fontWeight: 500, flexShrink: 0 }}>Start</button>
      </div>
      <button onClick={(e) => { e.stopPropagation(); onLater(); }} style={{ marginTop: 6, padding: "4px 0", border: "none", background: "none", fontSize: 12, color: "#999" }}>Later</button>
    </article>
  );
}

function SurveySheet({ survey, userId, preview = false, onClose, onDone }) {
  const qs = survey.questions || [];
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);
  const [finished, setFinished] = useState(false);
  const q = qs[i];
  const val = answers[q?.id];
  const set = (v) => setAnswers(a => ({ ...a, [q.id]: v }));
  const answered = q && (q.type === "multi" ? (val || []).length > 0 : q.type === "text" ? (val || "").trim().length > 0 : val != null);
  const canNext = answered || q?.optional;
  const save = async (complete) => {
    if (preview && survey.status !== "live") return true;
    const { error } = await supabase.from("survey_responses").upsert(
      { survey_id: survey.id, user_id: userId, answers, updated_at: new Date().toISOString(), ...(complete ? { completed_at: new Date().toISOString() } : {}) },
      { onConflict: "survey_id,user_id" });
    if (error) console.warn("[survey]", error.message);
    return !error;
  };
  const next = async () => {
    if (i < qs.length - 1) { setI(i + 1); save(false); return; }
    setSaving(true);
    const ok = await save(true);
    setSaving(false);
    if (!ok) { toastError("Couldn't send — try again"); return; }
    setFinished(true);
  };
  const pill = (on) => ({ padding: "12px 14px", borderRadius: 12, border: `1.5px solid ${on ? "#1A140F" : "#E5E0D8"}`, background: on ? "#1A140F" : "#FFF",
    color: on ? "#FDFAF7" : "#1A1A1A", fontSize: 14, textAlign: "left", width: "100%", fontFamily: "'Jost', sans-serif", cursor: "pointer" });
  if (finished) return (
    <BottomSheet onClose={onDone} padding="28px 20px 24px" footer={<AuthBtn label="Back to cabinet." onClick={onDone} />}>
      <div style={{ textAlign: "center", padding: "10px 0 6px" }}>
        <div style={{ fontSize: 34 }}>💌</div>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A", marginTop: 6 }}>Thank you</div>
        <div style={{ fontSize: 14, color: "#767676", marginTop: 4 }}>{preview && survey.status !== "live" ? "Preview only, nothing was saved." : "Symone reads every one of these."}</div>
      </div>
    </BottomSheet>
  );
  if (!q) return null;
  return (
    <BottomSheet onClose={onClose} keepFooter padding="8px 20px 16px" footer={
      <div style={{ display: "flex", gap: 8 }}>
        {i > 0 && <button onClick={() => setI(i - 1)} style={{ height: 52, padding: "0 18px", borderRadius: 14, border: "1.5px solid #E5E0D8", background: "#FFF", fontSize: 14, color: "#1A1A1A" }}>Back</button>}
        <div style={{ flex: 1 }}><AuthBtn label={i === qs.length - 1 ? "Send" : answered || !q.optional ? "Next" : "Skip"} onClick={next} loading={saving} disabled={!canNext} /></div>
      </div>}>
      <div style={{ display: "flex", gap: 4, marginBottom: 14 }}>
        {qs.map((_, k) => <span key={k} style={{ flex: 1, height: 3, borderRadius: 2, background: k <= i ? "#1A140F" : "#EDE9E3", transition: "background 0.25s" }} />)}
      </div>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>{preview && survey.status !== "live" ? "PREVIEW · " : ""}{i + 1} OF {qs.length}{q.optional ? " · OPTIONAL" : ""}</div>
      <div key={q.id} className="fade-up" style={{ opacity: 0 }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, lineHeight: 1.15, color: "#1A1A1A", margin: "4px 0 14px" }}>{q.q}</div>
        {q.type === "text" && <textarea value={val || ""} onChange={e => set(e.target.value.slice(0, 500))} rows={4} placeholder="Type here"
          style={{ width: "100%", resize: "none", border: "1.5px solid #E5E0D8", borderRadius: 12, padding: "12px", fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A", background: "#FFF", boxSizing: "border-box" }} />}
        {(q.type === "choice" || q.type === "multi") && <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {(q.options || []).map(o => {
            const on = q.type === "multi" ? (val || []).includes(o) : val === o;
            return <button key={o} aria-pressed={on} onClick={() => set(q.type === "multi" ? (on ? val.filter(x => x !== o) : [...(val || []), o]) : o)} style={pill(on)}>{q.type === "multi" && <span style={{ marginRight: 8 }}>{on ? "✓" : "○"}</span>}{o}</button>;
          })}
          {q.type === "multi" && <div style={{ fontSize: 11, color: "#AAA", fontFamily: "'DM Mono', monospace" }}>Pick any</div>}
        </div>}
        {q.type === "scale" && <div style={{ display: "flex", gap: 6 }}>
          {[1, 2, 3, 4, 5].map(n => <button key={n} onClick={() => set(n)} style={{ ...pill(val === n), textAlign: "center", padding: "14px 0" }}>{n}</button>)}
        </div>}
      </div>
    </BottomSheet>
  );
}

// ─── FEED TAB ────────────────────────────────────────────────────────────────
function FeedTab({ currentUserId, myProducts = [], onAddProduct, openPromptId = null, onPromptOpened, openSurveyKey = null, onSurveyOpened, me = null, onUserPatch, onDiscover }) {
  const [newDna, setNewDna] = useState(false);         // the new Beauty DNA questions are open
  const [, dnaLater] = useState(0);
  const [dnaSeed, setDnaSeed] = useState(null);        // the answer tapped on the card → opens the catch-up sheet
  const [dnaSnoozed, setDnaSnoozed] = useState(null);  // { until, count } of the snooze just made (for Undo)
  const snoozeDna = async () => {
    const prev = { dnaSnoozedUntil: me?.dnaSnoozedUntil || null, dnaSnoozeCount: me?.dnaSnoozeCount || 0 };
    const next = { dnaSnoozedUntil: new Date(Date.now() + 7 * 864e5).toISOString(), dnaSnoozeCount: prev.dnaSnoozeCount + 1 };
    onUserPatch?.(next); setDnaSnoozed(prev);
    const { error } = await supabase.from("profiles").update({ dna_snoozed_until: next.dnaSnoozedUntil, dna_snooze_count: next.dnaSnoozeCount }).eq("id", currentUserId);
    if (error) console.warn("[dna snooze]", error.message);
  };
  const undoSnooze = async () => {
    const prev = dnaSnoozed; if (!prev) return;
    onUserPatch?.(prev); setDnaSnoozed(null);
    const { error } = await supabase.from("profiles").update({ dna_snoozed_until: prev.dnaSnoozedUntil, dna_snooze_count: prev.dnaSnoozeCount }).eq("id", currentUserId);
    if (error) console.warn("[dna snooze undo]", error.message);
  };
  const [filter,   setFilter]   = useState("all");
  const [posts,    setPosts]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const promptData = usePrompts(currentUserId);
  const [promptSheet, setPromptSheet] = useState(null);   // prompt id
  const [answering, setAnswering]     = useState(null);   // prompt object
  const survey = useSurvey(currentUserId);
  const [surveyOpen, setSurveyOpen]   = useState(null);   // { survey, preview }
  useEffect(() => { if (survey.preview) { setSurveyOpen({ survey: survey.preview, preview: true }); survey.clearPreview(); } }, [survey.preview]);
  // Always one prompt in Feed: the latest scheduled one, else the evergreen starter
  const livePrompt = promptData.prompts?.find(p => !p.is_evergreen) || promptData.prompts?.find(p => p.is_evergreen) || null;
  useEffect(() => {   // opened from a "New prompt" notification
    if (!openPromptId || !promptData.prompts) return;
    const p = promptData.prompts.find(x => x.id === openPromptId);
    if (p) { openedPrompt("notification", p.id); const mine = answersFor(promptData.answers, p.id).some(a => a.user_id === currentUserId); mine ? setPromptSheet(p.id) : setAnswering(p); }
    onPromptOpened?.();
  }, [openPromptId, promptData.prompts]);
  useEffect(() => {   // opened from a survey notification or link (?open=survey:<key>)
    if (!openSurveyKey) return;
    supabase.from("surveys").select("*").eq("key", openSurveyKey).maybeSingle().then(({ data }) => {
      if (data) setSurveyOpen({ survey: data, preview: data.status !== "live" });
      onSurveyOpened?.();
    });
  }, [openSurveyKey]);
  // Attention sheet (2026-12-16): once per app visit, open the one thing we most want a person to
  // see. A due survey first, else a new prompt they haven't answered (shown with friends' answers).
  // Each item opens on its own only once per device; the Feed card stays for later.
  const attentionTried = useRef(false);
  useEffect(() => {
    if (attentionTried.current || loading || !promptData.prompts || !survey.loaded || !currentUserId) return;
    if (openPromptId || openSurveyKey || surveyOpen || promptSheet || answering || dnaSeed || newDna) return;
    let shownThisVisit = false;
    try { shownThisVisit = sessionStorage.getItem("cabinet_attention_shown") === "1"; } catch {}
    if (shownThisVisit) { attentionTried.current = true; return; }
    const seen = (k) => { try { return localStorage.getItem(k) === "1"; } catch { return true; } };
    const mark = (k) => { try { localStorage.setItem(k, "1"); sessionStorage.setItem("cabinet_attention_shown", "1"); } catch {} };
    const newPrompt = livePrompt && !livePrompt.is_evergreen
      && !answersFor(promptData.answers, livePrompt.id).some(a => a.user_id === currentUserId) ? livePrompt : null;
    let open = null;
    if (survey.due && !seen(`cabinet_auto_survey_${survey.due.key}`)) {
      const due = survey.due;
      open = () => { mark(`cabinet_auto_survey_${due.key}`); setSurveyOpen({ survey: due, preview: false }); };
    } else if (newPrompt && !seen(`cabinet_auto_prompt_${newPrompt.id}`)) {
      open = () => { mark(`cabinet_auto_prompt_${newPrompt.id}`); promptVia = "popup"; logEvent("prompt_shown", { via: "popup", promptId: newPrompt.id }); setPromptSheet(newPrompt.id); };
    }
    if (!open) return;
    attentionTried.current = true;
    const t = setTimeout(() => { if (claimPopup()) open(); }, 1200);   // let the Feed land first
    return () => clearTimeout(t);
  }, [loading, promptData.prompts, survey.loaded, survey.due, openPromptId, openSurveyKey]);
  useEffect(() => {
    if (!loading && livePrompt && currentUserId && !answersFor(promptData.answers, livePrompt.id).some(a => a.user_id === currentUserId)) sawPromptCard("feed", livePrompt.id);
  }, [loading, livePrompt?.id]);
  // Answers from other people, as Feed cards
  const answerPosts = filter !== "all" ? [] : (promptData.answers || []).filter(a => promptData.people[a.user_id] && !isLateAnswer(a, promptData.prompts)).slice(0, 15).map(a => ({
    id: "answer-" + a.id, kind: "answer", mine: a.user_id === currentUserId, createdAt: a.created_at, answer: a, person: promptData.people[a.user_id], products: promptData.products,   // createdAt matches the time AnswerRow shows
    question: promptData.prompts?.find(p => p.id === a.prompt_id)?.question || "",
  }));
  const stream = capStreaks([...posts, ...answerPosts].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)));
  const ownedIds = new Set(myProducts.filter(p => p.status !== "discontinued").map(p => p.id));

  useEffect(() => {
    if (!currentUserId) return;
    let live = true;
    const load = () => loadFeed(currentUserId, filter).then(p => { if (live) { setPosts(p); setLoading(false); } });
    load(); window.addEventListener("cabinet:wish-post", load);   // edited a wishlist note or shade from its Feed card
    return () => { live = false; window.removeEventListener("cabinet:wish-post", load); };
  }, [currentUserId, filter]);
  useEffect(() => {   // who I follow, for the Follow pills (2026-12-18)
    if (!currentUserId) return;
    const load = () => loadFollowStore(currentUserId);
    load(); window.addEventListener("cabinet:follows", load);
    return () => window.removeEventListener("cabinet:follows", load);
  }, [currentUserId]);

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", paddingBottom: 100 }}>
      <div style={{ padding: "20px 20px 0", background: "#FDFAF7", position: "sticky", top: 0, zIndex: 5, borderBottom: "1px solid #EDE9E3" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A" }}>
            cabinet<span style={{ fontStyle: "italic", color: "#C8B8A2" }}>.</span>
          </div>
          <ActivityBell prompt={livePrompt} promptData={promptData} me={currentUserId} user={me} onOpenDna={() => setNewDna("bell")} onOpenPrompt={(id) => setPromptSheet(id)} onAnswerPrompt={(p) => setAnswering(p)} />
        </div>
        <PillScrollRow fadeColor="#FDFAF7">
          {[{ id: "all", label: "All" }, ...CATEGORIES.map(c => ({ id: c.id, label: c.label }))].map(f => (
            <button key={f.id} onClick={() => { setFilter(f.id); setLoading(true); }} style={{ background: filter === f.id ? "#1A1A1A" : "transparent", border: `1.5px solid ${filter === f.id ? "#1A1A1A" : "#DDD"}`, borderRadius: 20, padding: "6px 14px", fontSize: 12, fontWeight: 500, color: filter === f.id ? "#FFF" : "#888", whiteSpace: "nowrap", flexShrink: 0, transition: "all 0.2s", marginBottom: 14 }}>{f.label}</button>
          ))}
        </PillScrollRow>
      </div>

      <div style={{ padding: "14px 16px 0" }}>
        {loading ? (
          [1,2,3].map(i => (
            <div key={i} style={{ background: "#FFF", borderRadius: 20, border: "1.5px solid #EDE9E3", padding: 18, marginBottom: 12 }}>
              <div style={{ display: "flex", gap: 12, marginBottom: 14 }}>
                <div className="skeleton" style={{ width: 40, height: 40, borderRadius: "50%" }} />
                <div style={{ flex: 1 }}>
                  <div className="skeleton" style={{ height: 13, width: "50%", marginBottom: 6 }} />
                  <div className="skeleton" style={{ height: 11, width: "35%" }} />
                </div>
              </div>
              <div className="skeleton" style={{ height: 90, borderRadius: 12 }} />
            </div>
          ))
        ) : (<>
          {livePrompt && <PromptCard prompt={livePrompt} answers={promptData.answers} people={promptData.people} me={currentUserId}
            onOpen={(mode) => { openedPrompt("feed", livePrompt.id); mode === "answer" ? setAnswering(livePrompt) : setPromptSheet(livePrompt.id); }} />}
          {showNewDnaCard(me) && <NewDnaCard user={me} logEvent={logEvent} onOpen={() => setNewDna("feed")} onLater={() => dnaLater(n => n + 1)} />}
          {!showNewDnaCard(me) && showDnaCard(me) && <DNACatchUpCard me={me} onStart={(patch) => setDnaSeed(patch)} onLater={snoozeDna} />}
          {dnaSnoozed && !showDnaCard(me) && (
            <div role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 14px", marginBottom: 12, borderRadius: 14, background: "#F5F1EC", fontSize: 13, color: "#666", animation: "fadeUp 0.25s ease" }}>
              <span>{(me?.dnaSnoozeCount || 0) >= 2 ? "Got it. Beauty DNA stays in Edit profile." : "We'll ask again next week. It's also in Edit profile."}</span>
              <button onClick={undoSnooze} style={{ minHeight: 36, padding: "0 8px", border: "none", background: "none", fontSize: 13, fontWeight: 600, color: "#8B6F47", cursor: "pointer" }}>Undo</button>
            </div>
          )}
          {survey.due && <SurveyCard survey={survey.due} onOpen={() => setSurveyOpen({ survey: survey.due, preview: false })}
            onLater={() => { try { localStorage.setItem(surveySnoozeKey(survey.due.key), String(Date.now())); } catch {} survey.reload(); }} />}
          {filter === "all" && stream.length > 0 && <CommunityStrip posts={posts} onOpen={onDiscover} />}
          {stream.length === 0
            ? <FeedEmptyState />
            : stream.map((post, i) => post.kind === "answer" ? <AnswerFeedCard key={post.id} post={post} index={i} ownedIds={ownedIds} />
              : post.kind === "rollup" ? <RollupFeedCard key={post.id} post={post} index={i} ownedIds={ownedIds} />
              : <FeedPostCard key={post.id} post={post} index={i} owned={ownedIds.has(post.product.id)} />)}
        </>)}
      </div>
      {newDna && me && <BeautyDnaFlow user={me} via={newDna} ui={dnaUi} onSaved={(patch) => onUserPatch?.(patch)} onClose={() => setNewDna(false)} onDiscover={() => onDiscover?.()} />}
      {dnaSeed && me && <DNACatchUpSheet me={me} seed={dnaSeed} onSaved={(patch) => onUserPatch?.(patch)} onDiscover={onDiscover}
        onClose={() => setDnaSeed(null)} />}
      {surveyOpen && <SurveySheet survey={surveyOpen.survey} userId={currentUserId} preview={surveyOpen.preview}
        onClose={() => setSurveyOpen(null)} onDone={() => { setSurveyOpen(null); survey.reload(); }} />}
      {promptSheet && <PromptSheet data={promptData} promptId={promptSheet} me={currentUserId} ownedIds={ownedIds} onAdd={(p) => onAddProduct?.(p)} onClose={() => setPromptSheet(null)}
        onAnswer={(p) => { setPromptSheet(null); setAnswering(p); }} />}
      {answering && <AnswerSheet prompt={answering} me={currentUserId} myProducts={myProducts} onAddProduct={onAddProduct}
        existing={answersFor(promptData.answers, answering.id).find(a => a.user_id === currentUserId)}
        onClose={() => setAnswering(null)} onPosted={async () => { const id = answering.id; setAnswering(null); await promptData.reload(); setPromptSheet(id); }} />}
    </div>
  );
}

// ── Feed data fetcher ─────────────────────────────────────────────────────────
// ✅ SECURITY FIX: reads profiles_public instead of profiles
// profiles_public exposes only safe fields; sensitive attributes stay locked
// behind the self-only SELECT policy on the base profiles table.

async function loadFeed(userId, categoryFilter = "all") {
  let query = supabase
    .from("user_products")
    .select(`
      id,
      created_at,
      status,
      notes,
      shade,
      shade_hex,
      profiles_public ( id, username, display_name, avatar_url ),
      products (
        id, name, price_usd, image_url,
        product_lines ( name, category, brands ( name ) )
      )
    `)
    .is("deleted_at", null)
    .neq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(120);

  const { data, error } = await query;
  if (error) { console.warn("[loadFeed] error:", error.message); return []; }

  const seen = new Set();
  const posts = [];
  for (const row of (data || [])) {
    if (!row.profiles_public || !row.products) continue;
    const key = `${row.profiles_public.id}-${row.products.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const pl     = row.products.product_lines;
    const cat    = pl?.category || "skincare";
    if (categoryFilter !== "all" && cat !== categoryFilter) continue;

    const name   = row.profiles_public.display_name || row.profiles_public.username || "cabinet. user";
    const handle = row.profiles_public.username ? "@" + row.profiles_public.username : "@user";
    const initials = name.split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0,2).toUpperCase() || "CB";

    posts.push({
      id:          row.id,
      user:        name,
      handle,
      initials,
      avatarUrl:   row.profiles_public.avatar_url || null,
      avatarColor: stringToColor(row.profiles_public.id),
      time:        timeAgo(row.created_at),
      product: {
        id:       row.products.id,
        name:     pl?.name || row.products.name,
        brand:    pl?.brands?.name || "",
        category: cat,
        price:    row.products.price_usd ? `$${row.products.price_usd}` : "",
        image_url: row.products.image_url || null,
        emoji:    categoryEmoji(cat),
        color:    categoryColor(cat),
        shade:    row.shade || "",
        shadeHex: row.shade_hex || "",
      },
      note:      row.notes || "",
      ownerId:   row.profiles_public.id,
      kind:      "added",
      key:       `${row.profiles_public.id}-${row.products.id}`,
      createdAt: row.created_at,
      likes: 0,
    });

    if (posts.length >= 80) break;   // room for bursts that roll up into one card
  }

  // Note posts (first note on a product) from feed_posts — visibility enforced by RLS
  try {
    const { data: notePosts } = await supabase.from("feed_posts")
      .select("id, user_id, product_id, note, created_at")
      .eq("post_type", "note")   // includes your own notes (shown as "You"); plain adds stay others-only
      .order("created_at", { ascending: false }).limit(20);
    if (notePosts?.length) {
      const uids = [...new Set(notePosts.map(n => n.user_id))];
      const pids = [...new Set(notePosts.map(n => n.product_id))];
      const [{ data: people }, { data: prods }, { data: stillOwned }] = await Promise.all([
        supabase.from("profiles_public").select("id, username, display_name, avatar_url").in("id", uids),
        supabase.from("products").select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )").in("id", pids),
        supabase.from("user_products").select("user_id, product_id, shade, shade_hex").in("user_id", uids).in("product_id", pids).is("deleted_at", null),
      ]);
      // A note only shows while the product is still in that person's cabinet
      const owned = new Set((stillOwned || []).map(r => `${r.user_id}-${r.product_id}`));
      const shadeBy = Object.fromEntries((stillOwned || []).map(r => [`${r.user_id}-${r.product_id}`, r]));
      const pBy = Object.fromEntries((people || []).map(x => [x.id, x]));
      const prBy = Object.fromEntries((prods || []).map(x => [x.id, x]));
      for (const n of notePosts) {
        const who = pBy[n.user_id], pr = prBy[n.product_id];
        if (!who || !pr || !n.note || !owned.has(`${n.user_id}-${n.product_id}`)) continue;
        const pl = pr.product_lines, cat = pl?.category || "other";
        if (categoryFilter !== "all" && cat !== categoryFilter) continue;
        const name = who.display_name || who.username || "cabinet. user";
        posts.push({
          id: "note-" + n.id, kind: "note", mine: n.user_id === userId, note: n.note, createdAt: n.created_at, key: `${n.user_id}-${n.product_id}`, ownerId: n.user_id,
          user: name, handle: who.username ? "@" + who.username : "@user",
          initials: name.split(/[\s._-]/).map(x => x[0]).filter(Boolean).join("").slice(0,2).toUpperCase() || "CB",
          avatarUrl: who.avatar_url || null, avatarColor: stringToColor(who.id), time: timeAgo(n.created_at),
          product: { id: pr.id, name: pl?.name || pr.name, brand: pl?.brands?.name || "", category: cat,
            price: pr.price_usd ? `$${pr.price_usd}` : "", image_url: pr.image_url || null,
            emoji: categoryEmoji(cat), color: categoryColor(cat),
            shade: shadeBy[`${n.user_id}-${n.product_id}`]?.shade || "", shadeHex: shadeBy[`${n.user_id}-${n.product_id}`]?.shade_hex || "" },
          likes: 0,
        });
      }
    }
  } catch (e) { console.warn("[loadFeed] notes", e); }

  // Wishlist notes: same card, its own thread
  for (const w of await loadWishPosts()) {
    if (categoryFilter !== "all" && w.product.category !== categoryFilter) continue;
    const name = w.display_name || w.username || "cabinet. user", key = wishPostKey(w.user_id, w.product_id);
    posts.push({
      id: key, key, kind: "wish", mine: w.user_id === userId, note: w.note, createdAt: w.note_at, ownerId: w.user_id,
      user: name, handle: w.username ? "@" + w.username : "@user",
      initials: name.split(/[\s._-]/).map(x => x[0]).filter(Boolean).join("").slice(0,2).toUpperCase() || "CB",
      avatarUrl: w.avatar_url || null, avatarColor: stringToColor(w.user_id), time: timeAgo(w.note_at),
      product: w.product, comments: w.comments, likes: 0,
    });
  }

  // One card per person+product: a note card replaces the plain "added" card
  const noteKeys = new Set(posts.filter(p => p.kind === "note").map(p => p.key));
  const merged = posts.filter(p => p.kind === "note" || !noteKeys.has(p.key));
  const out = rollupAdds(merged).slice(0, 30);
  // Real likes/comments counts for every card in one call
  try {
    const single = out.filter(p => p.kind !== "rollup");
    const { data: social } = await supabase.rpc("item_social", { p_owner_ids: single.map(p => p.ownerId), p_product_ids: single.map(p => p.product.id) });
    const by = Object.fromEntries((social || []).map(r => [`${r.owner_id}-${r.product_id}`, { likes: Number(r.likes), liked_by_me: !!r.liked_by_me, comments: Number(r.comments) }]));
    single.forEach(p => { p.social = by[`${p.ownerId}-${p.product.id}`] || { likes: 0, liked_by_me: false, comments: 0 }; if (p.kind === "wish") p.social = { ...p.social, comments: p.comments }; });
  } catch (e) { console.warn("[loadFeed] social", e); }
  return out;
}

function stringToColor(str = "") {
  const PALETTE = ["#D4A5A5","#A5C8B8","#B8A5C8","#C8B8A2","#A5B8C8","#C8A5B8","#A8C8A5","#C8C4A5"];
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

function timeAgo(iso) {
  const diff = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (diff < 60)   return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function FeedEmptyState() {
  return (
    <div style={{ textAlign: "center", padding: "64px 24px 0" }}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 36, color: "#E8E2D9", marginBottom: 16 }}>✦</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, color: "#1A1A1A", marginBottom: 8 }}>
        Your feed is quiet
      </div>
      <div style={{ fontSize: 13, color: "#AAA", lineHeight: 1.7, maxWidth: 260, margin: "0 auto" }}>
        When people add products to their cabinets, you'll see them here. Discover people to follow in the Discover tab.
      </div>
    </div>
  );
}



// ─── ACTIVITY — bell + sheet + product badges (2026-12-10) ───────────────────
// Rows are written by DB triggers (comment, like, follow, add_from, mention). This store
// keeps one copy for the whole app; polled every 60s and when the app regains focus.
const activityStore = {
  items: [], loaded: false, listeners: new Set(),
  emit() {
    this.listeners.forEach(fn => fn({ items: this.items, loaded: this.loaded }));
    try { const n = this.items.filter(a => !a.read_at).length; n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); } catch {}
  },
  async load() {
    const { data, error } = await supabase.from("activity")
      .select("id, actor_id, kind, product_id, comment_id, answer_id, cabinet_owner_id, thread, body, created_at, read_at")
      .order("created_at", { ascending: false }).limit(60);
    if (error) { console.warn("[activity]", error.message); return; }
    const actorIds = [...new Set((data || []).map(a => a.actor_id))];
    const productIds = [...new Set((data || []).filter(a => a.product_id).map(a => a.product_id))];
    const [{ data: ppl }, { data: prods }] = await Promise.all([
      actorIds.length ? supabase.from("profiles_public").select("id, username, display_name, avatar_url").in("id", actorIds) : Promise.resolve({ data: [] }),
      productIds.length ? supabase.from("products").select("id, name, image_url, product_lines ( name, category )").in("id", productIds) : Promise.resolve({ data: [] }),
    ]);
    const pBy = Object.fromEntries((ppl || []).map(x => [x.id, x]));
    const prBy = Object.fromEntries((prods || []).map(x => [x.id, x]));
    this.items = (data || []).filter(a => pBy[a.actor_id]).map(a => {
      const who = pBy[a.actor_id], pr = a.product_id ? prBy[a.product_id] : null;
      const cat = pr?.product_lines?.category || "other";
      return { ...a, actorName: who.display_name || who.username || "Someone", actorAvatar: who.avatar_url,
        product: pr ? { id: pr.id, name: pr.product_lines?.name || pr.name, image_url: pr.image_url, emoji: categoryEmoji(cat), color: categoryColor(cat) } : null };
    });
    this.loaded = true; this.emit();
  },
  async markRead(ids) {
    if (!ids.length) return;
    const now = new Date().toISOString();
    this.items = this.items.map(a => ids.includes(a.id) ? { ...a, read_at: a.read_at || now } : a); this.emit();
    await supabase.from("activity").update({ read_at: now }).in("id", ids).is("read_at", null);
  },
  markAll() { return this.markRead(this.items.filter(a => !a.read_at).map(a => a.id)); },
  markProduct(productId) { return this.markRead(this.items.filter(a => !a.read_at && a.product_id === productId).map(a => a.id)); },
  reset() { this.items = []; this.loaded = false; this.emit(); },
};
function useActivity() {
  const [st, setSt] = useState({ items: activityStore.items, loaded: activityStore.loaded });
  useEffect(() => { activityStore.listeners.add(setSt); return () => activityStore.listeners.delete(setSt); }, []);
  const unread = st.items.filter(a => !a.read_at);
  const byProduct = {};
  for (const a of unread) {
    if (!a.product_id || a.thread === "wishlist") continue;   // wishlist alerts don't badge cabinet tiles
    const b = (byProduct[a.product_id] ||= { comments: 0, likes: 0, adds: 0 });
    if (a.kind === "comment") b.comments++; else if (a.kind === "like" || a.kind === "save") b.likes++; else if (a.kind === "add_from") b.adds++;
  }
  return { ...st, unreadCount: unread.length, byProduct };
}

// ─── PROMPTS IN THE BELL (Dec 23, I35) ───────────────────────────────────────
// The live prompt gets ONE spot in Activity, and it changes with you:
//   pin     → you haven't answered: pinned on top until you answer, skip it, or a new prompt replaces it
//   friends → you skipped it: one line once people you follow have answered
//   after   → you answered: one line when others answer after you
const bellKey = (id) => `cabinet_bell_prompt_${id}`;
const readBell = (id) => { try { return JSON.parse(localStorage.getItem(bellKey(id)) || "{}") || {}; } catch { return {}; } };
const writeBell = (id, patch) => { try { localStorage.setItem(bellKey(id), JSON.stringify({ ...readBell(id), ...patch })); } catch {} };
function promptForBell(prompt, data, me, followIds, saved) {
  if (!prompt || prompt.is_evergreen || !me) return null;
  const known = answersFor(data.answers, prompt.id).filter(a => data.people[a.user_id]);   // newest first
  const mine = known.find(a => a.user_id === me);
  const others = known.filter(a => a.user_id !== me);
  if (!mine && !saved.skippedAt) return { type: "pin", prompt, list: others, fresh: !saved.seenAt };
  const list = mine ? others.filter(a => a.created_at > mine.created_at) : others.filter(a => followIds.has(a.user_id));
  if (!list.length) return null;
  return { type: mine ? "after" : "friends", prompt, mine, list, at: list[0].created_at, fresh: !saved.seenAt || new Date(list[0].created_at).getTime() > saved.seenAt };
}
// The reason to tap: something you both picked, else what someone said, else what they picked
function bellHook(item, data) {
  const name = (a) => firstNameOf(data.people[a.user_id]);
  if (item.mine) {
    const myIds = new Set(item.mine.product_ids);
    const brandOf = (id) => (data.products[id]?.brand || "").trim();
    const myBrands = new Set(item.mine.product_ids.map(brandOf).filter(Boolean));
    for (const a of item.list) { const id = a.product_ids.find(x => myIds.has(x) && data.products[x]); if (id) return `You and ${name(a)} both picked ${data.products[id].name}`; }
    for (const a of item.list) { const id = a.product_ids.find(x => myBrands.has(brandOf(x))); if (id) return `You and ${name(a)} both picked something from ${brandOf(id)}`; }
  }
  const said = item.list.find(a => (a.note || "").trim());
  if (said) { const t = said.note.trim(); return `${name(said)}: “${t.length > 80 ? t.slice(0, 78).trimEnd() + "…" : t}”`; }
  const picks = item.list[0].product_ids.map(id => data.products[id]?.name).filter(Boolean);
  return picks.length ? `${name(item.list[0])} picked ${picks.slice(0, 2).join(" and ")}` : "";
}
const firstNameOf = (p) => (p?.display_name || p?.username || "Someone").split(" ")[0];
function namesLine(list, people, tail = "") {
  const b = (t) => <b style={{ fontWeight: 600, color: "#1A1A1A" }}>{t}</b>;
  const n = list.map(a => firstNameOf(people[a.user_id])), rest = n.length - 2;
  if (n.length === 1) return <>{b(n[0])}{tail && ` ${tail}`}</>;
  if (n.length === 2) return <>{b(n[0])} and {b(n[1])}{tail && ` ${tail}`}</>;
  return <>{b(`${n[0]}, ${n[1]}`)} and {rest} {rest === 1 ? "other" : "others"}{tail && ` ${tail}`}</>;
}
const bellInitials = (p) => (p?.display_name || p?.username || "C").slice(0, 2).toUpperCase();

function PromptPin({ item, data, onAnswer, onSkip }) {
  return (
    <section aria-label="New prompt" style={{ background: "#F5EEE4", borderRadius: 16, padding: "16px 16px 8px", marginBottom: 20, display: "flex", flexDirection: "column" }}>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#7A5F3A" }}>PROMPT</div>
      <div style={{ margin: "2px 0 12px", fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{item.prompt.question}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, fontSize: 13, lineHeight: 1.4, color: "#5F5953" }}>
        {item.list.length > 0 && <span aria-hidden="true" style={{ display: "flex", flexShrink: 0 }}>
          {item.list.slice(0, 3).map((a, i) => <span key={a.id} style={{ marginLeft: i ? -10 : 0, display: "flex" }}><Avatar avatarUrl={data.people[a.user_id]?.avatar_url} initials={bellInitials(data.people[a.user_id])} size={28} /></span>)}
        </span>}
        <span>{item.list.length ? namesLine(item.list, data.people, "answered") : "Be the first to answer"}</span>
      </div>
      <AuthBtn label="Answer" onClick={onAnswer} />
      <button onClick={onSkip} style={{ height: 44, border: "none", background: "none", color: "#5F5953", fontSize: 13 }}>Skip this one</button>
    </section>
  );
}
function PromptBellRow({ item, data, onOpen }) {
  const hook = bellHook(item, data), two = item.list.slice(0, 2);
  const q = <b style={{ fontWeight: 600, color: "#1A1A1A" }}>{item.prompt.question}</b>;
  return (
    <button onClick={onOpen} style={{ display: "flex", alignItems: "flex-start", gap: 12, width: "calc(100% + 24px)", margin: "0 -12px 8px", padding: "14px 12px", border: "none", borderRadius: 14, background: item.fresh ? "#FBF3F6" : "transparent", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: item.fresh ? "#D4006A" : "transparent", flexShrink: 0, marginTop: 16 }} />
      <span aria-hidden="true" style={{ width: 44, height: 44, position: "relative", flexShrink: 0 }}>
        {two.map((a, i) => <span key={a.id} style={{ position: "absolute", top: two.length > 1 ? i * 12 : 2, left: two.length > 1 ? i * 12 : 2 }}><Avatar avatarUrl={data.people[a.user_id]?.avatar_url} initials={bellInitials(data.people[a.user_id])} size={two.length > 1 ? 32 : 40} /></span>)}
      </span>
      <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.45, color: item.fresh ? "#1A1A1A" : "#555" }}>
        {item.type === "after" ? <>{namesLine(item.list, data.people, "answered")} {q} after you</> : <>{namesLine(item.list, data.people, item.list.length > 2 ? "you follow answered" : "answered")} {q}</>}
        {hook && <span style={{ display: "block", marginTop: 6, padding: "8px 12px", borderRadius: 12, background: item.fresh ? "#FFF" : "#F5F1EC", color: "#5F5953", overflowWrap: "anywhere" }}>{hook}</span>}
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#6E6862" }}>{timeAgo(item.at)}</span>
          <span style={{ fontWeight: 600, color: "#7A5F3A" }}>{item.type === "after" ? "Compare" : "See answers"}</span>
        </span>
      </span>
    </button>
  );
}

function ActivityBell({ prompt = null, promptData = null, me = null, user = null, onOpenDna, onOpenPrompt, onAnswerPrompt }) {
  const { unreadCount: activityUnread } = useActivity();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => { if (window.__openActivity) { window.__openActivity = false; setOpen(true); } };
    show(); window.addEventListener("cabinet:open-activity", show);
    return () => window.removeEventListener("cabinet:open-activity", show);
  }, []);
  const follows = useFollowStore();
  const [, bump] = useState(0);   // skip / seen live in this phone's storage; re-read after a change
  const item = promptData ? promptForBell(prompt, promptData, me, follows.ids, prompt ? readBell(prompt.id) : {}) : null;
  const dna = dnaBell(user);   // your closest matches are waiting on a question or two
  const unreadCount = activityUnread + (item?.fresh ? 1 : 0) + (dna?.fresh ? 1 : 0);
  const seen = () => { if (item) { writeBell(item.prompt.id, { seenAt: Date.now() }); bump(n => n + 1); } };
  const close = () => { seen(); if (dna) seeDnaBell(user.id); setOpen(false); };
  useEffect(() => { if (open && item?.type === "pin") sawPromptCard("bell", item.prompt.id); }, [open, item?.type]);
  const promptUi = item && { item, data: promptData, seen,
    answer: () => { close(); openedPrompt("bell", item.prompt.id); onAnswerPrompt?.(item.prompt); },
    open:   () => { close(); openedPrompt("bell", item.prompt.id); onOpenPrompt?.(item.prompt.id); },
    skip:   () => { writeBell(item.prompt.id, { skippedAt: Date.now(), seenAt: Date.now() }); logEvent("prompt_dismissed", { via: "bell", promptId: item.prompt.id }); bump(n => n + 1); toast("Skipped. It's still in your Feed"); } };
  // "Liked your answer" opens the prompt it was for
  const openAnswer = (answerId) => { const pid = promptData?.answers.find(a => a.id === answerId)?.prompt_id; if (pid) { openedPrompt("bell", pid); onOpenPrompt?.(pid); } };
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={unreadCount ? `Activity, ${unreadCount} new` : "Activity"}
        style={{ position: "relative", width: 40, height: 40, borderRadius: "50%", border: "1.5px solid #E5E0D8", background: "#FFF", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0 }}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        {unreadCount > 0 && <span style={{ position: "absolute", top: 7, right: 8, width: 10, height: 10, borderRadius: "50%", background: "#D4006A", border: "2px solid #FFF", animation: "popIn 0.3s ease" }} />}
      </button>
      {open && <ActivitySheet onClose={close} promptUi={promptUi} onOpenAnswer={openAnswer} dnaRow={dna && <DnaBellRow item={dna} logEvent={logEvent} onOpen={() => { close(); onOpenDna?.(); }} />} />}
    </>
  );
}

function ActivitySheet({ onClose, promptUi = null, onOpenAnswer, dnaRow = null }) {
  const { items, loaded, unreadCount } = useActivity();
  const pin = promptUi?.item.type === "pin" ? promptUi : null, group = promptUi && !pin ? promptUi : null;
  // Who you actually follow (not just what you tapped in this sheet), kept in sync with follows made anywhere
  const [followedBack, setFollowedBack] = useState(new Set());
  useEffect(() => {
    activityStore.load();
    let alive = true;
    const loadFollowing = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
      if (alive && data) setFollowedBack(new Set(data.map(r => r.following_id)));
    };
    loadFollowing();
    window.addEventListener("cabinet:follows", loadFollowing);
    return () => { alive = false; window.removeEventListener("cabinet:follows", loadFollowing); };
  }, []);

  const go = (a) => {
    activityStore.markRead([a.id]);
    onClose();
    if (a.kind === "follow") openProfile(a.actor_id);
    else if (a.kind === "answer_like") onOpenAnswer?.(a.answer_id);
    else if (a.thread === "wishlist" && a.cabinet_owner_id && a.product_id) openWishItem(a.cabinet_owner_id, a.product_id, { openComments: !!a.comment_id });
    else if (a.kind === "mention" && a.cabinet_owner_id && a.product_id) openProfile(a.cabinet_owner_id, { productId: a.product_id, openComments: !!a.comment_id });
    else if (a.kind === "comment" && a.product_id) appActions.openOwnProduct?.(a.product_id, { openComments: true });
    else if (a.product_id) appActions.openOwnProduct?.(a.product_id);
  };
  const followBack = async (e, a) => {
    e.stopPropagation();
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("follows").insert({ follower_id: user.id, following_id: a.actor_id });
    if (error && error.code !== "23505") { toastError("Couldn't follow — try again"); return; }
    followsChanged();
    setFollowedBack(prev => new Set([...prev, a.actor_id]));
    activityStore.markRead([a.id]);
    toast(`Following ${a.actorName.split(" ")[0]} ✓`);
  };
  const line = (a) => {
    const p = a.product?.name || "a product";
    if (a.kind === "mention" && !a.comment_id) return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> tagged you in {a.thread === "wishlist" ? "their wishlist note" : "their note"} on <b style={{ fontWeight: 600 }}>{p}</b>{a.body ? `: "${a.body}"` : ""}</>;
    if (a.kind === "mention") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> mentioned you on <b style={{ fontWeight: 600 }}>{p}</b>{a.thread === "wishlist" ? " on a wishlist" : ""}{a.body ? `: "${a.body}"` : ""}</>;
    if (a.kind === "comment" && a.thread === "wishlist") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> commented on <b style={{ fontWeight: 600 }}>{p}</b> on your wishlist{a.body ? `: "${a.body}"` : ""}</>;
    if (a.kind === "comment") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> commented on your <b style={{ fontWeight: 600 }}>{p}</b>{a.body ? `: "${a.body}"` : ""}</>;
    if (a.kind === "like" && a.thread === "wishlist") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> liked your wishlist note on <b style={{ fontWeight: 600 }}>{p}</b></>;
    if (a.kind === "like") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> liked your <b style={{ fontWeight: 600 }}>{p}</b></>;
    if (a.kind === "save") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> saved <b style={{ fontWeight: 600 }}>{p}</b> from your cabinet to their wishlist</>;
    if (a.kind === "add_from") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> added <b style={{ fontWeight: 600 }}>{p}</b> from your cabinet</>;
    if (a.kind === "answer_like") return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> liked your answer{a.body ? <> to <b style={{ fontWeight: 600 }}>{a.body}</b></> : ""}</>;
    return <><b style={{ fontWeight: 600 }}>{a.actorName.split(" ")[0]}</b> started following you</>;
  };
  const fresh = items.filter(a => !a.read_at), earlier = items.filter(a => a.read_at);
  const Row = ({ a }) => (
    <button onClick={() => go(a)} style={{ display: "flex", alignItems: "center", gap: 12, width: "calc(100% + 24px)", margin: "0 -12px 4px", padding: 12, border: "none", borderRadius: 14, background: a.read_at ? "transparent" : "#FBF3F6", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: a.read_at ? "transparent" : "#D4006A", flexShrink: 0 }} />
      <Avatar avatarUrl={a.actorAvatar} initials={a.actorName.slice(0, 2).toUpperCase()} size={40} />
      <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.45, color: a.read_at ? "#555" : "#1A1A1A" }}>
        {line(a)}
        <span style={{ display: "block", fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#888", marginTop: 2 }}>{timeAgo(a.created_at)}</span>
      </span>
      {a.kind === "follow"
        ? (followedBack.has(a.actor_id)
            ? <span style={{ border: "1.5px solid #E5E0D8", color: "#555", borderRadius: 20, padding: "7px 13px", fontSize: 12, fontWeight: 500, flexShrink: 0 }}>Following</span>
            : <span role="button" tabIndex={0} onClick={(e) => followBack(e, a)} style={{ background: "#1A1A1A", color: "#FFF", borderRadius: 20, padding: "8px 14px", fontSize: 12, fontWeight: 500, flexShrink: 0 }}>Follow back</span>)
        : a.product && <ProductThumb product={a.product} width={40} height={52} radius={8} fontSize={16} style={{ border: "1px solid #EDE9E3" }} />}
    </button>
  );
  return (
    <BottomSheet onClose={onClose} padding="4px 20px 32px">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>Activity</div>
        {(unreadCount > 0 || group?.item.fresh) && <button onClick={() => { activityStore.markAll(); group?.seen(); }} style={{ background: "none", border: "none", fontFamily: "'DM Mono', monospace", fontSize: 11, color: "#8B6F47", padding: "12px 4px", cursor: "pointer" }}>Mark all read</button>}
      </div>
      {dnaRow}
      {pin && <PromptPin item={pin.item} data={pin.data} onAnswer={pin.answer} onSkip={pin.skip} />}
      {!loaded
        ? [1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 60, marginBottom: 8 }} />)
        : items.length === 0 && !group
          ? dnaRow ? null : <div style={{ textAlign: "center", padding: "32px 12px", color: "#999", fontSize: 13, lineHeight: 1.6 }}>Nothing yet. When people comment on, save, or add from your cabinet, you'll see it here.</div>
          : <>
              {(fresh.length > 0 || group?.item.fresh) && <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#888", marginBottom: 8 }}>New</div>}
              {group?.item.fresh && <PromptBellRow item={group.item} data={group.data} onOpen={group.open} />}
              {fresh.map(a => <Row key={a.id} a={a} />)}
              {(earlier.length > 0 || (group && !group.item.fresh)) && <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#888", margin: "16px 0 8px" }}>Earlier</div>}
              {group && !group.item.fresh && <PromptBellRow item={group.item} data={group.data} onOpen={group.open} />}
              {earlier.map(a => <Row key={a.id} a={a} />)}
            </>}
    </BottomSheet>
  );
}

// ─── APP ACTIONS — open a profile / share from anywhere (2026-12-10) ─────────
// App registers these on mount; any component can call them without prop-drilling.
// ─── EVENTS (Dec 23, I33) ────────────────────────────────────────────────────
// Prompts, notes and Beauty DNA (app_events; read them in prompt_funnel and dna_funnel). Fire and forget: logging never
// blocks or breaks anything, and never includes what someone wrote.
const logEvent = (name, { via = null, promptId = null, step = null } = {}) => {
  if (DNA_PREVIEW && name.startsWith("dna_")) { console.info("[event, preview only]", name, via, step || ""); return; }
  try { supabase.from("app_events").insert({ name, via, prompt_id: promptId, ...(step && { step }) }).then(({ error }) => { if (error) console.warn("[event]", name, error.message); }, () => {}); } catch {}
};
let promptVia = "feed";   // where the prompt now open came from: popup | feed | discover | notification | bell
const openedPrompt = (via, promptId) => { promptVia = via; logEvent("prompt_opened", { via, promptId }); };
const promptCardsSeen = new Set();   // count a card once per app load, not every time the tab opens
const sawPromptCard = (via, promptId) => { const k = `${via}-${promptId}`; if (promptCardsSeen.has(k)) return; promptCardsSeen.add(k); logEvent("prompt_shown", { via, promptId }); };

// ─── POP-UP GATE (Dec 23, B51) ───────────────────────────────────────────────
// Every sheet that opens BY ITSELF (prompt, survey, notifications ask, What's new) asks here first.
// One per visit, none in the visit where you just signed in or finished onboarding, and never on top of
// something already open. A visit ends after 30 minutes away. Things a person taps never go through this.
const VISIT_GAP_MS = 30 * 60e3;
const popups = { used: false, quiet: false, covered: false, hiddenAt: 0 };
const claimPopup = () => { if (popups.used || popups.quiet || popups.covered) return false; popups.used = true; return true; };
const quietVisit = () => { popups.quiet = true; };
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") { popups.hiddenAt = Date.now(); return; }
  if (popups.hiddenAt && Date.now() - popups.hiddenAt > VISIT_GAP_MS) { popups.used = false; popups.quiet = false; }
});

const appActions = { openProfile: null, openOwnProduct: null };
const openProfile = (userOrId, opts = {}) => appActions.openProfile?.(userOrId, opts);
// Open one wishlist item from anywhere (bell, push link): the App loads it and shows the wishlist sheet
const openWishItem = (ownerId, productId, opts = {}) => window.dispatchEvent(new CustomEvent("cabinet:open-wish", { detail: { ownerId, productId, ...opts } }));

// profiles_public row → the user object UserProfileView expects
function toUserCard(p) {
  const name = p.display_name || p.username || "cabinet. user";
  return {
    id: p.id, name, handle: p.username ? "@" + p.username : "@user",
    avatar: name.split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0, 2).toUpperCase() || "CB",
    avatarUrl: p.avatar_url || null, avatarColor: stringToColor(p.id), bio: p.bio || "",
    followers: p.follower_count || 0, following: p.following_count || 0, posts: [],
  };
}

// Native share sheet on phones; copy link on desktop
async function shareLink({ handle, productId, title, text, wishOf = null }) {   // wishOf: links to that person's wishlist item
  const username = (handle || "").replace(/^@/, "");
  if (!wishOf && (!username || username === "user")) { toastError("This cabinet can't be shared yet"); return; }
  const url = wishOf ? `${window.location.origin}/?open=wish:${wishOf}:${productId}` : `${window.location.origin}/?u=${encodeURIComponent(username)}${productId ? `&p=${productId}` : ""}`;
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return; }
    await navigator.clipboard.writeText(url);
    toast("Link copied ✓");
  } catch (e) {
    if (e?.name === "AbortError") return;           // user closed the share sheet
    try { await navigator.clipboard.writeText(url); toast("Link copied ✓"); } catch { toastError("Couldn't share — try again"); }
  }
}

// ─── SOCIAL BAR — like · comment · share for a product in someone's cabinet ──
// One thread per (owner, product): the feed card and the cabinet product sheet share it.
// ─── WISHLIST (2026-12-16) ────────────────────────────────────────────────────
// A save is a cabinet_likes row with wishlist = true. wishlist_items(user) lists one person's saves
// (anyone who can see their cabinet can see them). Older plain likes never show here.
const wishlistChanged = () => window.dispatchEvent(new Event("cabinet:wishlist"));
const firstName = (s) => (s || "").split(" ")[0] || "them";
const shortDay = (iso) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); } catch { return ""; } };
// userId = whose wishlist it is. owner = that same person: saved straight from search, not from anyone's cabinet
function mapWishlistRow(r, userId) {
  const self = r.owner_id === userId;
  const cat = r.category || "other";
  return { id: r.product_id, name: r.name || "", brand: r.brand || "", category: cat, image_url: r.image_url || null,
    price: r.price_usd ? `$${r.price_usd}` : "", shade: r.shade || "", shadeHex: r.shade_hex || "", color: categoryColor(cat), emoji: categoryEmoji(cat),
    self, ownerId: r.owner_id, ownerHandle: self ? "" : r.owner_username || "", ownerName: self ? "" : r.owner_name || r.owner_username || "",
    ownerNote: self ? "" : r.owner_note || "", ownerRepurchased: !self && !!r.owner_repurchased, savedAt: r.saved_at,
    wishNote: r.wish_note || "", noteAt: r.note_at || null, comments: Number(r.comments || 0) };
}
function useWishlist(userId) {
  const [st, setSt] = useState({ items: [], loaded: false });
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const load = () => supabase.rpc("wishlist_items", { p_user: userId }).then(({ data, error }) => {
      if (!live) return;
      if (error) console.warn("[wishlist]", error.message);
      setSt({ items: (data || []).map(r => mapWishlistRow(r, userId)), loaded: true });
    });
    load();
    window.addEventListener("cabinet:wishlist", load);
    return () => { live = false; window.removeEventListener("cabinet:wishlist", load); };
  }, [userId]);
  return st;
}
// ownerId = whose cabinet it came from; leave it empty for something found in search (stored with you as owner).
// keep = the note and shade a removed item had, so Undo puts it back whole.
async function saveToWishlist(ownerId, productId, keep = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const me = session?.user?.id;
  ownerId = ownerId || me;
  if (!me || !productId) return false;
  // A like and a save can sit side by side (Dec 17: key includes wishlist), so a save never removes your like.
  const { error } = await supabase.from("cabinet_likes").insert({ owner_id: ownerId, product_id: productId, wishlist: true, ...keep });
  if (error && error.code !== "23505") { console.warn("[save]", error.message); return false; }
  wishlistChanged();
  return true;
}
async function removeFromWishlist(ownerId, productId) {
  const { data: { session } } = await supabase.auth.getSession();
  const me = session?.user?.id;
  const { error } = await supabase.from("cabinet_likes").delete().eq("owner_id", ownerId).eq("product_id", productId).eq("user_id", me).eq("wishlist", true);
  if (error) { console.warn("[unsave]", error.message); return false; }
  wishlistChanged();
  return true;
}
// Wishlist notes as posts: everyone's for the Feed, one person's for their Posts tab. Read off the
// wishlist item itself, so an edit, a cleared note, "I got it" or a removal shows everywhere.
const wishPostKey = (userId, productId) => `wish-${userId}-${productId}`;
async function loadWishPosts(userId = null, limit = 20) {
  const { data, error } = await supabase.rpc("wishlist_posts", { p_user: userId, p_limit: limit });
  if (error) { console.warn("[wishlist posts]", error.message); return []; }
  const seen = new Set();   // the same product saved from two people is one post (newest note)
  return (data || []).filter(r => { const k = wishPostKey(r.user_id, r.product_id); return !seen.has(k) && seen.add(k); })
    .map(r => { const cat = r.category || "other"; return { ...r, comments: Number(r.comments || 0),
    product: { id: r.product_id, name: r.name || "", brand: r.brand || "", category: cat, price: r.price_usd ? `$${r.price_usd}` : "", image_url: r.image_url || null,
      emoji: categoryEmoji(cat), color: categoryColor(cat), shade: r.shade || "", shadeHex: r.shade_hex || "" } }; });
}
const openMyWishlist = () => { window.__openWishlist = true; window.dispatchEvent(new Event("cabinet:open-wishlist")); };

function WishlistGrid({ userId, own = false, theirName = "", onOpen, ownedIds = null }) {
  const { items, loaded } = useWishlist(userId);
  if (!loaded) return <div style={{ textAlign: "center", padding: "48px 0", color: "#CCC", fontFamily: "'DM Mono', monospace", fontSize: 11, letterSpacing: "0.08em" }}>loading wishlist…</div>;
  if (!items.length) return (
    <div style={{ textAlign: "center", padding: "40px 24px", color: "#999" }}>
      <div style={{ color: "#D4006A", marginBottom: 8 }}><Heart size={28} /></div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 17, color: "#1A1A1A", marginBottom: 6 }}>{own ? "Nothing saved yet" : `${theirName} hasn't saved anything yet`}</div>
      {own && <div style={{ fontSize: 13, lineHeight: 1.5 }}>Tap Save on anything in someone's cabinet, or tap + and search for it. It lands here, and when you buy it, one tap moves it into your cabinet.</div>}
    </div>
  );
  return (
    <CabinetBrowse products={items} categories={CATEGORIES} style={{ marginTop: own ? -6 : -12 }}>{(list) => (
      <div style={{ padding: "0 16px" }}>
        <div style={{ fontSize: 13, color: "#555", lineHeight: 1.5, margin: "0 4px 12px" }}>
          {own ? "Things you want to try. Tap one when you buy it and it moves into your cabinet." : `What ${theirName} wants to try next.`}
        </div>
        <TileGrid items={list} keyOf={it => it.id + it.ownerId} tile={it => <CompactCard product={it} onClick={() => onOpen?.(it)} isOwn={false} owned={!own && ownsItem(ownedIds, it)} />} />
      </div>
    )}</CabinetBrowse>
  );
}

// Same sheet as a cabinet item (2026-12-20): context line → photo → title → comments → where it came from → note → actions.
// wisherId = whose wishlist this is (their comments thread lives under that id).
function WishlistItemSheet({ item, own = false, wisherId = null, listOwnerName = "", onClose, onAddProduct, ownedIds = null, openComments = false }) {
  const [busy, setBusy] = useState(false);
  const [wishNote, setWishNote] = useState(item.wishNote || "");
  const [noteAt, setNoteAt]     = useState(item.noteAt || null);
  const [shade, setShade]       = useState(item.shade || "");
  const [shadeHex, setShadeHex] = useState(item.shadeHex || "");
  const [picking, setPicking]   = useState(false);
  const sheetShade = useShadePhoto(item.id, shade);
  const who = firstName(item.ownerName);
  const listFirst = firstName(listOwnerName);
  const owned = !!ownedIds?.has?.(item.id);
  const product = { id: item.id, name: item.name, brand: item.brand, category: item.category, image_url: item.image_url, price: item.price, shade, shadeHex, color: item.color, emoji: item.emoji };
  const openUser = (username) => { onClose?.(); openProfile({ username }); };
  const gotIt = async () => {
    if (busy) return; setBusy(true);
    const added = await onAddProduct?.({ ...product, addedFrom: item.self ? undefined : item.ownerId, carryNote: wishNote || undefined });
    if (added === false) { setBusy(false); return; }   // the add failed: keep it on the wishlist
    await removeFromWishlist(item.ownerId, item.id);
    setBusy(false); onClose?.();
  };
  const remove = async () => {
    if (busy) return; setBusy(true);
    const ok = await removeFromWishlist(item.ownerId, item.id);
    setBusy(false);
    if (ok) { toast("Removed from your wishlist", { action: { label: "Undo", onClick: () => saveToWishlist(item.ownerId, item.id, { note: wishNote || null, note_at: noteAt, shade: shade || null, shade_hex: shadeHex || null }) } }); onClose?.(); } else toastError();
  };
  const saveOnItem = async (patch) => {
    const me = await myId();
    const { error } = await supabase.from("cabinet_likes").update(patch)
      .eq("owner_id", item.ownerId).eq("product_id", item.id).eq("user_id", me).eq("wishlist", true);
    if (error) { console.warn("[wishlist item]", error.message); return false; }
    wishlistChanged(); window.dispatchEvent(new Event("cabinet:wish-post"));
    return true;
  };
  const saveNote = async (text) => {
    if (!(await saveOnItem({ note: text || null }))) return false;
    setWishNote(text); setNoteAt(text ? noteAt || new Date().toISOString() : null);
    toast(text ? "Note saved · on your wishlist and in the Feed" : "Note removed");
    return true;
  };
  const wishNotes = useItemNotes({ latest: wishNote, latestAt: noteAt, own, onLatest: saveNote });   // one note: it's why you want it
  const saveShade = async (name, hex) => {
    const n = (name || "").trim().slice(0, 60), h = hex || "";
    if (!n || (n === shade && h === shadeHex)) { setPicking(false); return; }
    if (!(await saveOnItem({ shade: n, shade_hex: h || null }))) { toastError("Couldn't save the shade — try again"); return; }
    setShade(n); setShadeHex(h); setPicking(false);
    requestShadePhoto(item.id, n);
    toast("Shade saved");
  };
  const footer = own
    ? <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <button onClick={gotIt} disabled={busy} style={{ width: "100%", background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, padding: "14px 0", fontSize: 14, fontWeight: 500, opacity: busy ? 0.6 : 1 }}>I got it · move to my cabinet</button>
        <button onClick={remove} disabled={busy} style={{ width: "100%", background: "none", border: "none", color: "#555", fontSize: 13, textDecoration: "underline", minHeight: 40 }}>Remove from wishlist</button>
      </div>
    : <div style={{ display: "flex", gap: 8 }}>
        {owned
          ? <div style={{ flex: 1, padding: "14px 0", background: "#E8F3EC", color: "#1F5C38", borderRadius: 12, fontSize: 14, fontWeight: 500, textAlign: "center" }}>✓ In your cabinet</div>
          : <button onClick={() => { onAddProduct?.({ ...product, addedFrom: item.self ? undefined : item.ownerId }); onClose?.(); }} style={{ flex: 1, padding: "14px 0", background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 500 }}>+ Add to cabinet</button>}
        <SavePill ownerId={item.self ? null : item.ownerId} productId={item.id} fromLibrary={item.self} block />
      </div>;
  return (
    <BottomSheet onClose={onClose} maxHeight="88dvh" footer={picking ? null : footer}>
      {picking ? <ShadePicker product={product} mode="change" current={shade} onCancel={() => setPicking(false)} onPick={(list) => saveShade(list[0]?.name, list[0]?.hex)} /> : <>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "#B8005C", marginBottom: 10 }}><Heart filled size={11} /> On {own ? "your" : `${listFirst}'s`} wishlist</div>
      <ProductThumb product={product} height={180} radius={16} fontSize={56} style={{ border: "1px solid #EDE9E3", marginBottom: 12 }} />
      <div style={{ marginBottom: 14, position: "relative", paddingRight: wishNote && wisherId ? 44 : 0 }}>
        {wishNote && wisherId && <ShareIcon onClick={() => shareLink({ productId: item.id, title: item.name, text: `${item.name} on cabinet.`, wishOf: wisherId })} />}
        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#767676", fontFamily: "'DM Mono', monospace", marginBottom: 3 }}>{item.brand}</div>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A", lineHeight: 1.2, marginBottom: 4 }}>{item.name}</div>
        <div style={{ fontSize: 12, color: "#767676" }}>{CATEGORIES.find(c => c.id === item.category)?.label || item.category}{item.price ? ` · ${item.price}` : ""}</div>
        <ProductDescription productId={item.id} />
        {(shade || (own && needsShade(product))) && <div style={{ marginTop: 10 }}>{own
          ? <ShadeButton shade={shade} hex={shadeHex || sheetShade?.hex} onClick={() => setPicking(true)} emptyLabel="+ Pick a shade" />
          : <ShadeChip shade={shade} hex={shadeHex || sheetShade?.hex} />}</div>}
      </div>
      {own && !wishNotes.list.length && <div style={{ marginBottom: 14 }}><NoteField placeholder="Write a note. Why do you want this?" draftKey={`wish-${item.id}`} place="wishlist" onSave={wishNotes.add} /></div>}
      {(own || wisherId) && <NoteList notes={wishNotes} own={own} onOpenUser={openUser} />}
      {wisherId && <SocialBar card thread="wishlist" likeable={!!wishNote} ownerId={wisherId} ownerFirst={listFirst} productId={item.id} productName={item.name} product={product} initial={{ comments: item.comments || 0 }} mine={own} showSave={false} autoOpenComments={openComments}
        onMakeNote={own && !wishNote ? wishNotes.add : null} />}
      {item.ownerHandle && (
        <div style={{ fontSize: 13, color: "#555", lineHeight: 1.5, marginBottom: 14 }}>
          Saved from <b style={{ color: "#1A1A1A", fontWeight: 600 }}>@{item.ownerHandle}</b>'s cabinet{item.savedAt ? ` · ${shortDay(item.savedAt)}` : ""}
          {item.ownerRepurchased && <span style={{ color: "#1F5C38" }}> · ↻ {who} would rebuy</span>}
        </div>
      )}
      {item.ownerNote && <NoteBlock label={`${who}'s note`} note={item.ownerNote} onOpenUser={openUser} />}
      </>}
    </BottomSheet>
  );
}

function HeartIcon({ on, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={on ? "#D4006A" : "none"} stroke={on ? "#D4006A" : "#888"} strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"
      style={{ transform: on ? "scale(1.12)" : "scale(1)", transition: "transform 0.2s cubic-bezier(0.34,1.56,0.64,1)", display: "block" }}>
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.7C19.5 15.4 12 20 12 20z" />
    </svg>
  );
}

// The Save pill that sits on a product. Hidden on your own products.
let myIdPromise = null;
const myId = () => (myIdPromise ||= supabase.auth.getSession().then(({ data: { session } }) => session?.user?.id || null));
supabase.auth.onAuthStateChange?.(() => { myIdPromise = null; });   // signing in as someone else must not keep the old id
// fromLibrary: opened from Discover or search, not someone's cabinet, so it counts as saved wherever you saved it from.
function SavePill({ ownerId: fromOwner, productId, small = false, block = false, fromLibrary = false }) {
  const [me, setMe] = useState(null);
  const [saved, setSaved] = useState(false);
  const [savedOwner, setSavedOwner] = useState(null);
  const ownerId = fromLibrary ? (savedOwner || me) : fromOwner;
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!fromLibrary || !me || !productId) return;
    let live = true;
    const sync = () => supabase.from("cabinet_likes").select("owner_id").eq("product_id", productId).eq("user_id", me).eq("wishlist", true).limit(1)
      .then(({ data }) => { if (live) { setSaved(!!data?.length); setSavedOwner(data?.[0]?.owner_id || null); } });
    sync();
    window.addEventListener("cabinet:wishlist", sync);
    return () => { live = false; window.removeEventListener("cabinet:wishlist", sync); };
  }, [fromLibrary, productId, me]);
  useEffect(() => {
    if (fromLibrary) { myId().then(setMe); return; }
    let live = true;
    myId().then(id => {
      if (!live) return; setMe(id);
      if (!id || !ownerId || !productId || id === ownerId) return;
      supabase.from("cabinet_likes").select("wishlist").eq("owner_id", ownerId).eq("product_id", productId).eq("user_id", id).eq("wishlist", true).maybeSingle()
        .then(({ data }) => { if (live) setSaved(!!data); });
    });
    const sync = () => { if (me && ownerId && productId) supabase.from("cabinet_likes").select("wishlist").eq("owner_id", ownerId).eq("product_id", productId).eq("user_id", me).eq("wishlist", true).maybeSingle().then(({ data }) => { if (live) setSaved(!!data); }); };
    window.addEventListener("cabinet:wishlist", sync);
    return () => { live = false; window.removeEventListener("cabinet:wishlist", sync); };
  }, [ownerId, productId, me]);
  if (!me || !ownerId || !productId || (me === ownerId && !fromLibrary)) return null;
  const toggle = async (e) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    const next = !saved; setSaved(next);
    const ok = next ? await saveToWishlist(ownerId, productId) : await removeFromWishlist(ownerId, productId);
    if (!ok) { setSaved(!next); toastError(next ? "Couldn't save that one — try again" : undefined); }
    else if (next) toast("Saved to your wishlist", { action: { label: "View", onClick: openMyWishlist } });
    else toast("Removed from your wishlist");
    setBusy(false);
  };
  return (
    <button onClick={toggle} aria-label={saved ? "Saved to your wishlist. Tap to remove" : "Save to your wishlist"} aria-pressed={saved}
      style={{ flexShrink: 0, minHeight: block ? 50 : small ? 32 : 36, minWidth: 44, padding: small ? "0 10px" : "0 14px", borderRadius: block ? 12 : 20, fontSize: block ? 14 : small ? 12 : 13, fontWeight: block ? 500 : 600, ...(block ? { flex: 1 } : {}),
        border: `1.5px solid ${saved ? "#D4006A" : "#1A1A1A"}`, background: saved ? "#D4006A" : "#FFF", color: saved ? "#FFF" : "#1A1A1A",
        fontFamily: "'Jost', sans-serif", cursor: "pointer", transition: "all 0.2s" }}>
      <SaveLabel saved={saved} />
    </button>
  );
}

const ICON_COMMENT = <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />;
const ICON_SHARE = <path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" />;
const ICON_PEN = <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" />;
const LineIcon = ({ children, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
// thread "wishlist": ownerId is the person whose wishlist it is. A bare save gets comments only; once it has
// a note it's a post (likeable), with the same ♡ · comment · share as every other Feed card.
const ShareIcon = ({ onClick }) => (
  <button onClick={onClick} aria-label="Share" style={{ position: "absolute", top: -4, right: -12, width: 44, height: 44, background: "none", border: "none", padding: 0, color: "#555", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><LineIcon>{ICON_SHARE}</LineIcon></button>
);
// card: the bottom of an item sheet (recent comments, reply or ask, likes) instead of the icon row
function SocialBar({ card = false, onCount = null, ownerFirst = "", onMakeNote = null, ownerId, productId, ownerHandle, productName = "", initial = null, compact = false, mine = false, showSave = true, autoOpenComments = false, thread = "cabinet", likeable = thread === "cabinet", product = null }) {
  const [likes, setLikes]       = useState(initial?.likes ?? 0);
  const [liked, setLiked]       = useState(initial?.liked_by_me ?? false);
  const [comments, setComments] = useState(initial?.comments ?? 0);
  const [showComments, setShowComments] = useState(false);
  // Opened from a comment/mention alert: let the product sheet finish sliding up, then slide comments
  // in on top. Opening both at once stacked comments UNDER the product sheet (same layer, mounted
  // first), and the 💬 button then did nothing because comments were already "open" (2026-12-17).
  useEffect(() => {
    if (!autoOpenComments) return;
    const t = setTimeout(() => setShowComments(true), 420);
    return () => clearTimeout(t);
  }, [autoOpenComments]);
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState(null);
  useEffect(() => { myId().then(setMe); }, []);
  const isMine = mine || (!!me && me === ownerId);

  useEffect(() => {
    if (initial?.likes !== undefined || !ownerId || !productId || !likeable) return;
    supabase.rpc("item_social", { p_owner_ids: [ownerId], p_product_ids: [productId] }).then(({ data }) => {
      const r = data?.[0]; if (!r) return;
      setLikes(Number(r.likes)); setLiked(!!r.liked_by_me); if (thread === "cabinet") setComments(Number(r.comments));
    });
  }, [ownerId, productId, likeable]);

  const [recent, setRecent] = useState([]);   // card only: the last two comments, oldest first
  const loadRecent = async () => {
    const { data, count, error } = await supabase.from("cabinet_comments").select("id, author_id, body, created_at", { count: "exact" })
      .eq("owner_id", ownerId).eq("product_id", productId).eq("thread", thread).order("created_at", { ascending: false }).limit(2);
    if (error) return;
    setComments(count ?? data.length);
    if (!data.length) { setRecent([]); return; }
    const { data: who } = await supabase.from("profiles_public").select("id, username, display_name, avatar_url").in("id", [...new Set(data.map(c => c.author_id))]);
    setRecent(data.map(c => ({ ...c, who: (who || []).find(w => w.id === c.author_id) || {} })).reverse());
  };
  useEffect(() => { if (card && ownerId && productId) loadRecent(); }, [card, ownerId, productId, thread]);
  useEffect(() => { onCount?.(comments); }, [comments]);

  const toggleLike = async () => {
    if (busy || !ownerId || !productId || !me) return;
    setBusy(true);
    const next = !liked;
    setLiked(next); setLikes(n => Math.max(0, n + (next ? 1 : -1)));   // optimistic
    const { error } = next
      ? await supabase.from("cabinet_likes").insert({ owner_id: ownerId, product_id: productId, wishlist: false })
      : await supabase.from("cabinet_likes").delete().eq("owner_id", ownerId).eq("product_id", productId).eq("user_id", me).eq("wishlist", false);
    if (error && error.code !== "23505") { setLiked(!next); setLikes(n => Math.max(0, n + (next ? -1 : 1))); toastError("Couldn't like that — try again"); }
    setBusy(false);
  };

  const btn = { background: "none", border: "none", padding: 0, display: "flex", alignItems: "center", gap: 5, fontSize: 14, fontWeight: 500, cursor: "pointer" };
  const sheet = showComments && <CommentsSheet ownerId={ownerId} ownerHandle={ownerHandle} productId={productId} productName={productName} product={product} thread={thread} onMakeNote={onMakeNote}
    onClose={() => { setShowComments(false); if (card) loadRecent(); }} onCountChange={setComments} />;
  if (card) {
    const openThread = () => setShowComments(true);
    const link = { background: "none", border: "none", padding: 0, minHeight: 44, fontSize: 14, fontFamily: "'Jost', sans-serif", cursor: "pointer" };
    if (isMine && !comments && !(likeable && likes > 0)) return sheet || null;   // nothing said yet: nothing to mistake for your note
    return (
      <div style={{ borderTop: "1px solid #ECE5DC", paddingTop: 14, marginBottom: 14 }}>
        {(comments > 0 || (isMine && likes > 0)) && (
          <div style={{ display: "flex", alignItems: "center", minHeight: 24, marginBottom: comments > 0 ? 10 : 0 }}>
            {comments > 0 && <span style={{ fontSize: 14, fontWeight: 600, color: "#1A1A1A" }}>{comments} {comments === 1 ? "comment" : "comments"}</span>}
            {isMine && likeable && likes > 0 && <span aria-label={`${likes} ${likes === 1 ? "like" : "likes"}`} style={{ ...btn, cursor: "default", color: "#C4005F", marginLeft: "auto" }}><HeartIcon on size={16} />{likes}</span>}
          </div>
        )}
        {recent.map(c => {
          const full = c.who.display_name || c.who.username || "Someone";
          return (
            <div key={c.id} onClick={openThread} style={{ display: "flex", gap: 10, cursor: "pointer", marginBottom: 12 }}>
              <Avatar avatarUrl={c.who.avatar_url} initials={full.slice(0, 2).toUpperCase()} size={30} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: "#6B6B6B" }}><b style={{ fontWeight: 600, color: "#1A1A1A" }}>{c.author_id === me ? "You" : full}</b> · {timeAgo(c.created_at)}</div>
                <div style={{ fontSize: 15, lineHeight: 1.45, color: "#333", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "break-word" }}>{c.body}</div>
              </div>
            </div>
          );
        })}
        {comments > 0 && (comments > 2 || isMine) && (
          <div style={{ display: "flex", gap: 18, marginLeft: 40, marginTop: -8 }}>
            {isMine && <button onClick={openThread} style={{ ...link, fontWeight: 600, color: "#1A1A1A" }}>{recent.some(c => c.author_id !== me) ? "Reply" : "Open"}</button>}
            {comments > 2 && <button onClick={openThread} style={{ ...link, color: "#555" }}>See all {comments}</button>}
          </div>
        )}
        {!isMine && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button onClick={openThread} style={{ flex: 1, minWidth: 0, minHeight: 48, border: "1px solid #DDD6CD", borderRadius: 24, background: "#FFF", textAlign: "left", padding: "0 16px", fontSize: 15, color: "#666", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>{ownerFirst && ownerFirst !== "Their" ? `Ask ${ownerFirst} about this` : "Ask about this"}</button>
            {likeable && <button onClick={toggleLike} aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} style={{ ...btn, color: liked ? "#C4005F" : "#555", minHeight: 44, minWidth: 44, justifyContent: "center" }}><HeartIcon on={liked} />{likes > 0 ? likes : ""}</button>}
          </div>
        )}
        {sheet}
      </div>
    );
  }
  return (
    <>
      <div style={{ display: "flex", gap: compact ? 14 : 16, alignItems: "center" }}>
        {!likeable ? null : isMine
          ? (likes > 0 && <span aria-label={`${likes} likes`} style={{ ...btn, cursor: "default", color: "#D4006A", minHeight: 44 }}><HeartIcon on size={18} />{likes}</span>)
          : <button onClick={toggleLike} aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked}
              style={{ ...btn, color: liked ? "#D4006A" : "#555", minHeight: 44, minWidth: 44 }}>
              <HeartIcon on={liked} />{likes > 0 ? likes : ""}
            </button>}
        {!(isMine && !comments) && <button onClick={() => setShowComments(true)} aria-label="Comments" style={{ ...btn, color: "#555", minHeight: 44 }}>
          <LineIcon>{ICON_COMMENT}</LineIcon>{comments > 0 ? comments : (compact ? "" : "Comment")}
        </button>}
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14 }}>
          {showSave && !isMine && <SavePill ownerId={ownerId} productId={productId} small={compact} />}
          {likeable && <button onClick={() => shareLink({ handle: ownerHandle, productId, title: productName, text: `${productName} on cabinet.`, wishOf: thread === "wishlist" ? ownerId : null })} aria-label="Share" style={{ ...btn, color: "#555", minHeight: 44 }}>
            <LineIcon>{ICON_SHARE}</LineIcon>{!compact && !(showSave && !isMine) && "Share"}
          </button>}
        </span>
      </div>
      {sheet}
    </>
  );
}

// ─── COMMENTS SHEET ──────────────────────────────────────────────────────────
// @mentions (2026-12-17): typing @ suggests people (this thread first, then people you follow, then
// anyone by name or handle). The DB reads @username from the saved comment and notifies them.
const MENTION_RE = /(^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{1,30})/g;
function CommentBody({ body, onOpenUser }) {
  const parts = []; let last = 0;
  for (const m of body.matchAll(MENTION_RE)) {
    const handle = m[2].replace(/\.+$/, ""), at = m.index + m[1].length;
    parts.push(body.slice(last, at));
    parts.push(<span key={at} data-at="" role="button" tabIndex={0} onClick={() => onOpenUser(handle.toLowerCase())} style={{ fontWeight: 600, color: "#1A1A1A", cursor: "pointer" }}>@{handle}</span>);
    last = at + 1 + handle.length;
  }
  parts.push(body.slice(last));
  return <>{parts}</>;
}

// Shared @ picker (2026-12-20): comments, cabinet notes and wishlist notes all use it.
// Suggests nearby people first (this thread, the owner), then people you follow, then anyone by name or handle.
function useMentions({ text, setText, max, taRef, nearby = [] }) {
  const [me, setMe]               = useState(null);
  const [following, setFollowing] = useState([]);
  const [mention, setMention]     = useState(null);   // { q, start, end } while typing @…
  const [remote, setRemote]       = useState([]);
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(async ({ data }) => {
      const uid = data.user?.id || null;
      if (!alive) return; setMe(uid);
      if (!uid) return;
      const { data: f } = await supabase.from("follows").select("following_id").eq("follower_id", uid).limit(300);
      const fids = (f || []).map(r => r.following_id);
      if (!fids.length) return;
      const { data: ppl } = await supabase.from("profiles_public").select("id, username, display_name, avatar_url").in("id", fids);
      if (alive) setFollowing(ppl || []);
    });
    return () => { alive = false; };
  }, []);
  const read = (value, caret) => {   // is the caret right after "@something"?
    const m = value.slice(0, caret).match(/(?:^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{0,30})$/);
    setMention(m ? { q: m[1].toLowerCase(), start: caret - m[1].length - 1, end: caret } : null);
  };
  const local = useMemo(() => {
    const seen = new Set(), out = [];
    const add = (p) => { if (p?.username && p.id !== me && !seen.has(p.id)) { seen.add(p.id); out.push(p); } };
    nearby.forEach(add); following.forEach(add);
    return out;
  }, [nearby, following, me]);
  const matches = (p, q) => !q || p.username.startsWith(q) || (p.display_name || "").toLowerCase().split(/\s+/).some(w => w.startsWith(q));
  const localHits = mention ? local.filter(p => matches(p, mention.q)).slice(0, 5) : [];
  useEffect(() => {   // not enough nearby? look up anyone by handle or name
    const q = (mention?.q || "").replace(/[^a-z0-9_]/g, "");
    if (!mention || q.length < 2 || localHits.length >= 5) { setRemote([]); return; }
    let alive = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.from("profiles_public").select("id, username, display_name, avatar_url")
        .or(`username.ilike.${q}%,display_name.ilike.%${q}%`).limit(6);
      if (alive) setRemote(data || []);
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [mention?.q, localHits.length]);
  const suggestions = mention
    ? [...localHits, ...remote.filter(r => r.username && r.id !== me && !localHits.some(l => l.id === r.id))].slice(0, 5)
    : [];
  const pick = (p) => {
    if (!mention) return;
    const insert = `@${p.username} `;
    const v = (text.slice(0, mention.start) + insert + text.slice(mention.end)).slice(0, max);
    const caret = Math.min(mention.start + insert.length, v.length);
    setText(v); setMention(null); setRemote([]);
    requestAnimationFrame(() => { taRef.current?.focus(); taRef.current?.setSelectionRange(caret, caret); });
  };
  return {
    me, suggestions, pick,
    reset: () => { setMention(null); setRemote([]); },
    inputProps: {
      onChange: (e) => { const v = e.target.value.slice(0, max); setText(v); read(v, e.target.selectionStart ?? v.length); },
      onSelect: (e) => read(e.target.value, e.target.selectionStart ?? 0),
      onBlur: () => setTimeout(() => setMention(null), 150),
    },
  };
}
function MentionSuggestions({ suggestions, pick, style = {} }) {
  if (!suggestions.length) return null;
  return (
    <div role="listbox" aria-label="Mention someone" style={{ marginBottom: 8, background: "#FFF", border: "1px solid #EDE9E3", borderRadius: 14, overflow: "hidden", boxShadow: "0 6px 20px rgba(0,0,0,0.06)", animation: "popIn 0.18s ease", ...style }}>
      {suggestions.map(p => {
        const name = p.display_name || p.username;
        return (
          <button key={p.id} role="option" onMouseDown={e => e.preventDefault()} onClick={() => pick(p)}
            style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 12px", border: "none", borderBottom: "1px solid #F4F1EC", background: "none", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif", minHeight: 44 }}>
            <Avatar avatarUrl={p.avatar_url} initials={name.slice(0, 2).toUpperCase()} size={28} />
            <span style={{ fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>{name}</span>
            <span style={{ fontSize: 11, color: "#767676", fontFamily: "'DM Mono', monospace" }}>@{p.username}</span>
          </button>
        );
      })}
    </div>
  );
}

const itemLabel = { fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#767676", marginBottom: 6 };
// Someone else's note standing on its own (whose cabinet a wishlist item came from)
function NoteBlock({ label, note = "", onOpenUser }) {
  if (!note) return null;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={itemLabel}>{label}</div>
      <div style={{ background: "#FFF", border: "1px solid #EDE9E3", borderRadius: 12, padding: "12px 14px", fontSize: 14, color: "#333", lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word" }}><CommentBody body={note} onOpenUser={onOpenUser} /></div>
    </div>
  );
}

// ─── NOTES OVER TIME (2026-12-27) ────────────────────────────────────────────
// One box to write in, and a dated list of everything you've written. Another note is the update.
// Rows live in item_notes; the database keeps user_products.notes equal to the newest one, so the Feed,
// wishlists and mentions read it as before. Without itemId (wishlists) it's a single note.
function useItemNotes({ itemId = null, userId = null, productId = null, own = false, latest = "", latestAt = null, onLatest }) {
  const [rows, setRows] = useState(null);   // null = just the latest note, until (or unless) the full list loads
  // PREVIEW ONLY, remove when item_notes is live: until then, extra notes are kept on this phone.
  const [local, setLocal] = useState(null);
  const localKey = `cabinet_notes_try_${itemId}`;
  const keepLocal = (list) => { setLocal(list); try { localStorage.setItem(localKey, JSON.stringify(list)); } catch {} };
  const [localAt, setLocalAt] = useState(null);
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    supabase.from("item_notes").select("id, body, created_at").eq("user_product_id", itemId).order("created_at", { ascending: false }).then(async ({ data, error }) => {
      if (!live) return;
      if (!error) { setRows(data || []); return; }
      let saved = []; try { saved = JSON.parse(localStorage.getItem(localKey)) || []; } catch {}
      setLocal(own ? saved : []);
      const { data: post } = await supabase.from("feed_posts").select("created_at").eq("user_id", userId).eq("product_id", productId).eq("post_type", "note").maybeSingle();
      if (live) setLocalAt(post?.created_at || null);
    });
    return () => { live = false; };
  }, [itemId]);

  const base = latest ? [{ id: "latest", body: latest, created_at: latestAt || localAt }] : [];
  const list = rows || [...(local || []), ...base];
  const save = async (text, opts) => (await onLatest?.(text, opts)) !== false;
  const add = async (text) => {
    if (rows) {
      const { data, error } = await supabase.from("item_notes").insert({ user_product_id: itemId, user_id: userId, body: text }).select("id, body, created_at").single();
      if (error) { console.warn("[item note]", error.message); return false; }
      setRows([data, ...rows]);
      await save(text, { fresh: true });
      return true;
    }
    if (local && latest) { keepLocal([{ id: "local-" + Date.now(), body: text, created_at: new Date().toISOString() }, ...local]); return true; }
    const ok = await save(text, { fresh: true });
    if (ok) setLocalAt(new Date().toISOString());
    return ok;
  };
  const edit = async (n, text) => {
    if (n.id === "latest") return save(text);
    if (!rows) { keepLocal(local.map(x => x.id === n.id ? { ...x, body: text } : x)); return true; }
    const { error } = await supabase.from("item_notes").update({ body: text }).eq("id", n.id);
    if (error) { console.warn("[item note]", error.message); return false; }
    const newest = rows[0].id === n.id;
    setRows(rows.map(x => x.id === n.id ? { ...x, body: text } : x));
    if (newest) await save(text);
    return true;
  };
  const remove = async (n) => {
    if (n.id === "latest") return save("");
    if (!rows) { keepLocal(local.filter(x => x.id !== n.id)); return true; }
    const { error } = await supabase.from("item_notes").delete().eq("id", n.id);
    if (error) { console.warn("[item note]", error.message); return false; }
    const newest = rows[0].id === n.id, left = rows.filter(x => x.id !== n.id);
    setRows(left);
    if (newest) await save(left[0]?.body || "");
    return true;
  };
  return { list, add, edit, remove };
}

// What you were typing survives closing the sheet by accident
const noteDrafts = new Map();
function NoteField({ initial = "", placeholder = "", draftKey = null, place = "", onSave, onCancel = null, onDelete = null }) {
  const [text, setText] = useState(initial || (draftKey && noteDrafts.get(draftKey)) || "");
  const [busy, setBusy] = useState(false);
  const ta = useRef(null), started = useRef(false);
  const m = useMentions({ text, setText, max: NOTE_MAX, taRef: ta });
  useEffect(() => { if (draftKey) { if (text) noteDrafts.set(draftKey, text); else noteDrafts.delete(draftKey); } }, [text]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + 3 + "px"; } }, [text]);
  const editing = !!onCancel, body = text.trim();
  const save = async () => {
    if (busy || !body) return;
    if (editing && body === initial.trim()) { onCancel(); return; }
    setBusy(true);
    const ok = await onSave(body);
    setBusy(false);
    if (ok === false) { toastError("Couldn't save your note — try again"); return; }
    m.reset();
    if (!editing) { logEvent("note_saved", { via: place }); setText(""); started.current = false; ta.current?.blur(); }
  };
  const quiet = { background: "none", border: "none", padding: 0, minHeight: 44, fontSize: 14, fontFamily: "'Jost', sans-serif", cursor: "pointer" };
  return (
    <div>
      <textarea ref={ta} value={text} {...m.inputProps} maxLength={NOTE_MAX} placeholder={placeholder} aria-label={editing ? "Edit note" : "Write a note"} rows={text ? 2 : 1} autoFocus={editing}
        onFocus={() => { if (!editing && !started.current) { started.current = true; logEvent("note_started", { via: place }); } }}
        style={{ display: "block", width: "100%", boxSizing: "border-box", border: "1.5px solid #1A1A1A", borderRadius: 12, background: "#FFF", padding: "13px 14px", fontSize: 16, lineHeight: 1.45, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", resize: "none", outline: "none", overflow: "hidden" }} />
      <MentionSuggestions suggestions={m.suggestions} pick={m.pick} style={{ marginTop: 8, marginBottom: 0 }} />
      {(body || editing) && (
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: 8 }}>
          {onDelete && <button onMouseDown={e => e.preventDefault()} onClick={onDelete} style={{ ...quiet, color: "#A84848" }}>Delete</button>}
          <span style={{ flex: 1, fontSize: 12, color: "#6B6B6B" }}>{text.length > NOTE_MAX - 60 ? `${NOTE_MAX - text.length} left` : ""}</span>
          {editing && <button onMouseDown={e => e.preventDefault()} onClick={onCancel} style={{ ...quiet, color: "#555" }}>Cancel</button>}
          <button onMouseDown={e => e.preventDefault()} onClick={save} disabled={busy || !body} style={{ minHeight: 44, borderRadius: 22, border: "none", background: busy || !body ? "#BDB4A8" : "#1A1A1A", color: "#FFF", padding: "0 20px", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>{busy ? "Saving…" : "Save"}</button>
        </div>
      )}
    </div>
  );
}

// tight: people have commented, so show just the newest note and let their comments sit in view
function NoteList({ notes, own = false, onOpenUser, tight = false }) {
  const [openId, setOpenId] = useState(null);   // the note being edited
  const [all, setAll] = useState(false);
  const { list } = notes;
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, tight ? 1 : 2);
  return (
    <div style={{ marginBottom: 4 }}>
      {shown.map((n, i) => (
        <div key={n.id} style={{ borderTop: "1px solid #ECE5DC", padding: "14px 0" }}>
          {openId === n.id
            ? <NoteField initial={n.body} onCancel={() => setOpenId(null)}
                onSave={async (t) => { const ok = await notes.edit(n, t); if (ok) { setOpenId(null); toast("Note updated"); } return ok; }}
                onDelete={async () => { const ok = await notes.remove(n); if (ok) { setOpenId(null); toast("Note deleted"); } else toastError("Couldn't delete — try again"); }} />
            : <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13, color: "#6B6B6B", marginBottom: n.created_at || (i === 0 && shown.length < list.length) ? 3 : 0 }}>
                  <span>{n.created_at ? shortDay(n.created_at) : ""}</span>
                  {i === 0 && shown.length < list.length && <button onClick={() => setAll(true)} style={{ minHeight: 44, margin: "-14px 0", background: "none", border: "none", padding: "0 0 0 16px", fontSize: 14, color: "#555", textDecoration: "underline", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>See all {list.length} notes</button>}
                </div>
                <div {...(own ? { ...tapProps(() => setOpenId(n.id)), "aria-label": `Edit note: ${n.body}` } : {})} onClick={own ? (e) => { if (!e.target.closest("[data-at]")) setOpenId(n.id); } : undefined}
                  style={{ fontSize: 16, lineHeight: 1.5, color: "#1A1A1A", whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: own ? "pointer" : "default" }}><CommentBody body={n.body} onOpenUser={onOpenUser} /></div>
              </>}
        </div>
      ))}
    </div>
  );
}

// thread: "cabinet" (comments on an item in someone's cabinet) or "wishlist" (on an item on someone's wishlist;
// ownerId is then the person whose wishlist it is). Same table, same alerts, never mixed.
function CommentsSheet({ ownerId, ownerHandle = "", productId, productName, product = null, onClose, onCountChange, thread = "cabinet", onMakeNote = null }) {
  const [items, setItems]   = useState(null);
  const [people, setPeople] = useState({});
  const [text, setText]     = useState("");
  const [posting, setPosting] = useState(false);
  const listEnd = useRef(null), ta = useRef(null);
  const MAX = 500;

  const load = async () => {
    const { data, error } = await supabase.from("cabinet_comments")
      .select("id, author_id, body, created_at").eq("owner_id", ownerId).eq("product_id", productId).eq("thread", thread)
      .order("created_at", { ascending: true }).limit(200);
    if (error) { toastError("Couldn't load comments"); setItems([]); return; }
    const ids = [...new Set([ownerId, ...(data || []).map(c => c.author_id)].filter(Boolean))];
    if (ids.length) {
      const { data: ppl } = await supabase.from("profiles_public").select("id, username, display_name, avatar_url").in("id", ids);
      setPeople(Object.fromEntries((ppl || []).map(x => [x.id, x])));
    }
    setItems(data || []);
    onCountChange?.((data || []).length);
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { listEnd.current?.scrollIntoView({ block: "end" }); }, [items?.length]);

  const nearby = useMemo(() => [...[...(items || [])].reverse().map(c => people[c.author_id]), people[ownerId]].filter(Boolean), [items, people, ownerId]);
  const m = useMentions({ text, setText, max: MAX, taRef: ta, nearby });
  const me = m.me;

  const post = async () => {
    const body = text.trim().slice(0, MAX);
    if (!body || posting) return;
    setPosting(true);
    const { error } = await supabase.from("cabinet_comments").insert({ owner_id: ownerId, product_id: productId, body, thread });
    setPosting(false);
    if (error) { toastError("Couldn't post — try again"); return; }
    setText(""); m.reset();
    toast("Comment posted ✓");
    load();
  };

  const remove = async (id) => {
    const { error } = await supabase.from("cabinet_comments").delete().eq("id", id);
    if (error) { toastError("Couldn't delete — try again"); return; }
    toast("Comment deleted");
    load();
  };

  // You commented on your own item but meant to write your note: move the words over, then drop the comment.
  const [moving, setMoving] = useState(null);
  const makeNote = async (c) => {
    if (moving) return;
    setMoving(c.id);
    const ok = await onMakeNote(c.body.trim());
    if (ok === false) { setMoving(null); toastError("Couldn't save your note — try again"); return; }
    const { error } = await supabase.from("cabinet_comments").delete().eq("id", c.id);
    if (error) toastError("Saved as your note, but the comment is still here. Delete it below.");
    setMoving(null); load();
  };
  const myItem = !!me && ownerId === me;
  const askName = people[ownerId] ? firstName(people[ownerId].display_name || people[ownerId].username) : "";

  const composer = (
    <div>
      <MentionSuggestions suggestions={m.suggestions} pick={m.pick} />
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea ref={ta} value={text} {...m.inputProps}
          placeholder={myItem ? "Reply… @ to tag" : askName ? `Ask ${askName}… @ to tag` : "Add a comment… @ to tag"} rows={1} aria-label={myItem ? "Reply" : "Add a comment"}
          style={{ flex: 1, resize: "none", border: "1.5px solid #E5E0D8", borderRadius: 12, padding: "10px 12px", fontSize: 16, fontFamily: "'Jost', sans-serif", color: "#1A1A1A", background: "#FFF", maxHeight: 110, lineHeight: 1.4 }} />
        <button onMouseDown={e => e.preventDefault()} onClick={post} disabled={!text.trim() || posting}
          style={{ background: text.trim() ? "#1A1A1A" : "#D8D2CA", color: text.trim() ? "#FFF" : "#555", border: "none", borderRadius: 12, padding: "11px 16px", fontSize: 14, fontWeight: 500 }}>{posting ? "…" : myItem ? "Reply" : "Post"}</button>
      </div>
    </div>
  );

  return (
    <BottomSheet onClose={onClose} footer={composer} keepFooter padding="4px 20px 16px">
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, color: "#1A1A1A", marginBottom: 2 }}>Comments</div>
      <div style={{ marginBottom: thread === "wishlist" ? 10 : 16 }}><ProductRow product={product || { id: productId, name: productName }} bare lines={1} /></div>
      {thread === "wishlist" && <div style={{ display: "inline-block", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#B8005C", background: "#FCEAF3", borderRadius: 10, padding: "3px 8px", marginBottom: 16 }}><Heart filled size={11} /> On {ownerId === me ? "your" : `${firstName(people[ownerId]?.display_name || people[ownerId]?.username || "their")}'s`} wishlist</div>}
      {items === null
        ? [1, 2].map(i => <div key={i} className="skeleton" style={{ height: 44, marginBottom: 10 }} />)
        : items.length === 0
          ? <div style={{ textAlign: "center", padding: "24px 0", color: "#767676", fontSize: 13 }}>{myItem ? "No comments yet. When someone comments, it shows up here." : "No comments yet. Start the conversation."}</div>
          : items.map(c => {
              const a = people[c.author_id] || {};
              const name = a.display_name || a.username || "cabinet. user";
              const canDelete = me && (c.author_id === me || ownerId === me);
              return (
                <div key={c.id} style={{ display: "flex", gap: 10, marginBottom: 14 }}>
                  <div onClick={() => { onClose(); openProfile(c.author_id); }} style={{ cursor: "pointer" }}>
                    <Avatar avatarUrl={a.avatar_url} initials={name.slice(0, 2).toUpperCase()} size={32} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12 }}>
                      <span onClick={() => { onClose(); openProfile(c.author_id); }} style={{ fontWeight: 600, color: "#1A1A1A", cursor: "pointer" }}>{name}</span>
                      <span style={{ color: "#767676", fontFamily: "'DM Mono', monospace", fontSize: 10, marginLeft: 6 }}>{timeAgo(c.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 14, color: "#333", lineHeight: 1.5, marginTop: 2, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      <CommentBody body={c.body} onOpenUser={(username) => { onClose(); openProfile({ username }); }} />
                    </div>
                    {onMakeNote && myItem && c.author_id === me && c.body.trim().length <= NOTE_MAX && (
                      <button onClick={() => makeNote(c)} disabled={!!moving} style={{ display: "flex", alignItems: "center", gap: 7, minHeight: 44, margin: "8px 0 4px", borderRadius: 22, border: "1.5px solid #1A1A1A", background: "#FFF", padding: "0 16px", fontSize: 13, fontWeight: 600, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}><LineIcon size={15}>{ICON_PEN}</LineIcon>{moving === c.id ? "Moving…" : "Make this my note"}</button>
                    )}
                    {canDelete && <button onClick={() => remove(c.id)} style={{ background: "none", border: "none", padding: 0, marginTop: 4, fontSize: 10, color: "#C8A0A0", fontFamily: "'DM Mono', monospace", cursor: "pointer" }}>Delete</button>}
                  </div>
                </div>
              );
            })}
      <div ref={listEnd} />
    </BottomSheet>
  );
}

// ─── PEOPLE — browse everyone on cabinet without typing ──────────────────────
// Discover People (2026-12-11): ranked by cabinets_like_mine() — the same matching as onboarding's
// "Cabinets like yours" (featured founder, products in common, beauty DNA). Concerns never leave the DB.
const HAIR_SHORT = { "Fine / Straight": "fine, straight hair", "Wavy": "wavy hair", "Curly (3a–3c)": "curly hair", "Coily (4a–4c)": "coily hair", "Color-treated": "color-treated hair", "Natural / Protective styles": "natural hair" };
function likeYouLine(skin, hair) {
  const parts = [skin && `${skin} skin`, hair && (HAIR_SHORT[hair] || `${hair.toLowerCase()} hair`)].filter(Boolean);
  if (!parts.length) return "";
  const line = `${parts.join(" + ")} like you`;
  return line[0].toUpperCase() + line.slice(1);
}
function usePeople(currentUserId) {
  const [people, setPeople] = useState(null);
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc("cabinets_like_mine", { p_limit: 500 });
      if (error) console.warn("[people]", error.message);
      const list = (data || []).map(p => ({
        ...toUserCard({ id: p.user_id, username: p.username, display_name: p.display_name, avatar_url: p.avatar_url }),
        productCount: p.product_count, inCommon: p.in_common, thumbs: p.thumbs || [], isFollowingInitially: p.is_following,
        likeYou: likeYouLine(p.shared_skin, p.shared_hair),
        detail: p.in_common > 0 ? `${p.in_common} ${p.in_common === 1 ? "product" : "products"} in common` : (p.is_featured && p.featured_note) || (p.product_count > 0 ? `${p.product_count} ${p.product_count === 1 ? "product" : "products"} in their cabinet` : "New to cabinet."),
      }));
      if (!cancelled) setPeople(list);
    })();
    return () => { cancelled = true; };
  }, [currentUserId]);
  return people;
}

// People pill card: who, why they're like you, and a peek at their shelf
function PersonShelfCard({ person, isFollowing, onFollowToggle, index = 0 }) {
  return (
    <article className="fade-up" onClick={() => openProfile(person)} style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 10, marginBottom: 10, cursor: "pointer", animationDelay: `${index * 0.04}s`, opacity: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Avatar avatarUrl={person.avatarUrl} initials={person.avatar} size={38} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{person.handle}</div>
          {person.likeYou && <div style={{ fontSize: 11, color: "#8B6F47" }}>{person.likeYou}</div>}
          <div style={{ fontSize: 11, color: "#767676" }}>{person.detail}</div>
        </div>
        <button onClick={(e) => onFollowToggle(e, person.id, person.name)} aria-pressed={isFollowing} style={{ height: 34, minWidth: 86, padding: "0 14px", borderRadius: 17, fontSize: 13, fontWeight: 500, flexShrink: 0,
          border: isFollowing ? "1.5px solid #E5E0D8" : "none", background: isFollowing ? "#FFF" : "#1A140F", color: isFollowing ? "#1A1A1A" : "#FDFAF7" }}>{isFollowing ? "Following" : "Follow"}</button>
      </div>
      {person.thumbs.length > 0 && (
        <div aria-hidden="true" style={{ background: "#2C1810", borderRadius: 10, padding: "8px 8px 0" }}>
          <div style={{ display: "flex", gap: 6, alignItems: "flex-end", borderBottom: "3px solid #A67C52", padding: "0 4px 2px" }}>
            {person.thumbs.slice(0, 6).map((u, i) => (
              <span key={i} style={{ width: 34, height: 40, borderRadius: 6, background: "#FFF", overflow: "hidden", flexShrink: 0 }}>
                <img src={u} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
              </span>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function PersonCard({ person, isFollowing, onFollowToggle }) {
  return (
    <div onClick={() => openProfile(person)} style={{ width: 150, flexShrink: 0, background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      <Avatar avatarUrl={person.avatarUrl} initials={person.avatar} size={52} />
      <div style={{ textAlign: "center", minWidth: 0, width: "100%" }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{person.name}</div>
        <div style={{ fontSize: 10, color: "#AAA", fontFamily: "'DM Mono', monospace" }}>{person.productCount} {person.productCount === 1 ? "product" : "products"}</div>
      </div>
      <div style={{ display: "flex", gap: 4, height: 34 }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{ width: 34, height: 34, borderRadius: 8, background: "#F7F4F0", border: "1px solid #F0EDE8", overflow: "hidden" }}>
            {person.thumbs[i] && <img src={person.thumbs[i]} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain", background: "#FFF" }} />}
          </div>
        ))}
      </div>
      <button onClick={(e) => onFollowToggle(e, person.id, person.name)} style={{ width: "100%", background: isFollowing ? "#F0EDE8" : "#1A1A1A", color: isFollowing ? "#666" : "#FFF", border: "none", borderRadius: 20, padding: "6px 0", fontSize: 12, fontWeight: 500 }}>{isFollowing ? "Following" : "+ Follow"}</button>
    </div>
  );
}

function PeopleSection({ people, followedIds, onFollowToggle, full = false, onSeeAll }) {
  if (people && people.length === 0) return full ? <div style={{ textAlign: "center", padding: "40px 0", color: "#BBB", fontSize: 13 }}>No one else here yet — invite a friend.</div> : null;
  return (
    <div style={{ paddingTop: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <SectionLabel>{full ? "Cabinets like yours" : "People on cabinet."}</SectionLabel>
        {!full && onSeeAll && people?.length > 2 && <button onClick={onSeeAll} style={{ background: "none", border: "none", color: "#C8B8A2", fontSize: 11, fontFamily: "'DM Mono', monospace", letterSpacing: "0.05em", marginBottom: 12, cursor: "pointer" }}>SEE ALL →</button>}
      </div>
      {people === null
        ? (full ? [1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 120, borderRadius: 16, marginBottom: 10 }} />)
                : <div style={{ display: "flex", gap: 10 }}>{[1, 2].map(i => <div key={i} className="skeleton" style={{ width: 150, height: 190, borderRadius: 16 }} />)}</div>)
        : full
          ? people.map((u, i) => <PersonShelfCard key={u.id} person={u} index={i} isFollowing={followedIds.has(u.id)} onFollowToggle={onFollowToggle} />)
          : <div style={{ display: "flex", gap: 10, overflowX: "auto", margin: "0 -16px", padding: "0 16px 4px" }}>
              {people.map(u => <PersonCard key={u.id} person={u} isFollowing={followedIds.has(u.id)} onFollowToggle={onFollowToggle} />)}
            </div>}
    </div>
  );
}

// ─── USER PROFILE VIEW ───────────────────────────────────────────────────────
// Beauty DNA side by side: what you both have (same green check as the products you share), then what's theirs alone
function DnaSplit({ dna, me, name }) {
  if (!dna) return null;
  const word = (list, v) => list.find(x => x[1] === v)?.[0];
  const tone = word(UNDERTONES, dna.undertone), thick = word(HAIR_THICKNESS, dna.hair_thickness), curl = (dna.hair_subtype || "").toUpperCase();
  const both = [], theirs = [];
  const put = (same, t) => (same ? both : theirs).push(t);
  if (realSkin(dna.skin_type)) put(realSkin(me?.skinType) === dna.skin_type, `${dna.skin_type} skin`);
  if (tone) put(realTone(me?.undertone) === dna.undertone, `${tone} undertone`);
  if (dna.hair_type) {
    const sameType = me?.hairType === dna.hair_type;
    const sameThick = !thick || me?.hairThickness === dna.hair_thickness, sameCurl = !curl || (me?.hairSubtype || "").toUpperCase() === curl;
    const full = [thick, thick ? dna.hair_type.toLowerCase() : dna.hair_type, curl].filter(Boolean).join(" ") + " hair";
    if (!sameType || (sameThick && sameCurl)) put(sameType, full);
    else {   // same type, different details: only claim the part that matches
      both.push(`${dna.hair_type} hair`);
      const diff = [!sameThick && `${thick} strands`, !sameCurl && `${curl} curl pattern`].filter(Boolean);
      theirs.push(...diff);
    }
  }
  if (!both.length && !theirs.length) return null;
  const col = (head, list, shared) => list.length > 0 && (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 13, lineHeight: 1.4, color: "#6B6560", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{head}</div>
      {list.map(t => (
        <div key={t} style={{ display: "flex", alignItems: "flex-start", gap: 7, marginTop: 4, fontSize: 15, lineHeight: 1.35, fontWeight: shared ? 500 : 400, color: "#1A1A1A" }}>
          {shared && <span aria-hidden="true" style={{ width: 18, height: 18, marginTop: 1, borderRadius: 9, flexShrink: 0, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", background: "#E8F3EC", border: "1px solid #9DBFA6" }}><CheckMark size={10} color="#1F5C38" /></span>}
          <span>{t}</span>
        </div>
      ))}
    </div>
  );
  return <div style={{ display: "flex", gap: 16, margin: "0 0 8px" }}>{col("You both have", both, true)}{both.length > 0 && theirs.length > 0 && <div style={{ width: 1, background: "#E5E0D8", flexShrink: 0 }} />}{col(`${name} has`, theirs, false)}</div>;
}
// "10 products in common": tap it and the grid below shows just those
function CommonLine({ items, on, onToggle }) {
  if (!items.length) return null;
  const pics = [...items].sort((a, b) => (b.image_url ? 1 : 0) - (a.image_url ? 1 : 0)).slice(0, 3);
  return (
    <button onClick={onToggle} aria-pressed={on} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, padding: 0, background: "none", border: "none", textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif" }}>
      <span aria-hidden="true" style={{ display: "flex" }}>{pics.map((p, i) => <ProductThumb key={itemKey(p)} product={p} width={32} height={32} radius={16} fontSize={14} style={{ marginLeft: i ? -9 : 0, border: "1px solid #E5E0D8", boxSizing: "border-box" }} />)}</span>
      <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500, color: "#1A1A1A" }}>{items.length} {items.length === 1 ? "product" : "products"} in common</span>
      <span style={{ fontSize: 14, color: "#6B6560" }}>{on ? "Show all" : "See them"}</span>
    </button>
  );
}

// ─── FOLLOWERS / FOLLOWING (Dec 17, F42) ─────────────────────────────────────
// Tap a profile's counts → this list, sorted by most in common with you (products, then brands).
// "In common" is counted in the database only for cabinets you're allowed to see.
function inCommonLine(r) {
  const total = r.in_products + r.in_brands;
  if (!total) return "";
  if (r.in_products > 0) {
    const parts = [`${r.in_products} ${r.in_products === 1 ? "product" : "products"}`];
    if (r.in_brands > 0) parts.push(`${r.in_brands} ${r.in_brands === 1 ? "brand" : "brands"}`);
    return `${total} in common · ${parts.join(", ")}`;
  }
  const more = r.in_brands > (r.top_brands || []).length ? ` +${r.in_brands - r.top_brands.length}` : "";
  return `${total} in common · ${(r.top_brands || []).join(", ")}${more}`;
}

function FollowListSheet({ userId, handle, initialTab = "followers", counts = {}, onClose }) {
  const [tab, setTab] = useState(initialTab);
  const [lists, setLists] = useState({});
  const [me, setMe] = useState(null);
  const [mine, setMine] = useState({});   // my follow state per person, so taps flip instantly
  const [busy, setBusy] = useState({});
  useEffect(() => { myId().then(setMe); }, []);
  useEffect(() => {
    if (lists[tab]) return;
    let live = true;
    supabase.rpc("follow_list", { p_user: userId, p_kind: tab }).then(({ data, error }) => {
      if (error) console.warn("[follow_list]", error.message);
      if (!live) return;
      setLists(l => ({ ...l, [tab]: data || [] }));
      setMine(m => { const n = { ...m }; (data || []).forEach(r => { if (!(r.user_id in n)) n[r.user_id] = r.i_follow; }); return n; });
    });
    return () => { live = false; };
  }, [tab, userId]);
  useEffect(() => {   // close on back-swipe
    window.history.pushState({ cabinetFollowList: userId }, "");
    const pop = () => onClose();
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const close = () => window.history.back();
  const toggle = async (r) => {
    if (!me || busy[r.user_id]) return;
    const next = !mine[r.user_id];
    setBusy(b => ({ ...b, [r.user_id]: true }));
    setMine(m => ({ ...m, [r.user_id]: next }));
    const { error } = next
      ? await supabase.from("follows").insert({ follower_id: me, following_id: r.user_id })
      : await supabase.from("follows").delete().eq("follower_id", me).eq("following_id", r.user_id);
    setBusy(b => ({ ...b, [r.user_id]: false }));
    if (error && !(next && error.code === "23505")) { setMine(m => ({ ...m, [r.user_id]: !next })); toastError(next ? "Couldn't follow — try again" : "Couldn't unfollow — try again"); return; }
    followsChanged();
    toast(next ? `Following ${r.display_name?.split(" ")[0] || r.username} ✓` : `Unfollowed ${r.display_name?.split(" ")[0] || r.username}`);
  };
  const rows = lists[tab];
  const tabBtn = (id, label) => (
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      style={{ flex: 1, height: 46, border: "none", borderBottom: `2px solid ${tab === id ? "#1A1A1A" : "transparent"}`, marginBottom: -1, background: "none", fontSize: 14, fontWeight: tab === id ? 600 : 400, color: tab === id ? "#1A1A1A" : "#767676", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>{label}</button>
  );
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 95, background: "#F7F5F2", display: "flex", flexDirection: "column", maxWidth: 480, margin: "0 auto", animation: "slideUp 0.3s cubic-bezier(0.25,0.46,0.45,0.94)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 12px 4px", flexShrink: 0 }}>
        <button onClick={close} aria-label="Back" style={{ width: 44, height: 44, border: "none", background: "none", fontSize: 20, color: "#1A1A1A", cursor: "pointer" }}>←</button>
        <div style={{ fontSize: 16, fontWeight: 600, color: "#1A1A1A" }}>{handle}</div>
      </div>
      <div role="tablist" style={{ display: "flex", padding: "0 16px", borderBottom: "1px solid #EDE9E3", flexShrink: 0 }}>
        {tabBtn("followers", `${counts.followers ?? ""} followers`.trim())}
        {tabBtn("following", `${counts.following ?? ""} following`.trim())}
      </div>
      <div style={{ flex: 1, overflowY: "auto", paddingBottom: 32 }}>
        {!rows ? (
          <div style={{ padding: 16 }}>{[1, 2, 3, 4].map(i => <div key={i} className="skeleton" style={{ height: 52, borderRadius: 12, marginBottom: 10 }} />)}</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "48px 32px", textAlign: "center", fontSize: 14, color: "#767676" }}>{tab === "followers" ? "No followers yet." : "Not following anyone yet."}</div>
        ) : (
          <>
            <div style={{ padding: "14px 20px 6px", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#767676" }}>Most in common with you</div>
            {rows.map(r => {
              const isMe = r.user_id === me;
              const name = r.display_name || r.username;
              const line = isMe ? "You" : inCommonLine(r);
              const on = !!mine[r.user_id];
              return (
                <div key={r.user_id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 20px" }}>
                  <button onClick={() => { if (isMe) return; onClose(); openProfile(r.user_id); }} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", padding: 0, textAlign: "left", cursor: isMe ? "default" : "pointer" }}>
                    <Avatar avatarUrl={r.avatar_url} initials={(name || "?").split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0, 2).toUpperCase()} size={44} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
                      {line && <span style={{ display: "block", fontSize: 12, marginTop: 2, color: isMe ? "#767676" : "#8B6F47", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{line}</span>}
                    </span>
                  </button>
                  {!isMe && (
                    <button onClick={() => toggle(r)} aria-pressed={on}
                      style={{ height: 36, minWidth: 96, padding: "0 14px", borderRadius: 18, border: on ? "1.5px solid #D4CABF" : "none", background: on ? "#FFF" : "#1A1A1A", color: on ? "#1A1A1A" : "#FFF", fontSize: 13, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer", flexShrink: 0 }}>
                      {on ? "Following" : "Follow"}
                    </button>
                  )}
                </div>
              );
            })}
          </>
        )}
        <button onClick={() => { onClose(); appActions.openPeople?.(); }} style={{ margin: "20px 16px 0", width: "calc(100% - 32px)", padding: 16, borderRadius: 14, background: "#FFF", border: "1.5px solid #EDE9E3", display: "flex", alignItems: "center", gap: 12, textAlign: "left", cursor: "pointer" }}>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 500, color: "#1A1A1A" }}>Cabinets like yours</span>
            <span style={{ display: "block", fontSize: 12, color: "#767676", marginTop: 2 }}>People who love the brands you love</span>
          </span>
          <span aria-hidden="true" style={{ fontSize: 16, color: "#1A1A1A" }}>›</span>
        </button>
      </div>
    </div>
  );
}

// "Followed by kia, lauren and 4 others you follow" — taps open their followers list.
function FollowedByRow({ userId, onOpen }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let live = true;
    supabase.rpc("followed_by_people_i_follow", { p_user: userId }).then(({ data }) => { if (live) setD(data?.[0] || null); });
    return () => { live = false; };
  }, [userId]);
  if (!d || !d.total) return null;
  const names = d.names || [], rest = d.total - 1;
  return (
    <button onClick={onOpen} style={{ display: "block", width: "100%", minHeight: 40, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontFamily: "'Jost', sans-serif", fontSize: 14, color: "#6B6560", ...oneLine }}>
      Followed by <span style={{ color: "#1A1A1A" }}>{names[0]}</span>{rest > 0 ? ` and ${rest} ${rest === 1 ? "other" : "others"} you follow` : ""}
    </button>
  );
}

function UserProfileView({ user, onBack, currentUserId, onFollowChange, onAddProduct, ownedIds = new Set(), initialProductId = null, initialOpenComments = false, me = null }) {
  const [commentsFor, setCommentsFor]         = useState(initialOpenComments ? initialProductId : null);   // opened from an @mention: open that thread once
  const [tab, setTab]                         = useState("cabinet");
  const [dna, setDna]                         = useState(null);   // their public Beauty DNA (profiles_public)
  useEffect(() => {
    if (!user.id) return;
    supabase.from("profiles_public").select("bio, skin_type, undertone, hair_type, hair_subtype, hair_thickness").eq("id", user.id).maybeSingle()
      .then(({ data, error }) => { if (error) console.warn("[their dna]", error.message); else setDna(data || null); });
  }, [user.id]);
  const [following, setFollowing]             = useState(null);   // null = still checking, so we never show a wrong "Follow"
  const [followerCount, setFollowerCount]     = useState(user.followers || 0);
  const [followingCount, setFollowingCount]   = useState(user.following || 0);
  const [followList, setFollowList]           = useState(null);   // "followers" | "following" when the list is open
  // Always read the counts fresh: some entry points (Discover People cards, Feed, comments) build the
  // user without them, which showed 0 followers / 0 following (Dec 17).
  useEffect(() => {
    if (!user.id) return;
    supabase.from("profiles_public").select("follower_count, following_count").eq("id", user.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) { console.warn("[their counts]", error.message); return; }
        if (data) { setFollowerCount(data.follower_count || 0); setFollowingCount(data.following_count || 0); }
      });
  }, [user.id]);
  const [loadingFollow, setLoadingFollow]     = useState(false);
  const [products, setProducts]               = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [wishItem, setWishItem]               = useState(null);
  const [onlyBoth, setOnlyBoth]               = useState(false);   // "10 products in common" tapped
  const bothHave = products.filter((p, i) => p.status !== "discontinued" && ownedIds.has(p.id) && products.findIndex(x => x.id === p.id && x.status !== "discontinued") === i);

  // Check if current user already follows this user
  useEffect(() => {
    if (!currentUserId || !user.id) return;
    supabase
      .from("follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("follower_id", currentUserId)
      .eq("following_id", user.id)
      .then(({ count, error }) => {
        if (error) { console.warn("[checkFollow]", error.message); setFollowing(false); }
        else setFollowing(count > 0);
      });
  }, [currentUserId, user.id]);

  // Fetch this user's products
  useEffect(() => {
    async function fetchProducts() {
      const { data, error } = await supabase
        .from("user_products")
        .select(`
          id, status, notes, shade, shade_hex,
          products (
            id, name, price_usd, image_url,
            product_lines ( name, category, brands ( name ) )
          )
        `)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });   // whole cabinet: a 50-row cap cut off big cabinets (Dec 17)

      if (error) console.warn("[UserProfileView fetchProducts]", error.message);

      const mapped = (data || []).filter(row => row.products).map(row => {
        const pl  = row.products.product_lines;
        const cat = pl?.category || "other";
        return {
          id:        row.products.id,
          user_product_id: row.id,
          name:      pl?.name || row.products.name || "",
          brand:     pl?.brands?.name || "",
          category:  cat,
          price:     row.products.price_usd ? `$${row.products.price_usd}` : "",
          image_url: row.products.image_url || null,
          status:    row.status || "using",
          note:      row.notes || "",
          shade:     row.shade || "",
          shadeHex:  row.shade_hex || "",
          color:     categoryColor(cat),
          emoji:     categoryEmoji(cat),
        };
      });
      setProducts(mapped);
      setLoadingProducts(false);
      if (initialProductId) {
        const hit = mapped.find(p => p.id === initialProductId);
        if (hit) setSelectedProduct(hit);
        else toast("That product isn't in their cabinet anymore");
      }
    }
    fetchProducts();
  }, [user.id]);

  // Optimistic: flip the button right away, save in the background, undo if the save fails
  const handleFollowToggle = async () => {
    if (!currentUserId || loadingFollow || following === null) return;
    const first = (user.name || "").split(" ")[0] || "them";
    const next = !following;
    setLoadingFollow(true);
    setFollowing(next);
    setFollowerCount(c => Math.max(0, c + (next ? 1 : -1)));
    const { error } = next
      ? await supabase.from("follows").insert({ follower_id: currentUserId, following_id: user.id })
      : await supabase.from("follows").delete().eq("follower_id", currentUserId).eq("following_id", user.id);
    setLoadingFollow(false);
    if (error && !(next && error.code === "23505")) {
      setFollowing(!next);
      setFollowerCount(c => Math.max(0, c + (next ? -1 : 1)));
      toastError(next ? "Couldn't follow — try again" : "Couldn't unfollow — try again");
      return;
    }
    followsChanged();
    onFollowChange?.(user.id, next);
    toast(next ? `Following ${first} ✓` : `Unfollowed ${first}`);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "#F7F5F2", display: "flex", flexDirection: "column", maxWidth: 480, margin: "0 auto", animation: "slideUp 0.35s cubic-bezier(0.25,0.46,0.45,0.94)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 20px", background: "rgba(247,245,242,0.96)", backdropFilter: "blur(12px)", borderBottom: "1px solid #EDE9E3", flexShrink: 0 }}>
        <button onClick={onBack} style={{ background: "#F0EDE8", border: "none", borderRadius: "50%", width: 36, height: 36, fontSize: 18, color: "#666", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>←</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, fontWeight: 600, color: "#1A1A1A", lineHeight: 1.1 }}>{user.name}</div>
          <div style={{ fontSize: 11, color: "#AAA", fontFamily: "'DM Mono', monospace" }}>{user.handle}</div>
        </div>
        <button onClick={() => shareLink({ handle: user.handle, title: user.name, text: `${user.name}'s cabinet on cabinet.` })} aria-label="Share this cabinet" style={{ background: "#F0EDE8", border: "none", borderRadius: "50%", width: 36, height: 36, fontSize: 15, color: "#666", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="#555" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 12V3M6.500 6L10 2.500 13.500 6M4 10v6.500h12V10" /></svg></button>
        <button onClick={handleFollowToggle} disabled={following === null} aria-pressed={!!following} style={{ background: following ? "#F0EDE8" : "#1A1A1A", border: "none", borderRadius: 20, padding: "8px 18px", fontSize: 13, fontWeight: 500, color: following ? "#666" : "#FFF", transition: "all 0.2s", flexShrink: 0, opacity: following === null ? 0.4 : 1, minWidth: 92 }}>
          {following === null ? "·····" : following ? "Following" : "Follow"}
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", paddingBottom: "calc(100px + env(safe-area-inset-bottom))" }}>
        <div style={{ padding: "24px 20px 0" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 16 }}>
            <Avatar avatarUrl={user.avatarUrl} initials={user.avatar} size={64} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, color: "#888", lineHeight: 1.5, marginBottom: 12 }}>{user.bio || dna?.bio}</div>
              <div style={{ display: "flex", gap: 20 }}>
                {[
                  { label: "products",  val: loadingProducts ? "—" : products.filter(p => p.status !== "discontinued").length },   // current products, same as Discover and your own cabinet
                  { label: "followers", val: followerCount.toLocaleString(), open: "followers" },
                  { label: "following", val: followingCount.toLocaleString(), open: "following" }
                ].map(s => {
                  const inner = (<>
                    <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, color: "#1A1A1A", lineHeight: 1, fontVariantNumeric: "lining-nums" }}>{s.val}</div>
                    <div style={{ fontSize: 10, color: "#AAA", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>{s.label}</div>
                  </>);
                  return s.open
                    ? <button key={s.label} onClick={() => setFollowList(s.open)} aria-label={`See ${s.val} ${s.label}`} style={statButton}>{inner}</button>
                    : <div key={s.label}>{inner}</div>;
                })}
              </div>
            </div>
          </div>
          <DnaSplit dna={dna} me={me} name={(user.name || "").split(" ")[0] || "This person"} />
          <CommonLine items={bothHave} on={onlyBoth} onToggle={() => { setTab("cabinet"); setOnlyBoth(v => !v); }} />
          {following === false && <FollowedByRow userId={user.id} onOpen={() => setFollowList("followers")} />}
          <div style={{ display: "flex", gap: 0, borderBottom: "1.5px solid #EDE9E3", marginBottom: 20 }}>
            {[{ id: "cabinet", label: "Cabinet" }, { id: "wishlist", label: "Wishlist" }, { id: "posts", label: "Posts" }].map(t => (
              <button key={t.id} onClick={() => setTab(t.id)} style={{ flex: 1, background: "none", border: "none", minHeight: 44, padding: 0, fontSize: 14, fontWeight: tab === t.id ? 500 : 400, color: tab === t.id ? "#1A1A1A" : "#767676", borderBottom: tab === t.id ? "2px solid #1A1A1A" : "2px solid transparent", marginBottom: -1.5, transition: "all 0.2s", cursor: "pointer" }}>{t.id === "wishlist" && <svg width="13" height="13" viewBox="0 0 24 24" fill="#D4006A" aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-1px" }}><path d="M12 21C5 15.500 2 12 2 8a5.500 5.500 0 0 1 10-3 5.500 5.500 0 0 1 10 3c0 4-3 7.500-10 13z" /></svg>}{t.label}</button>
            ))}
          </div>
        </div>

        {tab === "cabinet" && (
          loadingProducts
            ? <div style={{ textAlign: "center", padding: "48px 0", color: "#CCC", fontFamily: "'DM Mono', monospace", fontSize: 11, letterSpacing: "0.08em" }}>loading cabinet…</div>
            : <CabinetBrowse key={onlyBoth ? "both" : "all"} categories={CATEGORIES} style={{ marginTop: -12 }} products={onlyBoth ? bothHave : products}>{(list) => <CabinetGrid products={list} onProductClick={setSelectedProduct} isOwn={false} ownedIds={ownedIds} />}</CabinetBrowse>
        )}
        {tab === "wishlist" && <WishlistGrid userId={user.id} theirName={(user.name || "").split(" ")[0] || "They"} onOpen={setWishItem} ownedIds={ownedIds} />}
        {tab === "posts" && <PostsList userId={user.id} theirName={(user.name || "").split(" ")[0] || "they"} />}
      </div>
      {wishItem && <WishlistItemSheet item={wishItem} wisherId={user.id} listOwnerName={user.name} onClose={() => setWishItem(null)} onAddProduct={onAddProduct} ownedIds={ownedIds} />}
      {selectedProduct && <ProductDetailModal product={selectedProduct} onClose={() => { setSelectedProduct(null); setCommentsFor(null); }} openComments={commentsFor === selectedProduct.id} isOwn={false} owned={ownedIds.hasShade ? ownedIds.hasShade(selectedProduct.id, selectedProduct.shade) : ownedIds.has(selectedProduct.id)} onAdd={(p) => onAddProduct?.({ ...p, user_product_id: undefined, addedFrom: user.id })} ownerName={user.name} ownerId={user.id} ownerHandle={user.handle} />}
      {followList && <FollowListSheet userId={user.id} handle={user.handle} initialTab={followList} counts={{ followers: followerCount, following: followingCount }} onClose={() => setFollowList(null)} />}
    </div>
  );
}

// ─── DISCOVER TAB ─────────────────────────────────────────────────────────────
// ─── PROMPTS IN DISCOVER ──────────────────────────────────────────────────────
// The Feed is home for the live prompt; Discover is where you find it again, plus every past prompt.
function PromptAvatars({ list, people }) {
  return (
    <span style={{ display: "inline-flex" }}>
      {list.slice(0, 3).map((a, i) => { const p = people[a.user_id]; return (
        <span key={a.id} style={{ marginLeft: i ? -6 : 0, borderRadius: "50%", border: "2px solid #FFF", display: "inline-flex" }}>
          <Avatar avatarUrl={p?.avatar_url} initials={(p?.display_name || p?.username || "C").slice(0, 2).toUpperCase()} size={20} />
        </span>); })}
    </span>
  );
}
function DiscoverPromptRow({ prompt, data, me, onOpen, onAnswer }) {
  const list = answersFor(data.answers, prompt.id);
  const mine = list.some(a => a.user_id === me);
  const others = list.filter(a => a.user_id !== me && data.people[a.user_id]);
  const names = others.slice(0, 2).map(a => data.people[a.user_id]?.username).filter(Boolean);
  const line = others.length ? `${names.join(", ")}${others.length > names.length ? " + more" : ""} answered` : "Be one of the first";
  return (
    <div onClick={onOpen} style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: 14, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 600, lineHeight: 1.12, color: "#1A1A1A" }}>{prompt.question}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
          {others.length > 0 && <PromptAvatars list={others} people={data.people} />}
          <span style={{ fontSize: 12, color: "#888", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{line}</span>
        </div>
      </div>
      <button onClick={(e) => { e.stopPropagation(); mine ? onOpen() : onAnswer(); }} style={{ height: 36, padding: "0 16px", borderRadius: 18, flexShrink: 0, fontSize: 13, fontWeight: 500,
        background: mine ? "#FFF" : "#1A1A1A", color: mine ? "#1A1A1A" : "#FFF", border: mine ? "1.5px solid #E5E0D8" : "none" }}>{mine ? "Answered ✓" : "Answer"}</button>
    </div>
  );
}
function PromptsView({ data, me, onOpen, onAnswer }) {
  if (!data.prompts) return <div style={{ padding: "40px 0", textAlign: "center", color: "#AAA", fontSize: 13 }}>Loading prompts…</div>;
  const weekly = data.prompts.filter(p => !p.is_evergreen);
  const live = weekly[0] || data.prompts.find(p => p.is_evergreen);
  const past = [...weekly.slice(1), ...data.prompts.filter(p => p.is_evergreen && p !== live)];
  const mineFor = (p) => answersFor(data.answers, p.id).find(a => a.user_id === me);
  const label = { fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#888" };
  const liveMine = live && mineFor(live);
  return (
    <div style={{ paddingTop: 6 }}>
      {live && (
        <div onClick={() => onOpen(live)} style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 18, padding: 16, cursor: "pointer" }}>
          <div style={{ ...label, color: "#8B6F47" }}>{live.is_evergreen ? "Start here" : "This week's prompt"}</div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 23, fontWeight: 600, lineHeight: 1.1, marginTop: 8, color: "#1A1A1A" }}>{live.question}</div>
          {liveMine ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, background: "#F7F4F0", borderRadius: 12, padding: 10 }}>
              {liveMine.product_ids[0] && data.products[liveMine.product_ids[0]] && <ProductThumb product={data.products[liveMine.product_ids[0]]} width={34} height={42} radius={7} fontSize={14} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 9, color: "#8B6F47" }}>YOU ANSWERED</div>
                <div style={{ fontSize: 13, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{liveMine.product_ids.map(id => data.products[id]?.name).filter(Boolean).join(", ")}</div>
              </div>
              <button onClick={(e) => { e.stopPropagation(); onAnswer(live); }} style={{ background: "none", border: "none", color: "#8B6F47", fontSize: 12, padding: 4 }}>Edit</button>
            </div>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); onAnswer(live); }} style={{ marginTop: 12, width: "100%", height: 44, borderRadius: 12, background: "#1A1A1A", color: "#FFF", border: "none", fontSize: 14, fontWeight: 500 }}>Answer</button>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
            {answersFor(data.answers, live.id).some(a => a.user_id !== me) && <PromptAvatars list={answersFor(data.answers, live.id).filter(a => a.user_id !== me)} people={data.people} />}
            <span style={{ fontSize: 12, color: "#888" }}>See what people picked</span>
            <span style={{ marginLeft: "auto", color: "#C8B8A2" }}>›</span>
          </div>
        </div>
      )}
      {past.length > 0 && <div style={{ ...label, margin: "24px 0 4px" }}>Past prompts</div>}
      {past.map(p => {
        const list = answersFor(data.answers, p.id);
        const thumbs = [...new Set(list.flatMap(a => a.product_ids))].map(id => data.products[id]).filter(Boolean).slice(0, 2);
        const when = p.is_evergreen ? "Anytime" : new Date(p.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const count = list.length >= SHOW_COUNT_AT ? `${list.length} answers` : mineFor(p) ? "You answered" : "Be one of the first";
        return (
          <button key={p.id} onClick={() => onOpen(p)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "13px 0", border: "none", borderBottom: "0.5px solid #EDE9E3", background: "none", textAlign: "left", fontFamily: "'Jost', sans-serif" }}>
            <span style={{ display: "flex", width: 50, flexShrink: 0 }}>
              {thumbs.length ? thumbs.map((t, i) => <span key={t.id} style={{ marginLeft: i ? -14 : 0 }}><ProductThumb product={t} width={32} height={40} radius={7} fontSize={13} style={{ border: "1px solid #EDE9E3" }} /></span>)
                : <span style={{ width: 32, height: 40, borderRadius: 7, background: "#F5EEE4", display: "flex", alignItems: "center", justifyContent: "center", color: "#C8B8A2", fontSize: 14 }}>?</span>}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, lineHeight: 1.25, color: "#1A1A1A" }}>{p.question}</span>
              <span style={{ display: "block", fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#999", marginTop: 3 }}>{when} · {count}</span>
            </span>
            <span style={{ color: "#C8B8A2" }}>›</span>
          </button>
        );
      })}
      {past.length > 0 && <div style={{ fontSize: 12, color: "#999", marginTop: 14, textAlign: "center" }}>You can still answer any of these.</div>}
    </div>
  );
}

function DiscoverTab({ myProducts = [], onAddProduct, currentUserId, onFollowChange, followVersion = 0 , initialFilter = "all" }) {
  const [query, setQuery]                 = useState("");
  const [activeFilter, setActiveFilter]   = useState(initialFilter);   // "people" when opened from "See cabinets like yours"
  useEffect(() => { if (activeFilter === "prompts") logEvent("prompts_pill_opened", { via: "discover" }); }, [activeFilter]);
  const [activeCategory, setActiveCategory] = useState(null);
  const [addedIds, setAddedIds]           = useState(new Set(myProducts.map(p => p.id)));
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [followedIds, setFollowedIds]     = useState(new Set());
  const [searchFocused, setSearchFocused] = useState(false);
  const inputRef = useRef(null);
  const dismissKeyboard = () => { if (document.activeElement === inputRef.current) inputRef.current.blur(); };

  // Load existing follows on mount, and again whenever a follow changes anywhere in the app
  const pendingFollows = useRef(new Set());   // ids with a save in flight — ignore repeat taps
  useEffect(() => {
    if (!currentUserId) return;
    let alive = true;
    const load = () => supabase.from("follows").select("following_id").eq("follower_id", currentUserId)
      .then(({ data }) => {
        if (alive && data && pendingFollows.current.size === 0) setFollowedIds(new Set(data.map(r => r.following_id)));
      });
    load();
    window.addEventListener("cabinet:follows", load);
    return () => { alive = false; window.removeEventListener("cabinet:follows", load); };
  }, [currentUserId, followVersion]);
  const people = usePeople(currentUserId);
  const promptData = usePrompts(currentUserId);
  const [promptSheet, setPromptSheet] = useState(null);   // prompt id
  const [answering, setAnswering]     = useState(null);   // prompt object
  const livePrompt = promptData.prompts?.find(p => !p.is_evergreen) || promptData.prompts?.find(p => p.is_evergreen) || null;
  const discoverOwned = new Set(myProducts.filter(p => p.status !== "discontinued").map(p => p.id));

  // Optimistic: flip the button right away, save in the background, undo if the save fails
  const handleFollowFromRow = async (e, userId, personName = "") => {
    e.stopPropagation();
    if (!currentUserId || pendingFollows.current.has(userId)) return;
    const next = !followedIds.has(userId);
    const first = (personName || userResults.find(u => u.id === userId)?.name || "").split(" ")[0] || "them";
    const setOn = (on) => setFollowedIds(prev => { const s = new Set(prev); on ? s.add(userId) : s.delete(userId); return s; });
    pendingFollows.current.add(userId);
    setOn(next);
    const { error } = next
      ? await supabase.from("follows").insert({ follower_id: currentUserId, following_id: userId })
      : await supabase.from("follows").delete().eq("follower_id", currentUserId).eq("following_id", userId);
    pendingFollows.current.delete(userId);
    if (error && !(next && error.code === "23505")) {
      setOn(!next);
      toastError(next ? "Couldn't follow — try again" : "Couldn't unfollow — try again");
      return;
    }
    onFollowChange?.(next ? 1 : -1);
    toast(next ? `Following ${first} ✓` : `Unfollowed ${first}`);
    followsChanged();
  };

  const found = useProductSearch(query);
  const { results: productResults, searching } = found;
  const browse = useCatalog({ category: activeCategory });

  useEffect(() => { setAddedIds(new Set(myProducts.map(p => p.id))); }, [myProducts]);

  const handleTopicTap = (cat) => { setQuery(""); setActiveCategory(cat.id); };
  const handleUserTap = async (user) => {
    openProfile(user);
  };
  const clearCategory  = () => { setActiveCategory(null); };
  const handleAdd      = (product) => { setAddedIds(prev => new Set([...prev, product.id])); onAddProduct?.(product); };

  const q = query.toLowerCase().trim();
  const [userResults, setUserResults] = useState([]);

  useEffect(() => {
    if (q.length < 1) { setUserResults([]); return; }
    const timer = setTimeout(async () => {
      // ✅ SECURITY FIX: reads profiles_public instead of profiles
      // Only safe, non-sensitive fields are exposed through this view.
      let userQuery = supabase
        .from("profiles_public")
        .select("id, username, display_name, avatar_url, bio, follower_count, following_count")
        .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
        .limit(8);
      if (currentUserId) userQuery = userQuery.neq("id", currentUserId);
      const { data, error } = await userQuery;
      if (error) { console.warn("[DiscoverTab] user search:", error.message); return; }
      setUserResults((data || []).map(p => ({
        id:          p.id,
        name:        p.display_name || p.username || "cabinet. user",
        handle:      p.username ? "@" + p.username : "@user",
        avatar:      (p.display_name || p.username || "CB").split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0,2).toUpperCase(),
        avatarUrl:   p.avatar_url || null,
        avatarColor: stringToColor(p.id),
        bio:         p.bio || "",
        followers: p.follower_count || 0, following: p.following_count || 0, products: [], cabinetTheme: CABINET_THEMES[0], posts: [],
      })));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  const topicResults = q.length > 0 ? CATEGORIES.filter(c => c.label.toLowerCase().includes(q)) : [];
  const hasResults   = userResults.length > 0 || productResults.length > 0 || topicResults.length > 0;
  const showPeople   = activeFilter === "all" || activeFilter === "people";
  const showProducts = activeFilter === "all" || activeFilter === "products";
  const showTopics   = activeFilter === "all" || activeFilter === "topics";


  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ padding: (searchFocused || query.length > 0) ? "10px 16px 0" : "20px 16px 0", background: "#F7F5F2", flexShrink: 0, transition: "padding 0.22s ease" }}>
        {/* Title collapses while searching so results get the space above the keyboard */}
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A", overflow: "hidden", transition: "max-height 0.22s ease, opacity 0.18s ease, margin 0.22s ease",
          maxHeight: (searchFocused || query.length > 0) ? 0 : 40, opacity: (searchFocused || query.length > 0) ? 0 : 1, marginBottom: (searchFocused || query.length > 0) ? 0 : 14 }}>Discover</div>
        <div style={{ position: "relative", marginBottom: 12 }}>
          <span style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="4.5" stroke="#C8B8A2" strokeWidth="1.5"/><path d="M11 11L14 14" stroke="#C8B8A2" strokeWidth="1.5" strokeLinecap="round"/></svg>
          </span>
          <input ref={inputRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Products, people, categories…"
            type="search" enterKeyHint="search" autoCorrect="off" autoCapitalize="none" spellCheck={false}
            onKeyDown={e => { if (e.key === "Enter") dismissKeyboard(); }}
            style={{ width: "100%", padding: "11px 40px 11px 40px", background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 14, fontSize: 16, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", boxShadow: "0 2px 8px rgba(0,0,0,0.04)", transition: "border-color 0.2s", WebkitAppearance: "none" }}
            onFocus={e => { e.target.style.borderColor = "#C8B8A2"; setSearchFocused(true); }}
            onBlur={e => { e.target.style.borderColor = "#EDE9E3"; setSearchFocused(false); }} />
          {query.length > 0 && (
            <button onClick={() => { setQuery(""); setActiveCategory(null); }} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "#E5E0D8", border: "none", borderRadius: "50%", width: 22, height: 22, fontSize: 12, color: "#888", display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
          )}
        </div>
        {(
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8 }}>
            {[{ id: "all", label: "All" }, { id: "products", label: "Products" }, { id: "people", label: "People" }, { id: "prompts", label: "Prompts" }, { id: "topics", label: "Categories" }].map(f => (
              <button key={f.id} onMouseDown={e => e.preventDefault()} onClick={() => setActiveFilter(f.id)} style={{ background: activeFilter === f.id ? "#1A1A1A" : "transparent", border: `1.5px solid ${activeFilter === f.id ? "#1A1A1A" : "#DDD"}`, borderRadius: 20, padding: "4px 12px", fontSize: 12, fontWeight: 500, color: activeFilter === f.id ? "#FFF" : "#888", whiteSpace: "nowrap", flexShrink: 0, transition: "all 0.2s" }}>{f.label}</button>
            ))}
          </div>
        )}
      </div>

      {/* Dragging the results dismisses the keyboard (standard iOS search behavior) */}
      <div onTouchMove={dismissKeyboard} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: `0 16px ${searchFocused ? 24 : 120}px`, WebkitOverflowScrolling: "touch" }}>
        {query.length === 0 && activeFilter === "people" && (
          <PeopleSection people={people} followedIds={followedIds} onFollowToggle={handleFollowFromRow} full />
        )}
        {query.length === 0 && activeFilter === "prompts" && (
          <PromptsView data={promptData} me={currentUserId} onOpen={(p) => { openedPrompt("discover", p.id); setPromptSheet(p.id); }} onAnswer={(p) => { openedPrompt("discover", p.id); setAnswering(p); }} />
        )}
        {query.length === 0 && activeFilter !== "people" && activeFilter !== "prompts" && (
          <div>
            {activeFilter === "all" && livePrompt && (
              <div style={{ marginTop: 8, marginBottom: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
                  <SectionLabel>{livePrompt.is_evergreen ? "Start here" : "This week's prompt"}</SectionLabel>
                  <button onClick={() => setActiveFilter("prompts")} style={{ background: "none", border: "none", color: "#8B6F47", fontSize: 12, padding: 0 }}>All prompts →</button>
                </div>
                <DiscoverPromptRow prompt={livePrompt} data={promptData} me={currentUserId} onOpen={() => { openedPrompt("discover", livePrompt.id); setPromptSheet(livePrompt.id); }} onAnswer={() => { openedPrompt("discover", livePrompt.id); setAnswering(livePrompt); }} />
              </div>
            )}
            {activeFilter !== "topics" && <TrendingSection addedIds={addedIds} onAdd={handleAdd} onProductClick={setSelectedProduct} />}
            {activeFilter === "all" && <PeopleSection people={people} followedIds={followedIds} onFollowToggle={handleFollowFromRow} onSeeAll={() => setActiveFilter("people")} />}
            <div style={{ marginTop: 24 }}>
              <SectionLabel>Browse by category</SectionLabel>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 8 }}>
                {CATEGORIES.map((cat, i) => (
                  <button key={cat.id} className="fade-up" onClick={() => handleTopicTap(cat)} style={{ background: activeCategory === cat.id ? cat.color + "55" : "#FFF", border: `1.5px solid ${activeCategory === cat.id ? cat.color + "CC" : "#EDE9E3"}`, borderRadius: 16, padding: "14px 8px", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, cursor: "pointer", transition: "all 0.18s", animationDelay: `${i * 0.04}s`, opacity: 0 }}>
                    <div style={{ width: 36, height: 36, background: cat.color + "33", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{cat.icon}</div>
                    <span style={{ fontSize: 11, fontWeight: 500, color: "#555", textAlign: "center" }}>{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>
            {activeCategory && (
              <div style={{ marginTop: 16 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <SectionLabel>{CATEGORIES.find(c => c.id === activeCategory)?.label}</SectionLabel>
                  <button onClick={clearCategory} style={{ background: "none", border: "none", color: "#C8B8A2", fontSize: 12, cursor: "pointer", fontFamily: "'DM Mono', monospace", letterSpacing: "0.05em" }}>CLEAR ✕</button>
                </div>
                <CountLine list={browse} />
                {browse.searching && [1,2,3,4].map(i => <div key={i} className="skeleton" style={{ height: 68, borderRadius: 14, marginBottom: 8 }} />)}
                {!browse.searching && browse.results.map((product, i) => <ProductCard key={product.id} product={product} index={i < CATALOG_PAGE ? i : null} owned={addedIds.has(product.id)} onAdd={() => handleAdd(product)} onProductClick={setSelectedProduct} friendAvatars={friendAvatarsFor(product.id)} repurchaseRate={repurchaseRateFor(product.id)} />)}
                <LoadMore list={browse} />
              </div>
            )}
          </div>
        )}

        {query.length > 0 && (
          !hasResults && !searching && !found.error ? (
            <div style={{ textAlign: "center", padding: "56px 24px 0" }}>
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 36, color: "#E8E2D9", marginBottom: 12 }}>✦</div>
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 18, color: "#1A1A1A", marginBottom: 8 }}>Nothing found for "{query}"</div>
              <div style={{ fontSize: 13, color: "#AAA", lineHeight: 1.7 }}>Try a product name, brand, or @handle.<br/>Our catalog is growing — check back soon.</div>
            </div>
          ) : (
            <div>
              {showProducts && (searching || found.error || productResults.length > 0) && (
                <div style={{ paddingTop: 20 }}>
                  <SectionLabel>Products</SectionLabel>
                  {searching && productResults.length === 0 && [1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 68, borderRadius: 14, marginBottom: 8 }} />)}
                  <CountLine list={found} />
                  {productResults.map((product, i) => <ProductCard key={product.id} product={product} index={i < CATALOG_PAGE ? i : null} owned={addedIds.has(product.id)} onAdd={() => handleAdd(product)} onProductClick={setSelectedProduct} friendAvatars={friendAvatarsFor(product.id)} repurchaseRate={repurchaseRateFor(product.id)} />)}
                  {activeFilter !== "all" || (userResults.length === 0 && topicResults.length === 0)
                    ? <LoadMore list={found} />
                    : found.hasMore && <button onClick={() => setActiveFilter("products")} style={{ width: "100%", minHeight: 44, background: "none", border: "1.5px solid #E5E0D8", borderRadius: 14, fontSize: 13, color: "#555", cursor: "pointer" }}>See all {countLabel(found)}</button>}
                </div>
              )}
              {showTopics && topicResults.length > 0 && (
                <div style={{ paddingTop: 20 }}>
                  <SectionLabel>Categories</SectionLabel>
                  {topicResults.map((cat, i) => (
                    <div key={cat.id} className="fade-up" onClick={() => handleTopicTap(cat)} style={{ display: "flex", alignItems: "center", gap: 14, background: "#FFF", borderRadius: 14, padding: "14px 16px", marginBottom: 8, border: "1.5px solid #EDE9E3", cursor: "pointer", animationDelay: `${i * 0.05}s`, opacity: 0 }}>
                      <div style={{ width: 42, height: 42, borderRadius: "50%", background: cat.color + "33", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, flexShrink: 0 }}>{cat.icon}</div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>{cat.label}</div>
                        <div style={{ fontSize: 11, color: "#AAA", fontFamily: "'DM Mono', monospace", marginTop: 2 }}>browse {cat.label.toLowerCase()} →</div>
                      </div>
                      <span style={{ marginLeft: "auto", fontSize: 18, color: "#DDD" }}>›</span>
                    </div>
                  ))}
                </div>
              )}
              {showPeople && userResults.length > 0 && (
                <div style={{ paddingTop: 20 }}>
                  <SectionLabel>People</SectionLabel>
{userResults.map((user, i) => <UserRow key={user.id} user={user} index={i} onTap={() => handleUserTap(user)} isFollowing={followedIds.has(user.id)} onFollowToggle={(e) => handleFollowFromRow(e, user.id, user.name)} />)}
                </div>
              )}
            </div>
          )
        )}
      </div>

      {selectedProduct && <ProductDetailModal product={selectedProduct} onClose={() => setSelectedProduct(null)} isOwn={false} owned={addedIds.has(selectedProduct.id)} onAdd={(p) => { handleAdd(p); setSelectedProduct(null); }} />}
      {promptSheet && <PromptSheet data={promptData} promptId={promptSheet} me={currentUserId} ownedIds={new Set([...discoverOwned, ...addedIds])} onAdd={(p) => handleAdd(p)}
        onClose={() => setPromptSheet(null)} onAnswer={(p) => { setPromptSheet(null); setAnswering(p); }} />}
      {answering && <AnswerSheet prompt={answering} me={currentUserId} myProducts={myProducts} onAddProduct={onAddProduct}
        existing={answersFor(promptData.answers, answering.id).find(a => a.user_id === currentUserId)}
        onClose={() => setAnswering(null)} onPosted={async () => { const id = answering.id; setAnswering(null); await promptData.reload(); setPromptSheet(id); }} />}
    </div>
  );
}

// ─── TRENDING SECTION ─────────────────────────────────────────────────────────
// Real trending: products in the most public cabinets (trending_products RPC)
function TrendingSection({ addedIds, onAdd, onProductClick }) {
  const [items, setItems]     = useState(null);   // null = loading
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: ranked, error } = await supabase.rpc("trending_products", { p_limit: 6 });
      if (error || !ranked?.length) { if (!cancelled) setItems([]); return; }
      const ids = ranked.map(r => r.product_id);
      const { data: prods } = await supabase.from("products")
        .select("id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) )")
        .in("id", ids);
      const byId = Object.fromEntries((prods || []).map(p => [p.id, p]));
      const mapped = ranked.map(r => {
        const p = byId[r.product_id]; if (!p) return null;
        const pl = p.product_lines; const cat = pl?.category || "other";
        return { id: p.id, name: pl?.name || p.name, brand: pl?.brands?.name || "", category: cat,
          price: p.price_usd ? `$${p.price_usd}` : "", image_url: p.image_url || null,
          emoji: categoryEmoji(cat), color: categoryColor(cat), owners: Number(r.owners) };
      }).filter(Boolean);
      if (!cancelled) setItems(mapped);
    })();
    return () => { cancelled = true; };
  }, []);

  if (items && items.length === 0) return null;   // nothing real to show yet → hide, don't fake it
  return (
    <div style={{ paddingTop: 20 }}>
      <SectionLabel>Trending in cabinet.</SectionLabel>
      {items === null
        ? [1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 76, borderRadius: 16, marginBottom: 8 }} />)
        : items.map((product, i) => (
          <ProductCard key={product.id} product={product} index={i} owned={addedIds.has(product.id)} onAdd={() => onAdd(product)} onProductClick={onProductClick}
            lead={<span style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, color: "#767676", width: 22, textAlign: "center", flexShrink: 0 }}>{String(i + 1).padStart(2, "0")}</span>}
            count={product.owners} />
        ))}
    </div>
  );
}

// ─── PRODUCT CARD ─────────────────────────────────────────────────────────────
// Discover + Trending. Yours already → the green chip; otherwise + Add.
function ProductCard({ product, index, owned, onAdd, onProductClick, friendAvatars = [], repurchaseRate = null, lead = null, count = 0 }) {
  const signal = count > 0 ? <span style={{ fontSize: 10, color: "#767676", fontFamily: "'DM Mono', monospace" }}>in {count} {count === 1 ? "cabinet" : "cabinets"}</span>
    : friendAvatars.length > 0 || repurchaseRate !== null ? <SignalRow friendAvatars={friendAvatars} repurchaseRate={repurchaseRate} /> : null;
  return <ProductRow product={product} index={index} onClick={() => onProductClick?.(product)} lead={lead}
    sub={(signal || owned) && <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 3 }}>{signal}{owned && <InCabinetChip />}</span>}
    right={owned ? null : <AddButton onAdd={onAdd} name={product.name} />} />;
}

// ─── SIGNAL ROW ──────────────────────────────────────────────────────────────
function SignalRow({ friendAvatars = [], repurchaseRate = null }) {
  if (friendAvatars.length > 0) return (
    <div style={{ display: "flex", alignItems: "center", height: 18 }}>
      {friendAvatars.slice(0, 4).map((av, i) => (
        <div key={i} style={{ width: 16, height: 16, borderRadius: "50%", background: av.color, border: "1.5px solid #FFF", marginLeft: i === 0 ? 0 : -4, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 6, fontWeight: 700, color: "#FFF", fontFamily: "'DM Mono', monospace" }}>{av.initials}</div>
      ))}
    </div>
  );
  if (repurchaseRate !== null) return (
    <div style={{ height: 18, display: "flex", alignItems: "center" }}>
      <span style={{ fontSize: 10, color: "#7AAF8A", fontFamily: "'DM Mono', monospace", letterSpacing: "0.02em" }}>↻ {repurchaseRate}%</span>
    </div>
  );
  return <div style={{ height: 18 }} />;
}

// ─── ADD BUTTON ───────────────────────────────────────────────────────────────
function AddButton({ onAdd, name = "" }) {
  return (
    <button onClick={e => { e.stopPropagation(); onAdd(); }} aria-label={`Add ${name || "this"} to your cabinet`}
      style={{ flexShrink: 0, minHeight: 36, minWidth: 44, padding: "0 14px", borderRadius: 20, border: "1.5px solid #1A1A1A", background: "#FFF", color: "#1A1A1A", fontSize: 13, fontWeight: 600, fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>+ Add</button>
  );
}

// ─── SECTION LABEL ───────────────────────────────────────────────────────────
function SectionLabel({ children }) {
  return <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "#BBB", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>{children}</div>;
}

// ─── USER ROW ────────────────────────────────────────────────────────────────
function UserRow({ user, index = 0, onTap, isFollowing = false, onFollowToggle }) {
  return (
    <div className="fade-up" onClick={onTap} style={{ display: "flex", alignItems: "center", gap: 12, background: "#FFF", borderRadius: 16, padding: "13px 14px", marginBottom: 8, border: "1.5px solid #EDE9E3", cursor: "pointer", animationDelay: `${index * 0.06}s`, opacity: 0, transition: "background 0.15s" }}>
      <Avatar avatarUrl={user.avatarUrl} initials={user.avatar} size={46} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: "#1A1A1A" }}>{user.name}</div>
        <div style={{ fontSize: 11, color: "#AAA", fontFamily: "'DM Mono', monospace" }}>{user.handle}</div>
        <div style={{ fontSize: 11, color: "#BBB", marginTop: 2, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{user.bio || ""}</div>
      </div>
      <button onClick={onFollowToggle} style={{ background: isFollowing ? "#F0EDE8" : "#1A1A1A", border: "none", borderRadius: 20, padding: "6px 14px", fontSize: 12, fontWeight: 500, color: isFollowing ? "#666" : "#FFF", flexShrink: 0, transition: "all 0.2s" }}>{isFollowing ? "✓" : "+ Follow"}</button>
    </div>
  );
}

// ─── BOTTOM NAV ───────────────────────────────────────────────────────────────
function BottomNav({ active, onChange, onAddPress, hidden = false }) {
  const TABS = [
    { id: "feed",     label: "Feed",     icon: FeedIcon },
    { id: "discover", label: "Discover", icon: DiscoverIcon },
    { id: "cabinet",  label: "Cabinet",  icon: CabinetIcon },
  ];
  const [fabVisible, setFabVisible] = useState(true);
  const lastScrollY = useRef(0);
  const fabTimer    = useRef(null);

  useEffect(() => {
    const handleScroll = (e) => {
      const target = e.target;
      if (!target || (!target.scrollTop && target.scrollTop !== 0)) return;
      const delta = target.scrollTop - lastScrollY.current;
      if (delta > 10)       setFabVisible(false);
      else if (delta < -10) setFabVisible(true);
      lastScrollY.current = target.scrollTop;
      if (fabTimer.current) clearTimeout(fabTimer.current);
      fabTimer.current = setTimeout(() => setFabVisible(true), 1500);
    };
    document.addEventListener("scroll", handleScroll, true);
    return () => { document.removeEventListener("scroll", handleScroll, true); if (fabTimer.current) clearTimeout(fabTimer.current); };
  }, []);

  return (
    <>
      <style>{`
        .bottom-nav { position: fixed !important; bottom: 0 !important; left: 50% !important; transform: translateX(-50%) !important; width: 100% !important; max-width: 480px; background: rgba(253,250,247,0.97); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-top: 0.5px solid #EDE9E3; display: flex !important; align-items: center; justify-content: space-around; padding: 10px 24px 0; padding-bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 9999 !important; will-change: transform; -webkit-transform: translateX(-50%) translateZ(0); transform: translateX(-50%) translateZ(0); }
        .nav-tab-btn { flex: 1; background: none; border: none; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 4px 0; cursor: pointer; position: relative; -webkit-tap-highlight-color: transparent; }
        .nav-tab-btn:active { opacity: 0.6; }
        .nav-tab-indicator { position: absolute; top: -10px; left: 50%; transform: translateX(-50%); width: 18px; height: 2px; background: #1A1A1A; border-radius: 0 0 2px 2px; }
        .nav-tab-label { font-family: 'DM Mono', monospace; font-size: 9.5px; font-weight: 500; letter-spacing: 0.05em; transition: color 0.2s ease; }
        .fab { position: fixed; bottom: calc(80px + env(safe-area-inset-bottom)); right: max(16px, calc((100vw - 480px) / 2 + 16px)); width: 52px; height: 52px; background: #1A1A1A; border: none; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 20px rgba(26,26,26,0.24), 0 1px 4px rgba(26,26,26,0.12); cursor: pointer; z-index: 51; -webkit-tap-highlight-color: transparent; transition: transform 0.15s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.15s ease; }
        .fab:active { transform: scale(0.9); box-shadow: 0 2px 10px rgba(26,26,26,0.18); }
        .bottom-nav { transition: transform 0.22s ease, opacity 0.18s ease; }
        .bottom-nav.kb-hidden { transform: translateX(-50%) translateY(120%) !important; -webkit-transform: translateX(-50%) translateY(120%) !important; opacity: 0; pointer-events: none; }
      `}</style>

      <button className="fab" onClick={onAddPress} aria-label="Add product" style={{ transform: fabVisible && !hidden ? "scale(1)" : "scale(0)", opacity: fabVisible && !hidden ? 1 : 0, transition: "transform 0.25s cubic-bezier(0.34,1.56,0.64,1), opacity 0.2s ease", pointerEvents: fabVisible && !hidden ? "auto" : "none" }}>
        <svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M11 4V18M4 11H18" stroke="#FFF" strokeWidth="2" strokeLinecap="round"/></svg>
      </button>

      <nav className={`bottom-nav${hidden ? " kb-hidden" : ""}`} aria-hidden={hidden}>
        {TABS.map(tab => (
          <button key={tab.id} className="nav-tab-btn" onClick={() => onChange(tab.id)} aria-label={tab.label} aria-current={active === tab.id ? "page" : undefined}>
            {active === tab.id && <div className="nav-tab-indicator" />}
            <tab.icon active={active === tab.id} />
            <span className="nav-tab-label" style={{ color: active === tab.id ? "#1A1A1A" : "#C8C0B8" }}>{tab.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}

// ─── ICONS ───────────────────────────────────────────────────────────────────
function FeedIcon({ active }) {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M3 5h14M3 10h14M3 15h8" stroke={active ? "#1A1A1A" : "#C8C0B8"} strokeWidth="1.6" strokeLinecap="round"/></svg>;
}
function DiscoverIcon({ active }) {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="9" cy="9" r="5.5" stroke={active ? "#1A1A1A" : "#C8C0B8"} strokeWidth="1.6"/><path d="M14 14L17 17" stroke={active ? "#1A1A1A" : "#C8C0B8"} strokeWidth="1.6" strokeLinecap="round"/></svg>;
}
function CabinetIcon({ active }) {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><rect x="3" y="2.5" width="14" height="15" rx="2" stroke={active ? "#1A1A1A" : "#C8C0B8"} strokeWidth="1.6"/><path d="M3 7h14M3 12h14" stroke={active ? "#1A1A1A" : "#C8C0B8"} strokeWidth="1.6"/><circle cx="10" cy="9.5" r="1" fill={active ? "#1A1A1A" : "#C8C0B8"} /></svg>;
}

// ─── ONBOARDING STEP 1: ADD TO HOME SCREEN, BEFORE SIGNUP (2026-12-11) ──────
// The Home Screen app keeps its own storage on iPhone, so we ask BEFORE signup:
// people add the app, open it, and sign up inside it. No second sign-in, and the
// notification ask (later step) always lands inside the app.
const isStandalone = () => { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch { return false; } };
function browserKind() {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (/Instagram|FBAN|FBAV|TikTok|musical_ly|Bytedance|Snapchat|LinkedInApp/i.test(ua)) return "inapp";   // can't add to Home Screen → open in a browser first
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? "ios-other" : "ios-safari";              // Chrome/Firefox/Edge on iPhone can add it too (iOS 16.4+)
  if (/Android/.test(ua)) return "android";
  return "desktop";
}
// Android/Chrome: hold the browser's install prompt so our own button can open it
let deferredInstall = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; });

// Invite = the ?u=handle on a share link. Saved in this browser, and carried into the
// Home Screen app by the manifest (index.html links /api/manifest?u=…, whose start_url keeps it).
const INVITE_KEY = "cabinet_invite";
// The invite is also kept in memory: some in-app browsers block storage, and the URL is
// cleaned right after load, so without this the inviter could be lost before sign-up.
let inviteMemo = null;
function readInvite() {
  try {
    const q = new URLSearchParams(window.location.search);
    const u = (q.get("u") || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (u) return (inviteMemo = { u, p: q.get("p") || null });
    return JSON.parse(localStorage.getItem(INVITE_KEY) || "null") || inviteMemo;
  } catch { return inviteMemo; }
}

// ─── FRONT DOOR (2026-12-11, invites 2026-12-16) ────────────────────────────
// Private beta: a ?u=handle link lets new people sign up when that handle belongs to a member who
// finished onboarding and still has invites this cohort (5 each; checked by invite_status() on the
// server). Everyone else sees the waitlist. Members can always sign in.
let inviteStatusMemo = null;
let invitePromise = null;
function checkInvite() {
  const u = readInvite()?.u;
  if (!u) return Promise.resolve(null);
  if (!invitePromise) invitePromise = supabase.rpc("invite_status", { p_handle: u })
    .then(({ data, error }) => { if (error) { console.warn("[invite_status]", error.message); invitePromise = null; return null; } inviteStatusMemo = data; return data; })
    .catch(() => { invitePromise = null; return null; });
  return invitePromise;
}
const hasValidInvite = () => !!inviteStatusMemo?.ok;

// Design #19: the first screen someone sees from an invite link
function InvitedLanding({ status, onAccept, onSignIn }) {
  const [policy, setPolicy] = useState(null);
  const name = status?.display_name || status?.username || "";
  const first = name.split(" ")[0];
  const initials = name.split(/[\s._-]/).map(n => n[0]).filter(Boolean).join("").slice(0, 2).toUpperCase() || "C";
  const pics = (status?.product_images || []).slice(0, 3);
  const count = status?.product_count || 0;
  const more = Math.max(0, count - pics.length);
  const rise = (d) => ({ animation: `rise 0.5s ease ${d}s both` });
  const tile = { flex: 1, aspectRatio: "3 / 4", borderRadius: 14, background: "#1F1A16", border: "1px solid #2C2520", overflow: "hidden" };
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#0F0D0B", color: "#FDFAF7", fontFamily: "'Jost', sans-serif", padding: "calc(40px + env(safe-area-inset-top)) 28px calc(28px + env(safe-area-inset-bottom))" }}>
      <style>{`@keyframes rise { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } } @keyframes landPop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.06) } 100% { transform: scale(1); opacity: 1 } } @media (prefers-reduced-motion: reduce) { .inv * { animation: none !important } }`}</style>
      <div className="inv" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, ...rise(0) }}>cabinet<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></div>
        {!status ? <div style={{ flex: 1 }} /> : <>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 24, padding: "28px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, animation: "landPop 0.6s cubic-bezier(.34,1.56,.64,1) 0.15s both" }}>
              <div style={{ borderRadius: "50%", boxShadow: "0 0 0 4px #0F0D0B, 0 0 0 5px #3A322B" }}><Avatar avatarUrl={status.avatar_url} initials={initials} size={68} /></div>
              <div>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.12em", color: "#8C8278" }}>YOU'RE INVITED</div>
                <div style={{ fontSize: 15, color: "#C8B8A2", marginTop: 2 }}>@{status.username}{count ? ` · ${count} product${count === 1 ? "" : "s"}` : ""}</div>
              </div>
            </div>
            <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 44, fontWeight: 600, lineHeight: 1.02, letterSpacing: "-0.01em", ...rise(0.25) }}>{first} invited you to cabinet<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: "#A8A097", ...rise(0.35) }}>See the products {first} actually uses, finishes and rebuys. Add yours and see who shares your skin and hair.</p>
            {pics.length > 0 && (
              <div aria-hidden="true" style={{ display: "flex", gap: 8, ...rise(0.45) }}>
                {pics.map((src, i) => <span key={i} style={tile}><img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /></span>)}
                {more > 0 && <span style={{ ...tile, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'DM Mono', monospace", fontSize: 11, color: "#8C8278" }}>+{more}</span>}
              </div>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, ...rise(0.55) }}>
            <button onClick={onAccept} style={{ height: 54, borderRadius: 14, border: "none", background: "#FDFAF7", color: "#1A1A1A", fontFamily: "'Jost', sans-serif", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>Accept invite</button>
            <button onClick={onSignIn} style={{ height: 48, borderRadius: 14, border: "1.5px solid #3A322B", background: "none", color: "#A8A097", fontFamily: "'Jost', sans-serif", fontSize: 14, cursor: "pointer" }}>I already have an account</button>
            <p style={{ margin: "4px 0 0", textAlign: "center", fontSize: 11, lineHeight: 1.6, color: "#6E655C" }}>Invite-only beta · 18+ · <button onClick={() => setPolicy("terms")} style={{ ...linkBtn, color: "#8C8278" }}>Terms</button> and <button onClick={() => setPolicy("privacy")} style={{ ...linkBtn, color: "#8C8278" }}>Privacy</button></p>
          </div>
        </>}
      </div>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </div>
  );
}

const FRONT_SHELF = [["#F4B6C2","#E08FA0",34],["#C8E6C9","#90B892",26],["#FFE3A3","#E0C070",38],["#B8D4E8","#8BA6C1",30],["#E8D4F0","#B8A5C8",22],["#D4A0A0","#B07878",32]];
function FrontShelf() {
  return (
    <div aria-hidden="true" className="front-shelf" style={{ background: "#2C1810", borderRadius: 16, padding: "14px 14px 0", width: 270, margin: "0 auto", boxShadow: "0 14px 30px rgba(44,24,16,0.25)" }}>
      <div style={{ display: "flex", gap: 9, alignItems: "flex-end", justifyContent: "center", borderBottom: "4px solid #A67C52", padding: "0 6px 3px" }}>
        {FRONT_SHELF.map(([bg, bd, h], i) => (
          <span key={i} className="front-bottle" style={{ width: 32, height: h + 16, borderRadius: 7, background: "#FFF", display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 6, boxSizing: "border-box", animationDelay: `${0.15 + i * 0.07}s` }}>
            <span style={{ width: 13, height: h, borderRadius: 5, background: bg, border: `1.5px solid ${bd}` }} />
          </span>
        ))}
      </div>
    </div>
  );
}

function WaitlistScreen({ onSignIn, onLetIn, note = null }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [spot, setSpot] = useState(null);
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const join = async () => {
    if (!valid || busy) return;
    setBusy(true); setErr("");
    // Already let in from the waitlist (quick-add › Waitlist)? Go straight to the invite instead of a number.
    const { data: inviter } = await supabase.rpc("waitlist_pass", { p_email: email.trim() });
    if (inviter && await onLetIn?.(inviter)) return;
    const { data, error } = await supabase.rpc("join_waitlist", { p_email: email.trim(), p_source: "app" });
    setBusy(false);
    if (error) { setErr("That didn't go through. Check the email and try again."); return; }
    setSpot(data);
  };
  const share = async () => {
    const url = "https://my-cabinet.app";
    try {
      if (navigator.share) { await navigator.share({ title: "cabinet.", text: "your shelf. your people. beauty from people you trust.", url }); return; }
      await navigator.clipboard.writeText(url); toast("Link copied");
    } catch {}
  };
  const logo = <div style={{ textAlign: "center", fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, color: "#1A1A1A" }}>cabinet<i style={{ color: "#C8B8A2" }}>.</i></div>;
  const page = { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", background: "#FDFAF7", padding: "calc(34px + env(safe-area-inset-top)) 28px calc(24px + env(safe-area-inset-bottom))", position: "relative", overflow: "hidden", fontFamily: "'Jost', sans-serif" };
  const css = <style>{`
    @keyframes frontRise { from { transform: translateY(14px); opacity: 0 } to { transform: none; opacity: 1 } }
    @keyframes frontFall { 0% { transform: translateY(-60px) rotate(0deg); opacity: 0 } 15% { opacity: .9 } 100% { transform: translateY(560px) rotate(var(--r)); opacity: 0 } }
    @keyframes frontPop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.06); opacity: 1 } 100% { transform: scale(1) } }
    .front-bottle { animation: frontRise .5s cubic-bezier(.2,.8,.2,1) both }
    @media (max-height: 700px) { .front-hero { margin-top: 18px !important } .front-h1 { font-size: 38px !important } .front-shelf { transform: scale(.88) } }
    @media (prefers-reduced-motion: reduce) { .front-bottle, .front-confetti, .front-num { animation: none !important } }
  `}</style>;

  if (spot != null) return (
    <div style={page}>
      {css}
      {FRONT_SHELF.concat(FRONT_SHELF.slice(0, 3)).map(([bg, bd], i) => (
        <span key={i} aria-hidden="true" className="front-confetti" style={{ position: "absolute", top: 40, left: `${8 + i * 10.5}%`, width: 9, height: 16, borderRadius: 4, background: bg, border: `1px solid ${bd}`,
          "--r": `${(i % 2 ? 1 : -1) * (120 + i * 25)}deg`, animation: `frontFall ${2.2 + (i % 4) * 0.35}s ease-in ${i * 0.12}s both` }} />
      ))}
      {logo}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, letterSpacing: "0.12em", color: "#8B6F47" }}>YOU'RE ON THE LIST</div>
        <div className="front-num" style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 96, fontWeight: 600, lineHeight: 1, marginTop: 6, color: "#1A1A1A", animation: "frontPop .6s cubic-bezier(.2,.8,.2,1) both" }}>#{spot}</div>
        <div style={{ fontSize: 15, color: "#767676", marginTop: 10, lineHeight: 1.5 }}>We'll email <b style={{ color: "#1A1A1A", fontWeight: 500 }}>{email.trim()}</b><br />when your shelf is ready.</div>
      </div>
      <div style={{ textAlign: "center", fontSize: 14, color: "#1A1A1A", marginBottom: 12 }}>Know someone with a shelf worth stealing from?</div>
      <AuthBtn label="Share cabinet." onClick={share} />
      <button onClick={() => { setSpot(null); setEmail(""); }} style={{ height: 44, marginTop: 6, border: "none", background: "none", fontSize: 14, color: "#767676" }}>Done</button>
    </div>
  );

  return (
    <div style={page}>
      {css}
      {logo}
      <div className="front-hero" style={{ marginTop: 40 }}><FrontShelf /></div>
      <div style={{ textAlign: "center", marginTop: 28 }}>
        <div style={{ display: "inline-block", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.12em", color: "#8B6F47", border: "1px solid #E8D5BC", borderRadius: 20, padding: "4px 10px" }}>PRIVATE BETA · INVITE ONLY</div>
        {note && <div role="status" style={{ margin: "12px auto 0", maxWidth: 300, fontSize: 13, lineHeight: 1.45, color: "#8B6F47" }}>{note}</div>}
        <h1 className="front-h1" style={{ margin: "14px 0 0", fontFamily: "'Cormorant Garamond', serif", fontSize: 44, fontWeight: 600, lineHeight: 1, color: "#1A1A1A" }}>your shelf.<br />your <i style={{ fontWeight: 400 }}>people.</i></h1>
        <div style={{ fontSize: 15, color: "#767676", marginTop: 10, lineHeight: 1.45 }}>beauty from people you trust.<br />no ads. no algorithm.</div>
      </div>
      <div style={{ flex: 1, minHeight: 16 }} />
      <form onSubmit={(e) => { e.preventDefault(); join(); }} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={e => { setEmail(e.target.value); setErr(""); }} placeholder="you@email.com" aria-label="Email"
          style={{ height: 52, border: `1.5px solid ${err ? "#E07070" : "#E5E0D8"}`, borderRadius: 14, background: "#FFF", padding: "0 16px", fontSize: 16, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", outline: "none" }} />
        <AuthBtn label="Join the waitlist" onClick={join} loading={busy} disabled={!valid} />
        <div aria-live="polite" style={{ textAlign: "center", fontSize: 11, color: err ? "#C0392B" : "#999", fontFamily: "'DM Mono', monospace", minHeight: 14 }}>{err || "founding members are free forever · no spam"}</div>
      </form>
      <button onClick={onSignIn} style={{ marginTop: 14, height: 40, border: "none", background: "none", fontSize: 13, color: "#767676", fontFamily: "'Jost', sans-serif" }}>Already a member? <b style={{ color: "#1A1A1A", fontWeight: 600 }}>Sign in</b></button>
    </div>
  );
}

function InstallScreen({ kind, onContinue, onSignIn }) {
  const invite = readInvite();
  const [inviter, setInviter]     = useState(null);
  const [canPrompt, setCanPrompt] = useState(!!deferredInstall);

  useEffect(() => {
    if (invite?.u) supabase.from("profiles_public").select("display_name, username, avatar_url").eq("username", invite.u).maybeSingle()
      .then(({ data }) => { if (data) setInviter(data); });
    const onPrompt = () => setCanPrompt(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const install = async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice.catch(() => ({ outcome: "dismissed" }));
    deferredInstall = null; setCanPrompt(false);
    if (outcome === "accepted") { toast("cabinet. is on your Home Screen ✓"); onContinue(); }
  };
  const notNow = () => { try { sessionStorage.setItem("cabinet_install_skip", "1"); } catch {} onContinue(); };

  const first = (inviter?.display_name || inviter?.username || "").split(" ")[0];
  const STEPS = {
    "ios-safari": [<>Tap <b>Share</b> in Safari's toolbar <span style={{ color: "#888" }}>(on newer iPhones, tap <b>•••</b> first)</span></>, <>Scroll down and tap <b>Add to Home Screen</b></>, <>Tap <b>Add</b>, then open cabinet. from your Home Screen</>],
    "ios-other":  [<>Tap <b>Share</b> <span style={{ color: "#888" }}>(the square with an arrow, left of the address bar)</span></>, <>Scroll to the bottom and tap <b>Add to Home Screen</b> <span style={{ color: "#888" }}>(tap <b>View More</b> if you don't see it)</span></>, <>Tap <b>Add</b>, then open cabinet. from your Home Screen</>],
    "android":    [<>Tap <b>⋮</b> in the top corner</>, <>Tap <b>Add to Home screen</b> (or <b>Install app</b>)</>, <>Open cabinet. from your Home Screen</>],
    "inapp":      [<>Tap <b>•••</b> in the top corner</>, <>Tap <b>Open in browser</b> (or <b>Open in Safari</b>)</>, <>Add cabinet. to your Home Screen from there</>],
  };
  const steps = STEPS[kind] || STEPS["ios-safari"];

  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#FDFAF7", padding: "calc(28px + env(safe-area-inset-top)) 24px calc(20px + env(safe-area-inset-bottom))", gap: 20, animation: "fadeUp 0.4s ease" }}>
      <style>{`@keyframes nudgeDown { 0%,100% { transform: translateY(0); } 50% { transform: translateY(6px); } } @keyframes nudgeUp { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }`}</style>
      {kind === "ios-other" && <span aria-hidden="true" style={{ position: "absolute", top: "calc(6px + env(safe-area-inset-top))", left: 20, fontSize: 22, color: "#8B6F47", animation: "nudgeUp 1.4s ease-in-out infinite" }}>↑</span>}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 8 }}>
        <div className="pop-in" style={{ width: 76, height: 76, borderRadius: 18, background: "#1A140F", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 8px 24px rgba(26,20,15,0.25)" }}>
          <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#FDFAF7" }}>c<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></span>
        </div>
      </div>
      <div>
        {inviter && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center", marginBottom: 14 }}>
            <Avatar avatarUrl={inviter.avatar_url} initials={(first || "C").slice(0, 2).toUpperCase()} size={28} />
            <span style={{ fontSize: 13, color: "#555" }}><b style={{ fontWeight: 600, color: "#1A1A1A" }}>{first}</b> invited you to cabinet.</span>
          </div>
        )}
        <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A", textAlign: "center" }}>{kind === "inapp" ? "Open cabinet. in your browser" : "Put cabinet. on your Home Screen"}</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.5, color: "#666", textAlign: "center" }}>{kind === "inapp"
          ? "This in-app browser can't add cabinet. to your Home Screen. Open it in your phone's browser first."
          : "It opens like an app. You'll set up your cabinet there, and it's how you'll hear when friends react to it."}</p>
      </div>

      {kind === "android" && canPrompt ? (
        <button onClick={install} style={{ height: 54, background: "#1A1A1A", color: "#FFF", border: "none", borderRadius: 14, fontSize: 15, fontWeight: 600 }}>Add to Home Screen</button>
      ) : (
        <ol style={{ listStyle: "none", margin: 0, padding: 18, display: "flex", flexDirection: "column", gap: 14, background: "#F7F4F0", borderRadius: 18 }}>
          {steps.map((t, i) => (
            <li key={i} style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: "50%", background: "#1A140F", color: "#FDFAF7", fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</span>
              <span style={{ fontSize: 15, lineHeight: 1.4, color: "#1A1A1A" }}>{t}</span>
            </li>
          ))}
        </ol>
      )}

      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
        <button onClick={notNow} style={{ height: 44, width: "100%", background: "none", border: "none", color: "#767676", fontSize: 14 }}>Not now, continue in the browser</button>
        <button onClick={onSignIn} style={{ height: 44, background: "none", border: "none", color: "#8B6F47", fontSize: 13 }}>Already have an account? Sign in</button>
        {kind === "ios-safari" && <span aria-hidden="true" style={{ fontSize: 22, color: "#8B6F47", animation: "nudgeDown 1.4s ease-in-out infinite", marginTop: 4 }}>↓</span>}
      </div>
    </div>
  );
}

// After the email code: the session exists now, so make sure the handle and name
// landed (the trigger saves them at signup; this covers a taken handle or an old link).
async function ensureProfileBasics(pending) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase.from("profiles").select("username, display_name").eq("id", user.id).maybeSingle();
    const patch = {};
    const handle = (pending?.handle || "").replace(/^@/, "");
    if (!prof?.username && handle) patch.username = handle;
    if (!prof?.display_name && pending?.name) patch.display_name = pending.name;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
      if (error) toastError(error.code === "23505" ? `@${handle} was just taken. Pick a new handle in Edit profile.` : "Couldn't save your handle. Set it in Edit profile.");
    }
    localStorage.removeItem(INVITE_KEY);   // saved on the profile as invited_by now
  } catch (e) { console.warn("[ensureProfileBasics]", e); }
}

// ─── AUTH COMPONENTS ─────────────────────────────────────────────────────────
function AuthInput({ label, type = "text", value, onChange, placeholder, error, autoFocus }) {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: error ? 6 : 18 }}>
      {label && <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: "#AAA", letterSpacing: "0.08em", marginBottom: 7 }}>{label}</div>}
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={{ width: "100%", padding: "14px 16px", background: "#FFF", border: `1.5px solid ${error ? "#E07070" : focused ? "#C8B8A2" : "#E5E0D8"}`, borderRadius: 12, fontSize: 15, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", outline: "none", transition: "border-color 0.2s" }} />
      {error && <div style={{ fontSize: 12, color: "#E07070", marginTop: 5, fontFamily: "'DM Mono', monospace" }}>{error}</div>}
    </div>
  );
}

function AuthBtn({ label, onClick, loading, secondary, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled || loading} style={{ width: "100%", padding: "15px", background: secondary ? "transparent" : (disabled || loading) ? "#C8BFB5" : "#1A1A1A", border: secondary ? "1.5px solid #E5E0D8" : "none", borderRadius: 14, fontSize: 15, fontWeight: 600, color: secondary ? "#888" : "#FFF", cursor: (disabled || loading) ? "default" : "pointer", transition: "all 0.2s", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
      {loading ? <span style={{ display: "inline-block", width: 18, height: 18, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#FFF", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} /> : label}
    </button>
  );
}

function SplashScreen({ onSignIn, onSignUp }) {
  const [policy, setPolicy] = useState(null);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", background: "#0F0D0B", padding: "0 28px", animation: "fadeUp 0.5s ease forwards" }}>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", paddingTop: 40 }}>
        <div style={{ position: "relative", width: 220, height: 280 }}>
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(160deg, #2C1810 0%, #3D2314 50%, #2A1508 100%)", border: "5px solid #1A0D06", borderRadius: 20, boxShadow: "0 30px 80px rgba(0,0,0,0.7)", overflow: "hidden" }}>
            <div style={{ height: 10, background: "#5C3D1E", borderBottom: "2px solid #1A0D06" }} />
            {[0,1,2].map(row => (
              <div key={row}>
                <div style={{ height: 72, background: "linear-gradient(135deg, #F5ECD7 0%, #EDE0C4 100%)", display: "flex", alignItems: "flex-end", justifyContent: "space-around", padding: "8px 16px 0" }}>
                  {[{color:"#FFB3C8",emoji:"💊"},{color:"#B8D4E8",emoji:"🧴"},{color:"#D4A0A0",emoji:"💄"}].map((p,i) => (
                    <div key={i} style={{ width: 34, height: 48, background: `linear-gradient(145deg,${p.color}FF,${p.color}88)`, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, boxShadow: `0 3px 8px ${p.color}55, inset 0 1px 0 rgba(255,255,255,0.5)` }}>{p.emoji}</div>
                  ))}
                </div>
                <div style={{ height: 10, background: "linear-gradient(180deg,#C4956A 0%,#A67C52 60%,#8B6340 100%)", boxShadow: "inset 0 -3px 6px rgba(0,0,0,0.25)" }} />
              </div>
            ))}
            <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 10, background: "#5C3D1E", borderTop: "2px solid #1A0D06" }} />
          </div>
          <div style={{ position: "absolute", inset: -20, background: "radial-gradient(ellipse at 50% 50%, rgba(200,184,162,0.15) 0%, transparent 70%)", pointerEvents: "none" }} />
        </div>
      </div>
      <div style={{ paddingBottom: 56, textAlign: "center" }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 52, fontWeight: 600, color: "#FDFAF7", letterSpacing: "-0.02em", lineHeight: 1, marginBottom: 6 }}>cabinet<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></div>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: "#665C52", letterSpacing: "0.12em", marginBottom: 40 }}>YOUR BEAUTY. YOUR SHELF.</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <AuthBtn label="Create account" onClick={onSignUp} />
          <AuthBtn label="Sign in" onClick={onSignIn} secondary />
        </div>
        <div style={{ marginTop: 24, fontSize: 11, color: "#443C35", lineHeight: 1.6 }}>
          By continuing you agree to our <PolicyLink to="terms" onOpen={setPolicy} style={{ color: "#8C8278", fontWeight: 400 }}>Terms</PolicyLink> and <PolicyLink to="privacy" onOpen={setPolicy} style={{ color: "#8C8278", fontWeight: 400 }}>Privacy Policy</PolicyLink>
        </div>
      </div>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </div>
  );
}

function SignUpScreen({ onBack, onSuccess }) {
  const [step, setStep]         = useState(1);
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [name, setName]         = useState("");
  const [handle, setHandle]     = useState("");
  const [errors, setErrors]     = useState({});
  const [loading, setLoading]   = useState(false);
  const [handleStatus, setHandleStatus] = useState("idle");   // idle | checking | available | taken
  const [agreed, setAgreed]     = useState(false);    // 2026-12-15: 18+ and Terms + Privacy
  const [policy, setPolicy]     = useState(null);

  // Live handle check (UX13): username_available() is a DB function anyone can call;
  // it only says yes/no. If it can't be reached we don't block: the post-verify check catches it.
  const checkHandle = async (h) => {
    const { data, error } = await supabase.rpc("username_available", { p_username: h });
    return error ? null : !!data;
  };
  useEffect(() => {
    if (!handle) { setHandleStatus("idle"); return; }
    setHandleStatus("checking");
    const t = setTimeout(async () => {
      const ok = await checkHandle(handle);
      setHandleStatus(ok === null ? "idle" : ok ? "available" : "taken");
    }, 350);
    return () => clearTimeout(t);
  }, [handle]);

  const next = async () => {
    if (step === 1) {
      if (!email.includes("@") || !email.includes(".")) { setErrors({ email: "Enter a valid email address" }); return; }
      setErrors({}); setStep(2);
    } else if (step === 2) {
      if (password.length < 8) { setErrors({ password: "Must be at least 8 characters" }); return; }
      setErrors({}); setStep(3);
    } else {
      const e = {};
      if (!name.trim()) e.name = "Name is required";
      if (!handle.trim()) e.handle = "Handle is required";
      else if (!/^[a-z0-9_]+$/.test(handle)) e.handle = "Lowercase, numbers, underscores only";
      if (!agreed) e.agree = "Please confirm you're 18+ and agree to continue";
      if (Object.keys(e).length) { setErrors(e); return; }
      setLoading(true);
      if (await checkHandle(handle) === false) { setHandleStatus("taken"); setErrors({ handle: `@${handle} is taken. Try another.` }); setLoading(false); return; }
      try {
        // Handle + inviter travel in the signup metadata; the handle_new_user DB trigger saves
        // them. (A direct profiles update here always failed: no session until the email code.)
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name, display_name: name, username: handle, invited_by: readInvite()?.u || null, terms_version: CURRENT_TERMS } } });
        if (error) { setErrors({ name: error.message.includes("already registered") ? "This email is already registered. Try signing in." : error.message }); setLoading(false); return; }
        setLoading(false);
        onSuccess({ email, name, handle: "@" + handle, id: data.user?.id });
      } catch (err) {
        setErrors({ name: "Something went wrong. Please try again." });
        setLoading(false);
      }
    }
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#F7F5F2", animation: "fadeUp 0.4s ease" }}>
      <div style={{ padding: "20px 24px 0", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onBack} style={{ background: "#F0EDE8", border: "none", borderRadius: "50%", width: 36, height: 36, fontSize: 18, color: "#666" }}>←</button>
        <div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A" }}>Create account</div>
          <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: "#AAA" }}>Step {step} of 3 — {["Email","Password","Profile"][step-1]}</div>
        </div>
      </div>
      <div style={{ margin: "16px 24px 0", height: 3, background: "#E5E0D8", borderRadius: 2 }}>
        <div style={{ height: "100%", width: `${(step/3)*100}%`, background: "#1A1A1A", borderRadius: 2, transition: "width 0.4s ease" }} />
      </div>
      <div style={{ flex: 1, padding: "32px 24px 0", display: "flex", flexDirection: "column" }}>
        {step === 1 && (<>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>What's your email?</div>
          <div style={{ fontSize: 14, color: "#AAA", marginBottom: 28 }}>You'll use this to sign in and verify your account.</div>
          <AuthInput label="EMAIL ADDRESS" type="email" value={email} onChange={setEmail} placeholder="you@example.com" error={errors.email} autoFocus />
        </>)}
        {step === 2 && (<>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>Create a password</div>
          <div style={{ fontSize: 14, color: "#AAA", marginBottom: 28 }}>At least 8 characters.</div>
          <AuthInput label="PASSWORD" type="password" value={password} onChange={setPassword} placeholder="••••••••" error={errors.password} autoFocus />
          {password.length > 0 && (
            <div style={{ marginTop: -10, marginBottom: 16 }}>
              <div style={{ display: "flex", gap: 4, marginBottom: 5 }}>
                {[1,2,3,4].map(i => <div key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: password.length >= i*3 ? (password.length >= 12 ? "#7EC8A0" : password.length >= 8 ? "#C8B87E" : "#E07070") : "#E5E0D8", transition: "background 0.3s" }} />)}
              </div>
              <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: password.length >= 12 ? "#7EC8A0" : password.length >= 8 ? "#C8B87E" : "#E07070" }}>{password.length >= 12 ? "Strong" : password.length >= 8 ? "Good" : "Too short"}</div>
            </div>
          )}
        </>)}
        {step === 3 && (<>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>Set up your profile</div>
          <div style={{ fontSize: 14, color: "#AAA", marginBottom: 28 }}>How others will find and recognize you.</div>
          <AuthInput label="FULL NAME" value={name} onChange={setName} placeholder="Jane Doe" error={errors.name} autoFocus />
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: "#AAA", letterSpacing: "0.08em", marginBottom: 7 }}>HANDLE</div>
            <div style={{ position: "relative" }}>
              <span style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "#C8B8A2", fontSize: 15, fontWeight: 600 }}>@</span>
              <input value={handle} onChange={e => { setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,"").slice(0, 30)); setErrors(er => ({ ...er, handle: null })); }} placeholder="yourhandle" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ width: "100%", padding: "14px 16px 14px 30px", background: "#FFF", border: `1.5px solid ${errors.handle || handleStatus === "taken" ? "#E07070" : handleStatus === "available" ? "#7AAF8A" : "#E5E0D8"}`, borderRadius: 12, fontSize: 15, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", outline: "none", transition: "border-color 0.2s" }} />
            </div>
            <div aria-live="polite" style={{ fontSize: 12, marginTop: 5, fontFamily: "'DM Mono', monospace", minHeight: 16, color: errors.handle || handleStatus === "taken" ? "#C0392B" : handleStatus === "available" ? "#4A7C59" : "#AAA" }}>
              {errors.handle || (handleStatus === "taken" ? `@${handle} is taken` : handleStatus === "available" ? `✓ @${handle} is yours` : handleStatus === "checking" ? "Checking…" : "")}
            </div>
          </div>
        </>)}
        <div style={{ marginTop: "auto", paddingBottom: 40 }}>
          {step === 3 && (
            <div style={{ marginBottom: 12 }}>
              <ConsentCheck checked={agreed} onChange={(b) => { setAgreed(b); setErrors(er => ({ ...er, agree: null })); }}>
                I'm 18 or older and I agree to the <PolicyLink to="terms" onOpen={setPolicy}>Terms</PolicyLink> and <PolicyLink to="privacy" onOpen={setPolicy}>Privacy Policy</PolicyLink>.
              </ConsentCheck>
              {errors.agree && <div role="alert" style={{ fontSize: 12, color: "#C0392B", marginTop: 6, fontFamily: "'DM Mono', monospace" }}>{errors.agree}</div>}
            </div>
          )}
          <AuthBtn label={step < 3 ? "Continue →" : "Create my cabinet"} onClick={next} loading={loading} disabled={step === 3 && (handleStatus === "taken" || !agreed)} />
          {step > 1 && <button onClick={() => { setStep(s => s-1); setErrors({}); }} style={{ width: "100%", padding: "12px", background: "none", border: "none", color: "#AAA", fontSize: 14, marginTop: 8, cursor: "pointer" }}>← Back</button>}
        </div>
      </div>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </div>
  );
}

function SignInScreen({ onBack, onSuccess, onForgot }) {
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors]     = useState({});
  const [loading, setLoading]   = useState(false);

  const submit = async () => {
    const e = {};
    if (!email.includes("@")) e.email = "Enter a valid email address";
    if (!password) e.password = "Password is required";
    if (Object.keys(e).length) { setErrors(e); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setErrors({ password: error.message.includes("Invalid login credentials") ? "Incorrect email or password" : error.message.includes("Email not confirmed") ? "Please verify your email first — check your inbox" : error.message });
        setLoading(false); return;
      }
      // ✅ Self-profile read — stays on profiles (self-only policy allows this)
      const { data: profile } = await supabase.from("profiles").select("id, username, display_name, avatar_url, bio, skin_type, skin_concerns, concerns_public, hair_type, cabinet_name, role, follower_count, following_count, onboarding_complete")
        .eq("id", data.user.id)
        .maybeSingle();
      const savedThemeId = localStorage.getItem("cabinet_theme_" + data.user.id);
      const savedTheme = savedThemeId ? CABINET_THEMES.find(t => t.id === savedThemeId) || CABINET_THEMES[0] : CABINET_THEMES[0];
      setLoading(false);
      onSuccess({
        id: data.user.id, email: data.user.email,
        name: profile?.display_name || data.user.email,
        handle: profile?.username ? "@" + profile.username : "@" + data.user.email.split("@")[0],
        avatarUrl: profile?.avatar_url || null,
        bio: profile?.bio || null,
        skinType: profile?.skin_type || null,
        skinConcerns: profile?.skin_concerns || [],
        concernsPublic: !!profile?.concerns_public,
        hairType: profile?.hair_type || null,
        cabinetName: profile?.cabinet_name || null,
        followerCount: profile?.follower_count || 0,
        followingCount: profile?.following_count || 0,
        cabinetTheme: savedTheme,
        role: profile?.role || "user",
        onboardingComplete: profile ? profile.onboarding_complete !== false : true,
      });
    } catch (err) {
      setErrors({ password: "Something went wrong. Please try again." });
      setLoading(false);
    }
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#F7F5F2", animation: "fadeUp 0.4s ease" }}>
      <div style={{ padding: "20px 24px 0", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onBack} style={{ background: "#F0EDE8", border: "none", borderRadius: "50%", width: 36, height: 36, fontSize: 18, color: "#666" }}>←</button>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A" }}>Welcome back</div>
      </div>
      <div style={{ flex: 1, padding: "40px 24px 0", display: "flex", flexDirection: "column" }}>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>Sign in to your cabinet</div>
        <div style={{ fontSize: 14, color: "#AAA", marginBottom: 36 }}>Good to see you again.</div>
        <AuthInput label="EMAIL ADDRESS" type="email" value={email} onChange={setEmail} placeholder="you@example.com" error={errors.email} autoFocus />
        <AuthInput label="PASSWORD" type="password" value={password} onChange={setPassword} placeholder="••••••••" error={errors.password} />
        <button onClick={onForgot} style={{ background: "none", border: "none", color: "#C8B8A2", fontSize: 13, textAlign: "right", padding: "0 0 28px", cursor: "pointer" }}>Forgot password?</button>
        <div style={{ marginTop: "auto", paddingBottom: 40, display: "flex", flexDirection: "column", gap: 12 }}>
          <AuthBtn label="Sign in →" onClick={submit} loading={loading} />
          <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "4px 0" }}>
            <div style={{ flex: 1, height: 1, background: "#E5E0D8" }} /><span style={{ fontSize: 11, color: "#CCC", fontFamily: "'DM Mono', monospace" }}>OR</span><div style={{ flex: 1, height: 1, background: "#E5E0D8" }} />
          </div>
          <button onClick={onBack} style={{ width: "100%", padding: "14px", background: "none", border: "1.5px solid #E5E0D8", borderRadius: 14, fontSize: 14, color: "#888", cursor: "pointer" }}>{hasValidInvite() ? "Create a new account" : "Join the waitlist"}</button>
        </div>
      </div>
    </div>
  );
}

function ForgotPasswordScreen({ onBack, expired = false }) {
  const [email, setEmail]   = useState("");
  const [sent, setSent]     = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState("");
  const [cooldown, setCooldown] = useState(0);   // seconds before another link can be sent

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = async () => {
    setLoading(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    setLoading(false);
    if (err && /rate|seconds|too many/i.test(err.message)) { setError("We just sent one. Give it a minute, then try again."); setCooldown(60); return false; }
    setCooldown(60);
    return true;
  };
  const submit = async () => {
    if (!email.includes("@")) { setError("Enter a valid email address"); return; }
    setError("");
    if (await send()) setSent(true);
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#F7F5F2", animation: "fadeUp 0.4s ease" }}>
      <div style={{ padding: "20px 24px 0", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onBack} style={{ background: "#F0EDE8", border: "none", borderRadius: "50%", width: 36, height: 36, fontSize: 18, color: "#666" }}>←</button>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 600, color: "#1A1A1A" }}>Reset password</div>
      </div>
      <div style={{ flex: 1, padding: "40px 24px 0", display: "flex", flexDirection: "column" }}>
        {!sent ? (<>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, color: "#1A1A1A", marginBottom: 8 }}>Forgot your password?</div>
          {expired && <div style={{ fontSize: 13, color: "#8A6D4B", background: "#F0E8DC", borderRadius: 12, padding: "12px 14px", lineHeight: 1.5, marginBottom: 20 }}>That reset link has expired or was already used. Send yourself a fresh one below.</div>}
          <div style={{ fontSize: 14, color: "#AAA", lineHeight: 1.6, marginBottom: 36 }}>Enter your email and we'll send you a reset link.</div>
          <AuthInput label="EMAIL ADDRESS" type="email" value={email} onChange={setEmail} placeholder="you@example.com" error={error} autoFocus />
          <div style={{ marginTop: "auto", paddingBottom: 40 }}><AuthBtn label="Send reset link" onClick={submit} loading={loading} /></div>
        </>) : (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", paddingBottom: 80 }}>
            <div style={{ fontSize: 64, marginBottom: 20 }}>📬</div>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A", marginBottom: 10, textAlign: "center" }}>Check your inbox</div>
            <div style={{ fontSize: 14, color: "#AAA", textAlign: "center", lineHeight: 1.7, maxWidth: 280, marginBottom: 36 }}>We sent a reset link to <strong style={{ color: "#1A1A1A" }}>{email}</strong>. Expires in 15 minutes.</div>
            <div style={{ fontSize: 13, color: "#8A6D4B", background: "#F0E8DC", borderRadius: 12, padding: "12px 14px", textAlign: "center", lineHeight: 1.5, maxWidth: 300, marginBottom: 28 }}>Not there? Check <strong>Spam</strong> and <strong>Promotions</strong> for an email from cabinet. Only the newest link works.</div>
            <AuthBtn label="Back to sign in" onClick={onBack} secondary />
            <button disabled={cooldown > 0 || loading} onClick={send} style={{ background: "none", border: "none", marginTop: 16, fontSize: 13, color: cooldown > 0 ? "#CCC" : "#C8B8A2", cursor: cooldown > 0 ? "default" : "pointer" }}>{loading ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend link"}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function VerifyEmailScreen({ user, onVerified }) {
  const [code, setCode]       = useState(["","","","","",""]);
  const [error, setError]     = useState("");
  const [loading, setLoading] = useState(false);
  const [resent, setResent]   = useState(false);
  const inputRefs             = useRef([]);

  const handleDigit = (val, i) => {
    if (val.length > 1) {
      const digits = val.replace(/\D/g,"").slice(0,6).split("");
      setCode(["","","","","",""].map((_,j) => digits[j] || ""));
      inputRefs.current[Math.min(digits.length, 5)]?.focus();
      return;
    }
    const digit = val.replace(/\D/g,"").slice(-1);
    const next = [...code]; next[i] = digit; setCode(next);
    if (digit && i < 5) inputRefs.current[i+1]?.focus();
  };
  const handleKey = (e, i) => { if (e.key === "Backspace" && !code[i] && i > 0) inputRefs.current[i-1]?.focus(); };

  const submit = async () => {
    const token = code.join("");
    if (token.length < 6) { setError("Enter the full 6-digit code"); return; }
    setError(""); setLoading(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: user?.email, token, type: "signup" });
    if (verifyError) { setError("Invalid or expired code. Try resending."); setLoading(false); return; }
    setLoading(false); onVerified();
  };

  const resend = async () => {
    await supabase.auth.resend({ type: "signup", email: user?.email });
    setResent(true); setTimeout(() => setResent(false), 4000);
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#F7F5F2", animation: "fadeUp 0.4s ease" }}>
      <div style={{ flex: 1, padding: "56px 24px 0", display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 48, marginBottom: 20, textAlign: "center" }}>✉️</div>
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, color: "#1A1A1A", textAlign: "center", marginBottom: 10 }}>Verify your email</div>
        <div style={{ fontSize: 14, color: "#AAA", textAlign: "center", lineHeight: 1.7, marginBottom: 40 }}>We sent a 6-digit code to<br /><strong style={{ color: "#1A1A1A" }}>{user?.email}</strong></div>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginBottom: 16 }}>
          {code.map((digit, i) => (
            <input key={i} ref={el => inputRefs.current[i] = el} value={digit} onChange={e => handleDigit(e.target.value, i)} onKeyDown={e => handleKey(e, i)} maxLength={6}
              inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} aria-label={`Digit ${i + 1}`} onFocus={e => e.target.select()} style={{ width: 46, height: 56, textAlign: "center", fontSize: 22, fontWeight: 700, fontFamily: "'DM Mono', monospace", background: "#FFF", border: `2px solid ${digit ? "#1A1A1A" : "#E5E0D8"}`, borderRadius: 12, color: "#1A1A1A", outline: "none", transition: "border-color 0.2s" }} />
          ))}
        </div>
        {error && <div style={{ textAlign: "center", fontSize: 12, color: "#E07070", fontFamily: "'DM Mono', monospace", marginBottom: 12 }}>{error}</div>}
        <button onClick={resend} style={{ background: "none", border: "none", color: resent ? "#7EC8A0" : "#C8B8A2", fontSize: 13, textAlign: "center", cursor: "pointer", marginBottom: 36 }}>{resent ? "✓ Code resent!" : "Didn't get it? Resend code"}</button>
        <div style={{ marginTop: "auto", paddingBottom: 48 }}>
          <AuthBtn label="Verify →" onClick={submit} loading={loading} disabled={code.join("").length < 6} />
        </div>
      </div>
    </div>
  );
}

// ─── NOTIFICATIONS PART 1: OPT-IN + SUBSCRIPTION POOL (2026-12-11) ──────────
// We collect permission + a push subscription now; the sender comes later. The public key
// is safe to ship (its private half lives only in the server's secrets).
const VAPID_PUBLIC_KEY = "BNt5EiMawkVVm-CRRstgaqOmFtKhBX8IRz5WUwGbuarL_MfzLJRCmWVPfpbtKlSEo0Q4dNN2c3dASMeKXh59XtE";
const pushSupported = () => { try { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; } catch { return false; } };
const notifPermission = () => { try { return Notification.permission; } catch { return "unsupported"; } };
function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}
// Subscribe this device and save it. Safe to call repeatedly (refreshes the saved copy).
async function savePushSubscription() {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  let tz = null; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth,
    p_user_agent: navigator.userAgent, p_platform: isStandalone() ? `${browserKind()}-app` : browserKind(), p_timezone: tz });
  if (error) throw error;
}
async function recordNotifChoice(userId, status) {
  try { localStorage.setItem("cabinet_notif_asked_here", "1"); } catch {}
  if (!userId) return;
  await supabase.from("profiles").update({ notif_status: status, notif_asked_at: new Date().toISOString() }).eq("id", userId);
}
// The tap on "Turn on" must call this directly: iPhone only shows the prompt from a tap.
async function enableNotifications(userId) {
  if (!pushSupported()) { await recordNotifChoice(userId, "unsupported"); return "unsupported"; }
  let perm = notifPermission();
  if (perm === "default") perm = await Notification.requestPermission();
  if (perm !== "granted") { await recordNotifChoice(userId, "denied"); return "denied"; }
  try { await savePushSubscription(); return "granted"; }
  catch (e) { console.warn("[push subscribe]", e); toastError("Couldn't turn on notifications — try again later"); return "error"; }
}
// Ask only where it can work: a push-capable app that hasn't been asked yet.
const shouldAskNotifications = () => pushSupported() && notifPermission() === "default";

function NotifyPreview() {
  const card = (text, when) => (
    <div style={{ background: "rgba(255,255,255,0.93)", borderRadius: 16, padding: "11px 13px", display: "flex", gap: 10, alignItems: "flex-start", boxShadow: "0 6px 18px rgba(0,0,0,0.12)" }}>
      <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 8, background: "#1A140F", color: "#FDFAF7", fontFamily: "'Cormorant Garamond', serif", fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>c.</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><b style={{ fontWeight: 600 }}>cabinet.</b><span style={{ color: "#767676" }}>{when}</span></span>
        <span style={{ display: "block", fontSize: 13, lineHeight: 1.35, color: "#333", marginTop: 2 }}>{text}</span>
      </span>
    </div>
  );
  return (
    <div aria-hidden="true" style={{ background: "#3B342E", borderRadius: 22, padding: "16px 14px", display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
      {card("@dee.m added Tatcha The Rice Wash from your cabinet", "now")}
      {card("2 comments on your Laneige Lip Sleeping Mask", "2h")}
    </div>
  );
}
const NotifyCopy = () => (
  <div>
    <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>Know when friends react</h1>
    <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.45, color: "#666" }}>Comments, people adding from your cabinet, and new followers. No promos, and never late at night.</p>
  </div>
);

// One-time ask for people who finished onboarding before this existed (or in the browser)
// and have since opened the Home Screen app: a sheet, once, a moment after the app opens.
function NotifyAskSheet({ user, onClose }) {
  const [busy, setBusy] = useState(false);
  const turnOn = async () => { setBusy(true); const r = await enableNotifications(user?.id); setBusy(false); if (r === "granted") toast("Notifications on ✓"); onClose(); };
  const notNow = () => { recordNotifChoice(user?.id, "dismissed"); onClose(); };
  return (
    <BottomSheet onClose={notNow} padding="4px 20px 12px" keepFooter footer={
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <AuthBtn label="Turn on notifications" onClick={turnOn} loading={busy} />
        <button onClick={notNow} disabled={busy} style={{ height: 44, border: "none", background: "none", color: "#767676", fontSize: 14 }}>Not now</button>
      </div>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}><NotifyPreview /><NotifyCopy /></div>
    </BottomSheet>
  );
}

// ─── ONBOARDING STEP 2: BUILD YOUR CABINET (2026-12-11) ──────────────────────
// Replaces "Make it yours" (cabinet name + theme). 3 products to continue; Skip always
// visible. Reuses the scan flow + add sheet. Cabinet name is set automatically
// ("Symone's Cabinet", editable in Edit profile). Next: Beauty DNA (step 3) slots in here.
const ONBOARD_GOAL = 3;
// 2026-12-23: promise → build → dna. Beauty DNA, matches and notifications are one flow (BeautyDNA.jsx), and one strand is the progress bar.
// App-style frame for every onboarding screen (2026-12-11): fixed header with Back, progress
// and Skip; a body sized to fit the screen (it only scrolls on very small phones); and a
// sticky footer, so Continue is always in the same place and never scrolls away.
function OnboardShell({ step, fill = 0, onBack, onSkip, skipLabel = "Skip", busy = false, footer, children }) {
  const navBtn = { minWidth: 44, height: 44, border: "none", background: "none", fontSize: 14, color: "#767676", fontFamily: "'Jost', sans-serif", padding: "0 4px", cursor: "pointer" };
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", background: "#F7F5F2" }}>
      <div style={{ flexShrink: 0, padding: "calc(14px + env(safe-area-inset-top)) 12px 4px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44 }}>
          {onBack
            ? <button onClick={onBack} disabled={busy} aria-label="Back" style={{ ...navBtn, width: 44, padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#1A1A1A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4l-6 6 6 6" /></svg></button>
            : <span style={{ width: 44, flexShrink: 0 }} />}
          <div style={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center" }}><StrandBar fill={fill} /></div>
          {onSkip ? <button onClick={onSkip} disabled={busy} style={navBtn}>{skipLabel}</button> : <span style={{ width: 44, flexShrink: 0 }} />}
        </div>
      </div>
      <div key={step} className="onboard-body" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 20px 12px", display: "flex", flexDirection: "column", gap: 16, animation: "fadeUp 0.3s ease" }}>
        <style>{`.onboard-foot button { border-radius: 27px !important; } @media (max-height: 700px) { .onboard-body { gap: 10px !important; padding-top: 4px !important; } .onboard-body h1 { font-size: 26px !important; } .person-row { padding: 7px 0 !important; } }`}</style>
        {children}
      </div>
      <div className="onboard-foot" style={{ flexShrink: 0, padding: "10px 20px calc(16px + env(safe-area-inset-bottom))", background: "#F7F5F2" }}>
        {footer}
      </div>
    </div>
  );
}

// catchUp (2026-12-17): people who finished onboarding with fewer than ONBOARD_GOAL products
// are sent back to the Build step alone on their next open, then on to their Feed.
// demo (previews only): walk through signup with your own account. Nothing is saved, and it skips the promise because you already answered it.
function OnboardingScreen({ user, onComplete, catchUp = false, demo = false }) {
  const [phase, setPhase]       = useState(catchUp || demo ? "build" : "promise");   // promise → build → dna
  const [added, setAdded]       = useState([]);        // products added during onboarding
  const [scan, setScan]         = useState(null);      // { mode, file }
  const [showSearch, setShowSearch] = useState(false);
  const [finishing, setFinishing]   = useState(false);
  const shelfPick = useRef(null), productPick = useRef(null);
  useEffect(() => {
    if (!user?.id || demo) return;
    supabase.from("user_products").select("products ( id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) ) )")
      .eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: true })
      .then(({ data }) => {
        const prior = (data || []).filter(r => r.products).map(r => toCardProduct(r.products));
        if (prior.length) setAdded(prev => [...prior.filter(p => !prev.some(x => x.id === p.id)), ...prev]);
      });
  }, [user?.id]);
  const ownedIds = ownedIndex(added);
  const photoPending = useImageUpdates((id, url) => setAdded(prev => prev.map(withImage(id, url))));
  const first = (user?.name || "").trim().split(" ")[0];
  const remaining = Math.max(0, ONBOARD_GOAL - added.length);

  const insertOne = async (p) => {
    if (!p?.id || !user?.id) return "failed";
    if (demo) return "added";
    const { error } = await supabase.from("user_products").insert({ user_id: user.id, product_id: p.id, status: "using", ...(p.shade ? { shade: String(p.shade).slice(0, 60) } : {}) });
    if (!error) { if (p.shade) requestShadePhoto(p.id, p.shade); return "added"; }
    if (error.code === "23505") return "already";
    console.warn("[onboarding add]", error.message); return "failed";
  };
  const addOne = async (p) => {
    if (ownedIds.hasShade(p.id, p.shade)) { toast("Already in your cabinet ✓"); return; }
    const r = await insertOne(p);
    if (r === "failed") { toastError("Couldn't add — try again"); return; }
    setAdded(prev => ownsShade(prev, p) ? prev : [...prev, p]);   // the row popping in is the confirmation (no toast covering Continue)
  };
  const addMany = async (list) => {
    let n = 0, failed = 0;
    const fresh = [];
    for (const p of list || []) {
      if (ownedIds.hasShade(p.id, p.shade)) continue;
      const r = await insertOne(p);
      if (r === "failed") failed++; else { n++; fresh.push(p); }
    }
    setAdded(prev => [...prev, ...fresh.filter(p => !ownsShade(prev, p))]);
    if (failed) toastError(n ? `${failed} couldn't be added — try again` : "Couldn't add those — try again");
  };
  const startScan = (mode, e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) setScan({ mode, file }); };

  const finish = async (skipped) => {
    if (demo) { onComplete(); return; }
    if (finishing) return;
    setFinishing(true);
    const cabinetName = first ? `${first}'s Cabinet` : "My Cabinet";
    if (user?.id) {
      const { error } = await supabase.from("profiles").update({ onboarding_complete: true, cabinet_name: cabinetName }).eq("id", user.id);
      if (error) console.warn("[onboarding finish]", error.message);
    }
    setFinishing(false);
    onComplete(CABINET_THEMES[0], cabinetName, { skipped, added: added.length });
  };

  const tile = { height: 56, background: "#FFF", border: "none", borderRadius: 24, fontSize: 16, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", cursor: "pointer" };
  const slots = Math.max(ONBOARD_GOAL, added.length);

  if (phase === "promise") return <PromiseStep user={user} onDone={() => setPhase("build")} />;
  // Asked over their matches. If we can't or needn't ask, save what this device already allows
  const notify = {
    needed: () => {
      if (demo || shouldAskNotifications()) return true;
      if (pushSupported() && notifPermission() === "granted") savePushSubscription().catch(e => console.warn("[push]", e));
      else recordNotifChoice(user?.id, pushSupported() ? notifPermission() === "denied" ? "denied" : "unsupported" : "unsupported");
      return false;
    },
    on: async () => { const r = await enableNotifications(user?.id); if (r === "granted") toast("Notifications on ✓"); },
    off: async () => { recordNotifChoice(user?.id, "dismissed"); },
  };
  if (phase === "dna") return <BeautyDnaFlow user={user} ui={dnaUi} via="onboarding" onSaved={() => {}} onClose={() => finish(false)}
    signup={{ demo, added, notify, onBack: () => setPhase("build"), onFinish: () => finish(false) }} />;

  // No way past this step without ONBOARD_GOAL products: people who skipped it
  // ended up following almost no one (an empty cabinet breaks matching, prompts and your profile).
  return (
    <OnboardShell step="build" fill={signupFill(added.length)} onBack={catchUp || demo ? undefined : () => setPhase("promise")}
      footer={<>
        <AuthBtn label={remaining ? `Add ${remaining} more to continue` : "Continue"} onClick={() => catchUp ? onComplete(CABINET_THEMES[0], user?.cabinetName || null) : setPhase("dna")} disabled={remaining > 0} />
      </>}>
      <input ref={shelfPick}   type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => startScan("shelf", e)} />
      <input ref={productPick} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => startScan("product", e)} />

      <h1 style={{ margin: 0, minHeight: 44, display: "flex", alignItems: "center", fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, lineHeight: 1.05, letterSpacing: "-0.01em", color: "#1A1A1A" }}>Add three things you use</h1>

      <button onClick={() => shelfPick.current?.click()} style={{ minHeight: "min(176px, 22vh)", flexShrink: 0, border: "none", borderRadius: 28, background: "#1A1A1A", color: "#FFF", fontFamily: "'Jost', sans-serif", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, cursor: "pointer" }}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
        <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, lineHeight: 1 }}>Snap your shelf</span>
        <span style={{ fontSize: 15, color: "#D3CABE" }}>One photo adds everything on it</span>
      </button>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
        <button onClick={() => setShowSearch(true)} style={tile}>Search by name</button>
        <button onClick={() => productPick.current?.click()} style={tile}>Snap one</button>
      </div>

      <div role="status" aria-label={`${added.length} added`} style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginTop: 8 }}>
        {Array.from({ length: slots }).map((_, i) => added[i]
          ? <div key={added[i].id + (added[i].shade || "")} className="pop-in" title={added[i].name} style={{ position: "relative", height: 118, borderRadius: 24, background: "#FFF", padding: "10px 8px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, overflow: "hidden" }}>
              <ProductThumb product={added[i]} width={60} height={64} radius={10} fontSize={24} />
              <span style={{ maxWidth: "100%", fontSize: 13.5, lineHeight: 1.2, color: "#1A1A1A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{added[i].brand}</span>
              {photoPending(added[i].id) && <PhotoPendingOverlay />}</div>
          : <div key={"slot" + i} aria-hidden="true" style={{ height: 118, borderRadius: 24, border: "1.5px dashed #CFC6BA", boxSizing: "border-box" }} />)}
      </div>

      {scan && <ScanFlow mode={scan.mode} file={scan.file} ownedIds={ownedIds} onClose={() => setScan(null)} onDone={(list) => { setScan(null); addMany(list); }} />}
      {showSearch && <AddProductModal onClose={() => setShowSearch(false)} onAdd={addOne} onBulkAdd={addMany} ownedIds={ownedIds} />}
    </OnboardShell>
  );
}

// ─── ONBOARDING: BEAUTY DNA PIECES ───────────────────────────────────────────
// Taps only. Skin type + hair type show on the profile; concerns are PRIVATE by default
// and used only after consent (profiles_public needs concerns_public AND concerns_consent_at).
function DNAPills({ options, selected, onToggle }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
      {options.map(o => {
        const on = selected.includes(o);
        return <button key={o} onClick={() => onToggle(o)} aria-pressed={on} style={{ minHeight: 40, padding: "0 14px", borderRadius: 20, fontSize: 13, fontFamily: "'Jost', sans-serif", background: on ? "#1A140F" : "#FFF", color: on ? "#FDFAF7" : "#444", border: `1.5px solid ${on ? "#1A140F" : "#E5E0D8"}`, transition: "all 0.15s", cursor: "pointer" }}>{o}</button>;
      })}
    </div>
  );
}
function PrivacySwitch({ checked, onChange, label }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", minHeight: 44 }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ position: "absolute", opacity: 0, width: 1, height: 1 }} />
      <span aria-hidden="true" style={{ width: 42, height: 26, borderRadius: 13, background: checked ? "#4A7C59" : "#D8D2CA", position: "relative", flexShrink: 0, transition: "background 0.2s" }}>
        <span style={{ position: "absolute", top: 3, left: checked ? 19 : 3, width: 20, height: 20, borderRadius: "50%", background: "#FFF", boxShadow: "0 1px 3px rgba(0,0,0,0.2)", transition: "left 0.2s" }} />
      </span>
      <span style={{ fontSize: 13, color: "#555", lineHeight: 1.4 }}>{label}</span>
    </label>
  );
}
const SectionHead = ({ title, hint }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
    <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#767676" }}>{title}</span>
    <span style={{ fontSize: 11, color: "#8B6F47" }}>{hint}</span>
  </div>
);

// ─── CONSENT, POLICIES + BEAUTY DNA (2026-12-15) ─────────────────────────────
// Approved designs (canvas "cabinet. consent screens"): 18+ / Terms checkbox at sign-up,
// "Your data" onboarding step, Beauty DNA split into Skin (concerns consent inline) and Hair,
// the next-login agree sheet, the Feed catch-up for missing Beauty DNA, Settings › Privacy & data.
// Rules: skin concerns are used only after consent (record_consent() stamps it on the server;
// matching + profiles_public check concerns_consent_at). Bumping CURRENT_TERMS re-shows the agree sheet.
const CURRENT_TERMS = "1.1-beta";   // 1.1 (Dec 24): Privacy Policy only, for the new private Beauty DNA answers. The Terms are still 1.0.
const UNDERTONES = [["Cool", "cool"], ["Neutral", "neutral"], ["Warm", "warm"], ["Olive", "olive"]];
const UNDERTONE_DOTS = { cool: "#E8C4BE", neutral: "#E0C3A5", warm: "#D6A465", olive: "#B3A571" };
const HAIR_PATTERNS = [
  { label: "Straight", n: "1", path: "M8 4v20M14 4v20M20 4v20" },
  { label: "Wavy",     n: "2", path: "M8 4c3 4-3 8 0 12s-3 6 0 8M14 4c3 4-3 8 0 12s-3 6 0 8M20 4c3 4-3 8 0 12s-3 6 0 8" },
  { label: "Curly",    n: "3", path: "M10 4c5 0 5 5 0 5s-5 5 0 5 5 5 0 5-5 5 0 5M19 4c5 0 5 5 0 5s-5 5 0 5 5 5 0 5-5 5 0 5" },
  { label: "Coily",    n: "4", path: "M14 4c3 0 3 3 0 3s-3 3 0 3 3 3 0 3-3 3 0 3 3 3 0 3-3 3 0 3" },
];
const HAIR_THICKNESS = [["Fine", "fine"], ["Medium", "medium"], ["Thick", "coarse"]];   // values match hair_profiles.density_strand
const HAIR_GOALS = ["Definition", "Moisture", "Less frizz", "Volume", "Heat protection", "Color care", "Protective styles"];
const realSkin = (s) => s && s !== "unknown" ? s : "";
const realTone = (t) => t && t !== "unknown" ? t : "";
const dnaGaps  = (u) => ({ skin: !realSkin(u?.skinType) || !realTone(u?.undertone), hair: !u?.hairType });
const dnaFromUser = (u) => ({
  skinType: realSkin(u?.skinType), undertone: realTone(u?.undertone), concerns: u?.skinConcerns || [], consent: !!u?.concernsConsentAt,
  hairType: u?.hairType || "", hairSubtype: u?.hairSubtype || "", hairThickness: u?.hairThickness || "", hairGoals: u?.hairGoals || [],
});

// Read once after sign-in, in one place, so the AuthGate and SignIn user mappings stay as they were
const PROFILE_EXTRAS = "terms_version, terms_agreed_at, concerns_consent_at, undertone, hair_type, hair_subtype, hair_thickness, hair_goals, ai_training_opt_out, ads_opt_out, cabinet_visibility, concerns_public, skin_type, skin_concerns, dna_snoozed_until, dna_snooze_count" + DNA_EXTRA_COLS;
const extrasToUser = (d, userId) => ({
  termsVersion: d.terms_version || null, termsAgreedAt: d.terms_agreed_at || null, concernsConsentAt: d.concerns_consent_at || null,
  undertone: d.undertone || "unknown", hairType: d.hair_type || null, hairSubtype: d.hair_subtype || null, hairThickness: d.hair_thickness || null, hairGoals: d.hair_goals || [],
  aiOptOut: !!d.ai_training_opt_out, adsOptOut: !!d.ads_opt_out, cabinetVisibility: d.cabinet_visibility || "public", concernsPublic: !!d.concerns_public,
  skinType: d.skin_type || null, skinConcerns: d.skin_concerns || [], dnaSnoozedUntil: d.dna_snoozed_until || null, dnaSnoozeCount: d.dna_snooze_count || 0,
  extrasLoaded: true, ...dnaExtras(d, userId),
});

// Saves return the user-object patch, or null on failure. Concerns are only ever written with consent
// (the Continue button is blocked until the box is checked).
async function saveSkinDNA(userId, v) {
  const keep = v.concerns.length > 0 && v.consent;
  const { error } = await supabase.from("profiles").update({ skin_type: v.skinType || null, undertone: v.undertone || "unknown", skin_concerns: keep ? v.concerns : [] }).eq("id", userId);
  if (error) { console.warn("[skin dna]", error.message); return null; }
  const stamp = keep && !v.agreed;   // already agreed: keep the original date
  if (stamp) { const { error: e2 } = await supabase.rpc("record_consent", { p_terms_version: null, p_concerns: true }); if (e2) console.warn("[concerns consent]", e2.message); }
  return { skinType: v.skinType || null, undertone: v.undertone || "unknown", skinConcerns: keep ? v.concerns : [], ...(stamp ? { concernsConsentAt: new Date().toISOString() } : {}) };
}
async function saveHairDNA(userId, v) {
  const patch = { hair_type: v.hairType || null, hair_subtype: v.hairType && v.hairSubtype ? v.hairSubtype : null, hair_thickness: v.hairThickness || null, hair_goals: v.hairGoals || [] };
  const { error } = await supabase.from("profiles").update(patch).eq("id", userId);
  if (error) { console.warn("[hair dna]", error.message); return null; }
  return { hairType: patch.hair_type, hairSubtype: patch.hair_subtype, hairThickness: patch.hair_thickness, hairGoals: patch.hair_goals };
}

const CheckMark = ({ size = 13, color = "#FDFAF7" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
);

// A real checkbox (keyboard + screen readers), drawn to match the app
function ConsentCheck({ checked, onChange, children }) {
  return (
    <label className="consent-check" style={{ position: "relative", display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 14px", borderRadius: 14, background: checked ? "#F5F1EC" : "#FFF", border: `1.5px solid ${checked ? "#C8B8A2" : "#E5E0D8"}`, cursor: "pointer", transition: "all 0.2s" }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ position: "absolute", opacity: 0, width: 1, height: 1 }} />
      <span aria-hidden="true" style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 7, border: `1.5px solid ${checked ? "#1A140F" : "#A8A097"}`, background: checked ? "#1A140F" : "#FFF", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s cubic-bezier(.34,1.56,.64,1)", transform: checked ? "scale(1.06)" : "scale(1)" }}>
        {checked && <CheckMark />}
      </span>
      <span style={{ fontSize: 13.5, lineHeight: 1.45, color: "#1A1A1A" }}>{children}</span>
    </label>
  );
}

const linkBtn = { border: "none", background: "none", padding: 0, font: "inherit", color: "#8B6F47", fontWeight: 600, textDecoration: "underline", cursor: "pointer" };
// Inside a <label>, a tap on the link must open the policy, not tick the box
const PolicyLink = ({ to, onOpen, children, style }) => (
  <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(to); }} style={{ ...linkBtn, ...style }}>{children}</button>
);

function Segmented({ options, value, onChange, label }) {
  const i = Math.max(0, options.findIndex(o => o[0] === value)), w = 100 / options.length;
  return (
    <div role="radiogroup" aria-label={label} style={{ position: "relative", display: "flex", padding: 4, background: "#F0EDE8", borderRadius: 22 }}>
      <span aria-hidden="true" style={{ position: "absolute", top: 4, bottom: 4, left: `calc(${i * w}% + ${i === 0 ? 4 : 0}px)`, width: `calc(${w}% - 4px)`, background: "#FFF", borderRadius: 18, boxShadow: "0 1px 3px rgba(26,20,15,0.12)", transition: "left 0.3s cubic-bezier(.34,1.56,.64,1)" }} />
      {options.map(([v, l]) => <button key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)} style={{ flex: 1, position: "relative", height: 40, border: "none", background: "transparent", fontSize: 14, fontWeight: 600, color: v === value ? "#1A1A1A" : "#767676", fontFamily: "'Jost', sans-serif", cursor: "pointer", transition: "color 0.2s" }}>{l}</button>)}
    </div>
  );
}

function Switch({ on, onChange, labelledBy, disabled = false }) {
  return (
    <button role="switch" aria-checked={on} aria-labelledby={labelledBy} disabled={disabled} onClick={() => onChange(!on)} style={{ width: 50, height: 30, flexShrink: 0, borderRadius: 15, border: "none", padding: 0, background: on ? "#4A7C59" : "#D8D2CA", position: "relative", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.45 : 1, transition: "background 0.25s" }}>
      <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 24, height: 24, borderRadius: 12, background: "#FFF", boxShadow: "0 1px 3px rgba(0,0,0,0.25)", transition: "left 0.25s cubic-bezier(.34,1.56,.64,1)" }} />
    </button>
  );
}

// ── Policies: the short versions in-app; the full text lives at /privacy and /terms ──
const POLICY = {
  privacy: {
    title: "Privacy Policy", url: "/privacy", version: "1.1-beta", effective: "Dec 24, 2026",
    summary: "You control your cabinet. We never sell your personal info for money. Brands only see anonymous trends, and your activity helps our AI unless you turn that off.",
    sections: [
      ["What we collect", "Your account details, the products in your cabinet, notes, rebuy signals, prompt answers, Beauty DNA, who you follow, and how you use the app."],
      ["How we use it", "To run cabinet., match you with cabinets like yours, spot beauty trends, and build and improve our features, including AI. You can turn off AI use in Settings › Privacy & data."],
      ["Who we share it with", "Other members, per your settings. Service providers that run the app. Retailers when you tap a shop link. A brand only when you ask (a sample, a giveaway). Brands and partners otherwise only get aggregated, de-identified trends."],
      ["Private Beauty DNA", "Your best-match shade, skin concerns, hair goals, and hair and scalp details are optional, and other members can't see them unless you choose to show your skin concerns. We use them only for matching and recommendations. A shade can hint at skin tone and skin concerns can be health information, so we save those only after you agree. We never sell these answers, share them with brands or advertisers, or use them to train AI. Change or delete them anytime in Edit profile. We don't ask for your skin tone or collect face scans."],
      ["Your choices", "Go public or followers-only, hide items, turn off AI use and ads measurement, ask for your data, or delete your account anytime."],
      ["Keeping and deleting", "We keep your info while your account is active and delete or de-identify it within 30 days after you delete your account."],
      ["Changes", "We'll tell you before material changes, and ask first if we want to use data you already shared in a new way."],
    ],
  },
  terms: {
    title: "Terms of Service", url: "/terms", version: "1.0-beta", effective: "Dec 15, 2026",
    summary: "Be real, be kind, and only post what's yours. You own your content; you let cabinet. use it to run and improve the app, including analytics and AI.",
    sections: [
      ["Your account", "You must be 18+. Keep your login safe. One person per account."],
      ["Your content", "You own what you post. You give cabinet. a license to host, show, and use it to run and improve the service, including analytics and AI."],
      ["Data and insights", "We create anonymous, aggregated insights like the Cabinet Index. We own those and may share or license them. They never identify you."],
      ["Rules of the road", "Be real. No fake reviews, undisclosed gifting or paid posts, harassment, or scraping."],
      ["Not medical advice", "cabinet. shares personal experiences. Patch test, and talk to a professional about skin conditions or reactions."],
      ["Shopping links", "Some links are affiliate links, and cabinet. may earn a commission. Purchases happen under the retailer's terms."],
      ["Disputes", "Illinois law applies, in the courts of Cook County, Illinois."],
    ],
  },
};
function PolicySheet({ tab: initial = "privacy", onClose }) {
  const [tab, setTab] = useState(initial);
  const [open, setOpen] = useState(0);
  const p = POLICY[tab];
  return (
    <BottomSheet onClose={onClose} padding="2px 20px 32px">
      <h2 style={{ margin: "0 0 14px", fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1, color: "#1A1A1A" }}>The fine print<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></h2>
      <Segmented label="Policy" options={[["privacy", "Privacy Policy"], ["terms", "Terms"]]} value={tab} onChange={(t) => { setTab(t); setOpen(0); }} />
      <div style={{ margin: "16px 0 12px", fontSize: 12, color: "#767676" }}>Version {POLICY[tab].version} · Effective {POLICY[tab].effective}</div>
      <div style={{ padding: 16, borderRadius: 16, background: "#F5F1EC", marginBottom: 16, animation: "fadeUp 0.25s ease" }} key={tab}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 6 }}>THE SHORT VERSION</div>
        <div style={{ fontSize: 14, lineHeight: 1.55, color: "#1A1A1A" }}>{p.summary}</div>
      </div>
      <div style={{ borderTop: "1px solid #EDE9E3" }}>
        {p.sections.map(([title, body], i) => (
          <div key={tab + i} style={{ borderBottom: "1px solid #EDE9E3" }}>
            <button aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)} style={{ width: "100%", minHeight: 52, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 0, border: "none", background: "none", fontSize: 15, fontWeight: 500, color: "#1A1A1A", textAlign: "left", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>
              {title}<span aria-hidden="true" style={{ color: "#767676", transition: "transform 0.25s", transform: open === i ? "rotate(180deg)" : "none" }}>⌄</span>
            </button>
            {open === i && <p style={{ margin: "0 0 14px", fontSize: 14, lineHeight: 1.55, color: "#555", animation: "fadeUp 0.2s ease" }}>{body}</p>}
          </div>
        ))}
      </div>
      <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 48, marginTop: 14, fontSize: 14, fontWeight: 600, color: "#8B6F47" }}>Read the full {p.title}</a>
      <div style={{ textAlign: "center", fontSize: 12, color: "#767676" }}>Questions? privacy@my-cabinet.app</div>
    </BottomSheet>
  );
}

// ── Onboarding: "Your data" (Account · 2 of 2) ──
function PromiseStep({ user, onDone, onBack }) {
  const [ai, setAi] = useState(!user?.aiOptOut);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState(null);
  const go = async () => {
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ ai_training_opt_out: !ai }).eq("id", user?.id);
    setBusy(false);
    if (error) console.warn("[ai pref]", error.message);   // never block onboarding on a preference
    onDone({ aiOptOut: !ai });
  };
  const icon = (d) => (
    <span aria-hidden="true" style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 12, background: "#F5F1EC", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6F47" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
    </span>
  );
  const card = { display: "flex", gap: 14, padding: 14, background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16 };
  const h = { margin: "0 0 2px", fontSize: 15, fontWeight: 600, color: "#1A1A1A" };
  const b = { margin: 0, fontSize: 13.5, lineHeight: 1.45, color: "#666" };
  return (
    <OnboardShell step="promise" onBack={onBack} busy={busy}
      footer={<>
        <div style={{ textAlign: "center", fontSize: 13, color: "#767676", marginBottom: 10 }}>Change this anytime in Settings · <PolicyLink to="privacy" onOpen={setPolicy}>Privacy Policy</PolicyLink></div>
        <AuthBtn label="Sounds good" onClick={go} loading={busy} />
      </>}>
      <div>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 6 }}>THE CABINET PROMISE</div>
        <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>What happens to your cabinet</h1>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={card}>{icon(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 12h16M12 3v18" /></>)}<div><p style={h}>Yours to control</p><p style={b}>Public or followers-only. Edit or delete anything, anytime.</p></div></div>
        <div style={card}>{icon(<><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></>)}<div><p style={h}>Never sold</p><p style={b}>We don't sell your personal info. Brands only see anonymous trends.</p></div></div>
        <div style={{ ...card, flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 14 }}>{icon(<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />)}<div><p style={h}>Makes cabinet. smarter</p><p style={b}>Your activity helps us match you with cabinets like yours and improve our AI.</p></div></div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 12, borderTop: "1px solid #F0EBE4" }}>
            <span id="promise-ai" style={{ fontSize: 14, fontWeight: 500, color: "#1A1A1A" }}>Use my activity to improve cabinet. AI</span>
            <Switch on={ai} onChange={setAi} labelledBy="promise-ai" />
          </div>
        </div>
      </div>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </OnboardShell>
  );
}

// ── Beauty DNA fields (shared by onboarding and the catch-up sheet) ──
function SkinFields({ v, set, publicHints = false, agreedAt = null, onManage }) {
  const toggleConcern = (c) => set({ concerns: v.concerns.includes(c) ? v.concerns.filter(x => x !== c) : v.concerns.length < 3 ? [...v.concerns, c] : v.concerns });
  const toneLabel = UNDERTONES.find(u => u[1] === v.undertone)?.[0];
  return (<>
    <div>
      <SectionHead title="SKIN TYPE" hint={publicHints ? "pick one · public" : "pick one"} />
      <DNAPills options={SKIN_TYPES} selected={[v.skinType]} onToggle={o => set({ skinType: v.skinType === o ? "" : o })} />
    </div>
    <div>
      <SectionHead title="UNDERTONE" hint={publicHints ? "pick one · public" : "pick one"} />
      <DNAPills options={UNDERTONES.map(u => u[0])} selected={[toneLabel]} onToggle={o => { const val = UNDERTONES.find(u => u[0] === o)[1]; set({ undertone: v.undertone === val ? "" : val }); }} />
    </div>
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#767676" }}>SKIN CONCERNS</span>
        <span style={{ fontSize: 11, color: "#8B6F47" }}>optional · up to 3</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4, height: 22, padding: "0 9px", borderRadius: 11, background: "#F5F1EC", border: "1px solid #E8D5BC", fontSize: 11, fontWeight: 600, color: "#8B6F47" }}>🔒 Private</span>
      </div>
      <p style={{ margin: "0 0 8px", fontSize: 12.5, lineHeight: 1.45, color: "#767676" }}>Only used for matching. Never shown on your profile, sold, or shared with brands.</p>
      <DNAPills options={SKIN_CONCERN_OPTIONS} selected={v.concerns} onToggle={toggleConcern} />
      {agreedAt ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12, padding: "6px 6px 6px 12px", borderRadius: 12, background: "#F2F8F4", border: "1px solid #C0DBC8" }}>
          <span style={{ fontSize: 12.5, lineHeight: 1.4, color: "#355E43" }}>✓ You agreed to use these for matching on {fmtDay(agreedAt)}</span>
          {onManage && <button onClick={onManage} style={{ flexShrink: 0, minHeight: 36, padding: "0 8px", border: "none", background: "none", fontFamily: "'Jost', sans-serif", fontSize: 12.5, fontWeight: 600, color: "#355E43", cursor: "pointer" }}>Manage</button>}
        </div>
      ) : v.concerns.length > 0 && (
        <div style={{ marginTop: 10, animation: "fadeUp 0.25s ease" }}>
          <ConsentCheck checked={v.consent} onChange={b => set({ consent: b })}>I agree cabinet. can use my skin concerns to personalize my matches. They stay private, and I can remove them anytime.</ConsentCheck>
        </div>
      )}
    </div>
  </>);
}

function PatternTile({ p, on, onPick }) {
  return (
    <button role="radio" aria-checked={on} onClick={onPick} style={{ height: 80, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 14, border: `1.5px solid ${on ? "#1A140F" : "#E5E0D8"}`, background: on ? "#1A140F" : "#FFF", color: on ? "#FDFAF7" : "#1A1A1A", fontSize: 13, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer", transition: "all 0.2s cubic-bezier(.34,1.56,.64,1)", transform: on ? "scale(1.03)" : "none" }}>
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={p.path} /></svg>
      {p.label}
    </button>
  );
}

function HairFields({ v, set, privateGoals = false }) {
  const pat = HAIR_PATTERNS.find(p => p.label === v.hairType);
  const thick = HAIR_THICKNESS.find(h => h[1] === v.hairThickness)?.[0];
  return (<>
    <div>
      <SectionHead title="PATTERN" hint="pick one" />
      <div role="radiogroup" aria-label="Hair pattern" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
        {HAIR_PATTERNS.map(p => <PatternTile key={p.label} p={p} on={v.hairType === p.label} onPick={() => set({ hairType: v.hairType === p.label ? "" : p.label, hairSubtype: "" })} />)}
      </div>
      {pat && (
        <div style={{ marginTop: 10, animation: "fadeUp 0.25s ease" }}>
          <div style={{ fontSize: 12, color: "#767676", marginBottom: 6 }}>Get specific (optional)</div>
          <DNAPills options={["a", "b", "c"].map(l => (pat.n + l).toUpperCase())} selected={[(v.hairSubtype || "").toUpperCase()]} onToggle={o => { const val = o.toLowerCase(); set({ hairSubtype: v.hairSubtype === val ? "" : val }); }} />
        </div>
      )}
    </div>
    <div>
      <SectionHead title="THICKNESS" hint="pick one" />
      <DNAPills options={HAIR_THICKNESS.map(h => h[0])} selected={[thick]} onToggle={o => { const val = HAIR_THICKNESS.find(h => h[0] === o)[1]; set({ hairThickness: v.hairThickness === val ? "" : val }); }} />
    </div>
    <div>
      {privateGoals ? <>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#767676" }}>HAIR GOALS</span>
          <span style={{ fontSize: 11, color: "#8B6F47" }}>optional · pick any</span>
          <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4, height: 22, padding: "0 9px", borderRadius: 11, background: "#F5F1EC", border: "1px solid #E8D5BC", fontSize: 11, fontWeight: 600, color: "#8B6F47" }}>🔒 Private</span>
        </div>
        <p style={{ margin: "0 0 8px", fontSize: 12.5, lineHeight: 1.45, color: "#767676" }}>Only used to match you with products and people.</p>
      </> : <SectionHead title="HAIR GOALS" hint="optional · pick any" />}
      <DNAPills options={HAIR_GOALS} selected={v.hairGoals} onToggle={g => set({ hairGoals: v.hairGoals.includes(g) ? v.hairGoals.filter(x => x !== g) : [...v.hairGoals, g] })} />
    </div>
  </>);
}

const dnaTitle = (t, sub) => (
  <div>
    <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{t}</h1>
    <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.45, color: "#666" }}>{sub}</p>
  </div>
);

// ── Next login: agree to v1 (can't be dismissed without agreeing) ──
function AgreeSheet({ user, onDone }) {
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState(null);
  const oldConcerns = (user?.skinConcerns || []).length > 0 && !user?.concernsConsentAt;
  const [keep, setKeep] = useState(false);
  const update = !!user?.termsVersion;   // agreed to an earlier version: only show what changed
  const first = (user?.name || "").includes("@") ? "" : (user?.name || "").trim().split(" ")[0];
  const agree = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("record_consent", { p_terms_version: CURRENT_TERMS, p_concerns: oldConcerns ? keep : null });
    setBusy(false);
    if (error) { console.warn("[agree]", error.message); toastError("Couldn't save — try again"); return; }
    const now = new Date().toISOString();
    toast(update ? "Thanks. You're all set" : first ? `You're all set, ${first}. Welcome back.` : "You're all set. Welcome back.");
    onDone({ termsVersion: CURRENT_TERMS, termsAgreedAt: now, ...(oldConcerns ? (keep ? { concernsConsentAt: now } : { concernsConsentAt: null, concernsPublic: false }) : {}) });
  };
  const row = (bold, rest) => (
    <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
      <span aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0, borderRadius: 12, background: "#F5F1EC", display: "flex", alignItems: "center", justifyContent: "center" }}><CheckMark size={12} color="#8B6F47" /></span>
      <span style={{ fontSize: 14, lineHeight: 1.45, color: "#1A1A1A" }}><b style={{ fontWeight: 600 }}>{bold}</b> {rest}</span>
    </div>
  );
  const ghost = { flex: 1, minHeight: 44, borderRadius: 22, border: "1.5px solid #E5E0D8", background: "#FFF", fontSize: 14, fontWeight: 500, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", cursor: "pointer" };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="agree-title" style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 9999, background: "rgba(26,20,15,0.55)", backdropFilter: "blur(6px)", display: "flex", alignItems: "flex-end" }}>
      <div style={{ width: "100%", maxWidth: 480, margin: "0 auto", background: "#FDFAF7", borderRadius: "24px 24px 0 0", maxHeight: "calc(var(--vvh, 100dvh) - 24px)", overflowY: "auto", padding: "12px 22px calc(18px + env(safe-area-inset-bottom))", animation: "slideUp 0.45s cubic-bezier(.22,1,.36,1)" }}>
        <div aria-hidden="true" style={{ width: 36, height: 4, borderRadius: 2, background: "#E5E0D8", margin: "0 auto 20px" }} />
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47", marginBottom: 6 }}>{update ? "PRIVACY UPDATE" : `WELCOME BACK${first ? `, ${first.toUpperCase()}` : ""}`}</div>
        <h2 id="agree-title" style={{ margin: "0 0 8px", fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, lineHeight: 1.05, color: "#1A1A1A" }}>{update ? "New questions, still private" : "We made it official"}<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></h2>
        <p style={{ margin: "0 0 16px", fontSize: 14.5, lineHeight: 1.5, color: "#666" }}>{update ? "Beauty DNA has a few new optional questions, so we updated our Privacy Policy to cover them." : "cabinet. now has Terms of Service and a Privacy Policy. Here's the short version:"}</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
          {update ? <>
            {row("What's new:", "your best-match foundation or concealer shade, and more about your hair and scalp. Answer only what you want.")}
            {row("Only for matching.", "Other members can't see these answers. Change or delete them anytime.")}
            {row("Never sold,", "never shared with brands or advertisers, and never used to train AI.")}
          </> : <>
          {row("You own your cabinet.", "Edit or delete anything, anytime.")}
          {row("We never sell your personal info.", "Brands only see anonymous trends.")}
          {row("Your activity makes cabinet. smarter,", "including our AI. Turn that off in Settings.")}
          </>}
        </div>
        {oldConcerns && (
          <div style={{ marginBottom: 16 }}>
            <ConsentCheck checked={keep} onChange={setKeep}>Keep using my skin concerns ({user.skinConcerns.join(", ")}) to personalize my matches. Unchecked, they stay saved but unused.</ConsentCheck>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {!update && <button onClick={() => setPolicy("terms")} style={ghost}>Read Terms</button>}
          <button onClick={() => setPolicy("privacy")} style={ghost}>Read Privacy Policy</button>
        </div>
        <AuthBtn label="Agree and continue" onClick={agree} loading={busy} />
        <p style={{ margin: "10px 0 0", textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "#767676" }}>{update ? "By tapping, you agree to the updated Privacy Policy. The Terms haven't changed." : "By tapping, you confirm you're 18+ and agree to the Terms and Privacy Policy."} Questions? hello@my-cabinet.app</p>
      </div>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </div>
  , document.body);
}

const dnaUi = { ShadePicker, logEvent: (...a) => logEvent(...a), toastError, openProfile: (id) => openProfile(id), followsChanged: () => followsChanged() };

// ── In-app: members missing Beauty DNA ──
// Feed card asks the first missing question (hair pattern, then undertone, then skin type);
// one tap opens the sheet with only the missing sections. Later = snooze 7 days; after 2 it
// stops showing in Feed (Beauty DNA stays editable in Edit profile).
const showDnaCard = (me) => !!me?.extrasLoaded && me.termsVersion === CURRENT_TERMS && (dnaGaps(me).skin || dnaGaps(me).hair)
  && (me.dnaSnoozeCount || 0) < 2 && (!me.dnaSnoozedUntil || new Date(me.dnaSnoozedUntil) < new Date());

function DNACatchUpCard({ me, onStart, onLater }) {
  const gaps = dnaGaps(me);
  const ask = gaps.hair ? "hair" : !realTone(me?.undertone) ? "undertone" : "skin";
  const copy = {
    hair:      ["NEW IN BEAUTY DNA", "What's your hair pattern?", "Tap one to find your hair twins. About 20 seconds."],
    undertone: ["FINISH YOUR BEAUTY DNA", "What's your undertone?", "Tap one to sharpen your matches. About 20 seconds."],
    skin:      ["FINISH YOUR BEAUTY DNA", "What's your skin type?", "Tap one to sharpen your matches. About 20 seconds."],
  }[ask];
  const tiles = ask === "hair" ? HAIR_PATTERNS.map(p => ({ key: p.label, label: p.label, svg: p.path, patch: { hairType: p.label } }))
    : ask === "undertone" ? UNDERTONES.map(([l, val]) => ({ key: val, label: l, dot: UNDERTONE_DOTS[val], patch: { undertone: val } }))
    : SKIN_TYPES.map(s => ({ key: s, label: s, patch: { skinType: s } }));
  const tile = { minHeight: 72, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 14, border: "none", background: "#F5F1EC", color: "#1A1A1A", fontSize: 12.5, fontWeight: 500, fontFamily: "'Jost', sans-serif", cursor: "pointer", transition: "transform 0.2s" };
  return (
    <section aria-labelledby="dna-card-title" style={{ background: "#FFF", border: "1.5px solid #E8D5BC", borderRadius: 20, padding: 16, marginBottom: 12, boxShadow: "0 6px 24px rgba(139,111,71,0.10)", animation: "fadeUp 0.45s cubic-bezier(.22,1,.36,1)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#8B6F47" }}>{copy[0]}</span>
        <button onClick={onLater} style={{ minHeight: 36, padding: "0 6px", border: "none", background: "none", fontSize: 13, fontWeight: 500, color: "#767676", fontFamily: "'Jost', sans-serif", cursor: "pointer" }}>Later</button>
      </div>
      <h2 id="dna-card-title" style={{ margin: "0 0 4px", fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A" }}>{copy[1]}</h2>
      <p style={{ margin: "0 0 12px", fontSize: 13.5, lineHeight: 1.45, color: "#666" }}>{copy[2]}</p>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${tiles.length === 4 ? 4 : 3}, minmax(0, 1fr))`, gap: 8 }}>
        {tiles.map(t => (
          <button key={t.key} onClick={() => onStart(t.patch)} style={tile} onPointerDown={e => e.currentTarget.style.transform = "scale(0.96)"} onPointerUp={e => e.currentTarget.style.transform = ""} onPointerLeave={e => e.currentTarget.style.transform = ""}>
            {t.svg && <svg width="24" height="24" viewBox="0 0 28 28" fill="none" stroke="#8B6F47" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={t.svg} /></svg>}
            {t.dot && <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 11, background: t.dot, border: "2px solid #FFF", boxShadow: "0 0 0 1px #E5E0D8" }} />}
            {t.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function DNACatchUpSheet({ me, seed, onClose, onSaved, onDiscover }) {
  const [sections] = useState(() => { const g = dnaGaps(me); return [g.skin && "skin", g.hair && "hair"].filter(Boolean); });
  const [v, setV] = useState(() => ({ ...dnaFromUser(me), ...seed }));
  const [i, setI] = useState(0);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const set = (patch) => setV(prev => ({ ...prev, ...patch }));
  const sec = sections[i], last = i === sections.length - 1, n = sections.length;
  const blocked = sec === "skin" && v.concerns.length > 0 && !v.consent;
  const next = async () => {
    setSaving(true);
    const r = sec === "skin" ? await saveSkinDNA(me.id, v) : await saveHairDNA(me.id, v);
    setSaving(false);
    if (!r) { toastError("Couldn't save — try again"); return; }
    onSaved(r);
    if (last) setDone(true); else setI(i + 1);
  };
  const chips = [realSkin(v.skinType) && `${v.skinType} skin`, realTone(v.undertone) && `${UNDERTONES.find(u => u[1] === v.undertone)?.[0]} undertone`, v.hairType && [v.hairType, (v.hairSubtype || "").toUpperCase()].filter(Boolean).join(" ")].filter(Boolean);
  const footer = done
    ? <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <AuthBtn label="See cabinets like yours" onClick={() => { onClose(true); onDiscover?.(); }} />
        <button onClick={() => onClose(true)} style={{ minHeight: 44, border: "none", background: "none", color: "#767676", fontSize: 14, fontFamily: "'Jost', sans-serif" }}>Back to Feed</button>
      </div>
    : <AuthBtn label={blocked ? "Check the box to save concerns" : last ? "Save to my Beauty DNA" : "Next"} onClick={next} loading={saving} disabled={blocked} />;
  return (
    <BottomSheet onClose={() => onClose(done)} keepFooter padding="0 20px 20px" footer={footer}>
      {done ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "20px 0 8px" }}>
          <div style={{ position: "relative", width: 96, height: 96, marginBottom: 24 }}>
            <span aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #C8B8A2", animation: "dnaRing 1.4s cubic-bezier(.22,1,.36,1) .2s both" }} />
            <span aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #E8D5BC", animation: "dnaRing 1.4s cubic-bezier(.22,1,.36,1) .45s both" }} />
            <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "#1A140F", display: "flex", alignItems: "center", justifyContent: "center", animation: "popIn 0.5s cubic-bezier(.34,1.56,.64,1) both" }}><CheckMark size={40} /></span>
          </div>
          <h2 style={{ margin: "0 0 8px", fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, lineHeight: 1.05, color: "#1A1A1A", animation: "fadeUp 0.45s ease .2s both" }}>Matches sharpened<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></h2>
          <p style={{ margin: "0 0 18px", maxWidth: 300, fontSize: 14.5, lineHeight: 1.5, color: "#666", animation: "fadeUp 0.45s ease .3s both" }}>Your Beauty DNA is complete. We'll use it to find cabinets like yours.</p>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, animation: "fadeUp 0.45s ease .4s both" }}>
            {chips.map(c => <span key={c} style={{ minHeight: 30, padding: "0 12px", borderRadius: 15, background: "#FFF", border: "1.5px solid #E5E0D8", display: "inline-flex", alignItems: "center", fontSize: 13, fontWeight: 500, color: "#1A1A1A" }}>{c}</span>)}
          </div>
        </div>
      ) : (
        <div key={sec} style={{ display: "flex", flexDirection: "column", gap: 16, animation: "fadeUp 0.3s ease" }}>
          <div>
            <div role="progressbar" aria-label={`Beauty DNA, step ${i + 1} of ${n}`} aria-valuenow={i + 1} aria-valuemin={1} aria-valuemax={n} style={{ display: "flex", gap: 4 }}>
              {sections.map((s, k) => <span key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: k <= i ? "#1A140F" : "#E5E0D8", transition: "background 0.3s" }} />)}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 12, fontWeight: 600, color: "#767676" }}>
              <span>Beauty DNA · <span style={{ color: "#8B6F47" }}>{sec === "skin" ? "Skin" : "Hair"}</span></span><span>{i + 1} of {n}</span>
            </div>
          </div>
          {sec === "skin"
            ? <>{dnaTitle("Your skin", "What you've already told us is filled in.")}<SkinFields v={v} set={set} /></>
            : <>{dnaTitle("Your hair", n > 1 ? "The last piece of your Beauty DNA." : "The last piece of your Beauty DNA. Your skin answers are saved.")}<HairFields v={v} set={set} /></>}
        </div>
      )}
    </BottomSheet>
  );
}

// ── Settings › Privacy & data ──
function PrivacySettingsSheet({ user, onClose, onUpdate }) {
  const [policy, setPolicy] = useState(null);
  const hasConcerns = (user?.skinConcerns || []).length > 0;
  const consented = !!user?.concernsConsentAt;
  // Optimistic: update the screen, write, roll back + say so on failure
  const write = async (userPatch, prev, run, msg) => {
    onUpdate(userPatch);
    const { error } = await run();
    if (error) { console.warn("[privacy settings]", error.message); onUpdate(prev); toastError("Couldn't save — try again"); return; }
    if (msg) toast(msg);
  };
  const upd = (patch) => () => supabase.from("profiles").update(patch).eq("id", user.id);
  const consent = (on) => () => supabase.rpc("record_consent", { p_terms_version: null, p_concerns: on });
  const vis = user?.cabinetVisibility === "public" ? "public" : "followers_only";
  const rows = [
    { id: "ai",   label: "Improve cabinet. AI", hint: "Use my activity to train our models", on: !user?.aiOptOut,
      set: (on) => write({ aiOptOut: !on }, { aiOptOut: !!user?.aiOptOut }, upd({ ai_training_opt_out: !on }), on ? "AI use turned on" : "AI use turned off") },
    { id: "ads",  label: "Ads and measurement", hint: "Pixels and matched audiences, e.g. Meta", on: !user?.adsOptOut,
      set: (on) => write({ adsOptOut: !on }, { adsOptOut: !!user?.adsOptOut }, upd({ ads_opt_out: !on }), on ? "Ads measurement on" : "Ads measurement off") },
    { id: "skin", label: "Skin concerns for matching", hint: hasConcerns ? "Private. Never sold or shared" : "Add concerns in Edit profile", on: consented && hasConcerns, disabled: !hasConcerns,
      set: (on) => write(on ? { concernsConsentAt: new Date().toISOString() } : { concernsConsentAt: null, concernsPublic: false }, { concernsConsentAt: user?.concernsConsentAt || null, concernsPublic: !!user?.concernsPublic }, consent(on), on ? "Skin concerns used for matching" : "Skin concerns no longer used") },
  ];
  const head = { margin: "20px 0 8px", fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.1em", color: "#767676" };
  const linkRow = { width: "100%", minHeight: 50, display: "flex", alignItems: "center", justifyContent: "space-between", border: "none", background: "none", padding: 0, fontSize: 14.5, fontWeight: 500, color: "#1A1A1A", fontFamily: "'Jost', sans-serif", textDecoration: "none", cursor: "pointer" };
  const agreed = user?.termsAgreedAt ? new Date(user.termsAgreedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;
  return (
    <BottomSheet onClose={onClose} padding="0 20px 32px">
      <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 600, lineHeight: 1, color: "#1A1A1A" }}>Privacy &amp; data</h2>
      <div style={{ ...head, marginTop: 18 }}>WHO SEES YOUR CABINET</div>
      <Segmented label="Cabinet visibility" options={[["public", "Everyone"], ["followers_only", "Followers only"]]} value={vis}
        onChange={(val) => val !== vis && write({ cabinetVisibility: val }, { cabinetVisibility: user?.cabinetVisibility || "public" }, upd({ cabinet_visibility: val }), val === "public" ? "Your cabinet is public" : "Only followers see your cabinet")} />
      <div style={head}>HOW WE USE YOUR DATA</div>
      <div style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: "0 14px" }}>
        {rows.map((r, k) => (
          <div key={r.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, borderBottom: k < rows.length - 1 ? "1px solid #F0EBE4" : "none" }}>
            <span style={{ display: "flex", flexDirection: "column", gap: 2, opacity: r.disabled ? 0.6 : 1 }}>
              <span id={"ps-" + r.id} style={{ fontSize: 14.5, fontWeight: 500, color: "#1A1A1A" }}>{r.label}</span>
              <span style={{ fontSize: 12, color: "#767676" }}>{r.hint}</span>
            </span>
            <Switch on={r.on} onChange={r.set} labelledBy={"ps-" + r.id} disabled={r.disabled} />
          </div>
        ))}
      </div>
      <div style={head}>YOUR DATA</div>
      <div style={{ background: "#FFF", border: "1.5px solid #EDE9E3", borderRadius: 16, padding: "0 14px" }}>
        <a href="mailto:privacy@my-cabinet.app?subject=Copy%20of%20my%20cabinet.%20data" style={{ ...linkRow, borderBottom: "1px solid #F0EBE4" }}>Download my data<span aria-hidden="true" style={{ color: "#A8A097" }}>›</span></a>
        <button onClick={() => setPolicy("privacy")} style={{ ...linkRow, borderBottom: "1px solid #F0EBE4" }}>Privacy Policy<span aria-hidden="true" style={{ color: "#A8A097" }}>›</span></button>
        <button onClick={() => setPolicy("terms")} style={linkRow}>Terms of Service<span aria-hidden="true" style={{ color: "#A8A097" }}>›</span></button>
      </div>
      {agreed && <p style={{ margin: "10px 4px 0", fontSize: 12, color: "#767676" }}>You agreed to version {user.termsVersion} on {agreed}.</p>}
      <a href="mailto:privacy@my-cabinet.app?subject=Delete%20my%20cabinet.%20account" style={{ marginTop: 20, minHeight: 48, borderRadius: 24, border: "1.5px solid #F2C9C4", background: "#FFF", color: "#B3261E", fontSize: 14.5, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Delete my account</a>
      {policy && <PolicySheet tab={policy} onClose={() => setPolicy(null)} />}
    </BottomSheet>
  );
}

// ─── RESET PASSWORD SCREEN ───────────────────────────────────────────────────
function ResetPasswordScreen({ onDone }) {
  const [password,  setPassword]  = useState("");
  const [confirm,   setConfirm]   = useState("");
  const [loading,   setLoading]   = useState(false);
  const [errors,    setErrors]    = useState({});
  const [done,      setDone]      = useState(false);

  const submit = async () => {
    const e = {};
    if (password.length < 8)       e.password = "Must be at least 8 characters";
    if (password !== confirm)      e.confirm  = "Passwords don't match";
    if (Object.keys(e).length) { setErrors(e); return; }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setErrors({ password: error.message });
      setLoading(false);
      return;
    }
    await supabase.auth.signOut();
    setLoading(false);
    setDone(true);
    setTimeout(onDone, 2000);
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", background: "#F7F5F2", animation: "fadeUp 0.4s ease" }}>
      <div style={{ flex: 1, padding: "56px 24px 0", display: "flex", flexDirection: "column" }}>
        {done ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", paddingBottom: 80 }}>
            <div style={{ fontSize: 56, marginBottom: 16 }}>✓</div>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 600, color: "#1A1A1A", textAlign: "center", marginBottom: 8 }}>Password updated</div>
            <div style={{ fontSize: 14, color: "#AAA", textAlign: "center" }}>Taking you to sign in…</div>
          </div>
        ) : (
          <>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 600, color: "#1A1A1A", marginBottom: 6 }}>Set new password</div>
            <div style={{ fontSize: 14, color: "#AAA", marginBottom: 36, lineHeight: 1.6 }}>Choose something strong. You'll use this to sign in from now on.</div>
            <AuthInput label="NEW PASSWORD" type="password" value={password} onChange={setPassword} placeholder="••••••••" error={errors.password} autoFocus />
            <AuthInput label="CONFIRM PASSWORD" type="password" value={confirm} onChange={setConfirm} placeholder="••••••••" error={errors.confirm} />
            {password.length > 0 && (
              <div style={{ marginTop: -10, marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 4, marginBottom: 5 }}>
                  {[1,2,3,4].map(i => <div key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: password.length >= i*3 ? (password.length >= 12 ? "#7EC8A0" : password.length >= 8 ? "#C8B87E" : "#E07070") : "#E5E0D8", transition: "background 0.3s" }} />)}
                </div>
                <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: password.length >= 12 ? "#7EC8A0" : password.length >= 8 ? "#C8B87E" : "#E07070" }}>
                  {password.length >= 12 ? "Strong" : password.length >= 8 ? "Good" : "Too short"}
                </div>
              </div>
            )}
            <div style={{ marginTop: "auto", paddingBottom: 48 }}>
              <AuthBtn label="Update password" onClick={submit} loading={loading} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function AuthGate({ onAuthenticated }) {
  // An invite link lands on "You're invited" (design #19) while invite_status() checks it;
  // a used-up or unknown link falls back to the waitlist. No link → waitlist.
  const hasInvite = !!readInvite()?.u;
  const [invite, setInvite]         = useState(inviteStatusMemo);
  const home = invite?.ok ? "invited" : "waitlist";
  const [screen, setScreen]         = useState(() => hasInvite && inviteStatusMemo?.ok !== false ? "invited" : "waitlist");
  useEffect(() => {
    if (!hasInvite) return;
    checkInvite().then(d => {
      setInvite(d || { ok: false });
      if (!d?.ok) setScreen(s => s === "invited" ? "waitlist" : s);
    });
  }, []);
  const acceptInvite = () => {
    if (isStandalone()) { setScreen("signup"); return; }
    let skipped = false; try { skipped = sessionStorage.getItem("cabinet_install_skip") === "1"; } catch {}
    setScreen(!skipped && browserKind() !== "desktop" ? "install" : "signup");
  };
  // Someone let in from the waitlist typed their email: open the inviter's link for them. A real page load, so the
  // Home Screen icon (which copies the page's address) keeps the invite too.
  const letIn = async (handle) => {
    const { data } = await supabase.rpc("invite_status", { p_handle: handle });
    if (!data?.ok) return false;
    window.location.replace(`/?u=${encodeURIComponent(handle)}`);
    return true;
  };
  const inviterFirst = (invite?.display_name || invite?.username || "").split(" ")[0];
  const waitNote = invite?.reason === "full" && inviterFirst ? `${inviterFirst}'s invites are all used for now. Join the waitlist and we'll let you in soon.` : null;
  const [pendingUser, setPendingUser] = useState(null);
  const [checking, setChecking]     = useState(true);
  const [resetExpired, setResetExpired] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const hash = window.location.hash;
    // A used-up or expired email link comes back as #error=…&error_code=otp_expired. Say so instead of
    // dropping the person on the invite/waitlist screen with no explanation.
    if (/error_code=(otp_expired|access_denied)|error=access_denied/.test(hash)) {
      window.history.replaceState(null, "", "/");
      setResetExpired(true);
      setChecking(false);
      setScreen("forgot");
      return;
    }
    if (hash.includes("type=recovery")) {
      setChecking(false);
      setScreen("resetPassword");
      return;
    }

    // Reset links from our own email template land on my-cabinet.app/auth/confirm?token_hash=…&type=recovery.
    // The token is only spent here, in the browser, so mail scanners that pre-open links can't use it up.
    const qs = new URLSearchParams(window.location.search);
    const tokenHash = qs.get("token_hash");
    if (window.location.pathname.startsWith("/auth/confirm") && tokenHash && qs.get("type") === "recovery") {
      window.history.replaceState(null, "", "/");
      supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" }).then(({ error }) => {
        if (cancelled) return;
        if (error) { console.warn("[reset] link rejected:", error.message); setResetExpired(true); setScreen("forgot"); }
        else setScreen("resetPassword");
        setChecking(false);
      });
      return () => { cancelled = true; };
    }

    // Hard guarantee: no matter what happens below — reject, hang, or throw —
    // the splash is dismissed within 3s and the user lands on the login screen.
    // A stale session on a flaky/unreachable backend must degrade to "logged
    // out", never trap the user on the black boot screen.
    const failToLogin = (reason) => {
      if (cancelled) return;
      if (reason) console.warn("[AuthGate] boot fell back to login:", reason);
      setChecking(false);
    };

    // With a saved session, give a slow phone network longer to refresh it before falling back
    // to the login screen (3s on cellular was bouncing signed-in people to "Sign in").
    let hasSaved = false; try { hasSaved = Object.keys(localStorage).some(k => k.startsWith("sb-") && k.endsWith("-auth-token")); } catch {}
    const timeout = setTimeout(() => failToLogin("timeout — backend unreachable"), hasSaved ? 8000 : 3000);

    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;

        if (!session?.user) { clearTimeout(timeout); setChecking(false); return; }

        // ✅ Self-profile read — stays on profiles (self-only policy allows this)
        const { data: profile, error } = await supabase.from("profiles")
          .select("id, username, display_name, avatar_url, bio, skin_type, skin_concerns, concerns_public, hair_type, cabinet_name, role, onboarding_complete, notif_asked_at")
          .eq("id", session.user.id)
          .maybeSingle();

        if (cancelled) return;
        if (error) console.warn("[AuthGate] profile fetch error:", error.message);

        // Onboarding can't be skipped by closing the app (2026-12-11): the account exists as soon
        // as the email code is accepted, so a session alone isn't "done". Resume onboarding until
        // onboarding_complete is set. (If the profile can't be read we let them in, never trap.)
        if (profile && profile.onboarding_complete === false) {
          clearTimeout(timeout);
          setPendingUser({ id: session.user.id, email: session.user.email, name: profile.display_name || "", handle: profile.username ? "@" + profile.username : "" });
          setScreen("onboarding"); setChecking(false);
          return;
        }

        const savedThemeId = localStorage.getItem("cabinet_theme_" + session.user.id);
        const savedTheme = savedThemeId ? CABINET_THEMES.find(t => t.id === savedThemeId) || CABINET_THEMES[0] : CABINET_THEMES[0];

        const authedUser = {
          id:           session.user.id,
          email:        session.user.email,
          name:         profile?.display_name || session.user.email,
          handle:       profile?.username ? "@" + profile.username : "@" + session.user.email.split("@")[0],
          avatarUrl:    profile?.avatar_url || null,
          bio:          profile?.bio || null,
          skinType:     profile?.skin_type || null,
          skinConcerns: profile?.skin_concerns || [],
          concernsPublic: !!profile?.concerns_public,
          notifAskedAt: profile?.notif_asked_at || null,
          hairType:     profile?.hair_type || null,
          cabinetName:  profile?.cabinet_name || null,
          cabinetTheme: savedTheme,
          role:         profile?.role || "user",
        };
        // Fewer than ONBOARD_GOAL products → back to the Build step first (admins excluded).
        // If the count can't be read we let them in, never trap.
        if (profile && profile.role !== "admin") {
          const { count, error: cErr } = await supabase.from("user_products").select("id", { count: "exact", head: true })
            .eq("user_id", session.user.id).is("deleted_at", null);
          if (cancelled) return;
          if (!cErr && typeof count === "number" && count < ONBOARD_GOAL) {
            clearTimeout(timeout);
            setPendingUser(authedUser);
            setScreen("catchup"); setChecking(false);
            return;
          }
        }
        clearTimeout(timeout);
        onAuthenticated(authedUser);
      } catch (e) {
        clearTimeout(timeout);
        failToLogin(e?.message || e);
      }
    })();

    return () => { cancelled = true; clearTimeout(timeout); };
  }, []);

  if (checking) return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", background: "#0F0D0B" }}>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 42, fontWeight: 600, color: "#FDFAF7", letterSpacing: "-0.02em" }}>cabinet<span style={{ color: "#C8B8A2", fontStyle: "italic" }}>.</span></div>
    </div>
  );

  if (screen === "waitlist")     return <WaitlistScreen note={waitNote} onLetIn={letIn} onSignIn={() => setScreen("signin")} />;
  if (screen === "invited")      return <InvitedLanding status={invite} onAccept={acceptInvite} onSignIn={() => setScreen("signin")} />;
  if (screen === "install")      return <InstallScreen kind={browserKind()} onContinue={() => setScreen("signup")} onSignIn={() => setScreen("signin")} />;
  if (screen === "splash")       return <SplashScreen onSignIn={() => setScreen("signin")} onSignUp={() => setScreen("signup")} />;
  if (screen === "signin")       return <SignInScreen onBack={() => setScreen(home)} onForgot={() => setScreen("forgot")} onSuccess={user => { if (user.onboardingComplete === false) { setPendingUser(user); setScreen("onboarding"); } else { quietVisit(); onAuthenticated(user); } }} />;
  if (screen === "signup")       return <SignUpScreen onBack={() => setScreen(home)} onSuccess={user => { setPendingUser(user); setScreen("verify"); }} />;
  if (screen === "forgot")       return <ForgotPasswordScreen expired={resetExpired} onBack={() => { setResetExpired(false); setScreen("signin"); }} />;
  if (screen === "verify")       return <VerifyEmailScreen user={pendingUser} onVerified={async () => { await ensureProfileBasics(pendingUser); setScreen("onboarding"); }} />;
  if (screen === "resetPassword") return <ResetPasswordScreen onDone={() => setScreen("signin")} />;
  if (screen === "catchup") return <OnboardingScreen user={pendingUser} catchUp onComplete={() => { quietVisit(); onAuthenticated(pendingUser); }} />;
  if (screen === "onboarding") return <OnboardingScreen user={pendingUser} onComplete={(theme, cabinetName) => { quietVisit(); onAuthenticated({ ...pendingUser, cabinetTheme: theme, cabinetName }); }} />;
  return null;
}

// ─── WHAT'S NEW (Dec 17) ─────────────────────────────────────────────────────
// One-time sheets that turn on at a set time. A tester sees each once, the first time they open the app
// after it goes live, never two in one visit. People who joined after it went live skip it (nothing's "new").
const ANNOUNCEMENTS = [
  { key: "like-save-2026-12-17", at: "2026-12-17T09:00:00-06:00",
    title: <>Love a post? Like it.<br />Want the product? Save it.</>,
    body: "The heart is back for posts, so friends see what you loved. Save sits on the product and goes straight to your wishlist.",
    demo: "like-save", cta: "Got it" },
  { key: "posts-tab-2026-12-17", at: "2026-12-17T16:00:00-06:00",
    title: "Every profile has a Posts tab now",
    body: "Your prompt answers, notes and rebuys live in one place. Tap a friend's Posts to see everything they've shared.",
    demo: "posts", cta: "See my Posts", later: "Later", go: () => { window.__openPosts = true; window.dispatchEvent(new Event("cabinet:open-posts")); } },
];
const seenKey = (k) => `cabinet_seen_${k}`;
function WhatsNew({ blocked = false }) {
  const [current, setCurrent] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {   // re-check when the app comes back to the front, so a sheet that went live while it sat open still shows
    const t = () => { if (document.visibilityState === "visible") setTick(n => n + 1); else window.__whatsNewShown = false; };   // leaving the app ends the visit
    document.addEventListener("visibilitychange", t);
    const iv = setInterval(() => setTick(n => n + 1), 5 * 60e3);
    return () => { document.removeEventListener("visibilitychange", t); clearInterval(iv); };
  }, []);
  useEffect(() => {
    if (blocked || current) return;
    let live = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      const joined = session?.user?.created_at ? new Date(session.user.created_at).getTime() : 0;
      const seen = (k) => { try { return !!localStorage.getItem(seenKey(k)); } catch { return false; } };
      const due = ANNOUNCEMENTS.find(a => Date.now() >= new Date(a.at).getTime() && !seen(a.key) && joined && joined < new Date(a.at).getTime());
      if (live && due && !window.__whatsNewShown && claimPopup()) { window.__whatsNewShown = true; setCurrent(due); }   // once per visit
    });
    return () => { live = false; };
  }, [blocked, tick, current]);
  if (!current) return null;
  const close = (go) => { try { localStorage.setItem(seenKey(current.key), new Date().toISOString()); } catch {} setCurrent(null); if (go) current.go?.(); };
  const mono = { fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" };
  return (
    <BottomSheet onClose={() => close(false)} padding="4px 24px 28px">
      <div style={{ ...mono, color: "#D4006A", marginBottom: 6 }}>New in cabinet.</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 600, lineHeight: 1.1, color: "#1A1A1A", marginBottom: 16 }}>{current.title}</div>
      {current.demo === "like-save" && (
        <div style={{ border: "1.5px solid #EDE9E3", borderRadius: 16, padding: 14, marginBottom: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#F7F4F0", borderRadius: 12, padding: 10 }}>
            <div style={{ width: 40, height: 48, borderRadius: 8, background: "#FFF", border: "1px solid #EDE9E3" }} />
            <div style={{ flex: 1, fontSize: 14, color: "#1A1A1A" }}>A product in a friend's post</div>
            <span style={{ minHeight: 32, padding: "0 12px", borderRadius: 20, background: "#D4006A", color: "#FFF", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", boxShadow: "0 0 0 4px #FBD5E1" }}>+ Save</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 36, height: 36, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 0 4px #FBD5E1" }}><HeartIcon on size={20} /></span>
            <span style={{ fontSize: 13, color: "#767676" }}>Tells your friend you loved it</span>
          </div>
        </div>
      )}
      {current.demo === "posts" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {[["Prompt", "#8B6F47", "Your answers to the week's prompts"], ["Note", "#8B6F47", "What you wrote about a product"], ["↻ Rebuy", "#1F5C38", "The things you'd buy again"]].map(([l, c, t]) => (
            <div key={l} style={{ border: "1.5px solid #EDE9E3", borderRadius: 12, padding: 12 }}>
              <div style={{ ...mono, color: c, marginBottom: 3 }}>{l}</div>
              <div style={{ fontSize: 14, color: "#1A1A1A" }}>{t}</div>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 15, lineHeight: 1.5, color: "#555", marginBottom: 20 }}>{current.body}</div>
      <div style={{ display: "flex", gap: 10 }}>
        {current.later && <button onClick={() => close(false)} style={{ flex: 1, height: 52, borderRadius: 14, border: "1.5px solid #1A1A1A", background: "#FFF", color: "#1A1A1A", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif" }}>{current.later}</button>}
        <button onClick={() => close(true)} style={{ flex: 1, height: 52, borderRadius: 14, border: "none", background: "#1A1A1A", color: "#FFF", fontSize: 15, fontWeight: 500, fontFamily: "'Jost', sans-serif" }}>{current.cta}</button>
      </div>
    </BottomSheet>
  );
}

// ─── ROOT APP ────────────────────────────────────────────────────────────────
export default function App() {
  const [authedUser, setAuthedUser]     = useState(null);
  const [activeTab, setActiveTab]       = useState("feed");
  useEffect(() => {
    const go = () => setActiveTab("cabinet");
    window.addEventListener("cabinet:open-wishlist", go);
    window.addEventListener("cabinet:open-posts", go);
    return () => { window.removeEventListener("cabinet:open-wishlist", go); window.removeEventListener("cabinet:open-posts", go); };
  }, []);
  const [discoverFilter, setDiscoverFilter] = useState("all");   // which Discover pill opens first
  const [cabinetTheme, setCabinetTheme] = useState(CABINET_THEMES[0]);
  const [myProducts, setMyProducts]     = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [loadingCabinet, setLoadingCabinet] = useState(false);
  const keyboardOpen = useKeyboardOpen();
  useViewportSync();
  const [profileView, setProfileView]   = useState(null);   // { user, productId } — someone else's cabinet, openable from anywhere
  const [followVersion, setFollowVersion] = useState(0);    // bump → Discover reloads who you follow
  const [ownProductToOpen, setOwnProductToOpen] = useState(null);
  const [ownCommentsToOpen, setOwnCommentsToOpen] = useState(false);
  const [promptToOpen, setPromptToOpen] = useState(null);
  const [surveyToOpen, setSurveyToOpen] = useState(null);   // a survey key from a notification or link
  useImageUpdates((id, url) => setMyProducts(prev => prev.map(withImage(id, url))));
  const [showNotifyAsk, setShowNotifyAsk] = useState(false);
  useEffect(() => {
    if (!authedUser?.id || !pushSupported()) return;
    // Allowed already → refresh this device's subscription (keeps the pool current, revives dead ones)
    if (notifPermission() === "granted") { savePushSubscription().catch(e => console.warn("[push refresh]", e)); return; }
    // Never asked, inside the Home Screen app → ask once, a moment after opening
    // Asked once per device (a new Home Screen install, like the move to my-cabinet.app, asks again)
    let askedHere = false; try { askedHere = localStorage.getItem("cabinet_notif_asked_here") === "1"; } catch {}
    if (notifPermission() === "default" && isStandalone() && !askedHere) {
      const t = setTimeout(() => { if (claimPopup()) setShowNotifyAsk(true); }, 2500);
      return () => clearTimeout(t);
    }
  }, [authedUser?.id]);

  // Consent + Beauty DNA fields (2026-12-15), read once after sign-in. If the columns aren't there yet
  // (migration not applied), nothing new shows and the app works as before.
  useEffect(() => {
    if (!authedUser?.id) return;
    supabase.from("profiles").select(PROFILE_EXTRAS).eq("id", authedUser.id).maybeSingle().then(({ data, error }) => {
      if (error || !data) { console.warn("[profile extras]", error?.message || "no row"); setAuthedUser(u => u && ({ ...u, extrasFailed: true })); return; }
      setAuthedUser(u => u && ({ ...u, ...extrasToUser(data, u.id) }));
    });
  }, [authedUser?.id]);
  const patchUser = (patch) => setAuthedUser(u => u && ({ ...u, ...patch }));
  useEffect(() => {   // "See everyone like me" from Edit profile
    const go = () => { setProfileView(null); setDiscoverFilter("people"); setActiveTab("discover"); };
    window.addEventListener("cabinet:discover-people", go);
    return () => window.removeEventListener("cabinet:discover-people", go);
  }, []);
  const needsAgree = !!authedUser?.extrasLoaded && authedUser.termsVersion !== CURRENT_TERMS;
  // my-cabinet.app/?dna=start opens the Beauty DNA questions, once you're in and past the Terms sheet
  const [dnaLink, setDnaLink] = useState(null);   // start | signup (previews: walk through signup)
  useEffect(() => { if (authedUser?.extrasLoaded && !needsAgree) { const v = takeDnaStart(); if (v) { quietVisit(); setDnaLink(v); } } }, [authedUser?.extrasLoaded, needsAgree]);
  useEffect(() => { if (needsAgree) quietVisit(); }, [needsAgree]);   // the Terms sheet is this visit's one interruption
  const termsSettled = !!authedUser?.extrasFailed || (!!authedUser?.extrasLoaded && !needsAgree);

  // Activity: load on sign-in, refresh every 60s and whenever the app comes back to the foreground
  useEffect(() => {
    if (!authedUser?.id) { activityStore.reset(); return; }
    activityStore.load();
    const t = setInterval(() => activityStore.load(), 60000);
    const onVis = () => { if (document.visibilityState === "visible") activityStore.load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [authedUser?.id]);
  useEffect(() => {
    appActions.openOwnProduct = (productId, opts = {}) => { setProfileView(null); setActiveTab("cabinet"); setOwnCommentsToOpen(!!opts.openComments); setOwnProductToOpen(productId); };
    return () => { appActions.openOwnProduct = null; };
  }, []);

  // A wishlist item opened from the bell or a push link
  const [wishOpen, setWishOpen] = useState(null);
  useEffect(() => {
    const fn = async (e) => {
      const { ownerId, productId, openComments } = e.detail || {};
      if (!ownerId || !productId) return;
      const [{ data }, { data: prof }] = await Promise.all([
        supabase.rpc("wishlist_items", { p_user: ownerId }),
        supabase.from("profiles_public").select("display_name, username").eq("id", ownerId).maybeSingle(),
      ]);
      const rows = (data || []).filter(r => r.product_id === productId);   // can be saved from two people: open the one with the note
      const row = rows.find(r => r.note_at) || rows[0];
      if (!row) { toast("That's no longer on the wishlist"); return; }
      setWishOpen({ item: mapWishlistRow(row, ownerId), ownerId, own: ownerId === authedUser?.id, name: prof?.display_name || prof?.username || "", openComments: !!openComments });
    };
    window.addEventListener("cabinet:open-wish", fn);
    return () => window.removeEventListener("cabinet:open-wish", fn);
  }, [authedUser?.id]);

  // Opened from a notification (?open=mine:<productId> | user:<username> | thread:<ownerId>:<productId>, &n=<activity id>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const open = params.get("open"), n = params.get("n");
    if (open || n) {
      try { sessionStorage.setItem("cabinet_pending_open", JSON.stringify({ open, n })); } catch {}
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const handlePushOpen = (pending) => {
    if (!pending) return;
    if (pending.n) {
      supabase.rpc("mark_push_opened", { p_activity: pending.n }).then(({ error }) => { if (error) console.warn("[push opened]", error.message); });
      activityStore.markRead([pending.n]);
    }
    const [kind, val, extra, flag] = (pending.open || "").split(":");
    if (kind === "activity") { setProfileView(null); setActiveTab("feed"); window.__openActivity = true; window.dispatchEvent(new Event("cabinet:open-activity")); }   // a grouped push opens the bell
    else if (kind === "wish" && val && extra) setTimeout(() => openWishItem(val, extra, { openComments: flag === "c" }), 300);
    else if (kind === "item" && val && extra) setTimeout(() => openProfile(val, { productId: extra }), 300);
    else if (kind === "thread" && val && extra) setTimeout(() => openProfile(val, { productId: extra, openComments: true }), 300);
    else if (kind === "mine" && val) setTimeout(() => appActions.openOwnProduct?.(val, { openComments: extra === "c" }), 300);
    else if (kind === "user" && val) setTimeout(() => openProfile({ username: val }), 300);
    else if (kind === "prompt" && val) { setProfileView(null); setActiveTab("feed"); setPromptToOpen(val); }
    else if (kind === "survey" && val) { setProfileView(null); setActiveTab("feed"); setSurveyToOpen(val); }
  };
  // App was closed: the link arrived in the address (saved above), handled once signed in
  useEffect(() => {
    if (!authedUser?.id) return;
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem("cabinet_pending_open") || "null"); sessionStorage.removeItem("cabinet_pending_open"); } catch {}
    if (pending) quietVisit();
    handlePushOpen(pending);
  }, [authedUser?.id]);
  // App was already open: the service worker hands the link over directly
  useEffect(() => {
    if (!authedUser?.id || !navigator.serviceWorker) return;
    const onMsg = (e) => {
      if (e.data?.type !== "push-open") return;
      try {
        const u = new URL(e.data.url, window.location.origin);
        if (u.pathname !== "/") { window.location.assign(u.href); return; }   // e.g. the admin review page
        handlePushOpen({ open: u.searchParams.get("open"), n: u.searchParams.get("n") });
      } catch {}
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, [authedUser?.id]);

  // Share links (?u=username&p=productId): remember them through sign-in/sign-up, clean the URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const u = params.get("u");
    if (u) {
      // B37 (2026-12-17): the Home Screen icon's start address keeps the invite (?u=inviter, see
      // api/manifest.js), so it is on EVERY launch, not just the first. Once the person has an
      // account on this Home Screen app, that ?u is the icon's address, not a link they tapped:
      // clean it up without opening the inviter's cabinet again.
      let standalone = false, signedIn = false;
      try { standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch {}
      try { signedIn = Object.keys(localStorage).some(k => k.startsWith("sb-") && k.endsWith("-auth-token")); } catch {}
      if (standalone && signedIn) { window.history.replaceState(null, "", window.location.pathname); return; }
      // B50 (Dec 23): ?u is also there when nobody tapped a link: index.html puts a saved invite back for anyone
      // signed out, and the Home Screen icon carries it. Opening it after sign-in dropped returning members on the
      // inviter's cabinet. Now: a cabinet link opens only if you're already signed in, a product link also waits
      // through sign-in, and an invite only says who invited you. Everyone else lands on the Feed.
      const tapped = !standalone && !window.__inviteRestored;
      if (tapped && (signedIn || params.get("p"))) try { sessionStorage.setItem("cabinet_pending_link", JSON.stringify({ u, p: params.get("p") })); } catch {}
      try { localStorage.setItem(INVITE_KEY, JSON.stringify({ u: u.toLowerCase().replace(/[^a-z0-9_]/g, ""), p: params.get("p") || null })); } catch {}
      // Signed out: leave ?u in the address. Instagram's "Open in browser" (and copying the link) passes on
      // the current address, so cleaning it here dropped the invite and landed people on the waitlist.
      if (signedIn) window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // …then clean it once they're in, so a refresh doesn't reopen the inviter's cabinet
  useEffect(() => {
    if (authedUser?.id && new URLSearchParams(window.location.search).has("u")) window.history.replaceState(null, "", window.location.pathname);
  }, [authedUser?.id]);

  // openProfile(userObj | userId | {username}, { productId }) — used by feed, comments, Discover, share links
  useEffect(() => {
    appActions.openProfile = async (target, opts = {}) => {
      let user = typeof target === "object" && target?.name ? target : null;
      if (!user) {
        const q = supabase.from("profiles_public").select("id, username, display_name, avatar_url, bio, follower_count, following_count");
        const { data } = typeof target === "string"
          ? await q.eq("id", target).maybeSingle()
          : await q.eq("username", target?.username || "").maybeSingle();
        if (!data) { toastError("That cabinet isn't available"); return; }
        user = toUserCard(data);
      }
      if (user.id === authedUser?.id) { setProfileView(null); setActiveTab("cabinet"); return; }
      // Push a history entry so iOS back-swipe / browser back closes the profile instead of leaving the app
      window.history.pushState({ cabinetProfile: user.id }, "");
      setProfileView({ user, productId: opts.productId || null, openComments: !!opts.openComments });
    };
    return () => { appActions.openProfile = null; };
  }, [authedUser?.id]);

  const profileIdRef = useRef(null); profileIdRef.current = profileView?.user?.id || null;
  useEffect(() => {
    // Back from a followers list lands on the profile's own history entry: keep that profile open.
    const onPop = (e) => { if (e.state?.cabinetProfile && e.state.cabinetProfile === profileIdRef.current) return; setProfileView(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    appActions.openPeople = () => { if (profileIdRef.current) setProfileView(null); setDiscoverFilter("people"); setActiveTab("discover"); };
    return () => { appActions.openPeople = null; };
  }, []);
  const closeProfile = () => { if (window.history.state?.cabinetProfile) window.history.back(); else setProfileView(null); };

  // After sign-in, follow a pending share link
  useEffect(() => {
    if (!authedUser?.id) return;
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem("cabinet_pending_link") || "null"); sessionStorage.removeItem("cabinet_pending_link"); } catch {}
    if (pending?.u) quietVisit();   // they came to see something: nothing pops up over it
    if (pending?.u) setTimeout(() => openProfile({ username: pending.u }, { productId: pending.p }), 300);
  }, [authedUser?.id]);

  // Safety net (2026-12-11): the Cabinet tab reloads from the database when you switch to it
  // or come back to the app, so changes made elsewhere (a photo found, an admin fix, another
  // device) show up without a restart. Silent (no loading state), at most once every 10s.
  const lastCabinetLoad = useRef(0);
  const refreshCabinet = () => {
    if (!authedUser?.id || Date.now() - lastCabinetLoad.current < 10000) return;
    loadCabinet(authedUser.id, { silent: true });
  };
  // Your follower/following counts come from the database (the source of truth), refreshed after
  // any follow change and whenever the app comes back to the front
  useEffect(() => {
    if (!authedUser?.id) return;
    const refreshCounts = async () => {
      const { data } = await supabase.from("profiles").select("follower_count, following_count").eq("id", authedUser.id).maybeSingle();
      if (data) setAuthedUser(u => u && ({ ...u, followerCount: data.follower_count || 0, followingCount: data.following_count || 0 }));
    };
    const onVis = () => { if (document.visibilityState === "visible") refreshCounts(); };
    window.addEventListener("cabinet:follows", refreshCounts);
    document.addEventListener("visibilitychange", onVis);
    refreshCounts();
    return () => { window.removeEventListener("cabinet:follows", refreshCounts); document.removeEventListener("visibilitychange", onVis); };
  }, [authedUser?.id]);

  useEffect(() => {
    if (!authedUser?.id) return;
    const seen = () => supabase.rpc("touch_last_seen").then(() => {}, () => {});   // server keeps it to one write per 15 min
    seen();
    const onVis = () => { if (document.visibilityState === "visible") { refreshCabinet(); seen(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [authedUser?.id]);
  useEffect(() => { if (activeTab === "cabinet") refreshCabinet(); }, [activeTab]);

  const loadCabinet = async (userId, { silent = false } = {}) => {
    lastCabinetLoad.current = Date.now();
    if (!silent) setLoadingCabinet(true);
    const savedThemeId = localStorage.getItem("cabinet_theme_" + userId);
    if (savedThemeId) { const saved = CABINET_THEMES.find(t => t.id === savedThemeId); if (saved) setCabinetTheme(saved); }

    const { data: userProducts, error: loadErr } = await supabase.from("user_products")
      .select("id, product_id, status, notes, shade, shade_hex, created_at, products ( id, name, price_usd, image_url, product_lines ( name, category, brands ( name ) ) )")
      .eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: false });

    if (loadErr) console.warn("[loadCabinet]", loadErr.message);
    else if (!userProducts?.length) setMyProducts([]);   // emptied elsewhere → show it (a failed load keeps what's on screen)
    if (userProducts?.length > 0) {
      const seen = new Set();
      const products = [];
      for (const up of userProducts) {
        if (seen.has(up.id) || !up.products) continue;   // one item per cabinet row (a product can be here once per shade)
        seen.add(up.id);
        const p = up.products;
        const pl = p.product_lines;
        products.push({ id: p.id, user_product_id: up.id, name: pl?.name || p.name, sku: p.name, brand: pl?.brands?.name || "", category: pl?.category || "other", price: p.price_usd ? `$${p.price_usd}` : "", image_url: p.image_url, emoji: categoryEmoji(pl?.category), color: categoryColor(pl?.category), status: up.status, addedAt: up.created_at, note: up.notes || "", shade: up.shade || "", shadeHex: up.shade_hex || "" });
      }
      setMyProducts(products);
    }
    if (!silent) setLoadingCabinet(false);
  };

  const handleAuthenticated = (user) => { if (user.cabinetTheme) setCabinetTheme(user.cabinetTheme); setAuthedUser(user); if (user.id) loadCabinet(user.id); };
  const handleSignOut       = () => { setAuthedUser(null); setActiveTab("feed"); setCabinetTheme(CABINET_THEMES[0]); setMyProducts([]); };

  // Scan results: add several at once, one confirmation
  const handleBulkAdd = async (list) => {
    if (!authedUser?.id || !list?.length) return;
    let added = 0, already = 0, failed = 0;
    for (const p of list) {
      if (!p?.id) { failed++; continue; }
      if (ownsShade(myProducts, p)) { already++; continue; }
      const { error } = await supabase.from("user_products").insert({ user_id: authedUser.id, product_id: p.id, status: "using", ...(p.shade ? { shade: String(p.shade).slice(0, 60) } : {}) });
      if (!error) { added++; if (p.shade) requestShadePhoto(p.id, p.shade); }
      else if (error.code === "23505") already++;
      else { failed++; console.warn("[bulkAdd]", error.message); }
    }
    await loadCabinet(authedUser.id);
    // every product the user checked is accounted for in the message
    const extra = [already && `${already} already in your cabinet`, failed && `${failed} couldn't be added`].filter(Boolean).join(" · ");
    if (failed && !added) toastError(`Couldn't add ${failed === 1 ? "that product" : "those products"} — try again`);
    else if (added) toast(`Added ${added} to your cabinet ✓${extra ? " · " + extra : ""}`, { action: { label: "View", onClick: () => setActiveTab("cabinet") } });
    else toast(`Already in your cabinet ✓`);
  };

  const handleAddProduct = async (product) => {
    if (ownsShade(myProducts, product)) { toast(product.shade ? `${product.shade} is already in your cabinet ✓` : "Already in your cabinet ✓"); return; }
    const carryNote = (product.carryNote || "").trim().slice(0, NOTE_MAX);   // "I got it" brings the wishlist note along
    product = { ...product, user_product_id: undefined, note: carryNote, status: "using", carryNote: undefined };
    setMyProducts(prev => ownsShade(prev, product) ? prev : [{ ...product, addedAt: new Date().toISOString() }, ...prev]);   // newest first, same as a reload
    const viewCabinet = { label: "View", onClick: () => setActiveTab("cabinet") };

    if (!authedUser?.id || !product.id) return;

    const isUUID = typeof product.id === "string" && /^[0-9a-f-]{36}$/.test(product.id);
    if (!isUUID) {
      console.info("[handleAddProduct] skipping DB write — mock product id:", product.id);
      return;
    }

    const { data, error } = await supabase
      .from("user_products")
      .insert({ user_id: authedUser.id, product_id: product.id, status: "using", added_from_user_id: product.addedFrom || null, ...(product.shade ? { shade: String(product.shade).slice(0, 60), shade_hex: product.shadeHex || null } : {}) })
      .select("id")
      .single();
    if (!error && product.shade) requestShadePhoto(product.id, product.shade);

    if (error?.code === "23505") {
      // Unique index user_products_one_live_per_product: it's already in the cabinet.
      // Not a failure — link the UI to the existing row instead.
      const { data: existing } = await supabase.from("user_products")
        .select("id, status, shade").eq("user_id", authedUser.id).eq("product_id", product.id)
        .is("deleted_at", null);
      const row = (existing || []).find(r => shadeKey(r.shade) === shadeKey(product.shade));
      if (row) setMyProducts(prev => prev.map(p => sameItem(p, product) && !p.user_product_id ? { ...p, user_product_id: row.id, status: row.status } : p));
      toast("Already in your cabinet ✓", { action: viewCabinet });
    } else if (error) {
      console.warn("[handleAddProduct] insert error:", error.message);
      setMyProducts(prev => prev.filter(p => !(sameItem(p, product) && !p.user_product_id)));  // roll back the optimistic add
      toastError("Couldn't add — try again");
      return false;
    } else if (data?.id) {
      toast("Added to your cabinet ✓", { action: viewCabinet });
      setMyProducts(prev => prev.map(p => sameItem(p, product) && !p.user_product_id ? { ...p, user_product_id: data.id } : p));
      if (carryNote) handleSaveNote({ ...product, user_product_id: data.id }, carryNote, "");
    }
  };

  // Soft-delete / restore go through the set_user_product_deleted RPC (SECURITY DEFINER,
  // owner-checked). Direct UPDATEs of deleted_at are rejected by RLS because the
  // SELECT policy filters deleted_at IS NULL.
  const setProductDeleted = async (product, deleted) => {
    const { error } = await supabase.rpc("set_user_product_deleted", {
      p_user_product_id: product.user_product_id || null,
      p_product_id:      product.id,
      p_deleted:         deleted,
    });
    return error;
  };

  const handleRestoreProduct = async (product, persist) => {
    setMyProducts(prev => prev.find(p => sameItem(p, product)) ? prev : [product, ...prev]);

    if (!persist || !authedUser?.id) return;

    const error = await setProductDeleted(product, false);
    if (error) {
      console.warn("[handleRestoreProduct] undelete error:", error.message);
      toastError("Couldn't undo — try again");
      setMyProducts(prev => prev.filter(p => !sameItem(p, product)));  // keep UI honest
    }
  };

  const handleRemoveProduct = async (product, persist) => {
    if (!persist) { setMyProducts(prev => prev.filter(p => !sameItem(p, product))); return; }

    if (!authedUser?.id) return;

    const error = await setProductDeleted(product, true);
    if (error) {
      console.warn("[handleRemoveProduct] soft-delete error:", error.message);
      toastError("Couldn't remove — try again");
      setMyProducts(prev => prev.find(p => sameItem(p, product)) ? prev : [product, ...prev]);  // roll back
    }
  };

  // Something's wrong? (Dec 16): swap the catalog product behind one of my cabinet rows,
  // or fix / suggest brand, name, category. Both reload the cabinet so every card updates.
  const handleSwapProduct = async (product, target) => {
    if (!authedUser?.id || !product?.user_product_id || !target?.id) { toastError("Couldn't swap — try again"); return false; }
    const { error } = await supabase.rpc("swap_cabinet_product", { p_user_product_id: product.user_product_id, p_new_product_id: target.id });
    if (error) {
      console.warn("[handleSwapProduct]", error.message);
      toastError(/already in your cabinet/i.test(error.message) ? "That one's already in your cabinet" : "Couldn't swap — try again");
      return false;
    }
    await loadCabinet(authedUser.id, { silent: true });
    if (product.shade) requestShadePhoto(target.id, product.shade);
    toast(`Swapped to ${target.brand ? target.brand + " " : ""}${target.name}`);
    return true;
  };
  const handleFlagPhoto = async (product, reason) => {
    if (!authedUser?.id || !reason) return false;
    const { data, error } = await supabase.rpc("flag_product_photo", { p_product_id: product.id, p_reason: reason, p_shade: product.shade || null });
    if (error) {
      console.warn("[handleFlagPhoto]", error.message);
      toastError(/limit/i.test(error.message) ? "You've hit today's limit for flags" : "Couldn't flag it — try again");
      return false;
    }
    if (data === "removed" || data === "shade_removed") {
      if (data === "shade_removed") { shadeStore.rows.set(`${product.id}|${shadeKey(product.shade)}`, null); shadeStore.emit(); }
      await loadCabinet(authedUser.id, { silent: true });
      toast("Thanks — photo taken down. We'll find a better one");
    } else toast("Thanks — we'll take another look at that photo");
    return true;
  };
  const handleFixDetails = async (product, fix) => {
    if (!authedUser?.id) return false;
    const { data, error } = await supabase.rpc("fix_product_details", { p_product_id: product.id, p_brand: fix.brand, p_name: fix.name, p_category: fix.category, p_note: fix.note });
    if (error) {
      console.warn("[handleFixDetails]", error.message);
      toastError(/limit/i.test(error.message) ? "You've hit today's limit for fixes" : /characters/.test(error.message) ? error.message.replace(/^.*?: /, "") : "Couldn't save — try again");
      return false;
    }
    if (data === "applied") { await loadCabinet(authedUser.id, { silent: true }); toast("Fixed"); }
    else if (data === "suggested") toast("Thanks, sent for a quick check");
    return true;
  };

  const handleSaveShade = async (product, shade, hex) => {
    if (!authedUser?.id) return false;
    const q = supabase.from("user_products").update({ shade, shade_hex: hex }).is("deleted_at", null);
    const { error } = product.user_product_id ? await q.eq("id", product.user_product_id) : await q.eq("user_id", authedUser.id).eq("product_id", product.id);
    if (error) { console.warn("[handleSaveShade]", error.message); if (error.code === "23505") toastError("That shade is already in your cabinet"); return false; }
    setMyProducts(prev => prev.map(p => sameItem(p, product) ? { ...p, shade: shade || "", shadeHex: hex || "" } : p));
    if (shade) requestShadePhoto(product.id, shade);
    return true;
  };

  // Notes are public (visible on the cabinet). The FIRST note on a product creates one
  // feed post; edits update that post's text; clearing the note removes the post.
  // Returns false on failure so the sheet can show an error.
  const handleSaveNote = async (product, text, previous = "", { fresh = false } = {}) => {
    if (!authedUser?.id) return false;
    const notes = text || null;
    const q = supabase.from("user_products").update({ notes }).is("deleted_at", null);
    const { error } = product.user_product_id
      ? await q.eq("id", product.user_product_id)
      : await q.eq("user_id", authedUser.id).eq("product_id", product.id);
    if (error) { console.warn("[handleSaveNote]", error.message); return false; }

    setMyProducts(prev => prev.map(p => sameItem(p, product) ? { ...p, note: text } : p));

    // Feed side — best effort; a feed hiccup never loses the note itself
    try {
      if (!text) {
        await supabase.from("feed_posts").delete().eq("user_id", authedUser.id).eq("product_id", product.id).eq("post_type", "note");
      } else if (!previous) {
        const { error: insErr } = await supabase.from("feed_posts").insert({ user_id: authedUser.id, product_id: product.id, post_type: "note", note: text });
        if (insErr?.code === "23505") {   // post already exists (note was cleared + re-added fast) → update instead
          await supabase.from("feed_posts").update({ note: text }).eq("user_id", authedUser.id).eq("product_id", product.id).eq("post_type", "note");
        }
      } else {
        // one Feed post per item: an edit changes its words, a new note also brings it back to the top
        await supabase.from("feed_posts").update(fresh ? { note: text, created_at: new Date().toISOString() } : { note: text }).eq("user_id", authedUser.id).eq("product_id", product.id).eq("post_type", "note");
      }
    } catch (e) { console.warn("[handleSaveNote] feed", e); }
    return true;
  };

  const handleThemeChange = (theme) => {
    setCabinetTheme(theme);
    if (authedUser?.id) localStorage.setItem("cabinet_theme_" + authedUser.id, theme.id);
  };

  const handleRepurchaseChange = async (product, status, { silent = false } = {}) => {
    const previous = product.status || "using";
    setMyProducts(prev => prev.map(p => sameItem(p, product) ? { ...p, status } : p));

    if (!authedUser?.id) return;

    const query = supabase.from("user_products").update({ status }).is("deleted_at", null);

    const { error } = product.user_product_id
      ? await query.eq("id", product.user_product_id)
      : await query.eq("user_id", authedUser.id).eq("product_id", product.id);

    if (error) {
      console.warn("[handleRepurchaseChange] update error:", error.message);
      setMyProducts(prev => prev.map(p => sameItem(p, product) ? { ...p, status: previous } : p));  // roll back
      toastError();
      return;
    }
    if (silent) return;
    const undo = { label: "Undo", onClick: () => handleRepurchaseChange({ ...product, status }, previous, { silent: true }) };
    const msg = status === "repurchased" ? "You'd rebuy this ↻"
      : status === "discontinued" ? "Moved to Tried & moved on"
      : previous === "discontinued" ? "Moved back to your cabinet"
      : "Rebuy answer removed";
    toast(msg, { action: undo });
  };

  const shell = (children) => (
    // Pinned to the visible viewport: when the keyboard opens the shell shrinks, so
    // bottom-anchored buttons (auth "Continue", onboarding) stay above it
    <div style={{ maxWidth: 480, margin: "0 auto", position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", display: "flex", flexDirection: "column", background: "#F7F5F2", overflow: "hidden" }}>
      <GlobalStyles />
      {children}
      <ToastHost />
    </div>
  );

  if (!authedUser) return shell(<AuthGate onAuthenticated={handleAuthenticated} />);
  popups.covered = !!(profileView || wishOpen || showAddModal || activeTab !== "feed");
  const wishSheet = wishOpen && <WishlistItemSheet key={wishOpen.ownerId + wishOpen.item.id} item={wishOpen.item} own={wishOpen.own} wisherId={wishOpen.ownerId} listOwnerName={wishOpen.name}
    openComments={wishOpen.openComments} onClose={() => setWishOpen(null)} onAddProduct={handleAddProduct} ownedIds={ownedIndex(myProducts)} />;

  return shell(<>
    {wishSheet}
    {activeTab === "feed"     && <FeedTab currentUserId={authedUser?.id} myProducts={myProducts} onAddProduct={handleAddProduct} openPromptId={promptToOpen} onPromptOpened={() => setPromptToOpen(null)} openSurveyKey={surveyToOpen} onSurveyOpened={() => setSurveyToOpen(null)}
      me={authedUser} onUserPatch={patchUser} onDiscover={() => { if (profileView) closeProfile(); setDiscoverFilter("people"); setActiveTab("discover"); }} />}
    {activeTab === "discover" && <DiscoverTab initialFilter={discoverFilter} myProducts={myProducts} onAddProduct={handleAddProduct} currentUserId={authedUser?.id} followVersion={followVersion} onFollowChange={(delta) => setAuthedUser(u => ({ ...u, followingCount: Math.max(0, (u.followingCount || 0) + delta) }))} />}
    {activeTab === "cabinet"  && <ProfileTab user={authedUser} products={myProducts} theme={cabinetTheme} onThemeChange={handleThemeChange} onAddProduct={handleAddProduct} onRemoveProduct={handleRemoveProduct} onRestoreProduct={handleRestoreProduct} onRepurchaseChange={handleRepurchaseChange} onSaveNote={handleSaveNote} onSaveShade={handleSaveShade} onSwapProduct={handleSwapProduct} onFixDetails={handleFixDetails} onFlagPhoto={handleFlagPhoto} openProductId={ownProductToOpen} openProductComments={ownCommentsToOpen} onProductOpened={() => { setOwnProductToOpen(null); setOwnCommentsToOpen(false); }} onSignOut={handleSignOut} onUpdateUser={u => setAuthedUser(u)} loading={loadingCabinet} />}
    {profileView && (
      <UserProfileView key={profileView.user.id + (profileView.productId || "")} user={profileView.user} initialProductId={profileView.productId} initialOpenComments={profileView.openComments}
        onBack={closeProfile} currentUserId={authedUser?.id} onAddProduct={handleAddProduct}
        ownedIds={ownedIndex(myProducts)} me={authedUser}
        onFollowChange={(_id, isNowFollowing) => { setFollowVersion(v => v + 1); setAuthedUser(u => ({ ...u, followingCount: Math.max(0, (u.followingCount || 0) + (isNowFollowing ? 1 : -1)) })); }} />
    )}
    {needsAgree && <AgreeSheet user={authedUser} onDone={patchUser} />}
    {dnaLink === "start" && <BeautyDnaFlow user={authedUser} via="link" ui={dnaUi} onSaved={patchUser} onClose={() => setDnaLink(null)} onDiscover={() => window.dispatchEvent(new Event("cabinet:discover-people"))} />}
    {dnaLink === "signup" && createPortal(<div style={{ position: "fixed", left: 0, right: 0, top: "var(--vvtop, 0px)", height: "var(--vvh, 100dvh)", zIndex: 9999, background: "#F7F5F2", display: "flex", flexDirection: "column", maxWidth: 480, margin: "0 auto" }}><OnboardingScreen demo user={authedUser} onComplete={() => setDnaLink(null)} /></div>, document.body)}
    {showNotifyAsk && termsSettled && <NotifyAskSheet user={authedUser} onClose={() => { setShowNotifyAsk(false); try { localStorage.setItem("cabinet_notif_asked_here", "1"); } catch {} setAuthedUser(u => ({ ...u, notifAskedAt: new Date().toISOString() })); }} />}
    <WhatsNew blocked={needsAgree || showNotifyAsk || !!showAddModal} />
    {showAddModal && <AddProductModal onClose={() => setShowAddModal(false)} onAdd={handleAddProduct} onBulkAdd={handleBulkAdd} ownedIds={ownedIndex(myProducts)} userId={authedUser?.id} initialMode={showAddModal} />}
    <BottomNav active={activeTab} onChange={(t) => { if (profileView) closeProfile(); if (t === "discover") setDiscoverFilter("all"); setActiveTab(t); }} onAddPress={() => setShowAddModal(activeTab === "cabinet" && !profileView && window.__wishlistTabOpen ? "wishlist" : "cabinet")} hidden={keyboardOpen} />
  </>);
}
