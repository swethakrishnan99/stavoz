import { useState } from "react";
import { MapPin, Plus, ChevronRight, Check, Pencil, Trash2 } from "lucide-react";
import DeleteLocation from "./DeleteLocation";
import CountUp from "./CountUp";
import type { LocationSummary } from "../types";
import Button from "./Button";
import PageHeader from "./PageHeader";
import StatusChip from "./StatusChip";
import AddLocation from "./AddLocation";
import { useInventory } from "../state/inventoryContext";
import { dayLabel } from "../lib/dates";

const counted = (iso: string) => {
  const d = dayLabel(iso);
  return d === "Today" || d === "Yesterday" ? d.toLowerCase() : d;
};

export default function Locations({ onOpenLocation }: { onOpenLocation: (location: string) => void }) {
  const { locations, addLocation, updateLocation, removeLocation, can } = useInventory();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<LocationSummary | null>(null);
  const [deleting, setDeleting] = useState<LocationSummary | null>(null);
  const [added, setAdded] = useState<string | null>(null); // name of the location just added (or changed), highlighted below
  const [notice, setNotice] = useState("");
  const total = locations.reduce((n, l) => n + l.products, 0);

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
      <PageHeader title="Locations" subtitle={`${locations.length} locations · ${total} products`}>
        {can("editProducts") && (
          <Button variant="primary" className="px-[18px]" onClick={() => setAdding(true)}>
            <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} />
            Add location
          </Button>
        )}
      </PageHeader>

      {notice && (
        <p role="status" className="flex items-center gap-2 px-4 py-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          <Check className="w-4 h-4" strokeWidth={2.4} />
          {notice}
        </p>
      )}

      <div className="anim-stagger grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
        {locations.map((l, i) => (
          <section
            key={l.name}
            aria-labelledby={`loc-${i}`}
            className={`dash-lift bg-card border rounded-[18px] p-5 flex flex-col gap-4 ${l.name === added ? "border-success ring-2 ring-success-100" : "border-line"}`}
          >
            <div className="box-head mb-0! flex items-start gap-3">
              <span className="w-11 h-11 shrink-0 rounded-xl bg-white text-navy-700 flex items-center justify-center">
                <MapPin className="w-5 h-5" />
              </span>
              <div className="flex-1 min-w-0">
                <h2 id={`loc-${i}`} className="text-lg font-bold">{l.name}</h2>
                <p className="text-[13px] text-muted">{l.kind}</p>
              </div>
              {can("editProducts") && (
                <div className="flex gap-1 -mr-2 -mt-1">
                  <button type="button" onClick={() => setEditing(l)} aria-label={`Edit ${l.name}`} className="w-9 h-9 grid place-items-center rounded-lg text-muted hover:bg-cream hover:text-ink cursor-pointer">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setDeleting(l)} aria-label={`Delete ${l.name}`} className="w-9 h-9 grid place-items-center rounded-lg text-muted hover:bg-cream hover:text-danger cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[13px] text-muted">Products</dt>
                <dd className="font-display text-2xl font-bold">
                  <CountUp value={l.products} />
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Stock value</dt>
                <dd className="font-display text-2xl font-bold">
                  <CountUp value={l.value} />
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-2">
              {l.low > 0 && <StatusChip status="low" label={`${l.low} low`} />}
              {l.out > 0 && <StatusChip status="out" label={`${l.out} out`} />}
              {l.low === 0 && l.out === 0 && <StatusChip status="ok" label="All stocked" />}
              <span className="text-[13px] text-muted ml-auto">{l.lastCount ? `Last counted ${counted(l.lastCount)}` : "Not counted yet"}</span>
            </div>

            <button
              type="button"
              onClick={() => onOpenLocation(l.name)}
              className="mt-auto flex items-center justify-between min-h-11 px-4 rounded-[10px] border border-input bg-white text-[15px] font-semibold hover:bg-line-soft cursor-pointer"
            >
              View products
              <ChevronRight className="w-[18px] h-[18px]" />
            </button>
          </section>
        ))}
      </div>
      {adding && (
        <AddLocation
          onClose={() => setAdding(false)}
          onAdd={(loc) => {
            addLocation(loc);
            setAdding(false);
            setAdded(loc.name);
            setNotice(`Added ${loc.name}. Choose it when you add a product or filter by location.`);
          }}
        />
      )}
      {editing && (
        <AddLocation
          location={editing}
          onClose={() => setEditing(null)}
          onAdd={(changes) => {
            updateLocation(editing.name, changes);
            setEditing(null);
            setAdded(changes.name);
            setNotice(changes.name === editing.name ? `Saved ${changes.name}.` : `Renamed ${editing.name} to ${changes.name}. Its products and history moved with it.`);
          }}
        />
      )}
      {deleting && (
        <DeleteLocation
          location={deleting}
          others={locations.filter((l) => l.name !== deleting.name).map((l) => l.name)}
          onClose={() => setDeleting(null)}
          onDelete={(moveTo) => {
            removeLocation(deleting.name, moveTo);
            setDeleting(null);
            setAdded(moveTo ?? null);
            setNotice(moveTo ? `Deleted ${deleting.name}. Its products are now in ${moveTo}.` : `Deleted ${deleting.name}.`);
          }}
        />
      )}
    </main>
  );
}
