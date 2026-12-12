import { useState } from "react";
import { ScanBarcode, Plus, Bell, PackageCheck, ArrowDown, ArrowUp, ClipboardCheck, Truck, ArrowRight } from "lucide-react";
import StatCard, { OutOfStockAlert } from "./StatCard";
import Button from "./Button";
import StatusChip from "./StatusChip";
import PhoneHome from "./PhoneHome";
import ProductSearch from "./ProductSearch";
import GettingStarted from "./GettingStarted";
import Notifications from "./Notifications";
import { useInventory } from "../state/inventoryContext";
import { addDays, longDate, shortDate, todayISO } from "../lib/dates";
import { forecastLine } from "../lib/forecast";
import { currentAlerts, daySummary } from "../lib/alerts";
import { returnsToDo } from "../lib/sales";
import type { ReactNode } from "react";
import type { Navigate, ReorderItem } from "../types";
import ProNotice from "./ProNotice";
import { usePlan } from "../state/planContext";

interface PanelProps {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  delay?: number;
}

function Panel({ id, title, action, children, className = "", delay = 0 }: PanelProps) {
  return (
    <section aria-labelledby={id} style={{ animationDelay: `${delay}s` }} className={`dash-rise dash-lift bg-card border border-line rounded-[20px] p-5 pb-3 ${className}`}>
      <div className="box-head mb-0! flex justify-between items-center">
        <h2 id={id} className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const softButton = "bg-cream! border-cream! hover:bg-line-soft!";

function greeting(hour = new Date().getHours()) {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function TextLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer">
      {children}
    </button>
  );
}

interface DashboardProps {
  onNavigate: Navigate;
  onSearch: (query: string) => void;
  onAddProduct: () => void;
  onReorder: (item: ReorderItem) => void;
  onReceive: (productId: string) => void;
  onOrderBySupplier: () => void;
}

export default function Dashboard({ onNavigate, onSearch, onAddProduct, onReorder, onReceive, onOrderBySupplier }: DashboardProps) {
  const { products, movements, batches, alerts, summary, reorderList, orderSoonList, forecasts: allForecasts, recent, orders, sales, can, currentUser } = useInventory();
  // When to order is Pro
  const { pro } = usePlan();
  const forecasts = pro ? allForecasts : {};
  const today = todayISO();
  // Low and out first, then products that will need ordering within a week at the speed they're going
  const reorderRows = [...reorderList, ...(pro ? orderSoonList : [])];
  const [showAlerts, setShowAlerts] = useState(false);
  const alertCount = currentAlerts(products, orders, batches, alerts, todayISO()).length + returnsToDo(sales).length;
  const yesterday = daySummary(movements, addDays(todayISO(), -1));
  const toOrder = reorderRows.filter((i) => !orders[i.id]);
  const canOrderMany = can("order") && toOrder.length > 1;
  const suppliers = new Set(toOrder.map((i) => i.supplier).filter(Boolean)).size;

  if (products.length === 0) {
    return (
      <main className="flex-1 min-w-0 flex flex-col gap-6 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
        <div>
          <h1 className="font-display text-[32px] font-bold leading-tight">Dashboard</h1>
          <p className="mt-1 text-muted text-[15px]">{longDate(todayISO())}</p>
        </div>
        <GettingStarted onNavigate={onNavigate} onAddProduct={onAddProduct} />
      </main>
    );
  }

  return (
    <>
      <PhoneHome onNavigate={onNavigate} onSearch={onSearch} />

      <main className="hidden md:flex flex-1 min-w-0 flex-col gap-6 px-10 pt-8 pb-12">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-[32px] font-bold leading-tight">Dashboard</h1>
            <p className="text-muted text-[15px] mt-1">
              {greeting()}
              {currentUser ? `, ${currentUser.name.split(" ")[0]}` : ""} · <span>{longDate(todayISO())}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ProductSearch
              className="min-w-[260px]"
              onOpenProduct={(id) => onNavigate("product", { id })}
              onSeeAll={onSearch}
            />
            <Button variant="outline" className={softButton} onClick={() => setShowAlerts(true)} aria-label={`Alerts, ${alertCount} need attention`}>
              <Bell className="w-[18px] h-[18px]" />
              {alertCount > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-accent text-white text-xs font-bold flex items-center justify-center">{alertCount}</span>}
            </Button>
            <Button variant="outline" className={softButton} onClick={() => onNavigate("scan")}>
              <ScanBarcode className="w-[18px] h-[18px]" />
              Scan
            </Button>
            {can("editProducts") && (
              <Button variant="primary" className="px-[18px] shadow-[0_10px_22px_-10px_rgba(201,61,49,.65)]" onClick={onAddProduct}>
                <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} />
                Add product
              </Button>
            )}
          </div>
        </header>

        <OutOfStockAlert
          count={summary.out}
          onSee={() => document.getElementById("low-h")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        />

        <section aria-label="Summary" className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
          <StatCard label="Products" value={summary.products} note={`across ${summary.categories} categories`} delay={0.05} />
          <StatCard label="Stock value" value={summary.stockValue} note="at cost, CAD" delay={0.13} />
          <StatCard label="Low stock" value={summary.low} note="below reorder point →" tone="warning" onClick={() => onNavigate("products", { status: "low" })} delay={0.21} />
          <StatCard label="Out of stock" value={summary.out} note="needs reorder now →" tone="danger" onClick={() => onNavigate("products", { status: "out" })} delay={0.29} />
          <StatCard
            label="On order"
            value={Object.keys(orders).length}
            note="not received yet →"
            onClick={() => onNavigate("products", { status: "ordered" })}
            delay={0.37}
          />
        </section>

        {alerts.dailySummary && yesterday.movements > 0 && (
          <button
            type="button"
            onClick={() => onNavigate("movements")}
            style={{ animationDelay: "0.45s" }}
            className="dash-rise dash-lift flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 rounded-[16px] bg-cream border border-cream text-left text-sm cursor-pointer"
          >
            <PackageCheck className="w-5 h-5 text-navy-700" aria-hidden="true" />
            <strong>Yesterday</strong>
            <span>{yesterday.movements} movements</span>
            <span>+{yesterday.unitsIn} in</span>
            <span>−{yesterday.unitsOut} out</span>
            {yesterday.wasted > 0 && <span className="text-danger">{yesterday.wasted} wasted</span>}
            {yesterday.counts > 0 && <span className="text-muted">{yesterday.counts} counted</span>}
            <span className="ml-auto text-muted">See history →</span>
          </button>
        )}

        <div className="grid grid-cols-[repeat(auto-fit,minmax(360px,1fr))] gap-4">
          <Panel
            id="low-h"
            title="Needs reordering"
            delay={0.55}
            action={
              <TextLink onClick={() => onNavigate("products", { status: "reorder" })}>View all</TextLink>
            }
          >
            {reorderRows.length > 0 && <ProNotice what="see when to order each item, from how fast it sells and how long the supplier takes." className="mb-3" />}
            {reorderRows.length === 0 && <p className="py-6 border-t border-line-soft text-sm text-muted">Everything is above its reorder point.</p>}
            {reorderRows.map((item, i) => {
              const order = orders[item.id];
              const forecast = forecasts[item.id];
              const soon = item.status === "ok";
              return (
                <div key={item.id} style={{ animationDelay: `${0.75 + i * 0.06}s` }} className="dash-slide flex items-center gap-3 py-3 px-2 -mx-2 rounded-xl border-t border-line-soft hover:bg-cream transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-[15px]">{item.name}</div>
                    <div className="text-[13px] text-muted" aria-live="polite">
                      {order
                        ? `PO #${order.po} · ${order.qty} ${order.unit} from ${order.supplier} · due ${shortDate(order.due)}`
                        : `${item.left} left · reorder at ${item.reorder} · ${item.loc}`}
                    </div>
                    {!order && forecast && <div className={`text-[13px] font-semibold ${forecast.late ? "text-danger" : "text-ink"}`}>{forecastLine(forecast, item.unit, today)}</div>}
                  </div>
                  {order ? (
                    <>
                      <StatusChip status="ordered" label="Ordered" />
                      <Button className="px-3.5 text-sm" onClick={() => onReceive(item.id)} aria-label={`Receive PO #${order.po} for ${item.name}`}>
                        Receive
                      </Button>
                    </>
                  ) : (
                    <>
                      <StatusChip status={soon ? "low" : item.status} label={soon ? "Soon" : item.status === "out" ? "Out" : "Low"} />
                      {can("order") && (
                        <Button className="px-3.5 text-sm" onClick={() => onReorder(item)} aria-label={`Reorder ${item.name}`}>
                          Reorder
                        </Button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {canOrderMany && (
              <button
                type="button"
                onClick={onOrderBySupplier}
                aria-label={`Order by supplier: ${toOrder.length} items to reorder`}
                style={{ animationDelay: `${0.8 + reorderRows.length * 0.06}s` }}
                className="dash-rise dash-shine mt-3 mb-2 w-full flex items-center gap-3 px-4 py-3 rounded-[14px] bg-navy text-white text-sm text-left cursor-pointer hover:bg-navy-700"
              >
                <Truck className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="flex-1">
                  <b className="text-coral-light">{toOrder.length} items</b> to reorder
                  {suppliers > 1 ? ` from ${suppliers} suppliers` : suppliers === 1 ? " from 1 supplier" : ""}
                </span>
                <span className="font-bold flex items-center gap-1.5">
                  Order by supplier <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>
            )}
          </Panel>

          <Panel id="act-h" title="Recent activity" delay={0.65} action={<TextLink onClick={() => onNavigate("movements")}>View history</TextLink>}>
            {recent.map((a, i) => {
              const Icon = a.kind === "in" ? ArrowUp : a.kind === "out" ? ArrowDown : ClipboardCheck;
              const chip = a.kind === "in" ? "bg-success-100 text-success" : a.kind === "out" ? "bg-danger-100 text-accent" : "bg-line-soft text-navy-700";
              return (
                <div key={a.id} style={{ animationDelay: `${0.85 + i * 0.06}s` }} className="dash-slide flex items-center gap-3 py-3 border-t border-line-soft">
                  <span className={`w-8 h-8 shrink-0 rounded-[10px] grid place-items-center ${chip}`} aria-hidden="true">
                    <Icon className="w-4 h-4" strokeWidth={2.6} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-[15px]">{a.name}</div>
                    <div className="text-[13px] text-muted">{a.detail}</div>
                  </div>
                  <div className={`font-display font-bold text-[17px] ${a.tone}`}>{a.signed}</div>
                  <div className="w-16 text-right text-[13px] text-muted">{a.when}</div>
                </div>
              );
            })}
          </Panel>
        </div>

      </main>
      {showAlerts && (
        <Notifications
          onClose={() => setShowAlerts(false)}
          onOpenProduct={(id) => {
            setShowAlerts(false);
            onNavigate("product", { id });
          }}
          onOpenOrder={(number) => {
            setShowAlerts(false);
            onNavigate("sales", { query: number });
          }}
        />
      )}
    </>
  );
}
