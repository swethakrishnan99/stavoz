// Stavoz inside the Shopify admin (the app opened from Shopify, at /shopify). There's no Stavoz sign-in
// there: the Shopify admin vouches for the person with a short ID token, and this server reads and writes
// the store's business with the service key, the way the app's own backend does with a Stavoz sign-in.
// See src/lib/cloud/embeddedBackend.ts for the other side.
import { businessOfShop, db, json, verifyShopifyIdToken, type Env, type ShopifySession } from "./shared";
import { connectionWhere, finishConnect, shopifyConfigured, tokenRequest } from "./shopify";

const COLLECTIONS = ["products", "movements", "orders", "locations", "suppliers", "batches", "sales", "settings"];
const ROLES = ["Owner", "Manager", "Staff"];
const PAGE = 1000;
const BATCH = 200;

type Ctx = { waitUntil(p: Promise<unknown>): void };

/** The document for /shopify pages: the app with App Bridge, allowed inside this store's admin only */
export async function shopifyPage(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(new Request(`${url.origin}/shopify`, { headers: request.headers }));
  const shop = url.searchParams.get("shop") ?? "";
  const frame = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop) ? `https://${shop} https://admin.shopify.com` : "https://admin.shopify.com https://*.myshopify.com";
  const headers = new Headers(page.headers);
  headers.set("Content-Security-Policy", `frame-ancestors ${frame};`);
  headers.delete("X-Frame-Options");
  headers.set("Cache-Control", "no-store");
  // App Bridge reads the app's (public) client ID from this tag
  const html = (await page.text()).replace('content="STAVOZ_SHOPIFY_CLIENT_ID"', `content="${(env.SHOPIFY_CLIENT_ID ?? "").replace(/[^\w-]/g, "")}"`);
  return new Response(html, { status: page.status, headers });
}

async function sessionFrom(request: Request, env: Env): Promise<ShopifySession | null> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  return verifyShopifyIdToken(token, env);
}

/** The business that belongs to this store: connected, remembered from before, or new */
async function businessFor(env: Env, request: Request, s: ShopifySession, idToken: string, ctx?: Ctx): Promise<{ id: string } | { error: string }> {
  const connected = await businessOfShop(env, s.shop);
  if (connected) return { id: connected };

  // Not connected (just installed, or installed again): Shopify's ID token buys an access token, no extra page
  const tokens = await tokenRequest(env, s.shop, {
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    subject_token: idToken,
    subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
    requested_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
    expiring: "1",
  });

  // The store's business from an earlier install, or a new one named after the store for now
  const before = await db(env, `businesses?shopify_shop=eq.${encodeURIComponent(s.shop)}&select=id`);
  let id = before.ok ? ((await before.json()) as { id: string }[])[0]?.id : undefined;
  if (!id) {
    const made = await db(env, "businesses", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name: s.shop.replace(/\.myshopify\.com$/, "").slice(0, 120), shopify_shop: s.shop }),
    });
    if (!made.ok) throw new Error(`Couldn't make the business (${made.status})`);
    id = ((await made.json()) as { id: string }[])[0].id;
  }
  const result = await finishConnect(env, new URL(request.url).origin, id, s.shop, tokens, ctx);
  if (result === "nolocation") return { error: "Your store has no active location to keep stock at. Add one in Shopify (Settings → Locations), then open Stavoz again." };
  if (result === "taken") return { error: "This store is already connected to another Stavoz business. Disconnect it there first." };
  // Use the store's real name for a new business
  const conn = await connectionWhere(env, `business_id=eq.${id}`);
  if (conn?.shop_name) await db(env, `businesses?id=eq.${id}&name=eq.${encodeURIComponent(s.shop.replace(/\.myshopify\.com$/, "").slice(0, 120))}`, { method: "PATCH", body: JSON.stringify({ name: conn.shop_name.slice(0, 120) }) });
  return { id };
}

/**
 * Movements never share an insert with other records: a movement changes its product's quantity on
 * the server, and Postgres refuses to touch that row again in the same insert (same as the app's
 * pushGroups in src/lib/cloud/records.ts). Order is kept.
 */
export function pushGroups<T extends { collection: string }>(records: T[]): T[][] {
  const groups: T[][] = [];
  for (const r of records) {
    const last = groups.at(-1);
    if (last && (last[0].collection === "movements") === (r.collection === "movements")) last.push(r);
    else groups.push([r]);
  }
  return groups;
}

