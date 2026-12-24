// api/let-in.js — admin-only: let one waitlist person in and email them the invite link (2026-12-22).
// They're let in first, so a failed or unconfigured email never blocks them: the page then offers a message to copy.
import { requireAdmin } from "./save-image.js";

const SUPABASE_URL = "https://zailubkqzouvjauodmrk.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const RESEND_KEY = process.env.RESEND_API_KEY;
const FROM = "Symone from cabinet. <hello@my-cabinet.app>";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sb = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
});
const read = async (path) => { const r = await sb(path); if (!r.ok) throw new Error("read failed"); return r.json(); };
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function inviteEmail(first, link) {
  const subject = "You're in. Come see my cabinet";
  const optOut = "Not interested anymore? Just reply and I'll take you off the list.";
  const text = `Hi,\n\nYou joined the cabinet. waitlist, and your spot just opened up. You can make your account now:\n\n${link}\n\nTap Accept invite and sign up with any email you like. Then add a few products you actually use, and you'll see who shares your taste.\n\nSee you in there,\n${first}\n\n${optOut}`;
  const p = (t) => `<p style="margin:0 0 18px;font-size:16px;line-height:1.55;color:#1A1A1A">${t}</p>`;
  const html = `<div style="background:#FDFAF7;padding:36px 20px;font-family:Helvetica,Arial,sans-serif"><div style="max-width:440px;margin:0 auto">
<div style="font-family:Georgia,serif;font-size:28px;font-weight:600;color:#1A1A1A;margin-bottom:28px">cabinet<i style="color:#C8B8A2">.</i></div>
${p("Hi,")}${p("You joined the cabinet. waitlist, and your spot just opened up. You can make your account now.")}
<a href="${esc(link)}" style="display:block;background:#1A1A1A;color:#FFFFFF;text-decoration:none;text-align:center;font-size:16px;font-weight:600;padding:16px;border-radius:14px;margin:0 0 22px">Open your invite</a>
${p("Tap Accept invite and sign up with any email you like. Then add a few products you actually use, and you'll see who shares your taste.")}
${p(`See you in there,<br>${esc(first)}`)}
<p style="margin:0;font-size:13px;line-height:1.5;color:#6F675C">${optOut}</p>
</div></div>`;
  return { subject, text, html };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!SUPABASE_KEY) return res.status(500).json({ error: "Server not configured" });
  const adminId = await requireAdmin(req).catch(() => null);
  if (!adminId) return res.status(401).json({ error: "Sign in with an admin account" });
  const id = req.body?.id;
  if (typeof id !== "string" || !UUID_RE.test(id)) return res.status(400).json({ error: "Invalid id" });

  try {
    const [person] = await read(`waitlist?id=eq.${id}&select=email&limit=1`);
    if (!person?.email) return res.status(404).json({ error: "Not on the waitlist" });
    const [me] = await read(`profiles?id=eq.${adminId}&select=username,display_name&limit=1`);
    if (!me?.username) return res.status(500).json({ error: "Your account has no username" });
    const link = `https://my-cabinet.app/${me.username}`;

    const saved = await sb("waitlist_invites?on_conflict=waitlist_id", {
      method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ waitlist_id: id, let_in_by: adminId }),
    });
    if (!saved.ok) throw new Error("save failed");

    if (!RESEND_KEY) return res.status(200).json({ ok: true, sent: false, reason: "not_set_up", link });
    const mail = inviteEmail((me.display_name || me.username).split(" ")[0], link);
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      // Same person + same 10 minutes = same key, so a double tap can't send twice
      headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `let-in-${id}-${Math.floor(Date.now() / 6e5)}` },
      body: JSON.stringify({ from: FROM, to: [person.email], ...mail }),
    }).catch(() => null);
    if (!r?.ok) { console.error("[let-in] email failed", r?.status); return res.status(200).json({ ok: true, sent: false, reason: "failed", link }); }
    await sb(`waitlist_invites?waitlist_id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ email_sent_at: new Date().toISOString() }) });
    return res.status(200).json({ ok: true, sent: true, link });
  } catch (e) {
    console.error("[let-in]", e?.message);
    return res.status(500).json({ error: "That didn't go through. Try again." });
  }
}
