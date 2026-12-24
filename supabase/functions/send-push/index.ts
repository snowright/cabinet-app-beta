// send-push (2026-12-11) — Notifications part 2: the sender.
// Called by a database trigger whenever an `activity` row is created (comment, add from
// your cabinet, new follower, @mention in a comment). Likes don't push (a digest later). Rules:
//   • quiet hours 10pm–8am in the recipient's time zone: held, then sent as ONE push in the morning
//   • at most 3 pushes per person per 24h; the 3rd is kept for comments, mentions, prompts and surveys. Over the limit = held
//   • new followers are always held and grouped: one push, at most once a day
// Held (Dec 23, B52) = a push_log row with status "held". { flush } from a 10-minute scheduler groups each person's held
// rows into one push once it's daytime and there's room, dropping anything they've since seen in the app.
//   • dead subscriptions (404/410) are retired automatically
// Every decision is written to push_log, which also records opens (for "% opened").
// Also: { review_digest } from the 6pm scheduler → admins get "N products waiting for review" (no quiet hours/cap).
// Also: { prompt_id } from the prompt scheduler → one "New prompt" notification per opted-in person.
// Also: { survey_key } (2026-12-16) → a beta check-in to each opted-in tester it's due for who hasn't finished it.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const DAILY_CAP = 3, QUIET_FROM = 22, QUIET_TO = 8;
const FOLLOW_WAIT_MS = 2 * 3600e3, FOLLOW_GAP_MS = 20 * 3600e3, HELD_MAX_MS = 48 * 3600e3;
const FIRST = ["comment", "mention", "prompt", "survey"];   // in this order when several are waiting
const ACTIVITY_COLS = "id, recipient_id, actor_id, kind, product_id, body, read_at, cabinet_owner_id, thread, comment_id";
let cfg: { public: string; private: string; subject: string; hook_secret: string } | null = null;

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!cfg) {
    const { data, error } = await sb.rpc("get_push_config");
    if (error || !data) return json({ error: "config" }, 500);
    cfg = data;
    webpush.setVapidDetails(cfg!.subject, cfg!.public, cfg!.private);
  }
  if (req.headers.get("x-push-secret") !== cfg!.hook_secret) return json({ error: "unauthorized" }, 401);

  const reqBody = await req.json().catch(() => ({}));
  if (reqBody.flush) return await flushHeld();
  if (reqBody.prompt_id) return await sendPrompt(String(reqBody.prompt_id));
  if (reqBody.review_digest) return await sendReviewDigest();
  if (reqBody.survey_key) return await sendSurvey(String(reqBody.survey_key));
  const { activity_id } = reqBody;
  const { data: a } = await sb.from("activity").select(ACTIVITY_COLS).eq("id", activity_id).maybeSingle();
  if (!a) return json({ skipped: "no activity" });
  const log = (status: string, devices = 0) => sb.from("push_log").insert({ recipient_id: a.recipient_id, activity_id: a.id, kind: a.kind, status, devices });

  if (!["comment", "add_from", "follow", "save", "mention"].includes(a.kind)) { await log("skipped_kind"); return json({ skipped: "kind" }); }
  if (a.read_at) { await log("skipped_read"); return json({ skipped: "read" }); }

  const { data: me } = await sb.from("profiles").select("timezone, deleted_at").eq("id", a.recipient_id).maybeSingle();
  if (!me || me.deleted_at) { await log("skipped_user"); return json({ skipped: "user" }); }

  const subs = await devicesOf(a.recipient_id);
  if (!subs.length) { await log("no_device"); return json({ skipped: "no device" }); }
  if (a.kind === "follow") { await log("held"); return json({ held: "grouping follows" }); }
  if (isQuiet(me.timezone)) { await log("held"); return json({ held: "quiet hours" }); }
  if (!(await hasRoom(a.recipient_id, a.kind))) { await log("held"); return json({ held: "daily limit" }); }

  const m = await describe(a);
  const payload = JSON.stringify({ title: m.who, body: m.text, url: m.url, badge: await unreadOf(a.recipient_id), tag: m.tag });
  const sent = await deliver(subs, payload);
  await log(sent ? "sent" : "failed", sent);
  return json({ sent, devices: subs.length });
});

