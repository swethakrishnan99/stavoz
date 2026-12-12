// The live support chat's connection: one WebSocket to the server (worker/support.ts) that comes back on its
// own when the internet drops (waiting 1, 2, 4… up to 30 seconds), and when the phone or tab wakes up.
// Messages typed while offline wait in an outbox and go when it's back; the server ignores one it already
// has, so nothing is sent twice.

export interface ChatMsg {
  id: number;
  from: "owner" | "agent";
  name: string;
  text: string;
  at: number;
  cid?: string;
  pending?: boolean; // typed here, not on the server yet
}

export interface ConvSummary {
  id: string;
  business: string;
  person: string;
  plan: string;
  lastAt: number;
  lastText: string;
  lastFrom: "owner" | "agent";
  unread: number;
  ownerRead: number;
  online: boolean;
}

export type ServerData = { t: string; [key: string]: unknown };
export type ChatStatus = "connecting" | "open" | "offline";

const PING_EVERY = 25_000;
const MAX_WAIT = 30_000;

export const newCid = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).slice(0, 36);

/** The chat server's address: same site, wss:// on https */
export const chatUrl = (path: string, origin = location.origin) => origin.replace(/^http/, "ws") + path;

/** Keeps messages in order, one copy each: a pending one is replaced by the server's copy (same cid) */
export function mergeMsgs(list: ChatMsg[], incoming: ChatMsg[]): ChatMsg[] {
  const out = [...list];
  for (const m of incoming) {
    const at = out.findIndex((x) => (m.cid && x.cid === m.cid) || (x.id === m.id && !x.pending));
    if (at >= 0) out[at] = m;
    else out.push(m);
  }
  return out.sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || a.id - b.id);
}

export class ChatSocket {
  private ws: WebSocket | null = null;
  private wait = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private outbox = new Map<string, Record<string, unknown>>();
  private wake = () => {
    if (document.visibilityState === "visible" && this.ws?.readyState !== WebSocket.OPEN) this.connectNow();
  };

  constructor(
    private url: string,
    private token: () => Promise<string | null>,
    private onData: (data: ServerData) => void,
    private onStatus: (status: ChatStatus) => void,
    /** How the sign-in travels: "t." a shop account's token, "s." a staff session */
    private prefix = "t."
  ) {}

  start() {
    this.stopped = false;
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    void this.connect();
  }

  stop() {
    this.stopped = true;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    if (this.timer) clearTimeout(this.timer);
    if (this.ping) clearInterval(this.ping);
    this.ws?.close();
    this.ws = null;
  }

  /** A message: kept until the server has it, sent again after reconnecting */
  sendMessage(data: Record<string, unknown> & { cid: string }) {
    this.outbox.set(data.cid, data);
    this.send(data);
  }

  /** Something that only matters now (typing, read): dropped when offline */
  send(data: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(data));
  }

  private connectNow() {
    if (this.timer) clearTimeout(this.timer);
    this.wait = 1000;
    void this.connect();
  }

  private async connect() {
    if (this.stopped || this.ws?.readyState === WebSocket.CONNECTING || this.ws?.readyState === WebSocket.OPEN) return;
    this.onStatus("connecting");
    const token = await Promise.resolve()
      .then(() => this.token())
      .catch(() => null);
    if (this.stopped) return;
    if (!token) return this.retry();
    // Browsers can't add headers to a WebSocket, so the sign-in token goes as a "protocol"
    const ws = new WebSocket(this.url, ["stavoz", `${this.prefix}${token}`]);
    this.ws = ws;
    ws.onopen = () => {
      this.wait = 1000;
      this.onStatus("open");
      for (const m of this.outbox.values()) ws.send(JSON.stringify(m));
      if (this.ping) clearInterval(this.ping);
      this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), PING_EVERY);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let data: ServerData;
      try {
        data = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (data.t === "ack" || data.t === "error") this.outbox.delete(String((data.m as ChatMsg | undefined)?.cid ?? data.cid ?? ""));
      this.onData(data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.ping) clearInterval(this.ping);
      this.retry();
    };
  }

  private retry() {
    if (this.stopped) return;
    this.onStatus("offline");
    const wait = this.wait + Math.random() * 500;
    this.wait = Math.min(this.wait * 2, MAX_WAIT);
    this.timer = setTimeout(() => void this.connect(), wait);
  }
}

const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Whether this browser can show notifications from Stavoz while it's closed */
export const canPush = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Asks to show notifications, and subscribes this browser; the subscription goes to the chat server */
export async function subscribePush(vapid: string): Promise<PushSubscriptionJSON | null> {
  if (!canPush()) return null;
  if ((await Notification.requestPermission()) !== "granted") return null;
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapid) as BufferSource }));
  return sub.toJSON();
}

/** "9:41 pm", "Yesterday", "Mon", "Dec 3": like a chat app's list */
export function chatTime(at: number, now = Date.now()) {
  const d = new Date(at);
  const today = new Date(now);
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\./g, "");
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-CA", { weekday: "short" });
  return d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}
