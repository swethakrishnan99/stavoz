// Stavoz on Cloudflare: the app's files are served directly; only /api/* runs this code.
import { handleSquare } from "./square";
import { handleShopify, pruneShopifyLog, pushAll } from "./shopify";
import { handleEmail, pruneEmailLog } from "./email";
import { handleQuickBooks, syncAll } from "./quickbooks";
import { handleShipping } from "./shipping";
import { handleErrors, logServerError, pruneErrors } from "./errors";
import { handleEmbedded, shopifyPage } from "./embedded";
import { handleBilling } from "./billing";
import { handleAccount } from "./account";
import { handleAssistant } from "./assistant";
import { checkErrors, health } from "./alerts";
import { handleQuestion, pruneQuestions } from "./questions";
import { handleSupport } from "./support";
import { handleTeam } from "./team";
import { handleStaff } from "./admin";

// The live support chat's Durable Object class (wrangler.jsonc "durable_objects")
export { SupportChat } from "./support";
export { TeamChat } from "./team";
import type { Env } from "./shared";

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/api/errors") return await handleErrors(request, env);
      if (pathname === "/api/health") return await health(env);
      if (pathname === "/api/blog/question") return await handleQuestion(request, env);
      if (pathname.startsWith("/api/account/")) return await handleAccount(request, env);
      if (pathname.startsWith("/api/assistant/")) return await handleAssistant(request, env);
      if (pathname === "/shopify" || pathname.startsWith("/shopify/")) return await shopifyPage(request, env);
      if (pathname.startsWith("/api/embedded/")) return await handleEmbedded(request, env, ctx);
      if (pathname.startsWith("/api/billing/")) return await handleBilling(request, env);
      if (pathname.startsWith("/api/square/")) return await handleSquare(request, env, ctx);
      if (pathname.startsWith("/api/shopify/")) return await handleShopify(request, env, ctx);
      if (pathname.startsWith("/api/quickbooks/")) return await handleQuickBooks(request, env, ctx);
      if (pathname.startsWith("/api/shipping/")) return await handleShipping(request, env);
      if (pathname.startsWith("/api/email/")) return await handleEmail(request, env);
      if (pathname.startsWith("/api/support/")) return await handleSupport(request, env);
      if (pathname.startsWith("/api/team/")) return await handleTeam(request, env);
      if (pathname.startsWith("/api/staff/")) return await handleStaff(request, env);
      if (pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
      return env.ASSETS.fetch(request);
    } catch (e) {
      ctx.waitUntil(logServerError(env, pathname, e));
      return new Response(JSON.stringify({ error: "Something went wrong" }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  },
  // Every 10 minutes (see "triggers" in wrangler.jsonc): send each Shopify store what's available,
  // and once an hour, new bills and sales to QuickBooks
  async scheduled(event: { scheduledTime?: number }, env: Env, ctx: Ctx) {
    ctx.waitUntil(pushAll(env));
    const now = new Date(event.scheduledTime ?? Date.now());
    if (now.getUTCMinutes() < 10) ctx.waitUntil(Promise.all([syncAll(env), pruneErrors(env), pruneShopifyLog(env), pruneEmailLog(env), pruneQuestions(env), checkErrors(env, now)]));
  },
};