// ── what one activity says, and where it opens ──
async function describe(a: any) {
  // Words
  const { data: actor } = await sb.from("profiles").select("username, display_name").eq("id", a.actor_id).maybeSingle();
  const who = actor?.username ? "@" + actor.username : (actor?.display_name || "Someone");
  let product = "a product";
  if (a.product_id) {
    const { data: p } = await sb.from("products").select("name, product_lines ( name )").eq("id", a.product_id).maybeSingle();
    product = (p as any)?.product_lines?.name || p?.name || product;
  }
  // Mentions: whose cabinet the thread is in ("on their X" when the author owns it, else "on @owner's X")
  let owner: { username: string | null } | null = null;
  if (a.kind === "mention" && a.cabinet_owner_id && a.cabinet_owner_id !== a.actor_id) {
    const { data: o } = await sb.from("profiles").select("username").eq("id", a.cabinet_owner_id).maybeSingle();
    owner = o;
  }
  const where = a.kind === "mention" ? (a.cabinet_owner_id === a.actor_id ? `their ${product}` : owner?.username ? `@${owner.username}'s ${product}` : product) : "";
  // 2026-12-20: wishlist threads, and @mentions inside notes (no comment_id)
  const wish = a.thread === "wishlist";
  const quote = a.body ? `: “${String(a.body).slice(0, 90)}”` : "";
  const text = a.kind === "mention" && !a.comment_id ? `tagged you in ${wish ? "their wishlist note" : "their note"} on ${product}${quote}`
    : a.kind === "mention" ? `mentioned you on ${wish ? (a.cabinet_owner_id === a.actor_id ? `their wishlist ${product}` : owner?.username ? `@${owner.username}'s wishlist ${product}` : product) : where}${quote}`
    : a.kind === "comment" && wish ? `commented on ${product} on your wishlist${quote}`
    : a.kind === "comment" ? `commented on your ${product}${quote}`
    : a.kind === "add_from" ? `added ${product} from your cabinet`
    : a.kind === "save" ? `saved your ${product} to their wishlist`
    : "started following you";
  const url = wish && a.cabinet_owner_id && a.product_id ? `/?open=wish:${a.cabinet_owner_id}:${a.product_id}${a.comment_id ? ":c" : ""}&n=${a.id}`
    : a.kind === "mention" && !a.comment_id && a.cabinet_owner_id && a.product_id ? `/?open=item:${a.cabinet_owner_id}:${a.product_id}&n=${a.id}`
    : a.kind === "mention" && a.cabinet_owner_id && a.product_id ? `/?open=thread:${a.cabinet_owner_id}:${a.product_id}&n=${a.id}`
    : a.kind === "follow" && actor?.username ? `/?open=user:${actor.username}&n=${a.id}` : a.product_id ? `/?open=mine:${a.product_id}${a.kind === "comment" ? ":c" : ""}&n=${a.id}` : `/?n=${a.id}`;
  return { who, text, url, tag: `${a.kind}-${a.product_id || a.actor_id}` };
}

