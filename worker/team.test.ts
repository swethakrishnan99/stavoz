// @vitest-environment node
// @ts-expect-error -- Node's built-in SQLite (the same SQL as the Durable Object's); no Node types in this project
import { DatabaseSync } from "node:sqlite";
import { KEEP_DAYS, TeamCore, dmId, handleTeam, mentioned, type Who } from "./team";
import type { Hub, Sql } from "./support";
import type { Env } from "./shared";

const members = [
  { id: "u-swetha", name: "Swetha Krishnan", role: "owner" },
  { id: "u-sajith", name: "Sajith", role: "manager" },
  { id: "u-priya", name: "Priya Shah", role: "staff" },
];
const as = (id: string): Who => ({ userId: id, name: members.find((m) => m.id === id)!.name, members });
const T0 = Date.UTC(2026, 11, 12, 3, 0);

function setup() {
  const file = new DatabaseSync(":memory:");
  const sql: Sql = (q, ...p) => file.prepare(q).all(...p) as Record<string, unknown>[];
  const online = new Map<string, number>();
  const sent: { tag: string; data: Record<string, unknown> }[] = [];
  const hub: Hub = { send: (tag, data) => sent.push({ tag, data: data as Record<string, unknown> }), count: (tag) => online.get(tag) ?? 0 };
  const core = new TeamCore(sql, hub);
  core.setMembers(members);
  return { core, online, sent, to: (id: string) => sent.filter((s) => s.tag === `user:${id}`).map((s) => s.data) };
}

