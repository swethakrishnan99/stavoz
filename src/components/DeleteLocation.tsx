import { useState } from "react";
import Modal from "./Modal";
import Button from "./Button";
import type { LocationSummary } from "../types";

interface DeleteLocationProps {
  location: LocationSummary;
  others: string[]; // the other locations, to move anything still here
  onDelete: (moveTo?: string) => void;
  onClose: () => void;
}

/** Deletes a location. If products are still there, they move to another location first. */
export default function DeleteLocation({ location, others, onDelete, onClose }: DeleteLocationProps) {
  const [moveTo, setMoveTo] = useState(others[0] ?? "");
  const hasStock = location.products > 0;
  const blocked = hasStock && others.length === 0;

  return (
    <Modal title={`Delete ${location.name}?`} subtitle="Its stock history stays" onClose={onClose} maxWidth="sm:max-w-md">
      <div className="px-5 py-5 flex flex-col gap-4 text-[15px]">
        {blocked ? (
          <p>
            {location.name} has {location.products} {location.products === 1 ? "product" : "products"} and it's your only location. Add another location first, so they
            have somewhere to go.
          </p>
        ) : hasStock ? (
          <>
            <p>
              {location.name} still has {location.products} {location.products === 1 ? "product" : "products"}. Choose where to move {location.products === 1 ? "it" : "them"}.
            </p>
            <label className="flex flex-col gap-2 text-sm font-semibold">
              Move products to
              <select
                value={moveTo}
                onChange={(e) => setMoveTo(e.target.value)}
                className="h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal outline-none focus:border-ink"
              >
                {others.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <p>Nothing is stored here, so nothing else changes.</p>
        )}
      </div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft">
        <Button onClick={onClose}>Cancel</Button>
        {!blocked && (
          <Button className="bg-danger! text-white! border-danger! hover:brightness-110" onClick={() => onDelete(hasStock ? moveTo : undefined)}>
            {hasStock ? "Move products and delete" : "Delete location"}
          </Button>
        )}
      </div>
    </Modal>
  );
}
