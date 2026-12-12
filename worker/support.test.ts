// @vitest-environment node
// @ts-expect-error -- Node's built-in SQLite (the same SQL as the Durable Object's); no Node types in this project
import { DatabaseSync } from "node:sqlite";
import { ChatCore, planLabel, EMAIL_OWNER_AFTER, EMAIL_SUPPORT_AFTER, FRESH_AFTER, KEEP_DAYS, agentsOf, handleSupport, type Hub, type Sql, type Who } from "./support";
import { encryptPush, fromB64url, makeVapidKeys, toB64url, vapidHeader } from "./webpush";
import type { Env } from "./shared";

const owner: Who = { role: "owner", conv: "biz-1", business: "Maple Street Bakery", person: "Alex Moreau", email: "alex@example.com", plan: "Pro plan" };
const agent: Who = { role: "agent", name: "Stavoz support", email: "swetha@example.com" };
const T0 = Date.UTC(2026, 11, 11, 21, 0);
const MIN = 60_000;

function setup() {
  const file = new DatabaseSync(":memory:");
  const sql: Sql = (q, ...p) => file.prepare(q).all(...p) as Record<string, unknown>[];
  const online = new Map<string, number>();
  const sent: { tag: string; data: Record<string, unknown> }[] = [];
  const hub: Hub = { send: (tag, data) => sent.push({ tag, data: data as Record<string, unknown> }), count: (tag) => online.get(tag) ?? 0 };
  return { core: new ChatCore(sql, hub), online, sent, to: (tag: string) => sent.filter((s) => s.tag === tag).map((s) => s.data) };
}

