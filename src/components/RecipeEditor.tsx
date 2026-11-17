import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import { checkRecipe } from "../lib/recipes";
import type { Product, Recipe } from "../types";

const inputClass =
  "h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";

interface RecipeEditorProps {
  product: Product;
  products: Product[];
  onSave: (recipe: Recipe | undefined) => void;
  onClose: () => void;
}

type Row = { productId: string; qty: string };

/** Add or change what one batch of a product uses */
export default function RecipeEditor({ product, products, onSave, onClose }: RecipeEditorProps) {
  const [makes, setMakes] = useState(String(product.recipe?.makes ?? ""));
  const [rows, setRows] = useState<Row[]>(product.recipe?.lines.map((l) => ({ productId: l.productId, qty: String(l.qty) })) ?? [{ productId: "", qty: "" }]);
  const [error, setError] = useState("");
  const choices = products.filter((p) => p.id !== product.id).sort((a, b) => a.name.localeCompare(b.name));
  const setRow = (i: number, changes: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...changes } : r)));

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const recipe: Recipe = { makes: Number(makes), lines: rows.map((r) => ({ productId: r.productId, qty: Number(r.qty) })) };
    const problem = checkRecipe(recipe, product.id);
    if (problem) return setError(problem);
    onSave(recipe);
  }

  return (
    <Modal title={product.recipe ? `Recipe for ${product.name}` : `Add a recipe for ${product.name}`} subtitle="Making a batch takes these out of stock" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="px-5 py-5 flex flex-col gap-5">
          <label className="flex flex-col gap-2 text-sm font-semibold">
            One batch makes
            <span className="flex items-center gap-3">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={makes}
                onChange={(e) => setMakes(e.target.value)}
                className={`${inputClass} max-w-[140px]`}
                autoFocus
              />
              <span className="font-normal text-muted">{product.unit}</span>
            </span>
          </label>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-semibold mb-2">Ingredients for one batch</legend>
            {rows.map((r, i) => {
              const unit = products.find((p) => p.id === r.productId)?.unit;
              return (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_96px_auto] sm:grid-cols-[minmax(0,1fr)_110px_70px_auto] gap-2 items-center">
                  <select aria-label={`Ingredient ${i + 1}`} value={r.productId} onChange={(e) => setRow(i, { productId: e.target.value })} className={inputClass}>
                    <option value="">Choose a product</option>
                    {choices.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={`Amount of ingredient ${i + 1}`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Amount"
                    value={r.qty}
                    onChange={(e) => setRow(i, { qty: e.target.value })}
                    className={inputClass}
                  />
                  <span className="hidden sm:block text-sm text-muted truncate">{unit ?? ""}</span>
                  <button
                    type="button"
                    onClick={() => setRows((list) => list.filter((_, j) => j !== i))}
                    aria-label={`Remove ingredient ${i + 1}`}
                    disabled={rows.length === 1}
                    className="w-10 h-10 grid place-items-center rounded-lg text-muted hover:bg-cream hover:text-ink disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="w-[18px] h-[18px]" />
                  </button>
                </div>
              );
            })}
            <p className="text-[13px] text-muted">Amounts are in each product's own unit, so half a 20 kg bag of flour is 0.5.</p>
            <div>
              <Button className="px-4 text-sm" onClick={() => setRows((list) => [...list, { productId: "", qty: "" }])}>
                <Plus className="w-4 h-4" />
                Add ingredient
              </Button>
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          {product.recipe && (
            <button type="button" onClick={() => onSave(undefined)} className="sm:mr-auto min-h-11 text-sm font-semibold text-danger cursor-pointer">
              Remove recipe
            </button>
          )}
          <div className="flex flex-col-reverse sm:flex-row gap-3 sm:ml-auto">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" className="px-[18px]">
              Save recipe
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
