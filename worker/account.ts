// Deleting your own Stavoz account, from Settings → Account (the privacy policy promises it).
// Businesses you own go with everything in them (their payments stop first); businesses you only work
// in keep going without you. Runs on the server, because deleting a sign-in needs the service key.
import { db, json, type Env } from "./shared";
import { endPlan } from "./billing";

export const CONFIRM = "delete my account";

interface SupabaseUser {
  id: string;
  email?: string;
  factors?: { status: string }[];
}

/** Who's asking, from their own sign-in (and whether they used their two-step code, if they have one) */
async function caller(env: Env, token: string): Promise<{ user: SupabaseUser; aal: string } | null> {
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const user = (await res.json()) as SupabaseUser;
  let aal = "aal1";
  try {
    aal = (JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { aal?: string }).aal ?? "aal1";
  } catch {
    // the server checked the token above; no claim means one step
  }
  return { user, aal };
}

/** What deleting would do: the businesses that go, and the ones the person just leaves */
async function plan(env: Env, userId: string) {
  const res = await db(env, `members?user_id=eq.${userId}&select=role,business_id,businesses(name,created_by)`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  const rows = (await res.json()) as { role: string; business_id: string; businesses: { name: string; created_by: string | null } | null }[];
  const owned = rows.filter((r) => r.role === "Owner" || r.businesses?.created_by === userId);
  const left = rows.filter((r) => !owned.includes(r));
  return {
    deletes: owned.map((r) => ({ id: r.business_id, name: r.businesses?.name ?? "" })),
    leaves: left.map((r) => ({ id: r.business_id, name: r.businesses?.name ?? "" })),
  };
}

/** POST /api/account/delete { confirm } (or { preview: true } to see what would go) */
export async function handleAccount(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/account/delete" || request.method !== "POST") return json({ error: "Not found" }, 404);
  if (!env.SUPABASE_SERVICE_KEY) return json({ error: "Deleting accounts isn't set up on this server yet. Email hello@stavoz.app." }, 503);
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  const who = token ? await caller(env, token) : null;
  if (!who) return json({ error: "Sign in again to continue." }, 401);
  if (who.user.factors?.some((f) => f.status === "verified") && who.aal !== "aal2") return json({ error: "Enter your two-step code first (sign out and in again)." }, 403);

  const body = (await request.json().catch(() => ({}))) as { confirm?: string; preview?: boolean };
  const what = await plan(env, who.user.id);
  if (body.preview) return json(what);
  if ((body.confirm ?? "").trim().toLowerCase() !== CONFIRM) return json({ error: `Type "${CONFIRM}" to confirm.` }, 400);

  for (const b of what.deletes) {
    await endPlan(env, b.id).catch((e) => console.error("account delete: end plan", b.id, e));
    const res = await db(env, `businesses?id=eq.${b.id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`Couldn't delete ${b.name} (${res.status})`);
  }
  if (who.user.email) await db(env, `pro_waitlist?email=eq.${encodeURIComponent(who.user.email.toLowerCase())}`, { method: "DELETE" }).catch(() => undefined);
  // Last, the sign-in itself (memberships in other businesses go with it)
  const gone = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${who.user.id}`, {
    method: "DELETE",
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
  });
  if (!gone.ok) throw new Error(`Couldn't delete the sign-in (${gone.status})`);
  return json({ ok: true, deleted: what.deletes.map((b) => b.name), left: what.leaves.map((b) => b.name) });
}
