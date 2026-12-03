// Which plan a business is on. Pro comes from Shopify's billing (stores that installed Stavoz from
// Shopify), Stripe (everyone else), or by hand (set in the database, for example for testing).
import { db, type Env } from "./shared";

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "cancelled";

export interface Subscription {
  business_id: string;
  source: "shopify" | "stripe" | "manual";
  status: SubscriptionStatus;
  interval: "month" | "year" | null;
  current_period_end: string | null;
  trial_ends_at: string | null;
  cancel_at_period_end: boolean;
  external_id: string | null; // Shopify's subscription id, or Stripe's
  stripe_customer: string | null;
  trial_used: boolean; // one free trial per business
  updated_at?: string;
}

/** Trying it, paid up, or a payment being retried: Pro either way */
export const PRO_STATUSES: SubscriptionStatus[] = ["trialing", "active", "past_due"];

export const FREE_LIMITS = { products: 500, team: 3 };

// The free beta: every business gets Pro and nobody is charged until it ends.
// The app has the same date in src/lib/beta.ts; change both together.
export const BETA_ENDS = "2027-04-01T00:00:00-04:00"; // midnight in Toronto
export const inBeta = (now = Date.now()) => now < Date.parse(BETA_ENDS);
export const BETA_NOTICE = "Stavoz is free during the beta, until April 1, 2027. Paid plans start after that.";

export async function subscriptionOf(env: Env, businessId: string): Promise<Subscription | null> {
  const res = await db(env, `subscriptions?business_id=eq.${businessId}&select=*`);
  if (!res.ok) return null;
  return ((await res.json()) as Subscription[])[0] ?? null;
}

export const isProSubscription = (s: Subscription | null) => !!s && PRO_STATUSES.includes(s.status);

/** On Pro now (if the plans table can't be read, the answer is no, and the work waits) */
export async function isPro(env: Env, businessId: string): Promise<boolean> {
  if (inBeta()) return true;
  return isProSubscription(await subscriptionOf(env, businessId));
}

export async function saveSubscription(env: Env, s: Partial<Subscription> & { business_id: string }) {
  const res = await db(env, "subscriptions?on_conflict=business_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ ...s, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`Couldn't save the plan (${res.status})`);
}

/** Said when something needs Pro */
export const NEEDS_PRO = "This needs Stavoz Pro. Start a 14-day free trial in Settings → Account → Plan.";
