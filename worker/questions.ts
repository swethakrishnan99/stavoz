// "Have a question about this?" on the blog: a reader's question is saved in the blog_questions table
// (Supabase → Table Editor → blog_questions) and emailed to the owner of Stavoz (ALERT_EMAIL_TO), with
// Reply-To set to the reader, so answering is just replying. Questions are private: nothing is shown on
// the blog. Good ones can be answered in the post itself.
// Spam: a hidden field bots fill in, a minimum time on the page, a few questions a day per visitor
// (a scrambled IP address, never the address itself) and a daily limit for the whole blog.
import { hash, take } from "./assistant";
import { logServerError } from "./errors";
import { db, json, type Env } from "./shared";

export const PER_VISITOR_DAILY = 5;
export const ALL_DAILY = 40;
/** Less time than this between opening the page and sending is a bot */
export const MIN_SECONDS = 4;
/** Questions are deleted after this many days */
export const KEEP_DAYS = 365;
const FROM = "questions@stavoz.app";
const SITE = "https://stavoz.app";

export interface Question {
  post: string;
  question: string;
  name?: string;
  email?: string;
}

const EMAIL = /^[^\s@<>()",;:\\]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const oneLine = (s: string, max: number) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);

/** The question as sent, checked and tidied; a string is what's wrong with it */
export function readQuestion(input: Record<string, unknown>): Question | string {
  const post = typeof input.post === "string" ? input.post : "";
  if (!/^[a-z0-9-]{1,120}$/.test(post)) return "Unknown post.";
  const question = typeof input.question === "string" ? input.question.replace(/\r\n?/g, "\n").trim() : "";
  if (question.length < 10) return "Please write a little more, so we can answer properly.";
  if (question.length > 2000) return "Please keep it under 2,000 characters.";
  const name = typeof input.name === "string" ? oneLine(input.name, 80) : "";
  const email = typeof input.email === "string" ? input.email.trim() : "";
  if (email && (email.length > 200 || !EMAIL.test(email))) return "That email address doesn't look right.";
  return { post, question, ...(name && { name }), ...(email && { email }) };
}

/** Header text: as it is when plain ASCII, otherwise encoded so accents and emoji arrive intact */
export function headerText(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const bytes = new TextEncoder().encode(s);
  return `=?UTF-8?B?${btoa(String.fromCharCode(...bytes))}?=`;
}

/** A plain-text email; Reply-To goes to the reader when they left an address */
export function questionEmail(to: string, q: Question, now = new Date()) {
  const who = q.name ? `${q.name}${q.email ? ` <${q.email}>` : ""}` : (q.email ?? "Someone");
  const subject = oneLine(`Blog question: ${q.question}`, 90);
  const text = [
    `${who} asked on ${SITE}/blog/${q.post}/`,
    "",
    q.question,
    "",
    q.email ? "Reply to this email to answer them." : "They didn't leave an email address, so they can't be answered directly. If it's a good question, answer it in the post.",
    "",
    "All questions: Supabase → Table Editor → blog_questions.",
  ].join("\n");
  return [
    `From: Stavoz blog <${FROM}>`,
    `To: ${to}`,
    ...(q.email ? [`Reply-To: <${q.email}>`] : []),
    `Subject: ${headerText(subject)}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@stavoz.app>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    text,
  ].join("\r\n");
}

async function sendQuestion(env: Env, q: Question) {
  if (!env.ALERT_EMAIL || !env.ALERT_EMAIL_TO) return false;
  const { EmailMessage } = await import("cloudflare:email");
  await env.ALERT_EMAIL.send(new EmailMessage(FROM, env.ALERT_EMAIL_TO, questionEmail(env.ALERT_EMAIL_TO, q)));
  return true;
}

/** POST /api/blog/question { post, question, name?, email?, website (hidden), opened (ms) } */
export async function handleQuestion(request: Request, env: Env, send = sendQuestion, now = Date.now()): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  const raw = await request.text();
  if (raw.length > 6000) return json({ error: "That's too long." }, 413);
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: "Not JSON" }, 400);
  }
  // Bots: the hidden field is filled in, or the form was sent too fast. They're told it worked.
  const opened = Number(input.opened);
  if ((typeof input.website === "string" && input.website.trim()) || !Number.isFinite(opened) || now - opened < MIN_SECONDS * 1000) return json({ ok: true });

  const q = readQuestion(input);
  if (typeof q === "string") return json({ error: q }, 400);
  if (!env.SUPABASE_SERVICE_KEY) return json({ error: "Questions aren't set up yet. Please email hello@stavoz.app." }, 503);

  const visitor = `question:${await hash(request.headers.get("CF-Connecting-IP") ?? "unknown")}`;
  if ((await take(env, visitor, PER_VISITOR_DAILY)) === null) return json({ error: "You've sent a few questions today. Please email hello@stavoz.app instead." }, 429);
  if ((await take(env, "questions", ALL_DAILY)) === null) return json({ error: "We've had a lot of questions today. Please email hello@stavoz.app instead." }, 429);

  const saved = await db(env, "blog_questions", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ post: q.post, question: q.question, name: q.name ?? null, email: q.email ?? null }) });
  if (!saved.ok) throw new Error(`blog_questions ${saved.status}`);
  try {
    await send(env, q);
  } catch (e) {
    await logServerError(env, "blog/question email", e); // saved anyway: it's in the table
  }
  return json({ ok: true });
}

/** With the hourly tidy-up: questions older than a year go */
export async function pruneQuestions(env: Env, now = Date.now()) {
  if (!env.SUPABASE_SERVICE_KEY) return;
  const before = new Date(now - KEEP_DAYS * 86_400_000).toISOString();
  await db(env, `blog_questions?at=lt.${before}`, { method: "DELETE" }).catch(() => undefined);
}
