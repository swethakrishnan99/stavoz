// @vitest-environment node
import { allowed, cleanReport, handleErrors, logServerError, pruneErrors, scrub } from "./errors";
import type { Env } from "./shared";

const env = { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_KEY: "k" } as Env;

describe("error reports", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes out anything personal or secret", () => {
    expect(scrub("Failed for owner@example.com with eyJhbGciOi.eyJzdWIiOi.c2ln at /settings?code=abc&shop=x", 500)).toBe("Failed for [email] with [token] at /settings?…");
    expect(scrub("key sb_secret_abc123 and shpat_9f8e and card 4111111111111111", 500)).toBe("key [key] and [key] and card [number]");
    expect(scrub("x".repeat(600), 500)).toHaveLength(500);
  });

  it("keeps only known fields, and needs a message", () => {
    expect(cleanReport({ message: "  " }, "app")).toBeNull();
    expect(cleanReport({ message: "Boom", path: "/products/ING-1?x=1", release: "a1b2c3d<script>", extra: 1 } as never, "app")).toEqual({ kind: "app", message: "Boom", path: "/products/ING-1", release: "a1b2c3dscript" });
  });

  it("allows a few reports a minute from one address", () => {
    const times = Array.from({ length: 12 }, (_, i) => allowed("1.2.3.4", 1000 + i));
    expect(times.filter(Boolean)).toHaveLength(10);
    expect(allowed("1.2.3.4", 1000 + 61_000)).toBe(true);
    expect(allowed("5.6.7.8", 1000)).toBe(true);
  });

  it("saves a report from the app, scrubbed", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const res = await handleErrors(new Request("https://stavoz.app/api/errors", { method: "POST", body: JSON.stringify({ message: "Oops for a@b.co", path: "/x" }), headers: { "User-Agent": "Chrome", "CF-Connecting-IP": "9.9.9.9" } }), env);
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledWith("https://db.example/rest/v1/app_errors", expect.objectContaining({ method: "POST", body: JSON.stringify({ kind: "app", message: "Oops for [email]", path: "/x", agent: "Chrome" }) }));
    expect((await handleErrors(new Request("https://stavoz.app/api/errors", { method: "POST", body: "x".repeat(20_000) }), env)).status).toBe(413);
    expect((await handleErrors(new Request("https://stavoz.app/api/errors", { method: "POST", body: "{}" , headers: { "CF-Connecting-IP": "9.9.9.8" } }), env)).status).toBe(400);
  });

  it("notes server problems and clears out old reports", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await logServerError(env, "/api/shopify/push", new Error("Shopify said 502"));
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ kind: "server", message: "/api/shopify/push: Shopify said 502", path: "/api/shopify/push" });
    await pruneErrors(env, Date.parse("2026-11-18T00:00:00Z"));
    expect((fetch.mock.calls[1] as unknown as [string])[0]).toBe("https://db.example/rest/v1/app_errors?at=lt.2026-10-19T00:00:00.000Z");
  });
});
