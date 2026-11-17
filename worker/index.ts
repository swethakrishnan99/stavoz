// Stavoz on Cloudflare: the app's files are served directly; only /api/* runs this code.
import { handleSquare } from "./square";
import { handleShopify, pushAll } from "./shopify";
import type { Env } from "./shared";

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/square/")) return handleSquare(request, env);
    if (pathname.startsWith("/api/shopify/")) return handleShopify(request, env, ctx);
    if (pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
  // Every 10 minutes (see "triggers" in wrangler.jsonc): send each Shopify store what's available
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(pushAll(env));
  },
};
