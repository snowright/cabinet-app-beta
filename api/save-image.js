// api/save-image.js — admin-only: list catalog image status, save a product image URL.
//
// SECURITY (2026-12-10): replaced the shared "cabinet" password with real auth.
// The caller must send a signed-in Supabase session token (Authorization: Bearer <jwt>),
// and that user's profiles.role must be 'admin'. The service key stays server-side only.

import { toCloudinary } from "./find-image.js";

export const config = { maxDuration: 120 };   // background removal on an upload can take a while

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

// Only our own sites may call this from a browser
const ALLOWED_ORIGINS = [
  "https://cabinetappbeta.vercel.app",
  "https://my-cabinet.app",
  "https://www.my-cabinet.app",
];

// Only images hosted here can be saved (add a host here before using a new image source)
const ALLOWED_IMAGE_HOSTS = ["res.cloudinary.com"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sb = (path, init = {}) =>
  fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, ...(init.headers || {}) },
  });

// Returns the admin's user id, or null if the caller isn't a signed-in admin
export async function requireAdmin(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;

  // Ask Supabase who this token belongs to (rejects expired / forged tokens)
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id || !UUID_RE.test(user.id)) return null;

  const p = await sb(`/rest/v1/profiles?id=eq.${user.id}&select=role&limit=1`);
  if (!p.ok) return null;
  const [profile] = await p.json();
  return profile?.role === "admin" ? user.id : null;
}

function isAllowedImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ALLOWED_IMAGE_HOSTS.includes(url.hostname) && value.length <= 2000;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return res.status(204).end();

  if (!SUPABASE_KEY) return res.status(500).json({ error: "Server not configured" });

  let adminId;
  try {
    adminId = await requireAdmin(req);
  } catch {
    adminId = null;
  }
  if (!adminId) return res.status(401).json({ error: "Sign in with an admin account" });

  // GET: all products with their current image status
  if (req.method === "GET") {
    try {
      // Supabase returns at most 1,000 rows per request, so read the catalog in pages until a short page comes back.
      // (One request with limit=2000 silently stopped at 1,000 and hid the rest of the catalog from Quick Add.)
      // Each page starts where the last one ended, so this still works if Supabase's row cap is set lower than 1,000.
      const PAGE = 1000, MAX_PAGES = 50;
      const data = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await sb(
          `/rest/v1/products?select=id,name,image_url,updated_at,metadata,product_lines(name,category,brands(name)),product_shades(name,image_url,status,updated_at)&deleted_at=is.null&order=id&offset=${data.length}&limit=${PAGE}`
        );
        if (!r.ok) throw new Error("Catalog read failed");
        const rows = await r.json();
        if (!rows.length) break;
        data.push(...rows);
      }
      // How many people have each product in their cabinet: missing photos there are fixed first (Symone, Dec 20)
      const owners = new Map();
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await sb(`/rest/v1/user_products?select=product_id,user_id&deleted_at=is.null&order=id&offset=${page * PAGE}&limit=${PAGE}`);
        if (!r.ok) break;
        const rows = await r.json();
        for (const u of rows) { if (!owners.has(u.product_id)) owners.set(u.product_id, new Set()); owners.get(u.product_id).add(u.user_id); }
        if (rows.length < PAGE) break;
      }
      const products = data.map((p) => ({
        id: p.id,
        name: p.name,
        image_url: p.image_url,
        updated_at: p.updated_at,   // the thumbnails' cache key: a photo replaced under the same address still shows anew
        shades: (p.product_shades || []).filter(sh => sh.image_url).map(sh => ({ name: sh.name, image_url: sh.image_url, updated_at: sh.updated_at })),
        redo: p.metadata?.image_redo === true,   // photo flagged to be found again (e.g. damaged by the old whitening)
        brand: p.product_lines?.brands?.name || "",
        line: p.product_lines?.name || "",
        category: p.product_lines?.category || "other",
        in_cabinets: owners.get(p.id)?.size || 0,
        tried: p.metadata?.image_status || null,        // null = the photo finder hasn't looked yet
        page: p.metadata?.source_url || null,           // the product's page on the brand's site, when it came from there
      }));
      return res.status(200).json({ products });
    } catch (err) {
      console.error("[save-image GET]", err);
      return res.status(500).json({ error: "Could not load products" });
    }
  }

  // POST: save an image URL to one product
  if (req.method === "POST") {
    const { productId, imageUrl } = req.body || {};
    if (typeof productId !== "string" || !UUID_RE.test(productId)) {
      return res.status(400).json({ error: "Invalid productId" });
    }
    if (typeof imageUrl !== "string" || !isAllowedImageUrl(imageUrl)) {
      return res.status(400).json({ error: `Image must be an https URL on: ${ALLOWED_IMAGE_HOSTS.join(", ")}` });
    }
    try {
      const pr = await sb(`/rest/v1/products?id=eq.${productId}&deleted_at=is.null&select=metadata&limit=1`);
      const [product] = pr.ok ? await pr.json() : [];
      if (!product) return res.status(404).json({ error: "Product not found" });

      // Uploads get the same house format as found photos: background removed, trimmed, centered on white, 800×800.
      // If background removal fails (e.g. quota), the photo keeps its own background rather than being color-keyed.
      // If Cloudinary fails entirely, the upload is saved as it came so the work isn't lost.
      const stored = await toCloudinary(imageUrl, productId, null, true).catch(() => null);
      const finalUrl = stored?.url || imageUrl;
      const treatment = stored?.treatment || "unprocessed";
      const md = product.metadata || {};
      const now = new Date().toISOString();

      const r = await sb(`/rest/v1/products?id=eq.${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({
          image_url: finalUrl,
          updated_at: now,
          // image_source "upload" keeps the photo finder from ever clearing it; the audit entry marks it checked
          // so the nightly photo audit doesn't take down a photo you placed by hand.
          metadata: { ...md, image_source: "upload", image_status: treatment, image_redo: false, image_needs_review: false,
            image_original_url: imageUrl, photo_audit: { at: now, image_url: finalUrl, verdict: "match", confidence: "high", by: "admin_upload" } },
        }),
      });
      if (!r.ok) throw new Error("Update failed");
      const rows = await r.json();
      if (!rows.length) return res.status(404).json({ error: "Product not found" });
      console.info("[save-image] admin", adminId, "set image for", productId);
      return res.status(200).json({ success: true, image_url: finalUrl, treatment });
    } catch (err) {
      console.error("[save-image POST]", err);
      return res.status(500).json({ error: "Could not save image" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
