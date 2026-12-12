// Team Messages: a business's own chats, live over WebSockets (the same way as the support chat).
//
// One Durable Object per business ("TeamChat", named after the business id) holds:
// • the team group chat ("team"), everyone in the business;
// • one-to-one chats ("dm:<id>:<id>"), only those two people;
// • chats on an order, a delivery or a product ("order:…", "po:…", "product:…"), everyone in the business.
// Messages are kept for a year. "@Name" notifies that person; in the group chat, each person picks all messages
// or only @mentions. Notifications go to phones (Web Push) of people who don't have Stavoz open.
import { db, json, roleOf, type Env } from "./shared";
import { headerText } from "./email";
import { makeVapidKeys, sendPush, type PushSubscriptionJSON, type VapidKeys } from "./webpush";
import type { Hub, Sql } from "./support";

export const KEEP_DAYS = 365;
const DAY = 86_400_000;
export const MAX_TEXT = 2000;
const CONV = /^(team|dm:[\w-]{1,64}:[\w-]{1,64}|order:[\w.:-]{1,80}|po:\d{1,9}|product:[\w.:-]{1,80})$/;

export interface Member {
  id: string;
  name: string;
  role: string;
}
export interface Who {
  userId: string;
  name: string;
  members: Member[];
}
export interface TeamMsg {
  id: number;
  conv: string;
  from: string; // user id
  name: string;
  text: string;
  at: number;
  cid?: string;
}
export interface TeamConv {
  id: string;
  kind: "team" | "dm" | "order" | "po" | "product";
  title: string;
  lastAt: number;
  lastText: string;
  lastFrom: string;
  lastName: string;
  unread: number;
}
export interface Notice {
  userId: string;
  title: string;
  body: string;
  url: string;
}

const kindOf = (conv: string) => conv.split(":")[0] as TeamConv["kind"];
const userTag = (id: string) => `user:${id}`;

