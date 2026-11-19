// Telling the owner of Stavoz when something's wrong: a morning email listing yesterday's errors (if
// any), and an email straight away when errors pile up. Plus /api/health, for an uptime monitor.
// Emails go through Cloudflare (the ALERT_EMAIL binding) to ALERT_EMAIL_TO, which must be a verified
// address in Cloudflare Email Routing.
import { db, json, type Env } from "./shared";

/** A burst this big in an hour gets an email straight away */
export const SPIKE = 20;
/** The morning email, at 13:00 UTC (8 in the morning in Toronto, 9 in summer) */
export const DIGEST_HOUR_UTC = 13;
const FROM = "alerts@stavoz.app";

interface ErrorRow {
  at: string;
  kind: string;
  message: string;
  path: string | null;
  release: string | null;
}

/** "3× Shopify said 502 (server, /api/shopify/push) · last 14:05 UTC" lines, most frequent first */
export function summarize(rows: ErrorRow[], max = 15): string {
  const groups = new Map<string, { count: number; last: string; kind: string; path: string | null; release: string | null }>();
  for (const r of rows) {
    const g = groups.get(r.message) ?? { count: 0, last: r.at, kind: r.kind, path: r.path, release: r.release };
    g.count++;
    if (r.at > g.last) g.last = r.at;
    groups.set(r.message, g);
  }
  const lines = [...groups.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, max)
    .map(([message, g]) => `${g.count}× ${message}\n    ${g.kind}${g.path ? `, ${g.path}` : ""}${g.release ? `, version ${g.release}` : ""} · last ${g.last.slice(0, 16).replace("T", " ")} UTC`);
  const more = groups.size > max ? `\n…and ${groups.size - max} other kinds.` : "";
  return lines.join("\n\n") + more;
}

async function errorsSince(env: Env, since: Date): Promise<ErrorRow[]> {
  const res = await db(env, `app_errors?at=gte.${since.toISOString()}&select=at,kind,message,path,release&order=at.desc&limit=1000`);
  return res.ok ? ((await res.json()) as ErrorRow[]) : [];
}

/** A plain-text email, in the form Cloudflare sends */
export function mime(from: string, to: string, subject: string, text: string, now = new Date()) {
  return [
    `From: Stavoz alerts <${from}>`,
    `To: ${to}`,
    `Subject: ${subject.replace(/[\r\n]+/g, " ")}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@stavoz.app>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    text,
  ].join("\r\n");
}

export async function sendAlert(env: Env, subject: string, text: string) {
  if (!env.ALERT_EMAIL || !env.ALERT_EMAIL_TO) return false;
  const { EmailMessage } = await import("cloudflare:email");
  await env.ALERT_EMAIL.send(new EmailMessage(FROM, env.ALERT_EMAIL_TO, mime(FROM, env.ALERT_EMAIL_TO, subject, text)));
  return true;
}

/** Run with the 10-minute timer: the morning summary, and a spike check each hour */
export async function checkErrors(env: Env, now = new Date(), send: (env: Env, subject: string, text: string) => Promise<boolean> = sendAlert) {
  if (!env.SUPABASE_SERVICE_KEY || now.getUTCMinutes() >= 10) return;
  if (now.getUTCHours() === DIGEST_HOUR_UTC) {
    const rows = await errorsSince(env, new Date(now.getTime() - 86_400_000));
    if (rows.length) await send(env, `Stavoz: ${rows.length} ${rows.length === 1 ? "problem" : "problems"} in the last day`, `${summarize(rows)}\n\nAll of them: Supabase → Table Editor → app_errors.`);
    return;
  }
  const rows = await errorsSince(env, new Date(now.getTime() - 3_600_000));
  if (rows.length >= SPIKE) await send(env, `Stavoz: ${rows.length} problems in the last hour`, `Something may be broken right now.\n\n${summarize(rows, 5)}\n\nCloudflare → Workers → stavoz → Observability has the server's logs.`);
}

/** GET /api/health: 200 when the server and database answer (point an uptime monitor here) */
export async function health(env: Env) {
  if (!env.SUPABASE_SERVICE_KEY) return json({ ok: false, database: "not set up" }, 503);
  const res = await db(env, "businesses?select=id&limit=1").catch(() => null);
  return res?.ok ? json({ ok: true }) : json({ ok: false, database: res ? res.status : "unreachable" }, 503);
}
