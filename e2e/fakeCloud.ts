// A pretend Supabase (sign-in and the database) and a pretend Stavoz server (/api/*), for browser tests.
// Each test gets its own, so tests can run side by side. Nothing here ever reaches the real services.
import type { BrowserContext, Route } from "@playwright/test";

export const SUPABASE = "https://fake-project.supabase.test";
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

export interface FakeCloud {
  user: { id: string; email: string; password: string; name: string };
  businesses: { id: string; name: string; role: string }[];
  records: Map<string, { business_id: string; collection: string; id: string; data: unknown; deleted: boolean; updated_at: string }>;
  /** Calls the app made to Stavoz's own server, in order */
  api: { path: string; body: Record<string, unknown> }[];
  /** Answers for Stavoz's own server, by path (default: 404) */
  answers: Record<string, (body: Record<string, unknown>) => unknown>;
}

function session(c: FakeCloud) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: c.user.id, email: c.user.email, role: "authenticated", aal: "aal1", amr: [{ method: "password", timestamp: now }], exp: now + 3600, iat: now, session_id: "s1" };
  return {
    access_token: `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(claims)}.sig`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: "refresh-1",
    user: userJson(c),
  };
}

const userJson = (c: FakeCloud) => ({
  id: c.user.id,
  aud: "authenticated",
  role: "authenticated",
  email: c.user.email,
  email_confirmed_at: "2026-11-01T00:00:00Z",
  user_metadata: { name: c.user.name },
  app_metadata: { provider: "email" },
  factors: [],
  created_at: "2026-11-01T00:00:00Z",
});

const reply = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers: { "Access-Control-Allow-Origin": "*" } });

export async function fakeCloud(context: BrowserContext, over: Partial<FakeCloud> = {}): Promise<FakeCloud> {
  const c: FakeCloud = {
    user: { id: "00000000-0000-4000-8000-0000000000a1", email: "owner@example.com", password: "correct horse 42", name: "Sam Owner" },
    businesses: [],
    records: new Map(),
    api: [],
    answers: {},
    ...over,
  };

  await context.route(`${SUPABASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" } });
    const body = req.postData() ? JSON.parse(req.postData()!) : {};

    // Sign-in
    if (path === "/auth/v1/token") {
      if (url.searchParams.get("grant_type") === "password" && (body.email !== c.user.email || body.password !== c.user.password))
        return reply(route, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
      return reply(route, session(c));
    }
    if (path === "/auth/v1/user") return reply(route, userJson(c));
    if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });

    // Database
    if (path === "/rest/v1/members" && req.method() === "GET") {
      if (url.searchParams.get("select")?.includes("businesses")) return reply(route, c.businesses.map((b) => ({ role: b.role, businesses: { id: b.id, name: b.name } })));
      const b = url.searchParams.get("business_id")?.replace("eq.", "");
      return reply(route, c.businesses.some((x) => x.id === b) ? [{ user_id: c.user.id, name: c.user.name, email: c.user.email, role: "Owner" }] : []);
    }
    if (path === "/rest/v1/invites" && req.method() === "GET") return reply(route, []);
    if (path === "/rest/v1/rpc/accept_invites") return reply(route, []);
    if (path === "/rest/v1/rpc/create_business") {
      const id = `00000000-0000-4000-8000-${String(c.businesses.length + 1).padStart(12, "0")}`;
      c.businesses.push({ id, name: body.p_name, role: "Owner" });
      return reply(route, id);
    }
    if (path === "/rest/v1/records") {
      if (req.method() === "POST") {
        for (const r of Array.isArray(body) ? body : [body]) c.records.set(`${r.business_id}/${r.collection}/${r.id}`, { deleted: false, ...r, updated_at: new Date().toISOString() });
        return reply(route, [], 201);
      }
      const b = url.searchParams.get("business_id")?.replace("eq.", "");
      return reply(route, [...c.records.values()].filter((r) => r.business_id === b));
    }
    return reply(route, []);
  });

  // The business's plan: Pro unless a test says otherwise
  await context.route("**/api/billing/status", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    c.api.push({ path: "/api/billing/status", body });
    const answer = c.answers["/api/billing/status"];
    return reply(route, answer ? answer(body) : { pro: true, source: "manual", status: "active", canTrial: false, payWith: "stripe", owner: true, prices: { currency: "CAD", month: 19, year: 190 }, limits: { products: 500, team: 3 } });
  });

  // Stavoz's own server
  await context.route(/\/api\/(shopify|square|quickbooks)\/(status|connect|disconnect|push|installed|products|options|settings|sync)$/, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() ?? "{}");
    c.api.push({ path, body });
    const answer = c.answers[path];
    if (!answer) return reply(route, { error: "Not found" }, 404);
    return reply(route, answer(body));
  });
  return c;
}

/** A business that's already set up in the cloud, so signing in opens it */
export function withBusiness(c: FakeCloud, name = "Maple Street Bakery") {
  const id = "00000000-0000-4000-8000-0000000000b1";
  c.businesses.push({ id, name, role: "Owner" });
  const business = { name, currency: "CAD", timeZone: "America/Toronto", defaultReorder: "10", type: "bakery", categories: ["Baked goods"] };
  c.records.set(`${id}/settings/business`, { business_id: id, collection: "settings", id: "business", data: business, deleted: false, updated_at: new Date().toISOString() });
  return id;
}
