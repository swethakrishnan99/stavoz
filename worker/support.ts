// Live support chat between shop owners and Stavoz support, over WebSockets.
//
// One Durable Object ("support") holds every conversation in its own SQLite database and keeps the open
// connections: each shop owner's chat box, and the support inbox (/support). It uses Cloudflare's WebSocket
// Hibernation API, so an open chat nobody is typing in costs nothing: the object sleeps, the connections
// stay open, and it wakes up for the next message.
//
// • Shop owners: only signed-in owners and staff of a business can chat. The button shows how many replies
//   they haven't read, a reply comes as a phone notification too (if they allow it), and the chat box starts
//   fresh after 2 days without messages (support still sees the history).
// • Support: the agents (SUPPORT_AGENTS, or ALERT_EMAIL_TO) see every conversation from the last 30 days, with
//   unread counts, "typing…" and read ticks, and get a phone notification (Web Push) for each new message.
// • Email: a message support hasn't read in 10 minutes is emailed to support; a reply the owner hasn't seen
//   in 2 minutes (they've left) is emailed to the owner. One email per conversation until it's read.
// • Messages older than 30 days are deleted.
import { sendAlert } from "./alerts";
import { headerText } from "./email";
import { db, json, roleOf, type Env } from "./shared";
import { makeVapidKeys, sendPush, type PushSubscriptionJSON, type VapidKeys } from "./webpush";
import { LoginStore, staffFromSession } from "./admin";
import { inBeta, isProSubscription, subscriptionOf, type Subscription } from "./plan";

export const KEEP_DAYS = 30;
const DAY = 86_400_000;
/** A chat box with no messages for this long starts fresh for the owner (support has 2 days to reply) */
export const FRESH_AFTER = 2 * DAY;
/** Unread by support for this long: emailed to support */
export const EMAIL_SUPPORT_AFTER = 10 * 60_000;
/** A reply the owner hasn't seen for this long, while away: emailed to the owner */
export const EMAIL_OWNER_AFTER = 2 * 60_000;
export const MAX_TEXT = 2000;
const APP = "https://stavoz.app";
/** The staff app (Stavoz Support) */
export const STAFF_APP = "https://admin.stavoz.app/support";
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

// ── Who's connected ─────────────────────────────────────────────────────────────────────────────

export type Who =
  | { role: "owner"; conv: string; business: string; person: string; email: string; plan: string }
  | { role: "agent"; name: string; email: string };

export interface Msg {
  id: number;
  from: "owner" | "agent";
  name: string;
  text: string;
  at: number;
  cid?: string; // the sender's own id for it, so a resend after reconnecting isn't saved twice
}

export interface ConvSummary {
  id: string;
  business: string;
  person: string;
  plan: string;
  lastAt: number;
  lastText: string;
  lastFrom: "owner" | "agent";
  unread: number; // owner messages support hasn't read
  ownerRead: number; // the last message id the owner has seen
  online: boolean;
}

/** What the Durable Object provides: its SQLite database, and its open sockets by tag */
export interface Sql {
  (query: string, ...params: (string | number | null)[]): Record<string, unknown>[];
}
export interface Hub {
  send(tag: string, data: unknown): void;
  count(tag: string): number;
}

const agentTag = "agent";
const convTag = (conv: string) => `conv:${conv}`;

interface ConvRow {
  id: string;
  business: string;
  person: string;
  email: string;
  plan: string;
  opened_at: number;
  last_at: number;
  last_text: string;
  last_from: "owner" | "agent";
  agent_read: number;
  owner_read: number;
  agent_emailed: number;
  owner_emailed: number;
}

const toMsg = (r: Record<string, unknown>): Msg => ({ id: Number(r.id), from: r.sender as Msg["from"], name: String(r.name), text: String(r.body), at: Number(r.at), ...(r.cid ? { cid: String(r.cid) } : {}) });

// ── The chat itself (kept apart from Cloudflare so it can be tested) ──────────────────────────────

export interface Email {
  to: "support" | string;
  subject: string;
  text: string;
  conv: string;
}

