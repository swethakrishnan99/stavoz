// Stavoz's own staff login (Stavoz Support now; the admin dashboard later): separate from shop accounts.
//
// Only the emails in SUPPORT_AGENTS (or ALERT_EMAIL_TO) can sign in. They type their email, Stavoz emails a
// 6-digit code (Resend), and the right code gives a signed session for 30 days. No Stavoz shop account, no
// password. Codes last 10 minutes, one a minute at most, and 5 wrong tries block that code. The codes are kept
// in the support chat's Durable Object (worker/support.ts), hashed.
import { agentsOf, type Sql } from "./support";
import { b64url, hmac, json, same, unb64url, type Env } from "./shared";

export const CODE_MINUTES = 10;
export const SESSION_DAYS = 30;
export const MAX_TRIES = 5;
const RESEND_AFTER = 60_000;
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

/** The key sessions are signed with: made from a secret Stavoz already has, so nothing new to set up */
const signingKey = (env: Env) => `stavoz-staff-session:${env.SUPABASE_SERVICE_KEY}`;

export async function makeSession(env: Env, email: string, now = Date.now()) {
  const body = b64url(JSON.stringify({ e: email.toLowerCase(), x: now + SESSION_DAYS * 86_400_000 }));
  return `${body}.${b64url(await hmac(signingKey(env), body))}`;
}

/** The staff member a session belongs to, if it's genuine, not expired, and their email is still staff */
export async function staffFromSession(env: Env, token: string, now = Date.now()): Promise<{ email: string } | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig || !env.SUPABASE_SERVICE_KEY || !same(b64url(await hmac(signingKey(env), body)), sig)) return null;
  try {
    const { e, x } = JSON.parse(unb64url(body)) as { e: string; x: number };
    return typeof e === "string" && x > now && agentsOf(env).includes(e) ? { email: e } : null;
  } catch {
    return null;
  }
}

const hashCode = async (env: Env, email: string, code: string) => hmac(signingKey(env), `code:${email}:${code}`);

/** Sign-in codes, in the support chat's database */
export class LoginStore {
  constructor(private sql: Sql) {
    sql(`CREATE TABLE IF NOT EXISTS logins (email TEXT PRIMARY KEY, hash TEXT, expires INTEGER, tries INTEGER, sent_at INTEGER)`);
  }

  /** A new code for this email, unless one went out less than a minute ago */
  start(email: string, hash: string, now: number): "sent" | "wait" {
    const row = this.sql(`SELECT sent_at FROM logins WHERE email = ?`, email)[0];
    if (row && now - Number(row.sent_at) < RESEND_AFTER) return "wait";
    this.sql(`INSERT OR REPLACE INTO logins (email, hash, expires, tries, sent_at) VALUES (?, ?, ?, 0, ?)`, email, hash, now + CODE_MINUTES * 60_000, now);
    return "sent";
  }

  /** Whether the code is right; a right code can be used once, and 5 wrong ones block it */
  check(email: string, hash: string, now: number): "ok" | "wrong" | "expired" | "blocked" {
    const row = this.sql(`SELECT * FROM logins WHERE email = ?`, email)[0];
    if (!row || Number(row.expires) < now) return "expired";
    if (Number(row.tries) >= MAX_TRIES) return "blocked";
    if (!same(String(row.hash), hash)) {
      this.sql(`UPDATE logins SET tries = tries + 1 WHERE email = ?`, email);
      return Number(row.tries) + 1 >= MAX_TRIES ? "blocked" : "wrong";
    }
    this.sql(`DELETE FROM logins WHERE email = ?`, email);
    return "ok";
  }
}

/** Asks the support chat's Durable Object to start or check a code */
async function store(env: Env, op: "start" | "check", email: string, hash: string): Promise<string> {
  const stub = env.SUPPORT!.get(env.SUPPORT!.idFromName("support"));
  const res = await stub.fetch(new Request("https://support/login", { method: "POST", headers: { "X-Login": op }, body: JSON.stringify({ email, hash }) }));
  return ((await res.json()) as { result: string }).result;
}

async function sendCode(env: Env, email: string, code: string) {
  if (!env.RESEND_API_KEY) throw new Error("Email isn't set up on the server (RESEND_API_KEY).");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `Stavoz <${env.EMAIL_FROM || "orders@stavoz.app"}>`,
      to: [email],
      subject: `${code} is your Stavoz Support sign-in code`,
      text: `Your sign-in code for Stavoz Support is:\n\n${code}\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
    }),
  });
  if (!res.ok) throw new Error(`The code couldn't be emailed (${res.status}).`);
}

/**
 * POST /api/staff/code { email } → emails a code (the answer is the same for any email, so it doesn't say who's staff)
 * POST /api/staff/verify { email, code } → { session, email }
 * POST /api/staff/me (Authorization: Bearer <session>) → { email }
 */
export async function handleStaff(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  if (!env.SUPPORT) return json({ error: "Not set up on the server yet." }, 503);
  if (path === "/api/staff/me") {
    const staff = await staffFromSession(env, request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "");
    return staff ? json(staff) : json({ error: "Sign in again." }, 401);
  }
  const body = (await request.json().catch(() => ({}))) as { email?: string; code?: string };
  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL.test(email)) return json({ error: "Enter your email address." }, 400);
  if (path === "/api/staff/code") {
    if (agentsOf(env).includes(email)) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      if ((await store(env, "start", email, await hashCode(env, email, code))) === "wait") return json({ error: "A code was just sent. Wait a minute before asking for another." }, 429);
      await sendCode(env, email, code);
    }
    return json({ ok: true });
  }
  if (path === "/api/staff/verify") {
    const code = String(body.code ?? "").replace(/\D/g, "");
    if (code.length !== 6) return json({ error: "Enter the 6-digit code from the email." }, 400);
    if (!agentsOf(env).includes(email)) return json({ error: "That code isn't right." }, 401);
    const result = await store(env, "check", email, await hashCode(env, email, code));
    if (result === "ok") return json({ session: await makeSession(env, email), email });
    const message = { wrong: "That code isn't right. Check the email and try again.", expired: "That code has expired. Ask for a new one.", blocked: "Too many wrong codes. Ask for a new one." }[result] ?? "Try again.";
    return json({ error: message }, 401);
  }
  return json({ error: "Not found" }, 404);
}
