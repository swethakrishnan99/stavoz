// Emailing a purchase order to the supplier, from Stavoz's own address (orders@stavoz.app) through
// Resend, with the business's name and replies going to the business. Not a general mail server: it only
// sends to an email saved for one of the business's suppliers, has a daily limit, and takes plain text
// and the PO's PDF.
import { db, json, roleOf, type Env } from "./shared";

/** Emails a business can send in a day (enough for real ordering, too few to be worth abusing) */
export const DAILY_LIMIT = 30;
const MAX_PDF = 2_000_000; // bytes, as base64
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const ORDERERS = ["Owner", "Manager"]; // who can place orders (src/lib/permissions.ts "order")

/** Text safe for an email header: no line breaks or address brackets */
export const headerText = (s: string, max = 120) => s.replace(/[\r\n<>"]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

async function record<T>(env: Env, businessId: string, collection: string, id: string): Promise<T | null> {
  const res = await db(env, `records?business_id=eq.${businessId}&collection=eq.${collection}&id=eq.${encodeURIComponent(id)}&deleted=eq.false&select=data`);
  if (!res.ok) return null;
  return ((await res.json()) as { data: T }[])[0]?.data ?? null;
}

async function supplierEmails(env: Env, businessId: string): Promise<string[]> {
  const res = await db(env, `records?business_id=eq.${businessId}&collection=eq.suppliers&deleted=eq.false&select=data`);
  if (!res.ok) return [];
  return ((await res.json()) as { data: { email?: string } }[]).map((r) => (r.data.email ?? "").trim().toLowerCase()).filter(Boolean);
}

/** Where replies go: the business's email (Settings → Business), or else the person sending */
async function replyTo(env: Env, request: Request, businessId: string): Promise<string | null> {
  const business = await record<{ name?: string; email?: string }>(env, businessId, "settings", "business");
  if (business?.email && EMAIL.test(business.email.trim())) return business.email.trim();
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token) return null;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const email = ((await res.json()) as { email?: string }).email?.trim();
  return email && EMAIL.test(email) ? email : null;
}

async function sentToday(env: Env, businessId: string): Promise<number> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const res = await db(env, `email_log?business_id=eq.${businessId}&at=gte.${since}&select=id`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  if (!res.ok) return 0;
  const total = res.headers.get("Content-Range")?.split("/")[1];
  return Number(total) || 0;
}

/** POST /api/email/status { businessId } → whether Stavoz can email for this business, and where replies go */
async function status(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  if (!env.RESEND_API_KEY) return json({ configured: false });
  const [reply, sent] = await Promise.all([replyTo(env, request, businessId), sentToday(env, businessId)]);
  return json({ configured: true, replyTo: reply, left: Math.max(0, DAILY_LIMIT - sent) });
}

/**
 * POST /api/email/po { businessId, po, to, subject, message, pdf, copy? } → emails the purchase order.
 * `to` must be one of the business's suppliers' saved emails; `pdf` is the PO's PDF in base64.
 */
async function sendPo(env: Env, request: Request) {
  const body = (await request.json()) as { businessId: string; po: number; to: string; subject: string; message: string; pdf: string; copy?: boolean };
  const role = await roleOf(env, request, body.businessId);
  if (!role || !ORDERERS.includes(role)) return json({ error: "Only owners and managers can send purchase orders." }, 403);
  if (!env.RESEND_API_KEY) return json({ error: "Email isn't set up on the server yet. Use Open in my email app instead." }, 503);
  const to = String(body.to ?? "").trim();
  if (!EMAIL.test(to)) return json({ error: "That isn't an email address." }, 400);
  if (!(await supplierEmails(env, body.businessId)).includes(to.toLowerCase()))
    return json({ error: "Stavoz only sends to an email saved for one of your suppliers (Settings → Suppliers)." }, 400);
  const message = String(body.message ?? "").slice(0, 8000).trim();
  const subject = headerText(String(body.subject ?? ""), 200);
  if (!message || !subject) return json({ error: "Add a subject and a message." }, 400);
  const pdf = String(body.pdf ?? "");
  if (pdf.length > MAX_PDF || !pdf.startsWith("JVBERi")) return json({ error: "The purchase order's PDF didn't come through. Try again." }, 400); // JVBERi = "%PDF" in base64
  if ((await sentToday(env, body.businessId)) >= DAILY_LIMIT) return json({ error: `That's ${DAILY_LIMIT} emails in a day, the most Stavoz sends for one business. Use Open in my email app for now.` }, 429);

  const business = await record<{ name?: string }>(env, body.businessId, "settings", "business");
  const name = headerText(business?.name || "Your customer", 80);
  const reply = await replyTo(env, request, body.businessId);
  const from = env.EMAIL_FROM || "orders@stavoz.app";
  const po = Number(body.po) || 0;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${name} via Stavoz <${from}>`,
      to: [to],
      ...(reply && { reply_to: reply }),
      ...(body.copy && reply && { bcc: [reply] }),
      subject,
      text: `${message}\n\n—\nSent with Stavoz for ${name}.${reply ? ` Reply to this email to reach ${reply}.` : ""}`,
      attachments: [{ filename: `PO-${po}.pdf`, content: pdf }],
    }),
  });
  if (!res.ok) {
    const why = ((await res.json().catch(() => ({}))) as { message?: string }).message;
    console.error("resend", res.status, why);
    return json({ error: "The email couldn't be sent just now. Try again in a minute, or use Open in my email app." }, 502);
  }
  await db(env, "email_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ business_id: body.businessId, kind: "po", ref: String(po), to_address: to }) }).catch(() => undefined);
  return json({ ok: true, to, copied: !!(body.copy && reply), replyTo: reply });
}

/** Everything under /api/email */
export async function handleEmail(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== "POST") return new Response("Not found", { status: 404 });
  if (path === "/api/email/status") return status(env, request);
  if (path === "/api/email/po") return sendPo(env, request);
  return new Response("Not found", { status: 404 });
}

/** Sends are kept 90 days (for the daily limit, and to answer "did it go?") */
export async function pruneEmailLog(env: Env, now = Date.now()) {
  if (!env.SUPABASE_SERVICE_KEY) return;
  await db(env, `email_log?at=lt.${new Date(now - 90 * 86_400_000).toISOString()}`, { method: "DELETE" }).catch(() => undefined);
}
