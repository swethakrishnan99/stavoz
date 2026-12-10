// @vitest-environment node
import { DAILY_LIMIT, handleEmail, headerText } from "./email";
import type { Env } from "./shared";

const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
const env: Env = { ASSETS: { fetch: async () => new Response() }, SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pub", SUPABASE_SERVICE_KEY: "service", RESEND_API_KEY: "re_test" };
const PDF = btoa("%PDF-1.3 test");

function stub({ role = "Owner", sent = 0, businessEmail = "hello@greenwater.ca", resend = 200 }: { role?: string; sent?: number; businessEmail?: string; resend?: number } = {}) {
  const calls: { url: string; body?: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.includes("/rpc/my_role")) return new Response(JSON.stringify(role));
      if (url.includes("collection=eq.suppliers")) return new Response(JSON.stringify([{ data: { name: "Prairie Aquatics", email: "Orders@PrairieAquatics.ca" } }]));
      if (url.includes("collection=eq.settings")) return new Response(JSON.stringify([{ data: { name: "Green Water Aquatic", email: businessEmail } }]));
      if (url.includes("/auth/v1/user")) return new Response(JSON.stringify({ email: "swetha@example.com" }));
      if (url.includes("email_log?business_id")) return new Response("[]", { headers: { "Content-Range": `0-0/${sent}` } });
      if (url.includes("email_log")) return new Response(null, { status: 201 });
      if (url.includes("api.resend.com")) return new Response(JSON.stringify(resend === 200 ? { id: "e1" } : { message: "nope" }), { status: resend });
      return new Response("unexpected", { status: 500 });
    })
  );
  return calls;
}
const send = (body: Record<string, unknown>) =>
  handleEmail(
    new Request("https://stavoz.app/api/email/po", {
      method: "POST",
      headers: { Authorization: "Bearer user" },
      body: JSON.stringify({ businessId: BIZ, po: 1046, to: "orders@prairieaquatics.ca", subject: "Purchase order #1046 from Green Water Aquatic", message: "Hello", pdf: PDF, copy: true, ...body }),
    }),
    env
  );

afterEach(() => vi.unstubAllGlobals());

describe("emailing a purchase order", () => {
  it("sends it from Stavoz with the business's name, replies going to the business, PDF attached", async () => {
    const calls = stub();
    const res = await send({});
    expect(await res.json()).toEqual({ ok: true, to: "orders@prairieaquatics.ca", copied: true, replyTo: "hello@greenwater.ca" });
    const mail = calls.find((c) => c.url.includes("api.resend.com"))!.body!;
    expect(mail).toMatchObject({
      from: "Green Water Aquatic via Stavoz <orders@stavoz.app>",
      to: ["orders@prairieaquatics.ca"],
      reply_to: "hello@greenwater.ca",
      bcc: ["hello@greenwater.ca"],
      subject: "Purchase order #1046 from Green Water Aquatic",
      attachments: [{ filename: "PO-1046.pdf", content: PDF }],
    });
    expect(String(mail.text)).toContain("Reply to this email to reach hello@greenwater.ca.");
    expect(calls.find((c) => c.url.endsWith("/email_log"))!.body).toEqual({ business_id: BIZ, kind: "po", ref: "1046", to_address: "orders@prairieaquatics.ca" });
  });

  it("only sends to a saved supplier's email", async () => {
    const calls = stub();
    const res = await send({ to: "someone@else.com" });
    expect(res.status).toBe(400);
    expect(calls.some((c) => c.url.includes("api.resend.com"))).toBe(false);
  });

  it("stops at the daily limit, and only owners and managers can send", async () => {
    stub({ sent: DAILY_LIMIT });
    expect((await send({})).status).toBe(429);
    stub({ role: "Staff" });
    expect((await send({})).status).toBe(403);
  });

  it("wants a real PDF, and replies go to the sender when the business has no email", async () => {
    stub();
    expect((await send({ pdf: btoa("<html>") })).status).toBe(400);
    const calls = stub({ businessEmail: "" });
    await send({ copy: false });
    const mail = calls.find((c) => c.url.includes("api.resend.com"))!.body!;
    expect(mail.reply_to).toBe("swetha@example.com");
    expect(mail).not.toHaveProperty("bcc");
  });

  it("says so when Resend refuses, without sending its words to the app", async () => {
    stub({ resend: 422 });
    const res = await send({});
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain("couldn't be sent");
  });

  it("keeps headers on one line", () => {
    expect(headerText('Evil\r\nBcc: x@y.com <"a">')).toBe("Evil Bcc: x@y.com a");
  });
});
