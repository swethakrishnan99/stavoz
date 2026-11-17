import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import PublicPage from "./PublicPage";
import { useStartSetup } from "../lib/useStartSetup";
import { joinProList } from "../lib/waitlist";
import { PLAN } from "../lib/sampleData";

const FREE = [
  `Up to ${PLAN.limit} products`,
  "Barcode scanning with your phone's camera",
  "Recipes: making a batch uses up the ingredients",
  "Low-stock and best-before alerts",
  "Reorder list and purchase orders by supplier",
  "Reports, CSV import and export, backups",
  "Your team, with Owner, Manager and Staff roles",
  "Works offline and syncs when you're back",
];

const PRO = ["More than 500 products", "Shopify and Square sync: stock follows every sale", "Priority email support"];

const FAQ = [
  ["Is the free plan really free?", `Yes. No card, no time limit. It covers up to ${PLAN.limit} products, which is plenty for most small and home businesses.`],
  ["What happens when Pro arrives?", "Nothing changes for free accounts. Pro adds more for growing businesses, and you choose whether to move."],
  ["Can I take my data with me?", "Any time. Export your products and stock history as a spreadsheet, or download a full backup from Settings."],
  ["Do I need to install anything?", "No. Stavoz runs in your browser on a phone, tablet or computer, and you can add it to your home screen like an app."],
] as const;

function Notify() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "invalid" | "error">("idle");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setState("busy");
    const result = await joinProList(email);
    setState(result === "ok" ? "done" : result);
  }
  if (state === "done")
    return <p role="status" className="mt-5 text-sm font-semibold text-success">You're on the list. We'll email you when Pro is ready.</p>;
  return (
    <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-2">
      <label htmlFor="notify-email" className="text-sm font-semibold">
        Tell me when Pro is ready
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="notify-email"
          type="email"
          autoComplete="email"
          placeholder="you@business.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="flex-1 min-w-[200px] h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] outline-none focus:border-ink"
        />
        <button type="submit" disabled={state === "busy"} className="h-11 px-5 rounded-[10px] bg-navy text-white font-bold hover:bg-navy-700 disabled:opacity-60 cursor-pointer">
          {state === "busy" ? "Adding…" : "Notify me"}
        </button>
      </div>
      {state === "invalid" && <p role="alert" className="text-sm text-danger">Enter an email address like you@business.com.</p>}
      {state === "error" && <p role="alert" className="text-sm text-danger">That didn't go through. Check your connection and try again.</p>}
      <p className="text-[13px] text-muted">One email when Pro launches. Nothing else.</p>
    </form>
  );
}

export default function Pricing() {
  const start = useStartSetup();
  return (
    <PublicPage title="Simple pricing" intro="Start free today. A Pro plan for growing businesses is on the way.">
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
            <span className="text-xs font-bold uppercase tracking-[0.04em] px-2.5 py-1 rounded-full bg-cream text-accent-800">Coming soon</span>
          </div>
          <p className="mt-2 text-muted">For businesses that have outgrown the free plan.</p>
          <ul className="mt-5 flex flex-col gap-3 text-[15px]">
            <li className="text-muted">Everything in Free, plus:</li>
            {PRO.map((f) => (
              <li key={f} className="flex gap-3">
                <Check className="w-5 h-5 text-navy-700 shrink-0" aria-hidden="true" />
                {f}
              </li>
            ))}
          </ul>
          <Notify />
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
