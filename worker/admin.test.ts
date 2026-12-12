// @vitest-environment node
// @ts-expect-error -- Node's built-in SQLite (the same SQL as the Durable Object's); no Node types in this project
import { DatabaseSync } from "node:sqlite";
import { LoginStore, MAX_TRIES, handleStaff, makeSession, staffFromSession } from "./admin";
import type { Sql } from "./support";
import type { Env } from "./shared";

const sqlite = (): Sql => {
  const file = new DatabaseSync(":memory:");
  return (q, ...p) => file.prepare(q).all(...p) as Record<string, unknown>[];
};
const T0 = Date.UTC(2026, 11, 12, 6, 0);

describe("staff sign-in codes", () => {
  it("sends one code a minute, takes the right one once, and blocks after 5 wrong tries", () => {
    const store = new LoginStore(sqlite());
    expect(store.start("help@stavoz.app", "h1", T0)).toBe("sent");
    expect(store.start("help@stavoz.app", "h2", T0 + 30_000)).toBe("wait");
    expect(store.check("help@stavoz.app", "nope", T0 + 60_000)).toBe("wrong");
    expect(store.check("help@stavoz.app", "h1", T0 + 60_000)).toBe("ok");
    expect(store.check("help@stavoz.app", "h1", T0 + 61_000)).toBe("expired"); // used up

    expect(store.start("help@stavoz.app", "h3", T0 + 120_000)).toBe("sent");
    for (let i = 1; i < MAX_TRIES; i++) expect(store.check("help@stavoz.app", "nope", T0 + 121_000)).toBe("wrong");
    expect(store.check("help@stavoz.app", "nope", T0 + 121_000)).toBe("blocked");
    expect(store.check("help@stavoz.app", "h3", T0 + 121_000)).toBe("blocked"); // even the right one now
    expect(store.start("help@stavoz.app", "h4", T0 + 200_000)).toBe("sent");
    expect(store.check("help@stavoz.app", "h4", T0 + 200_000 + 11 * 60_000)).toBe("expired"); // 10 minutes
  });

  it("signs sessions for staff, for 30 days, and stops them when the email is no longer staff", async () => {
    const env = { SUPABASE_SERVICE_KEY: "service", SUPPORT_AGENTS: "help@stavoz.app" } as Env;
    const session = await makeSession(env, "Help@Stavoz.app", T0);
    expect(await staffFromSession(env, session, T0 + 29 * 86_400_000)).toEqual({ email: "help@stavoz.app" });
    expect(await staffFromSession(env, session, T0 + 31 * 86_400_000)).toBeNull();
    expect(await staffFromSession({ ...env, SUPPORT_AGENTS: "someone@else.com" } as Env, session, T0)).toBeNull();
    expect(await staffFromSession({ ...env, SUPABASE_SERVICE_KEY: "other" } as Env, session, T0)).toBeNull(); // forged
    expect(await staffFromSession(env, session.replace(/^./, "x"), T0)).toBeNull();
  });

  it("emails a code only to staff, and the code from the email signs in", async () => {
    const store = new LoginStore(sqlite());
    const env = {
      SUPABASE_SERVICE_KEY: "service",
      SUPPORT_AGENTS: "help@stavoz.app",
      RESEND_API_KEY: "re_test",
      SUPPORT: {
        idFromName: () => 1,
        get: () => ({
          fetch: async (r: Request) => {
            const { email, hash } = (await r.json()) as { email: string; hash: string };
            const result = r.headers.get("X-Login") === "start" ? store.start(email, hash, Date.now()) : store.check(email, hash, Date.now());
            return Response.json({ result });
          },
        }),
      },
    } as unknown as Env;
    const emails: { to: string[]; subject: string; text: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => (emails.push(JSON.parse(String(init.body))), new Response("{}"))));
    const ask = (path: string, body: unknown, auth?: string) =>
      handleStaff(new Request(`https://stavoz.app/api/staff/${path}`, { method: "POST", body: JSON.stringify(body), headers: auth ? { Authorization: `Bearer ${auth}` } : {} }), env);

    expect(await (await ask("code", { email: "stranger@example.com" })).json()).toEqual({ ok: true }); // same answer…
    expect(emails).toEqual([]); // …but nothing sent
    expect(await (await ask("code", { email: " HELP@stavoz.app " })).json()).toEqual({ ok: true });
    expect(emails[0]).toMatchObject({ to: ["help@stavoz.app"] });
    const code = /(\d{6})/.exec(emails[0].subject)![1];
    expect((await ask("code", { email: "help@stavoz.app" })).status).toBe(429);

    expect((await ask("verify", { email: "help@stavoz.app", code: code === "000000" ? "111111" : "000000" })).status).toBe(401);
    const ok = (await (await ask("verify", { email: "help@stavoz.app", code })).json()) as { session: string; email: string };
    expect(ok.email).toBe("help@stavoz.app");
    expect(await (await ask("me", {}, ok.session)).json()).toEqual({ email: "help@stavoz.app" });
    expect((await ask("me", {}, "nonsense")).status).toBe(401);
    vi.unstubAllGlobals();
  });
});