export class ChatCore {
  constructor(
    private sql: Sql,
    private hub: Hub
  ) {
    sql(`CREATE TABLE IF NOT EXISTS convs (id TEXT PRIMARY KEY, business TEXT, person TEXT, email TEXT, plan TEXT, opened_at INTEGER, last_at INTEGER,
      last_text TEXT, last_from TEXT, agent_read INTEGER DEFAULT 0, owner_read INTEGER DEFAULT 0, agent_emailed INTEGER DEFAULT 0, owner_emailed INTEGER DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT, sender TEXT, name TEXT, body TEXT, at INTEGER, cid TEXT)`);
    sql(`CREATE INDEX IF NOT EXISTS msgs_conv ON msgs(conv, id)`);
    sql(`CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, sub TEXT, target TEXT, at INTEGER)`);
    sql(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  }

  private conv(id: string) {
    return (this.sql(`SELECT * FROM convs WHERE id = ?`, id)[0] as unknown as ConvRow | undefined) ?? null;
  }

  private agentOnline() {
    return this.hub.count(agentTag) > 0;
  }

  summary(c: ConvRow): ConvSummary {
    const unread = Number(this.sql(`SELECT COUNT(*) AS n FROM msgs WHERE conv = ? AND sender = 'owner' AND id > ?`, c.id, c.agent_read)[0]?.n ?? 0);
    return {
      id: c.id,
      business: c.business,
      person: c.person,
      plan: c.plan,
      lastAt: c.last_at,
      lastText: c.last_text,
      lastFrom: c.last_from,
      unread,
      ownerRead: c.owner_read,
      online: this.hub.count(convTag(c.id)) > 0,
    };
  }

  /** What an owner's chat box shows when it opens: the current chat (fresh after a day without messages) */
  ownerHello(who: Extract<Who, { role: "owner" }>, now: number) {
    const c = this.conv(who.conv);
    if (c) this.sql(`UPDATE convs SET business = ?, person = ?, email = ?, plan = ? WHERE id = ?`, who.business, who.person, who.email, who.plan, who.conv);
    const fresh = !c || now - c.last_at > FRESH_AFTER;
    const msgs = fresh ? [] : this.sql(`SELECT * FROM msgs WHERE conv = ? AND at >= ? ORDER BY id`, who.conv, c.opened_at).map(toMsg);
    this.hub.send(agentTag, { t: "presence", conv: who.conv, online: true });
    return { t: "hello", me: "owner", msgs, agentOnline: this.agentOnline(), agentRead: c?.agent_read ?? 0, ownerRead: c?.owner_read ?? 0 };
  }

  /** What the support inbox shows when it opens: every conversation, newest first */
  agentHello(vapidPublic: string | null) {
    const convs = (this.sql(`SELECT * FROM convs ORDER BY last_at DESC LIMIT 300`) as unknown as ConvRow[]).map((c) => this.summary(c));
    this.hub.send("owners", { t: "presence", agentOnline: true });
    return { t: "hello", me: "agent", convs, vapid: vapidPublic };
  }

  /** The whole history of one conversation (last 30 days), for the inbox */
  history(conv: string) {
    const c = this.conv(conv);
    if (!c) return { t: "history", conv, msgs: [], ownerRead: 0 };
    return { t: "history", conv, msgs: this.sql(`SELECT * FROM msgs WHERE conv = ? ORDER BY id`, conv).map(toMsg), ownerRead: c.owner_read };
  }

  /** Saves a message and passes it on; returns the notification to send to the other side's phones, if any */
  send(who: Who, conv: string, text: string, cid: string | undefined, now: number): { msg: Msg; push?: { target: string; title: string; body: string; url: string } } | { error: string } {
    const body = text.trim().slice(0, MAX_TEXT);
    if (!body) return { error: "Empty message" };
    const c = this.conv(conv);
    if (who.role === "agent" && !c) return { error: "No such conversation" };
    if (cid) {
      const again = this.sql(`SELECT * FROM msgs WHERE conv = ? AND cid = ?`, conv, cid)[0];
      if (again) return { msg: toMsg(again) }; // sent before the connection dropped
    }
    const from = who.role;
    const name = who.role === "owner" ? who.person : who.name;
    if (!c && who.role === "owner") {
      this.sql(
        `INSERT INTO convs (id, business, person, email, plan, opened_at, last_at, last_text, last_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        conv,
        who.business,
        who.person,
        who.email,
        who.plan,
        now,
        now,
        body,
        from
      );
    } else {
      const fresh = c && who.role === "owner" && now - c.last_at > FRESH_AFTER;
      this.sql(`UPDATE convs SET last_at = ?, last_text = ?, last_from = ?${fresh ? ", opened_at = ?" : ""} WHERE id = ?`, ...(fresh ? [now, body, from, now, conv] : [now, body, from, conv]));
    }
    const id = Number(this.sql(`INSERT INTO msgs (conv, sender, name, body, at, cid) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`, conv, from, name, body, now, cid ?? null)[0].id);
    // The sender has read everything up to their own message
    this.sql(`UPDATE convs SET ${from === "owner" ? "owner_read" : "agent_read"} = ? WHERE id = ?`, id, conv);
    const msg: Msg = { id, from, name, text: body, at: now, ...(cid && { cid }) };
    this.hub.send(convTag(conv), { t: "msg", m: msg });
    this.hub.send(agentTag, { t: "msg", conv, m: msg });
    this.hub.send(agentTag, { t: "conv", c: this.summary(this.conv(conv)!) });
    if (from === "owner") {
      const c2 = this.conv(conv)!;
      return { msg, push: { target: agentTag, title: c2.business, body: `${c2.person}: ${body.slice(0, 140)}`, url: `/support?c=${encodeURIComponent(conv)}` } };
    }
    // A reply: to the owner's phone, unless they have the chat open
    if (this.hub.count(convTag(conv)) === 0) return { msg, push: { target: convTag(conv), title: "Stavoz support", body: body.slice(0, 140), url: "/dashboard?chat=1" } };
    return { msg };
  }

  /** Someone read a conversation up to a message: the other side's ticks turn blue */
  read(who: Who, conv: string, upTo: number) {
    const c = this.conv(conv);
    if (!c) return;
    const col = who.role === "owner" ? "owner_read" : "agent_read";
    const was = who.role === "owner" ? c.owner_read : c.agent_read;
    const last = Number(this.sql(`SELECT MAX(id) AS n FROM msgs WHERE conv = ?`, conv)[0]?.n ?? 0);
    const to = Math.min(Math.floor(upTo), last);
    if (!(to > was)) return;
    this.sql(`UPDATE convs SET ${col} = ? WHERE id = ?`, to, conv);
    if (who.role === "owner") this.hub.send(agentTag, { t: "read", conv, side: "owner", upTo: to });
    else {
      this.hub.send(convTag(conv), { t: "read", side: "agent", upTo: to });
      this.hub.send(agentTag, { t: "conv", c: this.summary(this.conv(conv)!) });
    }
  }

  typing(who: Who, conv: string) {
    if (who.role === "owner") this.hub.send(agentTag, { t: "typing", conv });
    else this.hub.send(convTag(conv), { t: "typing" });
  }

  left(who: Who) {
    if (who.role === "owner") {
      if (this.hub.count(convTag(who.conv)) === 0) this.hub.send(agentTag, { t: "presence", conv: who.conv, online: false });
    } else if (!this.agentOnline()) this.hub.send("owners", { t: "presence", agentOnline: false });
  }

  /** A phone or computer to notify: support's ("agent"), or an owner's for their conversation ("conv:…") */
  savePush(sub: PushSubscriptionJSON, target: string, now: number) {
    if (!/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return false;
    this.sql(`INSERT OR REPLACE INTO push (endpoint, sub, target, at) VALUES (?, ?, ?, ?)`, sub.endpoint, JSON.stringify(sub), target, now);
    return true;
  }

  pushTargets(target: string): PushSubscriptionJSON[] {
    return this.sql(`SELECT sub FROM push WHERE target = ?`, target).map((r) => JSON.parse(String(r.sub)) as PushSubscriptionJSON);
  }

  dropPush(endpoint: string) {
    this.sql(`DELETE FROM push WHERE endpoint = ?`, endpoint);
  }

  setting(key: string) {
    return (this.sql(`SELECT value FROM settings WHERE key = ?`, key)[0]?.value as string | undefined) ?? null;
  }

  saveSetting(key: string, value: string) {
    this.sql(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, key, value);
  }

  /**
   * The emails that are due (support: unread for 10 minutes; owner: a reply unseen for 2 minutes while away),
   * marked as emailed, and messages past 30 days deleted. Returns them, and when to look again.
   */
  due(now: number): { emails: Email[]; next: number | null } {
    this.sql(`DELETE FROM msgs WHERE at < ?`, now - KEEP_DAYS * DAY);
    this.sql(`DELETE FROM convs WHERE last_at < ?`, now - KEEP_DAYS * DAY);
    const emails: Email[] = [];
    let next: number | null = null;
    const later = (t: number) => (next = next === null ? t : Math.min(next, t));
    for (const c of this.sql(`SELECT * FROM convs`) as unknown as ConvRow[]) {
      const toSupport = this.sql(`SELECT * FROM msgs WHERE conv = ? AND sender = 'owner' AND id > ? AND id > ? ORDER BY id`, c.id, c.agent_read, c.agent_emailed).map(toMsg);
      if (toSupport.length) {
        if (now - toSupport[0].at >= EMAIL_SUPPORT_AFTER) {
          emails.push({
            to: "support",
            conv: c.id,
            subject: `New message from ${c.business}`,
            text: `${c.person} (${c.business}, ${c.plan}) wrote:\n\n${toSupport.map((m) => m.text).join("\n\n")}\n\nReply in Stavoz Support: ${STAFF_APP}?c=${encodeURIComponent(c.id)}`,
          });
          this.sql(`UPDATE convs SET agent_emailed = ? WHERE id = ?`, toSupport.at(-1)!.id, c.id);
        } else later(toSupport[0].at + EMAIL_SUPPORT_AFTER);
      }
      const toOwner = this.sql(`SELECT * FROM msgs WHERE conv = ? AND sender = 'agent' AND id > ? AND id > ? ORDER BY id`, c.id, c.owner_read, c.owner_emailed).map(toMsg);
      if (toOwner.length && EMAIL.test(c.email)) {
        if (this.hub.count(convTag(c.id)) > 0) later(now + EMAIL_OWNER_AFTER); // they're in the chat: they'll see it
        else if (now - toOwner[0].at >= EMAIL_OWNER_AFTER) {
          emails.push({
            to: c.email,
            conv: c.id,
            subject: "Stavoz support replied",
            text: `Hi ${c.person.split(/[\s@]/)[0] || "there"},\n\n${toOwner.map((m) => `${m.name}: ${m.text}`).join("\n\n")}\n\nTo reply, open Stavoz and click Chat with us: ${APP}/dashboard?chat=1\n\n—\nStavoz support`,
          });
          this.sql(`UPDATE convs SET owner_emailed = ? WHERE id = ?`, toOwner.at(-1)!.id, c.id);
        } else later(toOwner[0].at + EMAIL_OWNER_AFTER);
      }
    }
    // Look again at least once a day while there are conversations, to delete old messages
    if (this.sql(`SELECT id FROM convs LIMIT 1`).length) later(now + DAY);
    return { emails, next };
  }
}

// ── The Durable Object ────────────────────────────────────────────────────────────────────────────

interface Socket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
interface DurableState {
  storage: {
    sql: { exec(query: string, ...params: unknown[]): { toArray(): Record<string, unknown>[] } };
    getAlarm(): Promise<number | null>;
    setAlarm(at: number): Promise<void>;
  };
  acceptWebSocket(ws: Socket, tags?: string[]): void;
  getWebSockets(tag?: string): Socket[];
  setWebSocketAutoResponse(pair: unknown): void;
}
declare const WebSocketPair: { new (): { 0: Socket; 1: Socket } };
declare const WebSocketRequestResponsePair: { new (request: string, response: string): unknown };

export class SupportChat {
  private core: ChatCore;
  private logins: LoginStore;

  constructor(
    private ctx: DurableState,
    private env: Env
  ) {
    const sql: Sql = (query, ...params) => ctx.storage.sql.exec(query, ...params).toArray();
    const hub: Hub = {
      send: (tag, data) => {
        const text = JSON.stringify(data);
        for (const ws of ctx.getWebSockets(tag)) {
          try {
            ws.send(text);
          } catch {
            // closing
          }
        }
      },
      count: (tag) => ctx.getWebSockets(tag).length,
    };
    this.core = new ChatCore(sql, hub);
    this.logins = new LoginStore(sql);
    // The app pings every 25 seconds to keep the connection alive; answered without waking the object
    if (typeof WebSocketRequestResponsePair !== "undefined") ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private async vapid(): Promise<VapidKeys> {
    const saved = this.core.setting("vapid");
    if (saved) return JSON.parse(saved) as VapidKeys;
    const keys = await makeVapidKeys(); // made once, kept here; never leaves Cloudflare
    this.core.saveSetting("vapid", JSON.stringify(keys));
    return keys;
  }

  private async later(at: number) {
    const now = await this.ctx.storage.getAlarm();
    if (now === null || at < now) await this.ctx.storage.setAlarm(at);
  }

  async fetch(request: Request): Promise<Response> {
    // Staff sign-in codes (worker/admin.ts)
    const op = request.headers.get("X-Login");
    if (op) {
      const { email, hash } = (await request.json()) as { email: string; hash: string };
      const result = op === "start" ? this.logins.start(email, hash, Date.now()) : this.logins.check(email, hash, Date.now());
      return Response.json({ result });
    }
    const who = JSON.parse(request.headers.get("X-Who") ?? "null") as Who | null;
    if (!who || request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, who.role === "agent" ? [agentTag] : [convTag(who.conv), "owners"]);
    server.serializeAttachment(who);
    const vapid = (await this.vapid()).publicKey;
    const hello = who.role === "agent" ? this.core.agentHello(vapid) : { ...this.core.ownerHello(who, Date.now()), vapid };
    server.send(JSON.stringify(hello));
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  async webSocketMessage(ws: Socket, raw: string | ArrayBuffer) {
    const who = ws.deserializeAttachment() as Who;
    let data: { t?: string; conv?: string; text?: string; cid?: string; upTo?: number; sub?: PushSubscriptionJSON };
    try {
      data = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    const conv = who.role === "owner" ? who.conv : String(data.conv ?? "");
    const now = Date.now();
    if (data.t === "send") {
      const r = this.core.send(who, conv, String(data.text ?? ""), typeof data.cid === "string" ? data.cid.slice(0, 64) : undefined, now);
      if ("error" in r) return ws.send(JSON.stringify({ t: "error", error: r.error, cid: data.cid }));
      ws.send(JSON.stringify({ t: "ack", conv, m: r.msg })); // the sender's copy, even for a resend
      await this.later(now + (who.role === "owner" ? EMAIL_SUPPORT_AFTER : EMAIL_OWNER_AFTER));
      if (r.push) await this.push(r.push);
    } else if (data.t === "read") this.core.read(who, conv, Number(data.upTo) || 0);
    else if (data.t === "typing") this.core.typing(who, conv);
    else if (who.role === "agent" && data.t === "open") ws.send(JSON.stringify(this.core.history(conv)));
    else if (data.t === "push" && data.sub) ws.send(JSON.stringify({ t: "push", ok: this.core.savePush(data.sub, who.role === "agent" ? agentTag : convTag(who.conv), now) }));
  }

  async webSocketClose(ws: Socket) {
    this.core.left(ws.deserializeAttachment() as Who);
  }

  async webSocketError(ws: Socket) {
    this.core.left(ws.deserializeAttachment() as Who);
  }

  private async push({ target, ...note }: { target: string; title: string; body: string; url: string }) {
    const targets = this.core.pushTargets(target);
    if (!targets.length) return;
    const keys = await this.vapid();
    await Promise.all(
      targets.map(async (sub) => {
        const status = await sendPush(sub, JSON.stringify({ ...note, tag: target }), keys).catch(() => 0);
        if (status === 404 || status === 410) this.core.dropPush(sub.endpoint); // that phone unsubscribed
      })
    );
  }

  async alarm() {
    const { emails, next } = this.core.due(Date.now());
    for (const e of emails) {
      if (e.to === "support") await sendAlert(this.env, e.subject, e.text).catch((err) => console.error("support email", err));
      else await emailOwner(this.env, e).catch((err) => console.error("support reply email", err));
    }
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }
}

async function emailOwner(env: Env, e: Email) {
  if (!env.RESEND_API_KEY) return;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Stavoz support <${env.EMAIL_FROM || "orders@stavoz.app"}>`, to: [e.to], ...(env.ALERT_EMAIL_TO && { reply_to: env.ALERT_EMAIL_TO }), subject: e.subject, text: e.text }),
  });
  if (!res.ok) console.error("resend", res.status, await res.text().catch(() => ""));
}

