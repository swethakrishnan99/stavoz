import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import ProductTile from "./ProductTile";
import { useInventory } from "../state/inventoryContext";
import { daysLeft, KEEP_DELETED_DAYS } from "../lib/trash";
import { shortDate } from "../lib/dates";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** Products → Recently deleted: put deleted products back within 30 days, or remove them for good */
export default function RecentlyDeleted({ onClose }: { onClose: () => void }) {
  const { trash, restoreDeleted, deleteForever, can } = useInventory();
  const canEdit = can("editProducts");
  const [note, setNote] = useState("");
  const [sure, setSure] = useState<string | "all" | null>(null); // which "Delete forever" is waiting for a second click

  function restore(id: string) {
    const r = restoreDeleted(id);
    if (r)
      setNote(
        r.newSku
          ? `${r.name} is back, as ${r.newSku}: its old SKU is used by another product now.`
          : `${r.name} is back in your products.`,
      );
    setSure(null);
  }
  function restoreAll() {
    const ids = trash.map((d) => d.product.id);
    const renamed = ids
      .map((id) => restoreDeleted(id))
      .filter((r) => r?.newSku);
    setNote(
      `${plural(ids.length, "product")} back in your products.${renamed.length ? ` ${plural(renamed.length, "product")} got a new SKU, because the old one is used now.` : ""}`,
    );
  }
  function forget(ids: string[]) {
    deleteForever(ids);
    setNote(
      ids.length === 1
        ? "Deleted for good."
        : `${plural(ids.length, "product")} deleted for good.`,
    );
    setSure(null);
  }

  return (
    <Modal
      title="Recently deleted"
      subtitle={`Deleted products stay here for ${KEEP_DELETED_DAYS} days, then they go for good`}
      onClose={onClose}
      maxWidth="sm:max-w-2xl"
    >
      <div className="overflow-y-auto px-5 py-4 flex flex-col gap-3">
        {note && (
          <p
            role="status"
            className="px-3 py-2 rounded-lg bg-success-100 text-success text-sm font-semibold"
          >
            {note}
          </p>
        )}
        {trash.length === 0 ? (
          <p className="py-8 text-center text-muted">
            Nothing deleted in the last {KEEP_DELETED_DAYS} days.
          </p>
        ) : (
          <ul
            className="divide-y divide-line-soft"
            aria-label="Deleted products"
          >
            {trash.map((d) => {
              const p = d.product;
              const left = daysLeft(d);
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <ProductTile
                    initial={p.initial}
                    tint={p.tint}
                    photo={p.photo}
                  />
                  <div className="flex-1 min-w-[180px]">
                    <p className="font-semibold">{p.name}</p>
                    <p className="text-[13px] text-muted">
                      {p.id} · {p.qty} {p.unit} · deleted{" "}
                      {shortDate(d.deletedAt.slice(0, 10))}
                      {d.by && ` by ${d.by}`} ·{" "}
                      {left === 0
                        ? "goes today"
                        : `${plural(left, "day")} left`}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button
                        className="px-3 text-sm"
                        onClick={() => restore(p.id)}
                        aria-label={`Restore ${p.name}`}
                      >
                        <RotateCcw className="w-4 h-4" />
                        Restore
                      </Button>
                      <Button
                        className={`px-3 text-sm ${sure === p.id ? "bg-danger! text-white! border-danger!" : "text-danger!"}`}
                        onClick={() =>
                          sure === p.id ? forget([p.id]) : setSure(p.id)
                        }
                        aria-label={
                          sure === p.id
                            ? `Yes, delete ${p.name} for good`
                            : `Delete ${p.name} for good`
                        }
                      >
                        <Trash2 className="w-4 h-4" />
                        {sure === p.id ? "Sure? Delete" : "Delete forever"}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {canEdit && trash.length > 1 && (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3 px-5 py-4 border-t border-line-soft">
          <>
            <Button className="px-4 text-sm" onClick={restoreAll}>
              <RotateCcw className="w-4 h-4" />
              Restore all {trash.length}
            </Button>
            <Button
              className={`px-4 text-sm ${sure === "all" ? "bg-danger! text-white! border-danger!" : "text-danger!"}`}
              onClick={() =>
                sure === "all"
                  ? forget(trash.map((d) => d.product.id))
                  : setSure("all")
              }
            >
              <Trash2 className="w-4 h-4" />
              {sure === "all"
                ? `Sure? Delete all ${trash.length} for good`
                : "Empty"}
            </Button>
          </>
        </div>
      )}
    </Modal>
  );
}