describe("support chat", () => {
  it("passes messages both ways, live, and tells support's phones about a new one", () => {
    const { core, to } = setup();
    expect(core.ownerHello(owner as Extract<Who, { role: "owner" }>, T0)).toMatchObject({ me: "owner", msgs: [], agentOnline: false });
    const first = core.send(owner, "biz-1", "  Shopify orders aren't coming in  ", "c1", T0);
    expect(first).toMatchObject({ msg: { id: 1, from: "owner", name: "Alex Moreau", text: "Shopify orders aren't coming in" }, push: { target: "agent", title: "Maple Street Bakery", url: "/support?c=biz-1" } });
    expect(to("agent").find((d) => d.t === "conv")).toMatchObject({ c: { id: "biz-1", unread: 1, lastFrom: "owner", plan: "Pro plan" } });
    // Resent after the connection dropped: saved once
    expect(core.send(owner, "biz-1", "Shopify orders aren't coming in", "c1", T0 + 1000)).toMatchObject({ msg: { id: 1 } });
    const reply = core.send(agent, "biz-1", "Did you reconnect Shopify?", "a1", T0 + 2 * MIN);
    expect(reply).toMatchObject({ msg: { id: 2, from: "agent" }, push: { target: "conv:biz-1", title: "Stavoz support" } });
    expect(to("conv:biz-1").filter((d) => d.t === "msg")).toHaveLength(2);
    expect(core.agentHello(null).convs[0]).toMatchObject({ unread: 0, lastText: "Did you reconnect Shopify?" }); // replying reads it
    expect(core.send(agent, "nobody", "Hi", undefined, T0)).toEqual({ error: "No such conversation" });
    expect(core.send(owner, "biz-1", "   ", undefined, T0)).toEqual({ error: "Empty message" });
  });

  it("doesn't notify the owner's phone when they have the chat open", () => {
    const { core, online } = setup();
    core.send(owner, "biz-1", "Hi", undefined, T0);
    online.set("conv:biz-1", 1);
    expect(core.send(agent, "biz-1", "Hello!", undefined, T0 + MIN)).not.toHaveProperty("push");
  });

  it("shows read ticks to the other side", () => {
    const { core, to } = setup();
    core.send(owner, "biz-1", "Hi", undefined, T0);
    core.read(agent, "biz-1", 99); // no further than the last message
    expect(to("conv:biz-1").at(-1)).toEqual({ t: "read", side: "agent", upTo: 1 });
    core.send(agent, "biz-1", "Hello!", undefined, T0 + MIN);
    core.read(owner, "biz-1", 2);
    expect(to("agent").at(-1)).toEqual({ t: "read", conv: "biz-1", side: "owner", upTo: 2 });
    core.typing(owner, "biz-1");
    expect(to("agent").at(-1)).toEqual({ t: "typing", conv: "biz-1" });
  });

  it("keeps the owner's chat open for 2 days, then starts fresh; support keeps the history", () => {
    const { core } = setup();
    core.send(owner, "biz-1", "Hi", undefined, T0);
    core.send(agent, "biz-1", "Hello!", undefined, T0 + MIN);
    const o = owner as Extract<Who, { role: "owner" }>;
    expect(core.ownerHello(o, T0 + FRESH_AFTER - MIN)).toMatchObject({ msgs: [{ text: "Hi" }, { text: "Hello!" }], ownerRead: 1 });
    const later = T0 + FRESH_AFTER + 2 * MIN;
    expect(core.ownerHello(o, later).msgs).toEqual([]);
    core.send(owner, "biz-1", "Another question", undefined, later);
    expect(core.ownerHello(o, later + MIN).msgs.map((m) => m.text)).toEqual(["Another question"]);
    expect(core.history("biz-1").msgs.map((m) => m.text)).toEqual(["Hi", "Hello!", "Another question"]);
  });

  it("emails support after 10 minutes unread, and the owner a reply they missed, once each", () => {
    const { core, online } = setup();
    core.send(owner, "biz-1", "Orders missing", undefined, T0);
    core.send(owner, "biz-1", "Since this morning", undefined, T0 + MIN);
    expect(core.due(T0 + 5 * MIN)).toMatchObject({ emails: [], next: T0 + EMAIL_SUPPORT_AFTER });
    const toSupport = core.due(T0 + EMAIL_SUPPORT_AFTER).emails;
    expect(toSupport).toEqual([expect.objectContaining({ to: "support", subject: "New message from Maple Street Bakery" })]);
    expect(toSupport[0].text).toContain("Orders missing\n\nSince this morning");
    expect(toSupport[0].text).toContain("https://admin.stavoz.app/support?c=biz-1");
    expect(core.due(T0 + 20 * MIN).emails).toEqual([]); // not again

    const replyAt = T0 + 30 * MIN;
    core.send(agent, "biz-1", "Fixed it!", undefined, replyAt);
    online.set("conv:biz-1", 1); // in the chat: no email
    expect(core.due(replyAt + EMAIL_OWNER_AFTER).emails).toEqual([]);
    online.set("conv:biz-1", 0);
    const toOwner = core.due(replyAt + EMAIL_OWNER_AFTER + MIN).emails;
    expect(toOwner).toEqual([expect.objectContaining({ to: "alex@example.com", subject: "Stavoz support replied" })]);
    expect(toOwner[0].text).toContain("Stavoz support: Fixed it!");
    expect(core.due(replyAt + 10 * MIN).emails).toEqual([]);
  });

  it("deletes conversations after 30 days", () => {
    const { core } = setup();
    core.send(owner, "biz-1", "Hi", undefined, T0);
    core.due(T0 + (KEEP_DAYS + 1) * 86_400_000);
    expect(core.agentHello(null).convs).toEqual([]);
    expect(core.history("biz-1").msgs).toEqual([]);
  });

  it("keeps support's and owners' phones apart", () => {
    const { core } = setup();
    const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: "p", auth: "a" } });
    expect(core.savePush(sub(1), "agent", T0)).toBe(true);
    expect(core.savePush(sub(2), "conv:biz-1", T0)).toBe(true);
    expect(core.savePush({ endpoint: "http://insecure", keys: { p256dh: "p", auth: "a" } }, "agent", T0)).toBe(false);
    expect(core.pushTargets("agent").map((s) => s.endpoint)).toEqual(["https://push.example/1"]);
    core.dropPush("https://push.example/1");
    expect(core.pushTargets("agent")).toEqual([]);
  });

  it("shows each shop's real plan: paying, trying, the free beta, or free", () => {
    const sub = (status: string) => ({ status }) as Parameters<typeof planLabel>[0];
    const inBeta = Date.UTC(2026, 11, 12);
    const after = Date.UTC(2027, 5, 1);
    expect(planLabel(sub("active"), inBeta)).toBe("Pro plan");
    expect(planLabel(sub("trialing"), after)).toBe("Pro trial");
    expect(planLabel(null, inBeta)).toBe("Beta (Pro free)");
    expect(planLabel(sub("cancelled"), after)).toBe("Free plan");
  });

  it("knows who answers support", () => {
    expect(agentsOf({ SUPPORT_AGENTS: " A@x.com, b@y.com" } as Env)).toEqual(["a@x.com", "b@y.com"]);
    expect(agentsOf({ ALERT_EMAIL_TO: "me@z.com" } as Env)).toEqual(["me@z.com"]);
  });

  it("only lets signed-in people in, and support into the inbox", async () => {
    const env = { SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pk", SUPPORT_AGENTS: "swetha@example.com", SUPPORT: { idFromName: () => 1, get: () => ({ fetch: async () => new Response("ok") }) } } as unknown as Env;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/auth/v1/user") ? new Response(JSON.stringify({ id: "u", email: "alex@example.com" })) : new Response("null"))));
    const ws = (path: string, token?: string) => handleSupport(new Request(`https://stavoz.app${path}`, { headers: { Upgrade: "websocket", ...(token && { "Sec-WebSocket-Protocol": `stavoz, t.${token}` }) } }), env);
    expect((await ws("/api/support/inbox")).status).toBe(401);
    expect((await ws("/api/support/inbox", "tok")).status).toBe(401); // a shop account doesn't open the inbox: it has its own sign-in
    expect((await ws("/api/support/chat?b=6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89", "tok")).status).toBe(403); // not in that business
    vi.unstubAllGlobals();
  });
});

