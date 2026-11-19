// @vitest-environment node
import { checkErrors, health, mime, summarize, DIGEST_HOUR_UTC, SPIKE } from "./alerts";
import type { Env } from "./shared";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_KEY: "k" } as Env;
const row = (message: string, at: string, kind = "app") => ({ message, at, kind, path: "/dashboard", release: "a1b2c3d" });

describe("error alerts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("groups errors, most frequent first", () => {
    const text = summarize([row("TypeError: x is undefined", "2026-11-18T10:00:00Z"), row("Shopify said 502", "2026-11-18T11:00:00Z", "server"), row("TypeError: x is undefined", "2026-11-18T12:30:00Z")]);
    expect(text).toBe("2× TypeError: x is undefined\n    app, /dashboard, version a1b2c3d · last 2026-11-18 12:30 UTC\n\n1× Shopify said 502\n    server, /dashboard, version a1b2c3d · last 2026-11-18 11:00 UTC");
  });

  it("writes a plain email", () => {
    const m = mime("alerts@stavoz.app", "me@example.com", "Stavoz: 2 problems\nBcc: x", "Hello", new Date("2026-11-18T13:00:00Z"));
    expect(m).toContain("Subject: Stavoz: 2 problems Bcc: x\r\n");
    expect(m).toContain("To: me@example.com\r\n");
    expect(m.endsWith("\r\n\r\nHello")).toBe(true);
  });

  it("sends the morning summary only when there were errors, and a burst straight away", async () => {
    const sent: string[] = [];
    const send = async (_e: Env, subject: string) => (sent.push(subject), true);
    let rows = [row("Boom", "2026-11-18T09:00:00Z")];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(rows))));

    await checkErrors(env, new Date(Date.UTC(2026, 10, 18, DIGEST_HOUR_UTC, 5)), send);
    expect(sent).toEqual(["Stavoz: 1 problem in the last day"]);
    await checkErrors(env, new Date(Date.UTC(2026, 10, 18, DIGEST_HOUR_UTC, 25)), send); // later in the hour: no second email
    expect(sent).toHaveLength(1);

    await checkErrors(env, new Date(Date.UTC(2026, 10, 18, 16, 0)), send); // one error in an hour: quiet
    expect(sent).toHaveLength(1);
    rows = Array.from({ length: SPIKE }, (_, i) => row(`Boom ${i % 2}`, "2026-11-18T15:30:00Z"));
    await checkErrors(env, new Date(Date.UTC(2026, 10, 18, 16, 0)), send);
    expect(sent[1]).toBe(`Stavoz: ${SPIKE} problems in the last hour`);

    rows = [];
    await checkErrors(env, new Date(Date.UTC(2026, 10, 19, DIGEST_HOUR_UTC, 0)), send); // a quiet day: no email
    expect(sent).toHaveLength(2);
  });

  it("answers the uptime monitor", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("[]")));
    expect((await health(env)).status).toBe(200);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    expect(await (await health(env)).json()).toEqual({ ok: false, database: 500 });
  });
});
