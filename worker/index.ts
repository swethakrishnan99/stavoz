// Stavoz on Cloudflare: the app's files are served directly; only /api/* runs this code.
import { handleSquare, type Env } from "./square";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/square/")) return handleSquare(request, env);
    if (pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
