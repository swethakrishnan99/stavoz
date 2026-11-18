// Error reports: when the app or the server hits a problem, a short, scrubbed note goes into the
// app_errors table (Supabase → Table Editor → app_errors), so problems are found before customers write in.
// No names, emails, tokens or business data: only what went wrong, where, and in which version.
import { db, json, type Env } from "./shared";

const MAX_MESSAGE = 500;
const MAX_STACK = 4000;
/** Reports kept, in days */
export const KEEP_DAYS = 30;

/** Takes out anything that could be personal or secret: emails, tokens, long numbers, address queries */
export function scrub(text: string, max: number): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/\b(sb_(secret|publishable)_|sk_|pk_|shpat_|shpca_)[\w-]+/g, "[key]")
    .replace(/([?&#])[^\s'")]*/g, "$1…")
    .replace(/\b\d{7,}\b/g, "[number]")
    .slice(0, max);
}

export interface ErrorReport {
  kind: "app" | "server";
  message: string;
  stack?: string;
  path?: string; // the page or server address, without its query
  release?: string;
  agent?: string; // browser
}

export function cleanReport(input: Partial<ErrorReport>, kind: ErrorReport["kind"]): ErrorReport | null {
  if (typeof input.message !== "string" || !input.message.trim()) return null;
  return {
    kind,
    message: scrub(input.message.trim(), MAX_MESSAGE),
    ...(typeof input.stack === "string" && { stack: scrub(input.stack, MAX_STACK) }),
    ...(typeof input.path === "string" && { path: scrub(input.path.split(/[?#]/)[0], 200) }),
    ...(typeof input.release === "string" && { release: input.release.replace(/[^\w.-]/g, "").slice(0, 40) }),
    ...(typeof input.agent === "string" && { agent: input.agent.slice(0, 200) }),
  };
}

async function save(env: Env, report: ErrorReport) {
  if (!env.SUPABASE_SERVICE_KEY) return;
  await db(env, "app_errors", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(report) }).catch(() => undefined);
}

/** A problem on the server, noted alongside the app's (never throws) */
export async function logServerError(env: Env, where: string, e: unknown) {
  console.error(where, e);
  const err = e instanceof Error ? e : new Error(String(e));
  const report = cleanReport({ message: `${where}: ${err.message}`, stack: err.stack, path: where }, "server");
  if (report) await save(env, report);
}

// A few reports per minute from one address is plenty; more is a loop or someone misusing the address
const recent = new Map<string, number[]>();
export function allowed(ip: string, now = Date.now()) {
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= 10) return false;
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return true;
}

/** POST /api/errors { message, stack, path, release }: from the app, signed in or not */
export async function handleErrors(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  const raw = await request.text();
  if (raw.length > 10_000) return json({ error: "Too long" }, 413);
  if (!allowed(request.headers.get("CF-Connecting-IP") ?? "unknown")) return json({ ok: false }, 429);
  let input: Partial<ErrorReport>;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: "Not JSON" }, 400);
  }
  const report = cleanReport({ ...input, agent: request.headers.get("User-Agent") ?? undefined }, "app");
  if (!report) return json({ error: "No message" }, 400);
  await save(env, report);
  return json({ ok: true });
}

/** Run hourly: old reports go */
export async function pruneErrors(env: Env, now = Date.now()) {
  if (!env.SUPABASE_SERVICE_KEY) return;
  const before = new Date(now - KEEP_DAYS * 86_400_000).toISOString();
  await db(env, `app_errors?at=lt.${before}`, { method: "DELETE" }).catch(() => undefined);
}