/** The people an "@Name" in the text points at: first name or full name, any case */
export function mentioned(text: string, members: Member[]): string[] {
  const lower = text.toLowerCase();
  return members
    .filter((m) => {
      const names = [m.name, m.name.split(/\s+/)[0]].map((n) => n.trim().toLowerCase()).filter(Boolean);
      return names.some((n) => new RegExp(`(^|[^\\w@])@${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(lower));
    })
    .map((m) => m.id);
}

/** The one-to-one chat between two people: the same id whoever starts it */
export const dmId = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;

export class TeamCore {
  constructor(
    private sql: Sql,
    private hub: Hub
  ) {
    sql(`CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT, role TEXT)`);
    sql(`CREATE TABLE IF NOT EXISTS convs (id TEXT PRIMARY KEY, title TEXT, last_at INTEGER, last_text TEXT, last_from TEXT, last_name TEXT)`);
    sql(`CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT, sender TEXT, name TEXT, body TEXT, at INTEGER, cid TEXT)`);
    sql(`CREATE INDEX IF NOT EXISTS msgs_conv ON msgs(conv, id)`);
    sql(`CREATE TABLE IF NOT EXISTS reads (conv TEXT, user TEXT, upto INTEGER, PRIMARY KEY (conv, user))`);
    sql(`CREATE TABLE IF NOT EXISTS prefs (user TEXT PRIMARY KEY, notify TEXT)`);
    sql(`CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, sub TEXT, user TEXT, at INTEGER)`);
    sql(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  }

  /** The business's people, as the server just read them (someone who left can't see or be messaged) */
  setMembers(members: Member[]) {
    this.sql(`DELETE FROM members`);
    for (const m of members) this.sql(`INSERT INTO members (id, name, role) VALUES (?, ?, ?)`, m.id, m.name, m.role);
  }

  members(): Member[] {
    return this.sql(`SELECT id, name, role FROM members ORDER BY name`) as unknown as Member[];
  }

  private isMember(id: string) {
    return this.sql(`SELECT id FROM members WHERE id = ?`, id).length > 0;
  }

  /** Who can see a chat: everyone in the business, or only the two people in a one-to-one chat */
  canSee(conv: string, userId: string) {
    if (!CONV.test(conv) || !this.isMember(userId)) return false;
    if (kindOf(conv) !== "dm") return true;
    const [, a, b] = conv.split(":");
    return (a === userId || b === userId) && a !== b && this.isMember(a) && this.isMember(b);
  }

  private audience(conv: string): string[] {
    return this.members()
      .map((m) => m.id)
      .filter((id) => this.canSee(conv, id));
  }

  private readUpTo(conv: string, user: string) {
    return Number(this.sql(`SELECT upto FROM reads WHERE conv = ? AND user = ?`, conv, user)[0]?.upto ?? 0);
  }

  summary(conv: string, user: string): TeamConv | null {
    const c = this.sql(`SELECT * FROM convs WHERE id = ?`, conv)[0];
    if (!c) return null;
    const unread = Number(this.sql(`SELECT COUNT(*) AS n FROM msgs WHERE conv = ? AND id > ? AND sender != ?`, conv, this.readUpTo(conv, user), user)[0]?.n ?? 0);
    return {
      id: conv,
      kind: kindOf(conv),
      title: String(c.title ?? ""),
      lastAt: Number(c.last_at),
      lastText: String(c.last_text),
      lastFrom: String(c.last_from),
      lastName: String(c.last_name),
      unread,
    };
  }

  notifyPref(user: string): "all" | "mentions" {
    return (this.sql(`SELECT notify FROM prefs WHERE user = ?`, user)[0]?.notify as "all" | "mentions" | undefined) ?? "all";
  }

  setNotify(user: string, notify: string) {
    if (notify !== "all" && notify !== "mentions") return;
    this.sql(`INSERT OR REPLACE INTO prefs (user, notify) VALUES (?, ?)`, user, notify);
  }

  /** What Messages shows when it opens: the chats this person can see, with their unread counts */
  hello(who: Who, vapid: string | null) {
    const convs = this.sql(`SELECT id FROM convs ORDER BY last_at DESC LIMIT 500`)
      .map((r) => String(r.id))
      .filter((id) => this.canSee(id, who.userId))
      .map((id) => this.summary(id, who.userId)!);
    const online = new Set(this.members().filter((m) => this.hub.count(userTag(m.id)) > 0).map((m) => m.id));
    this.hub.send("all", { t: "presence", user: who.userId, online: true });
    return { t: "hello", me: who.userId, members: this.members().map((m) => ({ ...m, online: online.has(m.id) || m.id === who.userId })), convs, notify: this.notifyPref(who.userId), vapid };
  }

  /** One chat's messages (newest 300), and how far each person has read */
  history(who: Who, conv: string) {
    if (!this.canSee(conv, who.userId)) return { t: "history", conv, msgs: [], reads: {} };
    const msgs = (this.sql(`SELECT * FROM msgs WHERE conv = ? ORDER BY id DESC LIMIT 300`, conv) as Record<string, unknown>[]).reverse().map(toMsg);
    const reads = Object.fromEntries(this.sql(`SELECT user, upto FROM reads WHERE conv = ?`, conv).map((r) => [String(r.user), Number(r.upto)]));
    return { t: "history", conv, msgs, reads };
  }

  private sendTo(conv: string, data: unknown, except?: string) {
    for (const id of this.audience(conv)) if (id !== except) this.hub.send(userTag(id), data);
  }

  /** Saves a message, passes it to everyone in the chat, and says whose phones to notify */
  send(who: Who, conv: string, text: string, cid: string | undefined, title: string | undefined, now: number): { msg: TeamMsg; notify: Notice[] } | { error: string } {
    const body = text.trim().slice(0, MAX_TEXT);
    if (!body) return { error: "Empty message" };
    if (!this.canSee(conv, who.userId)) return { error: "Not allowed" };
    if (cid) {
      const again = this.sql(`SELECT * FROM msgs WHERE conv = ? AND cid = ?`, conv, cid)[0];
      if (again) return { msg: toMsg(again), notify: [] };
    }
    const kind = kindOf(conv);
    const exists = this.sql(`SELECT title FROM convs WHERE id = ?`, conv)[0];
    const name = who.name;
    if (exists) this.sql(`UPDATE convs SET last_at = ?, last_text = ?, last_from = ?, last_name = ? WHERE id = ?`, now, body, who.userId, name, conv);
    else {
      const t = kind === "team" ? "Team" : kind === "dm" ? "" : headerText(title ?? "", 80) || conv;
      this.sql(`INSERT INTO convs (id, title, last_at, last_text, last_from, last_name) VALUES (?, ?, ?, ?, ?, ?)`, conv, t, now, body, who.userId, name);
    }
    // Who's written in an order's or product's chat before: they hear about new messages there
    const before = new Set(this.sql(`SELECT DISTINCT sender FROM msgs WHERE conv = ?`, conv).map((r) => String(r.sender)));
    const id = Number(this.sql(`INSERT INTO msgs (conv, sender, name, body, at, cid) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`, conv, who.userId, name, body, now, cid ?? null)[0].id);
    this.sql(`INSERT OR REPLACE INTO reads (conv, user, upto) VALUES (?, ?, ?)`, conv, who.userId, id);
    const msg: TeamMsg = { id, conv, from: who.userId, name, text: body, at: now, ...(cid && { cid }) };
    for (const uid of this.audience(conv)) {
      this.hub.send(userTag(uid), { t: "msg", conv, m: msg });
      this.hub.send(userTag(uid), { t: "conv", c: this.summary(conv, uid) });
    }

    const tagged = new Set(mentioned(body, this.members()));
    const convTitle = String(this.sql(`SELECT title FROM convs WHERE id = ?`, conv)[0]?.title ?? "");
    const notify: Notice[] = [];
    for (const uid of this.audience(conv)) {
      if (uid === who.userId || this.hub.count(userTag(uid)) > 0) continue; // Stavoz is open: it shows there
      const wants = kind === "dm" || tagged.has(uid) || (kind === "team" ? this.notifyPref(uid) === "all" : before.has(uid));
      if (!wants) continue;
      notify.push({
        userId: uid,
        title: kind === "dm" ? name : kind === "team" ? `${name} in the team chat` : `${name} on ${convTitle}`,
        body: body.slice(0, 140),
        url: `/messages?c=${encodeURIComponent(conv)}`,
      });
    }
    return { msg, notify };
  }

  read(who: Who, conv: string, upTo: number) {
    if (!this.canSee(conv, who.userId)) return;
    const last = Number(this.sql(`SELECT MAX(id) AS n FROM msgs WHERE conv = ?`, conv)[0]?.n ?? 0);
    const to = Math.min(Math.floor(upTo), last);
    if (!(to > this.readUpTo(conv, who.userId))) return;
    this.sql(`INSERT OR REPLACE INTO reads (conv, user, upto) VALUES (?, ?, ?)`, conv, who.userId, to);
    this.sendTo(conv, { t: "read", conv, user: who.userId, upTo: to });
  }

  typing(who: Who, conv: string) {
    if (this.canSee(conv, who.userId)) this.sendTo(conv, { t: "typing", conv, user: who.userId }, who.userId);
  }

  left(who: Who) {
    if (this.hub.count(userTag(who.userId)) === 0) this.hub.send("all", { t: "presence", user: who.userId, online: false });
  }

  savePush(sub: PushSubscriptionJSON, user: string, now: number) {
    if (!/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return false;
    this.sql(`INSERT OR REPLACE INTO push (endpoint, sub, user, at) VALUES (?, ?, ?, ?)`, sub.endpoint, JSON.stringify(sub), user, now);
    return true;
  }

  pushTargets(user: string): PushSubscriptionJSON[] {
    return this.sql(`SELECT sub FROM push WHERE user = ?`, user).map((r) => JSON.parse(String(r.sub)) as PushSubscriptionJSON);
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

  /** Messages past a year are deleted, and chats left empty */
  prune(now: number) {
    this.sql(`DELETE FROM msgs WHERE at < ?`, now - KEEP_DAYS * DAY);
    this.sql(`DELETE FROM convs WHERE id NOT IN (SELECT DISTINCT conv FROM msgs)`);
    this.sql(`DELETE FROM reads WHERE conv NOT IN (SELECT id FROM convs)`);
  }
}

const toMsg = (r: Record<string, unknown>): TeamMsg => ({
  id: Number(r.id),
  conv: String(r.conv),
  from: String(r.sender),
  name: String(r.name),
  text: String(r.body),
  at: Number(r.at),
  ...(r.cid ? { cid: String(r.cid) } : {}),
});

// ── The Durable Object ────────────────────────────────────────────────────────────────────────────

interface Socket {
  send(data: string): void;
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

export class TeamChat {
  private core: TeamCore;

  constructor(private ctx: DurableState) {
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
    this.core = new TeamCore(sql, hub);
    if (typeof WebSocketRequestResponsePair !== "undefined") ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private async vapid(): Promise<VapidKeys> {
    const saved = this.core.setting("vapid");
    if (saved) return JSON.parse(saved) as VapidKeys;
    const keys = await makeVapidKeys();
    this.core.saveSetting("vapid", JSON.stringify(keys));
    return keys;
  }

  async fetch(request: Request): Promise<Response> {
    const who = JSON.parse(request.headers.get("X-Who") ?? "null") as Who | null;
    if (!who || request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    this.core.setMembers(who.members);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [userTag(who.userId), "all"]);
    server.serializeAttachment({ userId: who.userId, name: who.name });
    server.send(JSON.stringify(this.core.hello(who, (await this.vapid()).publicKey)));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  async webSocketMessage(ws: Socket, raw: string | ArrayBuffer) {
    const who = { ...(ws.deserializeAttachment() as { userId: string; name: string }), members: [] } as Who;
    let d: { t?: string; conv?: string; text?: string; cid?: string; title?: string; upTo?: number; sub?: PushSubscriptionJSON; notify?: string };
    try {
      d = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    const conv = String(d.conv ?? "");
    if (d.t === "send") {
      const r = this.core.send(who, conv, String(d.text ?? ""), typeof d.cid === "string" ? d.cid.slice(0, 64) : undefined, typeof d.title === "string" ? d.title : undefined, Date.now());
      if ("error" in r) return ws.send(JSON.stringify({ t: "error", error: r.error, cid: d.cid }));
      ws.send(JSON.stringify({ t: "ack", conv, m: r.msg }));
      if (r.notify.length) await this.push(r.notify);
    } else if (d.t === "open") ws.send(JSON.stringify(this.core.history(who, conv)));
    else if (d.t === "read") this.core.read(who, conv, Number(d.upTo) || 0);
    else if (d.t === "typing") this.core.typing(who, conv);
    else if (d.t === "notify" && d.notify) this.core.setNotify(who.userId, d.notify);
    else if (d.t === "push" && d.sub) ws.send(JSON.stringify({ t: "push", ok: this.core.savePush(d.sub, who.userId, Date.now()) }));
  }

  async webSocketClose(ws: Socket) {
    this.core.left({ ...(ws.deserializeAttachment() as { userId: string; name: string }), members: [] });
  }

  async webSocketError(ws: Socket) {
    await this.webSocketClose(ws);
  }

  private async push(notices: Notice[]) {
    const keys = await this.vapid();
    await Promise.all(
      notices.flatMap((n) =>
        this.core.pushTargets(n.userId).map(async (sub) => {
          const status = await sendPush(sub, JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.url }), keys).catch(() => 0);
          if (status === 404 || status === 410) this.core.dropPush(sub.endpoint);
        })
      )
    );
  }

  async alarm() {
    this.core.prune(Date.now());
    await this.ctx.storage.setAlarm(Date.now() + DAY);
  }
}

// ── Connecting: /api/team/chat?b=<business> ───────────────────────────────────────────────────────

/** Everything under /api/team */
export async function handleTeam(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (!env.TEAM) return json({ error: "Messages aren't set up on the server yet." }, 503);
  if (url.pathname !== "/api/team/chat") return json({ error: "Not found" }, 404);
  if (request.headers.get("Upgrade") !== "websocket") return json({ error: "Expected a WebSocket" }, 426);
  const protocols = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((s) => s.trim());
  const token = protocols.find((p) => p.startsWith("t."))?.slice(2) ?? "";
  const businessId = url.searchParams.get("b") ?? "";
  if (!token) return json({ error: "Sign in to use Messages." }, 401);
  if (!(await roleOf(env, new Request(request.url, { headers: { Authorization: `Bearer ${token}` } }), businessId))) return json({ error: "Not allowed" }, 403);
  const user = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` } }).then((r) =>
    r.ok ? (r.json() as Promise<{ id: string; email?: string }>) : null
  );
  if (!user) return json({ error: "Sign in to use Messages." }, 401);
  const res = await db(env, `members?business_id=eq.${businessId}&select=user_id,name,email,role`);
  const rows = res.ok ? ((await res.json()) as { user_id: string; name: string; email: string; role: string }[]) : [];
  const members: Member[] = rows.map((r) => ({ id: r.user_id, name: headerText(r.name || r.email.split("@")[0] || "Someone", 60), role: r.role }));
  const me = members.find((m) => m.id === user.id);
  if (!me) return json({ error: "Not allowed" }, 403);
  const who: Who = { userId: me.id, name: me.name, members };
  const stub = env.TEAM.get(env.TEAM.idFromName(businessId));
  const answer = await stub.fetch(new Request(url.toString(), { headers: { Upgrade: "websocket", "X-Who": JSON.stringify(who) } }));
  if (answer.status === 101) {
    const r = answer as Response & { webSocket?: unknown };
    return new Response(null, { status: 101, webSocket: r.webSocket, headers: { "Sec-WebSocket-Protocol": "stavoz" } } as ResponseInit);
  }
  return answer;
}
