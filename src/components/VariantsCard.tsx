import { useNavigate } from "react-router";
import Button from "./Button";
import StatusChip from "./StatusChip";
import { groupName } from "../lib/variants";
import type { DerivedProduct } from "../types";

/** On a variant's page: all sizes or colours of the product, with their stock */
export default function VariantsCard({ product, variants, canEdit, onAdd }: { product: DerivedProduct; variants: DerivedProduct[]; canEdit: boolean; onAdd: () => void }) {
  const navigate = useNavigate();
  const total = variants.reduce((n, v) => n + v.qty, 0);
  return (
    <section aria-labelledby="var-h" className="bg-card border border-line rounded-[14px] p-5">
      <div className="box-head flex justify-between items-center gap-3">
        <div>
          <h2 id="var-h" className="text-lg font-bold">
            Variants
          </h2>
          <p className="text-[13px] text-muted">
            {variants.length} of {groupName(product)} · {total} {product.unit} in all
          </p>
        </div>
        {canEdit && (
          <Button className="px-3.5 text-sm" onClick={onAdd}>
            Add variant
          </Button>
        )}
      </div>
      <ul className="flex flex-col">
        {variants.map((v) => (
          <li key={v.id} className="border-t border-line-soft first:border-t-0">
            <button
              type="button"
              onClick={() => navigate(`/products/${v.id}`)}
              aria-current={v.id === product.id ? "page" : undefined}
              className={`w-full grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 items-center py-2.5 px-2 -mx-2 rounded-lg text-left cursor-pointer hover:bg-cream ${v.id === product.id ? "bg-cream" : ""}`}
            >
              <span className="min-w-0">
                <span className="block font-semibold truncate">{v.option ?? v.name}</span>
                <span className="block text-xs text-muted">{v.id}</span>
              </span>
              <span className="text-sm">
                {v.qty} {v.unit}
              </span>
              <StatusChip status={v.status} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
