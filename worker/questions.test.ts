// @vitest-environment node
import { handleQuestion, headerText, questionEmail, readQuestion, MIN_SECONDS } from "./questions";
import type { Env } from "./shared";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_KEY: "k" } as Env;
const NOW = Date.UTC(2026, 11, 7, 18, 0);
const body = (extra: Record<string, unknown> = {}) => ({ post: "how-to-write-a-purchase-order", question: "Do I need a PO for every small order?", opened: NOW - 60_000, ...extra });
const post = (data: unknown) => new Request("https://stavoz.app/api/blog/question", { method: "POST", body: JSON.stringify(data), headers: { "CF-Connecting-IP": "203.0.113.9" } });

/** The database: what each call asked for, with today's allowance left */
function fakeDb(left = 5) {
  const calls: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace("https://db.test/rest/v1/", "");
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (path === "rpc/assistant_take") return new Response(JSON.stringify(left-- > 0 ? 1 : null));
      return new Response(null, { status: 201 });
    }),
  );
  return calls;
}

describe("blog questions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("checks and tidies a question", () => {
    expect(readQuestion(body({ name: " Sam\nLee ", email: "sam@example.com" }))).toEqual({ post: "how-to-write-a-purchase-order", question: "Do I need a PO for every small order?", name: "Sam Lee", email: "sam@example.com" });
    expect(readQuestion(body({ question: "Hi?" }))).toMatch(/write a little more/);
    expect(readQuestion(body({ question: "x".repeat(2001) }))).toMatch(/under 2,000/);
    expect(readQuestion(body({ post: "../admin" }))).toBe("Unknown post.");
    expect(readQuestion(body({ email: "sam@example.com\r\nBcc: x@evil.test" }))).toMatch(/doesn't look right/);
    expect(readQuestion(body({ email: "" }))).not.toHaveProperty("email");
  });

  it("writes an email that can be answered with Reply, and can't be bent into other headers", () => {
    const m = questionEmail("me@example.com", { post: "p", question: "Bonjour, ça marche?\nBcc: x@evil.test", name: "Zoë", email: "zoe@example.com" }, new Date(NOW));
    expect(m).toContain("Reply-To: <zoe@example.com>\r\n");
    expect(m).toContain("To: me@example.com\r\n");
    expect(m).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
    expect(m).not.toMatch(/\r\nBcc:/);
    expect(m).toContain("https://stavoz.app/blog/p/");
    expect(questionEmail("me@example.com", { post: "p", question: "A question here" })).not.toContain("Reply-To");
    expect(headerText("Plain")).toBe("Plain");
  });

  it("saves the question and emails it", async () => {
    const calls = fakeDb();
    const sent: unknown[] = [];
    const res = await handleQuestion(post(body({ email: "sam@example.com" })), env, async (_e, q) => (sent.push(q), true), NOW);
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.path)).toEqual(["rpc/assistant_take", "rpc/assistant_take", "blog_questions"]);
    expect((calls[0].body as { p_key: string }).p_key).toMatch(/^question:[0-9a-f]{24}$/); // never the address itself
    expect(calls[2].body).toEqual({ post: "how-to-write-a-purchase-order", question: "Do I need a PO for every small order?", name: null, email: "sam@example.com" });
    expect(sent).toHaveLength(1);
  });

  it("keeps the question when the email can't be sent", async () => {
    const calls = fakeDb();
    const res = await handleQuestion(post(body()), env, async () => { throw new Error("not verified"); }, NOW);
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.path === "blog_questions")).toBe(true);
  });

  it("quietly drops bots: the hidden field, or sent too fast", async () => {
    const calls = fakeDb();
    const send = vi.fn(async () => true);
    expect((await handleQuestion(post(body({ website: "http://spam.test" })), env, send, NOW)).status).toBe(200);
    expect((await handleQuestion(post(body({ opened: NOW - (MIN_SECONDS - 1) * 1000 })), env, send, NOW)).status).toBe(200);
    expect((await handleQuestion(post(body({ opened: undefined })), env, send, NOW)).status).toBe(200);
    expect(calls).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("stops after a few a day, and says what's wrong", async () => {
    fakeDb(0);
    const res = await handleQuestion(post(body()), env, async () => true, NOW);
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toMatch(/hello@stavoz.app/);
    const bad = await handleQuestion(post(body({ question: "short" })), env, async () => true, NOW);
    expect(bad.status).toBe(400);
    expect((await handleQuestion(new Request("https://stavoz.app/api/blog/question"), env)).status).toBe(404);
  });
});