// ── Connecting: /api/support/chat (a shop owner) and /api/support/inbox (support) ─────────────────

interface User {
  id: string;
  email?: string;
  user_metadata?: { full_name?: string; name?: string };
}

async function userOf(env: Env, token: string): Promise<User | null> {
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` } });
  return res.ok ? ((await res.json()) as User) : null;
}

/** The support agents: SUPPORT_AGENTS (emails, comma-separated), or else ALERT_EMAIL_TO */
export const agentsOf = (env: Env) =>
  (env.SUPPORT_AGENTS || env.ALERT_EMAIL_TO || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

async function businessInfo(env: Env, businessId: string) {
  const [settings, sub] = await Promise.all([
    db(env, `records?business_id=eq.${businessId}&collection=eq.settings&id=eq.business&deleted=eq.false&select=data`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []) as Promise<{ data: { name?: string } }[]>,
    subscriptionOf(env, businessId).catch(() => null),
  ]);
  return { name: headerText(settings[0]?.data?.name || "A shop", 80), plan: planLabel(sub) };
}

/** The plan as support sees it: paying for Pro, trying it, on the free beta, or free */
export function planLabel(sub: Subscription | null, now = Date.now()) {
  if (sub?.status === "trialing") return "Pro trial";
  if (isProSubscription(sub)) return "Pro plan";
  return inBeta(now) ? "Beta (Pro free)" : "Free plan";
}

/** Everything under /api/support */
export async function handleSupport(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (!env.SUPPORT) return json({ error: "Chat isn't set up on the server yet." }, 503);
  if (request.headers.get("Upgrade") !== "websocket") return json({ error: "Expected a WebSocket" }, 426);
  // Browsers can't add headers to a WebSocket: the sign-in token comes as the first "protocol"
  const protocols = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((s) => s.trim());
  const token = protocols.find((p) => p.startsWith("t."))?.slice(2) ?? "";
  // Stavoz Support signs in with its own staff login (worker/admin.ts), sent as "s.<session>"
  const session = protocols.find((p) => p.startsWith("s."))?.slice(2) ?? "";
  let who: Who;
  if (url.pathname === "/api/support/inbox") {
    const staff = session ? await staffFromSession(env, session) : null;
    if (!staff) return json({ error: "Sign in to Stavoz Support." }, 401);
    who = { role: "agent", name: "Stavoz support", email: staff.email };
  } else if (url.pathname === "/api/support/chat") {
    const user = token ? await userOf(env, token) : null;
    if (!user) return json({ error: "Sign in to chat." }, 401);
    const businessId = url.searchParams.get("b") ?? "";
    const asked = new Request(request.url, { headers: { Authorization: `Bearer ${token}` } });
    if (!(await roleOf(env, asked, businessId))) return json({ error: "Not allowed" }, 403);
    const info = await businessInfo(env, businessId);
    const person = headerText(user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Owner", 80);
    who = { role: "owner", conv: businessId, business: info.name, person, email: user.email ?? "", plan: info.plan };
  } else return json({ error: "Not found" }, 404);
  const stub = env.SUPPORT.get(env.SUPPORT.idFromName("support"));
  const res = await stub.fetch(new Request(url.toString(), { headers: { Upgrade: "websocket", "X-Who": JSON.stringify(who) } }));
  // Answer with the protocol the app asked for, or the browser drops the connection
  if (res.status === 101) {
    const r = res as Response & { webSocket?: unknown };
    return new Response(null, { status: 101, webSocket: r.webSocket, headers: { "Sec-WebSocket-Protocol": "stavoz" } } as ResponseInit);
  }
  return res;
}
