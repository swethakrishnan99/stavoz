import { Check } from "lucide-react";
import { FREE_FEATURES, PRO_FEATURES } from "../lib/plans";
import { inBeta } from "../lib/beta";
import { usePlan } from "../state/planContext";

/** Settings → Plan: Free and Pro side by side, with the one you're on marked */
export default function PlanCompare() {
  const plan = usePlan();
  const s = plan.status;
  const money = s ? `${s.prices.currency === "USD" ? "US$" : "CA$"}${s.prices.month}` : "CA$19";
  const plans = [
    { name: "Free", price: "CA$0", per: "", features: FREE_FEATURES, mine: !plan.pro },
    { name: "Pro", price: money, per: inBeta() ? "a month after the beta" : "a month", features: PRO_FEATURES, mine: plan.pro },
  ];
  return (
    <section aria-label="Free and Pro" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {plans.map((p) => (
        <div key={p.name} className={`bg-card rounded-[14px] p-5 ${p.mine ? "border-2 border-navy" : "border border-line"}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">{p.name}</h2>
            {p.mine && <span className="px-2.5 py-1 rounded-full bg-navy text-white text-[13px] font-semibold">Your plan</span>}
          </div>
          <p className="mt-1">
            <span className="text-[28px] font-bold">{p.price}</span>
            {p.per && <span className="ml-1.5 text-sm text-muted">{p.per}</span>}
          </p>
          <ul className="mt-3 flex flex-col gap-2 text-[15px]">
            {p.features.map((f) => (
              <li key={f} className="flex gap-2.5">
                <Check className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