async function rows<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what} failed (${res.status})`);
  return (await res.json()) as T;
}

export async function handleEmbedded(request: Request, env: Env, ctx?: Ctx): Promise<Response> {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  const s = await sessionFrom(request, env);
  if (!s) return json({ error: "Open Stavoz from your Shopify admin again." }, 401);
  const action = new URL(request.url).pathname.replace(/^\/api\/embedded\//, "").replace(/\/+$/, "");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  // Opening Stavoz: make sure the store has its business
  if (action === "session") {
    const idToken = request.headers.get("Authorization")!.replace(/^Bearer /, "");
    const b = await businessFor(env, request, s, idToken, ctx);
    if ("error" in b) return json(b, 409);
    const [biz] = await rows<{ id: string; name: string }[]>(await db(env, `businesses?id=eq.${b.id}&select=id,name`), "Loading the business");
    return json({ business: { id: biz.id, name: biz.name, role: "Owner" }, shop: s.shop, userId: s.userId });
  }

  // Already using Stavoz with another business? A code to type there moves this store to it
  if (action === "linkCode") {
    const businessId = await businessOfShop(env, s.shop);
    if (!businessId) return json({ error: "Not allowed" }, 403);
    const code = linkCode();
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    await rows(await db(env, `shopify_connections?business_id=eq.${businessId}`, { method: "PATCH", body: JSON.stringify({ link_code: code, link_code_expires: expires }) }).then(ok), "Making a code");
    return json({ code, expires });
  }

  // Everything else is about the store's own business, and nothing else
  const businessId = await businessOfShop(env, s.shop);
  if (!businessId || body.businessId !== businessId) return json({ error: "Not allowed" }, 403);
  const b = `business_id=eq.${businessId}`;

  switch (action) {
    case "businesses": {
      const [biz] = await rows<{ id: string; name: string }[]>(await db(env, `businesses?id=eq.${businessId}&select=id,name`), "Loading the business");
      return json([{ ...biz, role: "Owner" }]);
    }
    case "pull": {
      const since = typeof body.since === "string" ? body.since : null;
      const records: { updated_at: string }[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const page = await rows<{ updated_at: string }[]>(
          await db(env, `records?${b}${since ? `&updated_at=gt.${encodeURIComponent(since)}` : ""}&select=collection,id,data,deleted,updated_at&order=updated_at.asc&limit=${PAGE}&offset=${offset}`),
          "Loading from the cloud",
        );
        records.push(...page);
        if (page.length < PAGE) break;
      }
      return json({ records, latest: records.length ? records[records.length - 1].updated_at : since });
    }
    case "push": {
      const list = Array.isArray(body.records) ? (body.records as { collection: string; id: string; data: unknown; deleted?: boolean }[]) : [];
      if (list.some((r) => !COLLECTIONS.includes(r.collection) || typeof r.id !== "string")) return json({ error: "Bad record" }, 400);
            for (const group of pushGroups(list)) {
        for (let i = 0; i < group.length; i += BATCH) {
          const batch = group.slice(i, i + BATCH).map((r) => ({ business_id: businessId, collection: r.collection, id: r.id, data: r.data, deleted: !!r.deleted }));
          await rows(await db(env, "records?on_conflict=business_id,collection,id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(batch) }).then(ok), "Saving to the cloud");
        }
      }
      return json({ ok: true });
    }
    case "members":
      return json(await rows(await db(env, `members?${b}&select=user_id,name,email,role`), "Loading the team"));
    case "invites":
      return json(await rows(await db(env, `invites?${b}&select=email,name,role`), "Loading invites"));
    case "invite": {
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = String(body.role ?? "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 320 || !ROLES.includes(role) || role === "Owner") return json({ error: "Check the email and role." }, 400);
      await rows(await db(env, "invites?on_conflict=business_id,email", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ business_id: businessId, email, name: String(body.name ?? "").slice(0, 120), role }) }).then(ok), "Adding someone");
      return json({ ok: true });
    }
    case "cancelInvite":
      await rows(await db(env, `invites?${b}&email=eq.${encodeURIComponent(String(body.email ?? "").toLowerCase())}`, { method: "DELETE" }).then(ok), "Cancelling the invite");
      return json({ ok: true });
    case "setRole": {
      const role = String(body.role ?? "");
      if (!ROLES.includes(role)) return json({ error: "Unknown role" }, 400);
      await rows(await db(env, `members?${b}&user_id=eq.${encodeURIComponent(String(body.userId ?? ""))}`, { method: "PATCH", body: JSON.stringify({ role }) }).then(ok), "Changing the role");
      return json({ ok: true });
    }
    case "removeMember":
      await rows(await db(env, `members?${b}&user_id=eq.${encodeURIComponent(String(body.userId ?? ""))}`, { method: "DELETE" }).then(ok), "Removing them from the team");
      return json({ ok: true });
    default:
      return json({ error: "Not found" }, 404);
  }
}

/** Eight letters and digits that can't be mixed up when typed (no 0/O, 1/I/L) */
export function linkCode(random = crypto.getRandomValues(new Uint8Array(8))) {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return [...random].map((b) => letters[b % letters.length]).join("");
}

/** A database answer with no body, as a readable one */
const ok = (r: Response) => (r.ok ? new Response("{}", { status: 200 }) : r);
