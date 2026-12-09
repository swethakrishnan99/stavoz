import { useState, type ComponentType } from "react";
import { useSearchParams } from "react-router";
import { BookOpen, ChevronDown, CreditCard, ShoppingBag, Truck } from "lucide-react";
import ShopifyCard from "./ShopifyCard";
import ShippingLabelsCard from "./ShippingLabelsCard";
import SquareCard from "./SquareCard";
import QuickBooksCard from "./QuickBooksCard";
import { isEmbedded } from "../lib/embedded";
import { AppRowContext, type AppKey, type AppReport } from "../lib/appRow";

const APPS: { key: AppKey; name: string; blurb: string; icon: ComponentType<{ className?: string }>; Card: ComponentType }[] = [
  { key: "shopify", name: "Shopify", blurb: "Web orders come in to pack, and your store shows what you really have", icon: ShoppingBag, Card: ShopifyCard },
  { key: "shipping", name: "Shipping labels", blurb: "Compare carriers and print labels from the order, through EasyPost", icon: Truck, Card: ShippingLabelsCard },
  { key: "square", name: "Square", blurb: "Sales on your Square till take stock out automatically", icon: CreditCard, Card: SquareCard },
  { key: "quickbooks", name: "QuickBooks", blurb: "Supplier bills, sales and label costs go to your books", icon: BookOpen, Card: QuickBooksCard },
];

const TONES: Record<AppReport["tone"], string> = {
  on: "bg-success-100 text-success",
  warn: "bg-warning-100 text-warning",
  off: "bg-table-head text-muted",
};

/** Which app to open first: the one named in the address (back from its permission page, or a link from Help) */
function askedFor(params: URLSearchParams): AppKey | null {
  const open = params.get("open");
  if (open && APPS.some((a) => a.key === open)) return open as AppKey;
  return APPS.find((a) => params.has(a.key))?.key ?? null;
}

function AppRow({ app, open, onToggle, onReport, report }: { app: (typeof APPS)[number]; open: boolean; onToggle: () => void; onReport: (r: AppReport) => void; report?: AppReport }) {
  const Icon = app.icon;
  const bodyId = `app-${app.key}`;
  return (
    <section aria-labelledby={`${bodyId}-name`} className="bg-card border border-line rounded-[14px] overflow-hidden">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className="w-full flex items-center gap-3.5 p-4 sm:px-5 text-left cursor-pointer hover:bg-table-head/60"
        >
          <span className="w-11 h-11 shrink-0 rounded-xl bg-navy text-white grid place-items-center" aria-hidden="true">
            <Icon className="w-5 h-5" />
          </span>
          <span className="flex-1 min-w-0">
            <span id={`${bodyId}-name`} className="block text-[17px] font-bold">{app.name}</span>
            <span className="hidden sm:block text-[13px] text-muted font-normal truncate">{report?.summary || app.blurb}</span>
          </span>
          {report && <span className={`shrink-0 px-2 sm:px-2.5 py-1 rounded-full text-xs sm:text-[13px] font-semibold ${TONES[report.tone]}`}>{report.label}</span>}
          <ChevronDown className={`w-5 h-5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </h2>
      {/* Always mounted, so each app can say how it's doing while it's closed */}
      <div id={bodyId} hidden={!open} className="px-5 pb-5 pt-4 border-t border-line-soft">
        <AppRowContext.Provider value={{ key: app.key, report: onReport }}><app.Card /></AppRowContext.Provider>
      </div>
    </section>
  );
}

/** Settings → Connected apps: one row per app with how it's doing; click a row to open its settings. One open at a time. */
export default function ConnectedApps() {
  const [params] = useSearchParams();
  // undefined until the owner opens or closes one themselves
  const [chosen, setChosen] = useState<AppKey | null | undefined>(() => askedFor(params) ?? (isEmbedded() ? "shopify" : undefined)); // inside Shopify, its own row is the one that matters
  const [reports, setReports] = useState<Partial<Record<AppKey, AppReport>>>({});

  // Something needs the owner's eye (orders refused, a result to read): open it, unless they've opened another
  const attention = APPS.find((a) => reports[a.key]?.attention)?.key ?? null;
  const open = chosen === undefined ? attention : chosen;

  return (
    <div className="flex flex-col gap-3">
      {APPS.map((app) => (
        <AppRow
          key={app.key}
          app={app}
          open={open === app.key}
          onToggle={() => setChosen(open === app.key ? null : app.key)}
          report={reports[app.key]}
          onReport={(r) => setReports((all) => (sameReport(all[app.key], r) ? all : { ...all, [app.key]: r }))}
        />
      ))}
    </div>
  );
}

const sameReport = (a: AppReport | undefined, b: AppReport) => !!a && a.label === b.label && a.tone === b.tone && a.summary === b.summary && a.attention === b.attention;