describe("team messages", () => {
  it("finds @mentions by first or full name, not inside emails", () => {
    expect(mentioned("@sajith can you pack #1042? cc @Priya Shah", members)).toEqual(["u-sajith", "u-priya"]);
    expect(mentioned("mail swetha@sajith.com", members)).toEqual([]);
    expect(mentioned("@Sajithlal", members)).toEqual([]);
  });

  it("the team chat reaches everyone, and notifies whoever isn't in Stavoz", () => {
    const { core, online, to } = setup();
    online.set("user:u-sajith", 1); // Sajith has Stavoz open
    const r = core.send(as("u-priya"), "team", "Who's packing #1042 today?", "c1", undefined, T0);
    expect(r).toMatchObject({ msg: { id: 1, from: "u-priya", name: "Priya Shah" } });
    expect("notify" in r && r.notify.map((n) => [n.userId, n.title])).toEqual([["u-swetha", "Priya Shah in the team chat"]]);
    expect(to("u-sajith").find((d) => d.t === "msg")).toBeTruthy();
    expect(to("u-sajith").find((d) => d.t === "conv")).toMatchObject({ c: { id: "team", title: "Team", unread: 1 } });
    expect(to("u-priya").find((d) => d.t === "conv")).toMatchObject({ c: { unread: 0 } }); // her own message
    // Resent after reconnecting: saved once
    expect(core.send(as("u-priya"), "team", "Who's packing #1042 today?", "c1", undefined, T0 + 1)).toMatchObject({ msg: { id: 1 }, notify: [] });
  });

  it("someone on 'only @mentions' hears about the team chat only when mentioned", () => {
    const { core } = setup();
    core.setNotify("u-swetha", "mentions");
    const quiet = core.send(as("u-priya"), "team", "Morning!", undefined, undefined, T0);
    expect("notify" in quiet && quiet.notify.map((n) => n.userId)).toEqual(["u-sajith"]);
    const tagged = core.send(as("u-priya"), "team", "@Swetha can I take Saturday off?", undefined, undefined, T0 + 1);
    expect("notify" in tagged && tagged.notify.map((n) => n.userId).sort()).toEqual(["u-sajith", "u-swetha"]);
  });

  it("keeps a one-to-one chat between those two people", () => {
    const { core, to } = setup();
    const dm = dmId("u-swetha", "u-sajith");
    expect(dm).toBe(dmId("u-sajith", "u-swetha"));
    const r = core.send(as("u-swetha"), dm, "Order more Betta pellets?", undefined, undefined, T0);
    expect("notify" in r && r.notify).toEqual([{ userId: "u-sajith", title: "Swetha Krishnan", body: "Order more Betta pellets?", url: `/messages?c=${encodeURIComponent(dm)}` }]);
    expect(to("u-priya")).toEqual([]);
    expect(core.send(as("u-priya"), dm, "Can I see this?", undefined, undefined, T0)).toEqual({ error: "Not allowed" });
    expect(core.history(as("u-priya"), dm).msgs).toEqual([]);
    expect(core.hello(as("u-priya"), null).convs).toEqual([]);
    expect(core.hello(as("u-sajith"), null).convs.map((c) => [c.id, c.unread])).toEqual([[dm, 1]]);
    expect(core.canSee(dmId("u-swetha", "u-stranger"), "u-swetha")).toBe(false);
    expect(core.canSee("dm:u-swetha:u-swetha", "u-swetha")).toBe(false);
  });

  it("a chat on an order is named after it, and notifies the people who've written in it", () => {
    const { core } = setup();
    core.send(as("u-swetha"), "order:shopify-1039", "Customer asked to change address", undefined, "Order #1039 · Sam Lee", T0);
    const r = core.send(as("u-sajith"), "order:shopify-1039", "Updated in Shopify, ship tomorrow", undefined, "ignored after the first", T0 + 1);
    expect("notify" in r && r.notify).toEqual([expect.objectContaining({ userId: "u-swetha", title: "Sajith on Order #1039 · Sam Lee" })]);
    expect(core.summary("order:shopify-1039", "u-priya")).toMatchObject({ kind: "order", title: "Order #1039 · Sam Lee", unread: 2, lastName: "Sajith" });
    expect(core.send(as("u-swetha"), "bogus:1", "Hi", undefined, undefined, T0)).toEqual({ error: "Not allowed" });
  });

  it("shows who has seen what, and who's typing", () => {
    const { core, to } = setup();
    core.send(as("u-swetha"), "team", "Hi team", undefined, undefined, T0);
    core.read(as("u-priya"), "team", 99);
    expect(to("u-swetha").at(-1)).toEqual({ t: "read", conv: "team", user: "u-priya", upTo: 1 });
    expect(core.history(as("u-swetha"), "team").reads).toEqual({ "u-swetha": 1, "u-priya": 1 });
    core.typing(as("u-sajith"), "team");
    expect(to("u-swetha").at(-1)).toEqual({ t: "typing", conv: "team", user: "u-sajith" });
    expect(to("u-sajith").filter((d) => d.t === "typing")).toEqual([]);
  });

  it("someone who left the business can't see its chats", () => {
    const { core } = setup();
    core.send(as("u-priya"), "team", "Hi", undefined, undefined, T0);
    core.setMembers(members.filter((m) => m.id !== "u-priya"));
    expect(core.canSee("team", "u-priya")).toBe(false);
  });

  it("deletes messages after a year, and the chats left empty", () => {
    const { core } = setup();
    core.send(as("u-swetha"), "team", "Old news", undefined, undefined, T0);
    core.prune(T0 + (KEEP_DAYS + 1) * 86_400_000);
    expect(core.hello(as("u-swetha"), null).convs).toEqual([]);
  });

  it("only lets people of that business connect", async () => {
    const env = { SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pk", TEAM: { idFromName: () => 1, get: () => ({ fetch: async () => new Response("ok") }) } } as unknown as Env;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/rpc/my_role") ? new Response("null") : new Response("{}"))));
    const ws = (token?: string) => handleTeam(new Request("https://stavoz.app/api/team/chat?b=6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89", { headers: { Upgrade: "websocket", ...(token && { "Sec-WebSocket-Protocol": `stavoz, t.${token}` }) } }), env);
    expect((await ws()).status).toBe(401);
    expect((await ws("tok")).status).toBe(403);
    vi.unstubAllGlobals();
  });
});
