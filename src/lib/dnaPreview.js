// PREVIEW ONLY (Dec 23). The live database doesn't have the new Beauty DNA fields or matching yet, so on preview
// links this applies the same rules in the browser, from things members already show publicly.
// Delete this file once supabase/migrations/20261223_beauty_dna_barometer.sql is live.
import { supabase } from "./supabase";

const all = async (make) => {   // the API returns 1,000 rows at a time
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
};
const real = (x) => (x && x !== "unknown" ? x : null);

export async function previewMatches(userId, v, brands = null) {   // brands: the signup walk-through's shelf
  const [people, items, follows] = await Promise.all([
    all(() => supabase.from("profiles_public").select("id, username, display_name, avatar_url, cabinet_visibility, skin_type, undertone, hair_type").order("id")),
    all(() => supabase.from("user_products").select("id, user_id, products ( product_lines ( category, brand_id, brands ( name ) ) )").is("deleted_at", null).neq("status", "discontinued").order("id")),
    all(() => supabase.from("follows").select("following_id").eq("follower_id", userId).order("following_id")),
  ]);
  const followed = new Set(follows.map((f) => f.following_id));
  const shelf = new Map(), owners = new Map();
  items.forEach((i) => {
    const l = i.products?.product_lines; if (!l) return;
    const s = shelf.get(i.user_id) || { n: 0, cat: {}, brands: new Map() };
    s.n++; s.cat[l.category] = (s.cat[l.category] || 0) + 1; s.brands.set(l.brand_id, l.brands?.name);
    shelf.set(i.user_id, s);
    if (!owners.has(l.brand_id)) owners.set(l.brand_id, new Set());
    owners.get(l.brand_id).add(i.user_id);
  });
  const mine = brands ? new Map([...shelf.values()].flatMap((s) => [...s.brands]).filter(([, name]) => brands.includes(name))) : shelf.get(userId)?.brands || new Map();
  return people.filter((p) => p.id !== userId && p.username && p.cabinet_visibility === "public").map((p) => {
    const s = shelf.get(p.id) || { n: 0, cat: {}, brands: new Map() };
    const backed = (cat) => (s.cat[cat] || 0) >= 3;
    const hair = v.hairType && p.hair_type === v.hairType && backed("haircare");
    const pts = (hair ? 3 : 0) + (real(v.skinType) && p.skin_type === v.skinType && backed("skincare") ? 1 : 0)
      + (real(v.undertone) && p.undertone === v.undertone && backed("makeup") ? 1 : 0);
    const shared = [...s.brands.keys()].filter((b) => mine.has(b)).sort((a, b) => owners.get(a).size - owners.get(b).size || String(s.brands.get(a)).localeCompare(String(s.brands.get(b))));
    return { user_id: p.id, username: p.username, display_name: p.display_name, avatar_url: p.avatar_url, product_count: s.n, is_following: followed.has(p.id),
      reason: hair ? `${p.hair_type} hair, like you` : shared.length ? `You both own ${s.brands.get(shared[0])}` : `${s.n} products in their cabinet`,
      reason_kind: hair ? "hair_pattern" : shared.length ? "brand" : "other", rank: pts + Math.min(shared.length, 6) };
  }).sort((a, b) => (b.product_count > 0) - (a.product_count > 0) || a.is_following - b.is_following || b.rank - a.rank || b.product_count - a.product_count);
}
