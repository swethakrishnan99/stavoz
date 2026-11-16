import { useState, type FormEvent } from "react";
import Modal from "./Modal";
import Button from "./Button";
import { groupName, parseOptions } from "../lib/variants";
import type { Product } from "../types";

const inputClass =
  "h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";

/** Adds sizes, colours or flavours of a product. The first time, it also names the product's own option. */
export default function VariantsDialog({ product, onSave, onClose }: { product: Product; onSave: (options: string[], baseOption?: string) => void; onClose: () => void }) {
  const first = !product.groupId;
  const [own, setOwn] = useState("");
  const [others, setOthers] = useState("");
  const [error, setError] = useState("");
  const name = groupName(product);

  function submit(e: FormEvent) {
    e.preventDefault();
    const options = parseOptions(others);
    if (first && !own.trim()) return setError(`Enter which size or colour this ${name} is.`);
    if (options.length === 0) return setError("Enter at least one new size or colour.");
    onSave(options, first ? own.trim() : undefined);
  }

  return (
    <Modal title={first ? `Sizes or colours of ${name}` : `Add to ${name}`} subtitle="Each one gets its own SKU and stock" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="px-5 py-5 flex flex-col gap-5">
          {first && (
            <label className="flex flex-col gap-2 text-sm font-semibold">
              This one is
              <input value={own} onChange={(e) => setOwn(e.target.value)} placeholder="e.g. Small, Red, 8 in" className={inputClass} autoFocus />
              <span className="font-normal text-muted">It becomes "{name}, {own.trim() || "…"}".</span>
            </label>
          )}
          <label className="flex flex-col gap-2 text-sm font-semibold">
            {first ? "Other sizes or colours" : "New sizes or colours"}
            <input value={others} onChange={(e) => setOthers(e.target.value)} placeholder="e.g. Medium, Large" className={inputClass} autoFocus={!first} />
            <span className="font-normal text-muted">Separate them with commas. They copy this product's details and start with no stock.</span>
          </label>
          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" className="px-[18px]">
            Add variants
          </Button>
        </div>
      </form>
    </Modal>
  );
}
