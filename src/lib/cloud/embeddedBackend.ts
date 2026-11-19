// The cloud for Stavoz inside the Shopify admin: the same calls as the Supabase backend, made through
// Stavoz's server with the Shopify admin's ID token (worker/embedded.ts).
import { CloudError, type CloudBackend, type CloudBusiness, type CloudInvite, type CloudMember } from "./backend";
import type { CloudRecord } from "./records";
import type { Role } from "../../types";

const BATCH = 200;

export function embeddedBackend(idToken: () => Promise<string>): CloudBackend {
  async function call<T>(action: string, body: Record<string, unknown>, what: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`/api/embedded/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await idToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new CloudError(`${what} failed: can't reach Stavoz's servers. Check your internet connection.`);
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new CloudError(data.error ?? `${what} failed (${res.status}).`);
    return data;
  }

  return {
    myBusinesses: () => call<CloudBusiness[]>("businesses", { businessId: currentBusiness }, "Loading your business"),
    // The server makes the store's business when Stavoz opens; there's nothing else to make or join here
    createBusiness: async () => {
      throw new CloudError("Inside Shopify, Stavoz uses your store's business.");
    },
    acceptInvites: async () => [],
    async push(businessId, records) {
      for (let i = 0; i < records.length; i += BATCH) {
        const batch = records.slice(i, i + BATCH).map((r) => ({ collection: r.collection, id: r.id, data: r.data, deleted: !!r.deleted }));
        await call("push", { businessId, records: batch }, "Saving to the cloud");
      }
    },
    pull: (businessId, since) => call<{ records: CloudRecord[]; latest: string | null }>("pull", { businessId, since }, "Loading from the cloud"),
    async members(businessId) {
      const rows = await call<{ user_id: string; name: string; email: string; role: Role }[]>("members", { businessId }, "Loading the team");
      return rows.map((r): CloudMember => ({ userId: r.user_id, name: r.name, email: r.email, role: r.role }));
    },
    invites: (businessId) => call<CloudInvite[]>("invites", { businessId }, "Loading invites"),
    invite: (businessId, invite) => call<void>("invite", { businessId, ...invite }, "Adding someone"),
    cancelInvite: (businessId, email) => call<void>("cancelInvite", { businessId, email }, "Cancelling the invite"),
    setRole: (businessId, userId, role) => call<void>("setRole", { businessId, userId, role }, "Changing the role"),
    removeMember: (businessId, userId) => call<void>("removeMember", { businessId, userId }, "Removing them from the team"),
  };
}

/** The store's business, once the server has said which it is (the server checks it anyway) */
let currentBusiness: string | null = null;
export const setEmbeddedBusiness = (id: string) => {
  currentBusiness = id;
};

/** Opening Stavoz in the Shopify admin: the server connects the store and makes its business if needed */
export async function openEmbedded(idToken: () => Promise<string>): Promise<{ business: CloudBusiness; shop: string; userId: string }> {
  const res = await fetch("/api/embedded/session", { method: "POST", headers: { Authorization: `Bearer ${await idToken()}`, "Content-Type": "application/json" }, body: "{}" });
  const data = (await res.json().catch(() => ({}))) as { business?: CloudBusiness; shop?: string; userId?: string; error?: string };
  if (!res.ok || !data.business) throw new Error(data.error ?? "Stavoz couldn't open your store. Try again in a minute.");
  setEmbeddedBusiness(data.business.id);
  return { business: data.business, shop: data.shop ?? "", userId: data.userId ?? "" };
}
