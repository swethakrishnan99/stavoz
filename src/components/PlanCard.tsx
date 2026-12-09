import { AFTER_BETA, BETA_END_DAY, inBeta } from "../lib/beta";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Check, Sparkles } from "lucide-react";
import Button from "./Button";
import { useConnectResult } from "../lib/connectResult";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { usePlan } from "../state/planContext";
import { PRO_FEATURES } from "../lib/plans";
import { BILLING_RESULTS, billingPortal, cancelShopifyPlan, startPro } from "../lib/billingApi";


const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" });

function Usage({ label, have, limit, pro }: { label: string; have: number; limit: number; pro: boolean }) {
  const share = Math.min(1, have / limit);
  return (
    <div className="flex-1 min-w-[200px]">
      <div className="flex justify-between gap-3 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="text-muted">
          {have} · {pro ? "unlimited on Pro" : `Free covers ${limit}`}
        </span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-table-head overflow-hidden" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={have}>
        <div className={`h-full rounded-full ${share >= 0.9 && !pro ? "bg-accent" : "bg-navy"}`} style={{ width: `${Math.max(share * 100, have ? 3 : 0)}%` }} />
      </div>
    </div>
  );
}

/** Settings → Plan: the plan, what's used, and starting, changing or ending Pro */
export default function PlanCard() {
  const { products, team, cloud, mode } = useInventory();
  const auth = useAuth();
  const plan = usePlan();
  const [params, setParams] = useSearchParams();
  const result = useConnectResult("billing", BILLING_RESULTS);
  const [interval, setInterval] = useState<"month" | "year">("year");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const s = plan.status;
  const businessId = cloud.businessId;

  // Back from paying: tidy the address, and ask the server again (Stripe tells it within seconds)
  useEffect(() => {
    if (params.has("billing")) setParams((p) => (p.delete("billing"), p), { replace: true });
  }, [params, setParams]);
  const { refresh } = plan;
  useEffect(() => {
    if (!result) return;
    const again = [0, 3000, 8000].map((ms) => setTimeout(() => void refresh(), ms));
    return () => again.forEach(clearTimeout);
  }, [result, refresh]);

  async function go(fn: (businessId: string, token: string) => Promise<string | void>) {
    setBusy(true);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token || !businessId) throw new Error("Sign in again to continue.");
      const url = await fn(businessId, token);
      // Payment pages open in the whole window (inside Shopify, App Bridge takes "_top" to the admin)
      if (url) window.open(url, "_top");
      else await plan.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const used = `${products.length} of ${plan.pro ? "unlimited" : plan.limits.products} products · ${team.length} of ${plan.pro ? "unlimited" : plan.limits.team} people`;
  const money = (n: number) => `${s?.prices.currency === "USD" ? "US$" : "CA$"}${n}`;

  return (
    <section id="plan" aria-labelledby="plan-h" className="bg-card border border-line rounded-[14px] p-5 scroll-mt-6">
      <div className="box-head">
        <h2 id="plan-h" className="text-lg font-bold">
          Plan
        </h2>
        <p className="sr-only">{used}</p>
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-4 mb-5">
        <Usage label="Products" have={products.length} limit={plan.limits.products} pro={plan.pro} />
        <Usage label="People on the team" have={team.length} limit={plan.limits.team} pro={plan.pro} />
      </div>

      {result && (
        <p role="status" className={`mb-4 px-4 py-3 rounded-xl text-sm font-semibold ${result.ok ? "bg-success-100 text-success" : "bg-warning-100 text-warning"}`}>
          {result.text}
        </p>
      )}

      {mode === "demo" ? (
        <p className="text-sm text-muted">The demo bakery shows everything, Pro included. Set up your own business to choose a plan.</p>
      ) : !businessId ? (
        <p className="text-sm text-muted">
          You're on <strong>Free</strong>: up to {plan.limits.products} products and {plan.limits.team} people. To try Pro, sign in and save your business to the cloud (Account and sync, above).
        </p>
      ) : inBeta() && !(s?.status && s.source !== "manual") ? (
        <div className="flex flex-col gap-2 text-[15px]">
          <p className="flex items-start gap-2.5">
            <Sparkles className="w-5 h-5 text-accent-800 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Pro, free during the beta</strong> · until {BETA_END_DAY}
              <span className="block text-sm text-muted">Every Pro feature is on, and no card is needed.</span>
            </span>
          </p>
          <p className="text-sm text-muted">{AFTER_BETA}</p>
        </div>
      ) : plan.pro && s ? (
        <div className="flex flex-col gap-3 text-[15px]">
          <p className="flex items-start gap-2.5">
            <Sparkles className="w-5 h-5 text-accent-800 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Pro</strong>
              {s.status === "trialing" && s.trialEndsAt && <> · free trial until {day(s.trialEndsAt)}</>}
              {s.status === "active" && s.periodEnd && <> · {s.cancelAtPeriodEnd ? "ends" : "renews"} {day(s.periodEnd)}</>}
              {s.status === "past_due" && <> · the last payment didn't go through: update your payment details</>}
              <span className="block text-sm text-muted">
                {s.source === "shopify" ? "Billed by Shopify, on your Shopify bill." : s.source === "stripe" ? `Paid by card, ${s.interval === "year" ? "yearly" : "monthly"}.` : "Set up for you by Stavoz."}
              </span>
            </span>
          </p>
          {s.owner && s.source === "stripe" && (
            <Button className="self-start px-4 text-sm" disabled={busy} onClick={() => go(billingPortal)}>
              Change plan, card or cancel
            </Button>
          )}
          {s.owner && s.source === "shopify" && s.payWith === "shopify" && (
            <div className="flex flex-wrap items-center gap-3">
              <Button className="px-4 text-sm" disabled={busy} onClick={() => go((b, t) => startPro(b, s.interval === "year" ? "month" : "year", "shopify", t))}>
                Switch to {s.interval === "year" ? "monthly" : "yearly"}
              </Button>
              {confirming ? (
                <>
                  <span className="text-sm">Back to Free now?</span>
                  <Button className="px-4 text-sm" onClick={() => setConfirming(false)}>
                    Keep Pro
                  </Button>
                  <Button variant="primary" className="px-4 text-sm" disabled={busy} onClick={() => go(async (b, t) => void (await cancelShopifyPlan(b, t), setConfirming(false)))}>
                    Cancel Pro
                  </Button>
                </>
              ) : (
                <Button className="px-4 text-sm" onClick={() => setConfirming(true)}>
                  Cancel Pro
                </Button>
              )}
            </div>
          )}
          {s.source === "shopify" && s.payWith !== "shopify" && <p className="text-sm text-muted">To change it, open Stavoz from your Shopify admin.</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-[15px]">
            You're on <strong>Free</strong>. Pro adds:
          </p>
          <ul className="flex flex-col gap-2 text-[15px]">
            {PRO_FEATURES.map((f) => (
              <li key={f} className="flex gap-2.5">
                <Check className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
          {!s ? (
            <p className="text-sm text-muted">{plan.loading ? "Checking your plan…" : "Plans can't be checked right now. Try again when you're online."}</p>
          ) : !s.owner ? (
            <p className="text-sm text-muted">Ask the business's owner to start Pro.</p>
          ) : !s.payWith ? (
            <p className="text-sm text-muted">Pro can't be bought here yet.</p>
          ) : (
            <>
              <fieldset className="flex flex-wrap gap-3">
                <legend className="sr-only">How often to pay</legend>
                {(["year", "month"] as const).map((i) => (
                  <label key={i} className={`flex-1 min-w-[180px] cursor-pointer rounded-xl border-2 p-3 ${interval === i ? "border-navy" : "border-line"}`}>
                    <input type="radio" name="interval" className="sr-only" checked={interval === i} onChange={() => setInterval(i)} />
                    <span className="block font-semibold">{i === "year" ? "Yearly" : "Monthly"}</span>
                    <span className="block text-sm text-muted">
                      {i === "year" ? `${money(s.prices.year)} a year · 2 months free` : `${money(s.prices.month)} a month`}
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-1.5">
                <Button variant="primary" className="self-start px-5" disabled={busy} onClick={() => go((b, t) => startPro(b, interval, s.payWith!, t))}>
                  {busy ? "Opening…" : s.canTrial ? "Start 14-day free trial" : "Start Pro"}
                </Button>
                <p className="text-[13px] text-muted">
                  {s.canTrial ? "Nothing is charged for 14 days; cancel before then and you pay nothing. " : ""}
                  {s.payWith === "shopify" ? "Billed by Shopify, on your Shopify bill." : `Paid by card through Stripe${s.prices.plusTax ? ", plus sales tax where it applies (shown before you pay)" : ""}. Cancel any time.`}
                </p>
              </div>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
