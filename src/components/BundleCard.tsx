import { useState } from "react";
import Button from "./Button";
import { StepButton } from "./MovementControls";
import { money } from "../lib/sampleData";
import type { DerivedProduct, RecipeLine } from "../types";

interface BundleCardProps {
  product: DerivedProduct & { bundle: RecipeLine[] };
  products: DerivedProduct[];
  canEdit: boolean;
  onEdit: () => void;
  onSell: (count: number) => void;
}

/** On a bundle's page: what's in it, how many can be sold, and recording a sale */
export default function BundleCard({ product, products, canEdit, onEdit, onSell }: BundleCardProps) {
  const [count, setCount] = useState(1);
  return (
    <section aria-labelledby="bun-h" className="bg-card border border-line rounded-[14px] p-5">
      <div className="box-head flex justify-between items-center gap-3">
        <div>
          <h2 id="bun-h" className="text-lg font-bold">
            Bundle
          </h2>
          <p className="text-[13px] text-muted">
            Enough items for {product.qty} · {money(product.unitCost)} in items each
          </p>
        </div>
        {canEdit && (
          <Button className="px-3.5 text-sm" onClick={onEdit}>
            Edit bundle
          </Button>
        )}
      </div>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-muted">
            <th scope="col" className="py-2 font-semibold">
              Item
            </th>
            <th scope="col" className="py-2 px-3 font-semibold text-right">
              Per bundle
            </th>
            <th scope="col" className="py-2 font-semibold text-right">
              On hand
            </th>
          </tr>
        </thead>
        <tbody>
          {product.bundle.map((l) => {
            const item = products.find((p) => p.id === l.productId);
            if (!item) return null;
            const limiting = Math.floor(item.qty / l.qty + 1e-9) === product.qty;
            return (
              <tr key={l.productId} className="border-t border-line-soft">
                <td className="py-2.5 font-semibold">{item.name}</td>
                <td className="py-2.5 px-3 text-right">{l.qty}</td>
                <td className={`py-2.5 text-right ${limiting ? "text-warning font-semibold" : "text-muted"}`}>
                  {item.qty} {item.unit}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-4 pt-4 border-t border-line-soft flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">Sold</span>
        <div className="flex items-center gap-3">
          <StepButton dir="down" onClick={() => setCount((n) => Math.max(1, n - 1))} />
          <span className="min-w-8 text-center text-lg font-bold" aria-live="polite" aria-label={`${count} sold`}>
            {count}
          </span>
          <StepButton dir="up" onClick={() => setCount((n) => n + 1)} />
        </div>
        <Button
          variant="primary"
          className="px-[18px] sm:ml-auto"
          disabled={count > product.qty}
          onClick={() => {
            onSell(count);
            setCount(1);
          }}
        >
          Record {count} sold
        </Button>
      </div>
      {count > product.qty && <p className="mt-2 text-sm text-danger">Not enough items for {count}. The item in orange runs out first.</p>}
    </section>
  );
}
