// @vitest-environment node
import { CONFIRM, handleAccount } from "./account";
import type { Env } from "./shared";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SERVICE_KEY: "service" } as Env;
const USER = "00000000-0000-0000-0000-00000000000a";
const token = (aal = "aal1") => `h.${btoa(JSON.stringify({ sub: USER, aal })).replace(/=+$/, "")}.s`;

describe("deleting your account", () => {
  let calls: { url: string; method: string; auth?: string }[] = [];
  let factors: { status: string }[] = [];
  beforeEach(() => {
    calls = [];
    factors = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET", auth: (init?.headers as Record<string, string>)?.Authorization });
        const reply = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
        if (url.endsWith("/auth/v1/user")) return reply({ id: USER, email: "Alex@A.test", factors });
        if (url.includes("/members?user_id=")) return reply([
          { role: "Owner", business_id: "b1", businesses: { name: "Maple Street Bakery", created_by: USER } },
          { role: "Staff", business_id: "b2", businesses: { name: "Corner Cafe", created_by: "someone" } },
        ]);
        if (url.includes("/subscriptions?")) return reply([]);
        return new Response(null, { status: 204 });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  const post = (body: unknown, t = token()) => handleAccount(new Request("https://stavoz.app/api/account/delete", { method: "POST", headers: { Authorization: `Bearer ${t}` }, body: JSON.stringify(body) }), env);

  it("shows what would go, and what they'd just leave", async () => {
    expect(await (await post({ preview: true })).json()).toEqual({ deletes: [{ id: "b1", name: "Maple Street Bakery" }], leaves: [{ id: "b2", name: "Corner Cafe" }] });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("needs the words typed, then deletes owned businesses and the sign-in", async () => {
    expect((await post({ confirm: "yes" })).status).toBe(400);
    const res = await post({ confirm: CONFIRM.toUpperCase() });
    expect(await res.json()).toEqual({ ok: true, deleted: ["Maple Street Bakery"], left: ["Corner Cafe"] });
    const deletes = calls.filter((c) => c.method === "DELETE").map((c) => c.url.replace("https://db.test", ""));
    expect(deletes).toEqual(["/rest/v1/businesses?id=eq.b1", "/rest/v1/pro_waitlist?email=eq.alex%40a.test", `/auth/v1/admin/users/${USER}`]);
    expect(calls.at(-1)!.auth).toBe("Bearer service");
  });

  it("asks for the two-step code when it's turned on, and refuses strangers", async () => {
    factors = [{ status: "verified" }];
    expect((await post({ confirm: CONFIRM })).status).toBe(403);
    expect((await post({ confirm: CONFIRM }, token("aal2"))).status).toBe(200);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    expect((await post({ confirm: CONFIRM })).status).toBe(401);
  });
});