// ── held pushes → one per person (Dec 23, B52) ──
async function flushHeld() {
  const { data: held } = await sb.from("push_log").select("id, recipient_id, activity_id, kind, sent_at").eq("status", "held").order("sent_at", { ascending: true }).limit(1000);
  const byUser = new Map<string, any[]>();
  for (const h of held || []) { if (!byUser.has(h.recipient_id)) byUser.set(h.recipient_id, []); byUser.get(h.recipient_id)!.push(h); }
  const setStatus = async (rows: any[], status: string) => { if (rows.length) await sb.from("push_log").update({ status }).in("id", rows.map((r) => r.id)); };
  let people = 0;
  for (const [userId, rows] of byUser) {
    const { data: me } = await sb.from("profiles").select("timezone, deleted_at").eq("id", userId).maybeSingle();
    if (!me || me.deleted_at) { await setStatus(rows, "skipped_user"); continue; }
    if (isQuiet(me.timezone)) continue;

    // Drop what's too old, already seen in the app, answered or finished
    const live: any[] = [], old: any[] = [], done: any[] = [];
    const ids = rows.filter((h) => !["prompt", "survey"].includes(h.kind)).map((h) => h.activity_id);
    const { data: acts } = ids.length ? await sb.from("activity").select(ACTIVITY_COLS).in("id", ids) : { data: [] };
    const actBy = new Map((acts || []).map((a: any) => [a.id, a]));
    for (const h of rows) {
      if (Date.now() - new Date(h.sent_at).getTime() > HELD_MAX_MS) { old.push(h); continue; }
      const item = h.kind === "prompt" ? await promptItem(h.activity_id, userId) : h.kind === "survey" ? await surveyItem(h.activity_id, userId) : actBy.get(h.activity_id);
      if (!item || item.read_at) { done.push(h); continue; }
      live.push({ ...h, item });
    }
    await setStatus(old, "expired"); await setStatus(done, "skipped_read");

    // Follows wait 2 hours to group, and go at most once a day; they ride along if something else is going out
    const follows = live.filter((h) => h.kind === "follow"), rest = live.filter((h) => h.kind !== "follow");
    let ready = rest;
    if (follows.length) {
      const waited = Date.now() - new Date(follows[0].sent_at).getTime() >= FOLLOW_WAIT_MS;
      if (rest.length || (waited && !(await sentFollowsSince(userId, FOLLOW_GAP_MS)))) ready = [...rest, ...follows];
    }
    if (!ready.length) continue;
    const rank = (k: string) => { const i = FIRST.indexOf(k); return i < 0 ? (k === "follow" ? 99 : 50) : i; };
    ready.sort((x, y) => rank(x.kind) - rank(y.kind) || (x.sent_at < y.sent_at ? 1 : -1));
    if (!(await hasRoom(userId, ready[0].kind))) continue;   // still full: they keep waiting

    const subs = await devicesOf(userId);
    if (!subs.length) { await setStatus(ready, "no_device"); continue; }
    // Claim the rows first, so two runs can't send the same thing twice
    const { data: mine } = await sb.from("push_log").update({ status: "grouped" }).in("id", ready.map((h) => h.id)).eq("status", "held").select("id");
    if (!mine?.length) continue;

    const lead = ready[0], one = ready.length === 1;
    const onlyFollows = ready.every((h) => h.kind === "follow");
    const m = lead.kind === "prompt" || lead.kind === "survey" ? lead.item : await describe(lead.item);
    const ref = one ? lead.activity_id : crypto.randomUUID();   // what "opened" is matched on
    const more = ready.length - 1;
    const names = onlyFollows && !one ? await followerNames(ready.map((h) => h.item.actor_id)) : "";
    const msg = one ? { title: m.who, body: m.text, url: m.url, tag: m.tag }
      : onlyFollows ? { title: `${ready.length} new followers`, body: `${names} started following you`, url: `/?open=activity&n=${ref}`, tag: "follows" }
      : { title: "New on cabinet.", body: `${lead.kind === "prompt" ? "New prompt: " + m.text : lead.kind === "survey" ? m.who : `${m.who} ${m.text}`} · plus ${more} more`, url: `/?open=activity&n=${ref}`, tag: "digest" };
    const sent = await deliver(subs, JSON.stringify({ ...msg, badge: await unreadOf(userId) }));
    await sb.from("push_log").insert({ recipient_id: userId, activity_id: ref, kind: one ? lead.kind : onlyFollows ? "follow" : "digest", status: sent ? "sent" : "failed", devices: sent });
    if (sent) people++;
  }
  return json({ flushed: people, waiting: (held || []).length });
}
async function promptItem(id: string, userId: string) {
  const { data: p } = await sb.from("prompts").select("id, question, status, starts_at").eq("id", id).maybeSingle();
  if (!p || p.status !== "scheduled") return null;
  const { count: newer } = await sb.from("prompts").select("id", { count: "exact", head: true }).eq("status", "scheduled").eq("is_evergreen", false).gt("starts_at", p.starts_at).lte("starts_at", new Date().toISOString());
  const { count: answered } = await sb.from("prompt_answers").select("id", { count: "exact", head: true }).eq("prompt_id", id).eq("user_id", userId);
  return newer || answered ? null : { who: "New prompt", text: p.question, url: `/?open=prompt:${p.id}&n=${p.id}`, tag: `prompt-${p.id}` };
}
async function surveyItem(id: string, userId: string) {
  const { data: v } = await sb.from("surveys").select("id, key, title, intro, status").eq("id", id).maybeSingle();
  if (!v || v.status !== "live") return null;
  const { count: finished } = await sb.from("survey_responses").select("survey_id", { count: "exact", head: true }).eq("survey_id", id).eq("user_id", userId).not("completed_at", "is", null);
  return finished ? null : { who: v.title || "Beta check-in", text: v.intro || "Two minutes. Symone reads every answer.", url: `/?open=survey:${v.key}&n=${v.id}`, tag: `survey-${v.key}` };
}
async function followerNames(ids: string[]) {
  const { data } = await sb.from("profiles").select("id, username, display_name").in("id", ids);
  const names = ids.map((id) => (data || []).find((p: any) => p.id === id)).filter(Boolean).map((p: any) => (p.username ? "@" + p.username : p.display_name || "Someone"));
  const rest = ids.length - 2;
  return ids.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]}, ${names[1]} and ${rest} ${rest === 1 ? "other" : "others"}`;
}

// ── shared rules ──
function isQuiet(tz: string | null) {
  let hour = 12;
  try { hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz || "America/Chicago" }).format(new Date())); } catch { /* bad tz → daytime */ }
  return hour >= QUIET_FROM || hour < QUIET_TO;
}
// Room today? Comments, mentions, prompts and surveys can use all 3; everything else stops at 2. The admin digest doesn't count.
async function hasRoom(userId: string, kind: string) {
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await sb.from("push_log").select("id", { count: "exact", head: true }).eq("recipient_id", userId).eq("status", "sent").neq("kind", "review").gte("sent_at", since);
  return (count || 0) < (FIRST.includes(kind) ? DAILY_CAP : DAILY_CAP - 1);
}
async function sentFollowsSince(userId: string, ms: number) {
  const { count } = await sb.from("push_log").select("id", { count: "exact", head: true }).eq("recipient_id", userId).eq("status", "sent").eq("kind", "follow").gte("sent_at", new Date(Date.now() - ms).toISOString());
  return (count || 0) > 0;
}
async function devicesOf(userId: string) {
  const { data } = await sb.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId).is("revoked_at", null);
  return data || [];
}
async function unreadOf(userId: string) {
  const { count } = await sb.from("activity").select("id", { count: "exact", head: true }).eq("recipient_id", userId).is("read_at", null);
  return count || 0;
}
async function deliver(subs: { id: string; endpoint: string; p256dh: string; auth: string }[], payload: string) {
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: "normal" });
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await sb.from("push_subscriptions").update({ revoked_at: new Date().toISOString() }).eq("id", s.id);
      else console.warn("[send-push]", e?.statusCode, e?.body || e?.message);
    }
  }
  return sent;
}

// ── new prompt → everyone who turned notifications on (one each; quiet hours + cap still apply) ──
async function sendPrompt(promptId: string) {
  const { data: prompt } = await sb.from("prompts").select("id, question, status, starts_at").eq("id", promptId).maybeSingle();
  if (!prompt || prompt.status !== "scheduled") return json({ skipped: "prompt not live" });
  const { data: subs } = await sb.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").is("revoked_at", null);
  const byUser = new Map<string, any[]>();
  for (const s of subs || []) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id)!.push(s); }
  let people = 0;
  for (const [userId, list] of byUser) {
    const log = (status: string, devices = 0) => sb.from("push_log").insert({ recipient_id: userId, activity_id: prompt.id, kind: "prompt", status, devices });
    const { data: me } = await sb.from("profiles").select("timezone, deleted_at").eq("id", userId).maybeSingle();
    if (!me || me.deleted_at) { await log("skipped_user"); continue; }
    if (isQuiet(me.timezone) || !(await hasRoom(userId, "prompt"))) { await log("held"); continue; }
    const unread = await unreadOf(userId);
    const payload = JSON.stringify({ title: "New prompt", body: prompt.question, url: `/?open=prompt:${prompt.id}&n=${prompt.id}`, badge: unread || 0, tag: `prompt-${prompt.id}` });
    const sent = await deliver(list, payload);
    await log(sent ? "sent" : "failed", sent);
    if (sent) people++;
  }
  return json({ prompt: prompt.id, people });
}

// ── daily review digest → admins only (it's for Symone; no quiet hours or cap) ──
async function sendReviewDigest() {
  const { count } = await sb.from("products").select("id", { count: "exact", head: true }).eq("is_verified", false).is("deleted_at", null);
  if (!count) return json({ skipped: "nothing waiting" });
  const { data: admins } = await sb.from("profiles").select("id").eq("role", "admin").is("deleted_at", null);
  let people = 0;
  for (const a of admins || []) {
    const { data: subs } = await sb.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", a.id).is("revoked_at", null);
    if (!subs?.length) { await sb.from("push_log").insert({ recipient_id: a.id, kind: "review", status: "skipped_no_device", devices: 0 }); continue; }
    const payload = JSON.stringify({ title: "cabinet. admin", body: `${count} product${count === 1 ? "" : "s"} waiting for review`, url: "/quick-add.html#review", tag: "review-digest" });
    const sent = await deliver(subs, payload);
    await sb.from("push_log").insert({ recipient_id: a.id, kind: "review", status: sent ? "sent" : "failed", devices: sent });
    if (sent) people++;
  }
  return json({ waiting: count, people });
}

// ── beta survey → testers it's due for (live, N days since signup, not finished); quiet hours + cap apply ──
async function sendSurvey(key: string) {
  const { data: survey } = await sb.from("surveys").select("id, key, title, intro, show_after_days, status").eq("key", key).maybeSingle();
  if (!survey || survey.status !== "live") return json({ skipped: "survey not live" });
  const cutoff = new Date(Date.now() - survey.show_after_days * 864e5).toISOString();
  const { data: done } = await sb.from("survey_responses").select("user_id").eq("survey_id", survey.id).not("completed_at", "is", null);
  const finished = new Set((done || []).map((r: any) => r.user_id));
  const { data: subs } = await sb.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").is("revoked_at", null);
  const byUser = new Map<string, any[]>();
  for (const s of subs || []) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id)!.push(s); }
  let people = 0;
  for (const [userId, list] of byUser) {
    if (finished.has(userId)) continue;
    const { data: me } = await sb.from("profiles").select("timezone, deleted_at, created_at, role, is_test").eq("id", userId).maybeSingle();
    if (!me || me.deleted_at || me.is_test || me.role === "admin" || new Date(me.created_at) > new Date(cutoff)) continue;   // not due: no log
    const { count: already } = await sb.from("push_log").select("id", { count: "exact", head: true }).eq("recipient_id", userId).eq("activity_id", survey.id).in("status", ["sent", "held", "grouped"]);
    if (already) continue;   // one push per survey per person
    const log = (status: string, devices = 0) => sb.from("push_log").insert({ recipient_id: userId, activity_id: survey.id, kind: "survey", status, devices });
    if (isQuiet(me.timezone) || !(await hasRoom(userId, "survey"))) { await log("held"); continue; }
    const payload = JSON.stringify({ title: survey.title || "Beta check-in", body: survey.intro || "Two minutes. Symone reads every answer.", url: `/?open=survey:${survey.key}&n=${survey.id}`, tag: `survey-${survey.key}` });
    const sent = await deliver(list, payload);
    await log(sent ? "sent" : "failed", sent);
    if (sent) people++;
  }
  return json({ survey: survey.key, people });
}
