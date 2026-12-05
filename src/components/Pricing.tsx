import { BETA_END_DAY, BETA_LINE, inBeta } from "../lib/beta";
import { Check } from "lucide-react";
import PublicPage from "./PublicPage";
import { useStartSetup } from "../lib/useStartSetup";
import { PLAN } from "../lib/sampleData";
import { PRO_FEATURES } from "../lib/plans";

const FREE = [
  `Up to ${PLAN.limit} products`,
  "Barcode scanning with your phone's camera",
  "Recipes: making a batch uses up the ingredients",
  "Low-stock and best-before alerts",
  "Reorder list and purchase orders by supplier, with delivery tracking",
  "Reports, CSV import and export, backups",
  "Up to 3 people, with Owner, Manager and Staff roles",
  "Works offline and syncs when you're back",
];

const PRO = [...PRO_FEATURES, "Priority email support"];

const FAQ = [
  ["Is the free plan really free?", `Yes. No card, no time limit. It covers up to ${PLAN.limit} products, which is plenty for most small and home businesses.`],
  ...(inBeta()
    ? ([
        ["What is the free beta?", `Stavoz is new, so until ${BETA_END_DAY} every business gets all of Pro for free, with no card. It helps us find what to improve while you get the full app.`],
        ["What happens when the beta ends?", "You choose. Keep Pro for CA$19 a month (US$19 in Shopify), or stay on the free plan. Nothing is charged unless you start Pro yourself, we'll remind you before the beta ends, and beta users get a founding discount."],
      ] as const)
    : ([["How does the free trial work?", "Start Pro from Settings and you get 14 days free, once per business. Nothing is charged until the trial ends, and you can cancel before then."]] as const)),
  ["What if I stop paying?", "Your business goes back to Free. Nothing is deleted: the extra products and people stay, you just can't add more, and syncing with Shopify, Square and QuickBooks pauses until Pro starts again."],
  ["I use Stavoz inside Shopify. How do I pay?", "Through Shopify, on your Shopify bill, in US dollars (US$19 a month or US$190 a year). Everywhere else, you pay by card through Stripe, in Canadian dollars."],
  ["Can I take my data with me?", "Any time. Export your products and stock history as a spreadsheet, or download a full backup from Settings."],
  ["Do I need to install anything?", "No. Stavoz runs in your browser on a phone, tablet or computer. You can also install it like an app: on your home screen, or on your computer with its own window and icon."],
] as const;

export default function Pricing() {
  const start = useStartSetup();
  return (
    <PublicPage title="Simple pricing" intro={inBeta() ? BETA_LINE : "Start free. Try Pro free for 14 days when you need more."}>
      <div className="anim-stagger grid md:grid-cols-2 gap-5">
        <section aria-labelledby="free-h" className="bg-white border-2 border-navy rounded-[20px] p-6 sm:p-7 flex flex-col">
          <h2 id="free-h" className="text-xl font-bold">Free</h2>
          <p className="mt-2">
            <span className="font-display text-[44px] font-bold">$0</span> <span className="text-muted">forever</span>
          </p>
          <ul className="mt-5 flex flex-col gap-3 text-[15px]">
            {FREE.map((f) => (
              <li key={f} className="flex gap-3">
                <Check className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
          <button type="button" onClick={start} className="mt-7 h-12 rounded-xl bg-accent text-white font-bold hover:bg-accent-800 cursor-pointer">
            Start free
          </button>
        </section>

        <section aria-labelledby="pro-h" className="bg-white border border-line rounded-[20px] p-6 sm:p-7 flex flex-col">
          <div className="flex items-center gap-3">
            <h2 id="pro-h" className="text-xl font-bold">Pro</h2>
            <span className="text-xs font-bold uppercase tracking-[0.04em] px-2.5 py-1 rounded-full bg-cream text-accent-800">{inBeta() ? `Free until ${BETA_END_DAY}` : "14 days free"}</span>
          </div>
          <p className="mt-2">
            <span className="font-display text-[44px] font-bold">CA$19</span> <span className="text-muted">a month{inBeta() && " after the beta"}</span>
          </p>
          <p className="text-muted">or CA$190 a year (2 months free). Inside Shopify: US$19 a month, on your Shopify bill.</p>
          <ul className="mt-5 flex flex-col gap-3 text-[15px]">
            <li className="text-muted">Everything in Free, plus:</li>
            {PRO.map((f) => (
              <li key={f} className="flex gap-3">
                <Check className="w-5 h-5 text-navy-700 shrink-0" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
          <button type="button" onClick={start} className="mt-7 h-12 rounded-xl bg-navy text-white font-bold hover:bg-navy-700 cursor-pointer">
            {inBeta() ? "Join the free beta" : "Start free, then try Pro"}
          </button>
          <p className="mt-2 text-[13px] text-muted">{inBeta() ? "No card needed. Pro is on for every business until the beta ends." : "Set up your business, then start the trial in Settings → Account → Plan."}</p>
        </section>
      </div>

      <section aria-labelledby="faq-h" className="mt-12">
        <h2 id="faq-h" className="text-2xl font-bold">Questions</h2>
        <dl className="mt-4 flex flex-col divide-y divide-line border-y border-line">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-4">
              <dt className="font-semibold">{q}</dt>
              <dd className="mt-1 text-muted">{a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </PublicPage>
  );
}
