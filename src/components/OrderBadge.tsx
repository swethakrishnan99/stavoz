import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Truck } from "lucide-react";
import Button from "./Button";
import { daysBetween, shortDate, todayISO } from "../lib/dates";
import type { PurchaseOrder } from "../types";

const WIDTH = 264;

/**
 * A short "On order" badge for a product's open purchase order. Its details (PO, supplier, amount, when it's due,
 * Receive) open in a small popup, so the table keeps one line per product. The popup is placed on the page itself,
 * so the table's scrolling edges can't cut it off.
 */
export default function OrderBadge({ order, product, onReceive, onView }: { order: PurchaseOrder; product: string; onReceive: () => void; onView?: () => void }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const label = order.shippedAt ? "On the way" : "On order";
  const late = order.due ? daysBetween(order.due, todayISO()) : 0;

  function toggle() {
    if (at) return setAt(null);
    const r = button.current!.getBoundingClientRect();
    setAt({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8)) });
  }

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const outside = (e: PointerEvent) => !popup.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (close(), button.current?.focus());
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    popup.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={!!at}
        aria-haspopup="dialog"
        aria-label={`${label}: PO #${order.po} for ${product}`}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer ${late > 0 ? "bg-warning-100 text-warning" : "bg-[#E6F1FB] text-[#0C447C]"} hover:brightness-95`}
      >
        <Truck className="w-3.5 h-3.5" aria-hidden="true" />
        {label}
      </button>
      {at &&
        createPortal(
          <div
            ref={popup}
            role="dialog"
            aria-label={`PO #${order.po} for ${product}`}
            style={{ top: at.top, left: at.left, width: WIDTH }}
            className="fixed z-50 bg-white border border-line rounded-xl shadow-lg p-3.5 text-[13px] text-ink flex flex-col gap-1.5"
          >
            <div className="flex justify-between gap-3 font-bold text-sm">
              <span>PO #{order.po}</span>
              {order.supplier && <span className="font-normal text-muted truncate">{order.supplier}</span>}
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted">{order.received ? "Still to come" : "Ordered"}</span>
              <span>
                {order.qty - (order.received ?? 0)} {order.unit}
              </span>
            </div>
            {order.due && (
              <div className="flex justify-between gap-3">
                <span className="text-muted">Due</span>
                <span>
                  {shortDate(order.due)}
                  {late > 0 && <span className="text-danger"> · {late === 1 ? "1 day" : `${late} days`} late</span>}
                </span>
              </div>
            )}
            {order.shippedAt && <p className="text-muted">The supplier has sent it.</p>}
            <div className="flex gap-2 mt-1.5">
              <Button
                variant="primary"
                className="text-sm px-3.5"
                aria-label={`Receive PO #${order.po} for ${product}`}
                onClick={() => {
                  setAt(null);
                  onReceive();
                }}
              >
                Receive
              </Button>
              {onView && (
                <Button className="text-sm px-3.5" onClick={() => (setAt(null), onView())}>
                  View order
                </Button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
