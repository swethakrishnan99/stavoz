import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import Button from "./Button";
import { StepButton } from "./MovementControls";
import { planBatch } from "../lib/recipes";
import { money } from "../lib/sampleData";
import type { Product, Recipe } from "../types";

interface RecipeCardProps {
  product: Product & { recipe: Recipe };
  products: Product[];
  canEdit: boolean;
  onEdit: () => void;
  onMake: (batches: number) => void;
}

const amount = (n: number) => n.toLocaleString("en-CA", { maximumFractionDigits: 3 });

/** The recipe on a product's page: what a batch uses and costs, and making batches */
export default function RecipeCard({ product, products, canEdit, onEdit, onMake }: RecipeCardProps) {
  const [batches, setBatches] = useState(1);
  const plan = planBatch(product.recipe, products, batches);
  const one = planBatch(product.recipe, products, 1);

  return (
    <section aria-labelledby="rec-h" className="bg-card border border-line rounded-[14px] p-5">
      <div className="box-head flex justify-between items-center gap-3">
        <div>
          <h2 id="rec-h" className="text-lg font-bold">
            Recipe
          </h2>
          <p className="text-[13px] text-muted">
            One batch makes {amount(product.recipe.makes)} {product.unit} · {money(one.costEach)} each in ingredients
          </p>
        </div>
        {canEdit && (
          <Button className="px-3.5 text-sm" onClick={onEdit}>
            Edit recipe
          </Button>
        )}
      </div>

      <div className="overflow-x-auto -mx-5 px-5">
        <table className="w-full min-w-[420px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-muted">
              <th scope="col" className="py-2 font-semibold">
                Ingredient
              </th>
              <th scope="col" className="py-2 px-3 font-semibold text-right">
                {batches === 1 ? "Uses" : `Uses for ${batches}`}
              </th>
              <th scope="col" className="py-2 font-semibold text-right">
                On hand
              </th>
            </tr>
          </thead>
          <tbody>
            {plan.lines.map((l) => (
              <tr key={l.productId} className="border-t border-line-soft">
                <td className="py-2.5 font-semibold">{l.name}</td>
                <td className="py-2.5 px-3 text-right">
                  {amount(l.needed)} {l.unit}
                </td>
                <td className={`py-2.5 text-right ${l.short > 0 ? "text-danger font-semibold" : "text-muted"}`}>
                  {amount(l.onHand)} {l.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {plan.missing.length > 0 && (
        <p className="mt-3 flex items-start gap-2 text-sm text-danger">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Not enough {plan.missing.map((l) => `${l.name} (short ${amount(l.short)} ${l.unit})`).join(", ")}. You can still record it; those
            will go down to 0.
          </span>
        </p>
      )}

      <div className="mt-4 pt-4 border-t border-line-soft flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">Batches</span>
        <div className="flex items-center gap-3">
          <StepButton dir="down" onClick={() => setBatches((n) => Math.max(1, n - 1))} />
          <span className="min-w-8 text-center text-lg font-bold" aria-live="polite" aria-label={`${batches} batches`}>
            {batches}
          </span>
          <StepButton dir="up" onClick={() => setBatches((n) => n + 1)} />
        </div>
        <span className="text-sm text-muted">{money(plan.cost)} in ingredients</span>
        <Button
          variant="primary"
          className="px-[18px] sm:ml-auto"
          onClick={() => {
            onMake(batches);
            setBatches(1);
          }}
        >
          Make {amount(plan.makes)} {product.unit}
        </Button>
      </div>
    </section>
  );
}