describe("web push", () => {
  it("encrypts a notification so only that browser can read it", async () => {
    // The browser's side: its key pair and auth secret
    const browser = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const browserRaw = new Uint8Array(await crypto.subtle.exportKey("raw", browser.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const body = await encryptPush({ endpoint: "https://push.example/x", keys: { p256dh: toB64url(browserRaw), auth: toB64url(auth) } }, '{"title":"Hi"}');

    // …and decrypting it the way the browser does
    const salt = body.slice(0, 16);
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    const serverRaw = body.slice(21, 21 + body[20]);
    const server = await crypto.subtle.importKey("raw", serverRaw as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: server }, browser.privateKey, 256));
    const hkdf = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) =>
      new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s as BufferSource, info: info as BufferSource }, await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]), n * 8));
    const te = new TextEncoder();
    const ikm = await hkdf(auth, shared, new Uint8Array([...te.encode("WebPush: info\0"), ...browserRaw, ...serverRaw]), 32);
    const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as BufferSource }, await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["decrypt"]), body.slice(21 + body[20]) as BufferSource));
    expect(plain.at(-1)).toBe(2); // the last-record mark
    expect(new TextDecoder().decode(plain.slice(0, -1))).toBe('{"title":"Hi"}');
  });

  it("signs the request with Stavoz's key, for that push service", async () => {
    const keys = await makeVapidKeys();
    expect(fromB64url(keys.publicKey)).toHaveLength(65);
    const header = await vapidHeader("https://fcm.googleapis.com/fcm/send/abc", keys, T0);
    const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(fromB64url(c)))).toMatchObject({ aud: "https://fcm.googleapis.com", exp: T0 / 1000 + 12 * 3600 });
    const pub = await crypto.subtle.importKey("raw", fromB64url(keys.publicKey) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromB64url(sig) as BufferSource, new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });
});
