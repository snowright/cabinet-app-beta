// Web app manifest with the invite kept in start_url (2026-12-11).
// On iPhone, the Home Screen app has its own storage, so the only thing that
// survives "Add to Home Screen" is the address it opens. index.html links
// /api/manifest?u=handle&p=productId, and start_url carries those through.
// Only a clean handle and a product UUID are passed on; anything else is dropped.
export default function handler(req, res) {
  const u = String(req.query.u || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30);
  const p = /^[0-9a-f-]{36}$/i.test(String(req.query.p || "")) ? String(req.query.p) : "";
  const qs = u ? `?u=${u}${p ? `&p=${p}` : ""}` : "";

  res.setHeader("Content-Type", "application/manifest+json");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).send(JSON.stringify({
    id: "/",                       // same app identity whoever invited you
    name: "cabinet.",
    short_name: "cabinet.",
    description: "Your beauty shelf, shared.",
    start_url: "/" + qs,
    scope: "/",
    display: "standalone",
    background_color: "#F7F3EE",
    theme_color: "#F7F3EE",
    orientation: "portrait",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
    ],
  }));
}
