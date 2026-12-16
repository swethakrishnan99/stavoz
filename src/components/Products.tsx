import { useEffect, useState } from "react";
import { HIGHLIGHT_MS } from "../lib/timing";
import { Check, ChevronRight, Download, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import AddProduct from "./AddProduct";
import Button from "./Button";
import TablePager from "./TablePager";
import RecentlyDeleted from "./RecentlyDeleted";
import { keepVariantsTogether } from "../lib/variants";
import { PAGE_SIZES, pageOf } from "../lib/paging";
import StatusChip from "./StatusChip";
import OrderBadge from "./OrderBadge";
import ProductTile from "./ProductTile";
import { ALL_CATEGORIES, ALL_LOCATIONS, STATUS_FILTERS, matchesStatus } from "../lib/sampleData";
import { matchesProduct } from "../lib/inventory";
import ImportProducts from "./ImportProducts";
import Modal from "./Modal";
import { exportTable, EXPORT_FORMATS , type ExportFormat } from "../lib/exporters";
import { productHeader, productToRow } from "../lib/productCsv";
import { EMPTY_FILTER, fieldsMatch, matchesFieldFilter } from "../lib/customFields";
import { useInventory } from "../state/inventoryContext";
import type { Navigate } from "../types";

/** Status filter value for Recently deleted */
const DELETED = "deleted";


interface ProductsProps {
  newProductId: string | null; // highlighted after adding
  onAddProduct: () => void;
  onNavigate: Navigate;
  onReceive: (productId: string) => void;
  /** Deletes a product (the app offers Undo straight after) */
  onDelete: (productId: string) => void;
  /** Deletes the ticked products together (one Undo brings them all back) */
  onDeleteMany?: (productIds: string[]) => void;
  initialQuery?: string;
  initialLocation?: string;
  initialStatus?: string;
}



export default function Products({ newProductId, onAddProduct, onNavigate, onReceive, onDelete, onDeleteMany, initialQuery = "", initialLocation = ALL_LOCATIONS, initialStatus = "all" }: ProductsProps) {
  const { products, locations, locationNames, orders, business, can, rawProduct, updateProduct, trash } = useInventory();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saved, setSaved] = useState(""); // the product just edited, highlighted for a moment

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(""), HIGHLIGHT_MS);
    return () => clearTimeout(t);
  }, [saved]);
  const canEdit = can("editProducts");
  const editingProduct = editingId ? rawProduct(editingId) : undefined;
  const deletingProduct = deletingId ? rawProduct(deletingId) : undefined;
  const categoryChips = [ALL_CATEGORIES, ...business.categories.filter((c) => products.some((p) => p.cat === c))];
  const total = products.length;
  const [query, setQuery] = useState(initialQuery);
  const [cat, setCat] = useState(ALL_CATEGORIES);
  const [loc, setLoc] = useState(initialLocation);
  const [status, setStatus] = useState(initialStatus);
  const customFields = business.customFields;
  const [fieldId, setFieldId] = useState(""); // custom field to filter by, "" for none
  const [fieldFilter, setFieldFilter] = useState(""); // see matchesFieldFilter
  const filterField = customFields.find((f) => f.id === fieldId);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<string | null>(null); // summary shown after an import

  // Any filter change goes back to page 1
  const filterSetter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  // Status → Recently deleted shows the deleted products in place of the table
  const showingDeleted = status === DELETED;
  const rows = keepVariantsTogether(products).filter(
    (p) =>
      !showingDeleted &&
      (cat === ALL_CATEGORIES || p.cat === cat) &&
      (loc === ALL_LOCATIONS || p.loc === loc) &&
      matchesStatus(p.status, status, !!orders[p.id]) &&
      (matchesProduct(p, query) || fieldsMatch(p, customFields, query)) &&
      (!filterField || matchesFieldFilter(p, filterField, fieldFilter))
  );
  const { current, rows: pageRows } = pageOf(rows, page, pageSize);
  const filtered = rows.length !== total;

  // Ticked products, for deleting several at once; only ones that still exist and match the filters count
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [confirmMany, setConfirmMany] = useState(false);
  const selectable = canEdit && !!onDeleteMany;
  const chosen = rows.filter((r) => ticked.has(r.id));
  const pageAll = pageRows.length > 0 && pageRows.every((r) => ticked.has(r.id));
  const pageSome = pageRows.some((r) => ticked.has(r.id));
  const tick = (id: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const tickPage = () =>
    setTicked((t) => {
      const next = new Set(t);
      for (const r of pageRows) {
        if (pageAll) next.delete(r.id);
        else next.add(r.id);
      }
      return next;
    });

  const [confirmExport, setConfirmExport] = useState(false);

  // The filters that are on, in words, for the export pop-up
  const activeFilters = [
    status !== "all" && ["Status", STATUS_FILTERS.find(([k]) => k === status)?.[1] ?? status],
    cat !== ALL_CATEGORIES && ["Category", cat],
    loc !== ALL_LOCATIONS && ["Location", loc],
    query.trim() && ["Search", `“${query.trim()}”`],
    filterField && [
      filterField.name,
      fieldFilter === EMPTY_FILTER ? "no value" : fieldFilter.trim() ? (filterField.type === "choice" ? fieldFilter : `contains “${fieldFilter.trim()}”`) : "any value",
    ],
  ].filter((f): f is [string, string] => Array.isArray(f));

  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [scope, setScope] = useState("filtered"); // "filtered" | "all", only asked when a filter is on
  const [exporting, setExporting] = useState(false);

  async function runExport() {
    const all = !filtered || scope === "all";
    const list = all ? products : rows;
    const filterText = activeFilters.map(([label, value]) => `${label}: ${value}`).join(" · ");
    setExporting(true);
    try {
      await exportTable(format, all ? "stavoz-products" : "stavoz-products-filtered", {
        title: "Products",
        subtitle: `${business.name} · ${list.length} ${list.length === 1 ? "product" : "products"}${all ? "" : ` · ${filterText}`} · exported ${new Date().toLocaleDateString("en-CA", { dateStyle: "medium" })}`,
        header: productHeader(customFields),
        rows: list.map((p) => productToRow(p, customFields)),
        numeric: [4, 6, 7, 8],
        widths: [12, 30, 14, 16, 10, 10, 11, 10, 10, 22, 18, ...customFields.map(() => 16)],
      });
      setConfirmExport(false);
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-bold leading-tight">Products</h1>
          <p className="mt-1 text-muted text-[15px]">{total} products · {locations.length} locations</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {can("editProducts") && (
            <Button onClick={() => setImporting(true)}>
              <Upload className="w-[18px] h-[18px]" />
              Import
            </Button>
          )}
          <Button onClick={() => { setScope("filtered"); setConfirmExport(true); }} disabled={products.length === 0}>
            <Download className="w-[18px] h-[18px]" />
            Export
          </Button>
          {can("editProducts") && (
            <Button variant="primary" className="px-[18px]" onClick={onAddProduct}>
              <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} />
              Add product
            </Button>
          )}
        </div>
      </header>

      {imported && (
        <p role="status" className="flex items-center gap-2 px-4 py-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          <Check className="w-4 h-4" strokeWidth={2.4} />
          {imported}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 h-11 px-3.5 bg-white border border-input rounded-[10px] flex-[1_1_280px] focus-within:border-ink">
          <Search className="w-[18px] h-[18px] text-muted" aria-hidden="true" />
          <span className="sr-only">Search products</span>
          <input
            type="search"
            value={query}
            onChange={(e) => filterSetter(setQuery)(e.target.value)}
            placeholder={customFields.length ? "Search name, SKU, barcode or fields" : "Search by name, SKU or barcode"}
            className="flex-1 min-w-0 bg-transparent outline-none text-[15px] placeholder:text-muted"
          />
        </label>
        <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
          {categoryChips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => filterSetter(setCat)(c)}
              aria-pressed={cat === c}
              className={`h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
                cat === c ? "bg-navy border-navy text-white" : "bg-cream border-line text-ink hover:bg-line-soft"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted">
          Location
          <select
            value={loc}
            onChange={(e) => filterSetter(setLoc)(e.target.value)}
            className="h-11 px-3 rounded-[10px] border border-input bg-white text-sm text-ink"
          >
            {[ALL_LOCATIONS, ...locationNames].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Status
          <select
            value={status}
            onChange={(e) => filterSetter(setStatus)(e.target.value)}
            className="h-11 px-3 rounded-[10px] border border-input bg-white text-sm text-ink"
          >
            {STATUS_FILTERS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
            {(trash.length > 0 || showingDeleted) && (
              <>
                <option disabled>──────────</option>
                <option value={DELETED}>Recently deleted ({trash.length})</option>
              </>
            )}
          </select>
        </label>
        {customFields.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <label className="flex items-center gap-2">
              Field
              <select
                value={fieldId}
                onChange={(e) => {
                  setFieldId(e.target.value);
                  filterSetter(setFieldFilter)("");
                }}
                className="h-11 px-3 rounded-[10px] border border-input bg-white text-sm text-ink"
              >
                <option value="">Any</option>
                {customFields.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
            {filterField && (filterField.type === "choice" ? (
              <label className="flex items-center gap-2">
                <span className="sr-only">{filterField.name} is</span>
                <select
                  value={fieldFilter}
                  onChange={(e) => filterSetter(setFieldFilter)(e.target.value)}
                  className="h-11 px-3 rounded-[10px] border border-input bg-white text-sm text-ink"
                >
                  <option value="">Any value</option>
                  {(filterField.options ?? []).map((o) => <option key={o}>{o}</option>)}
                  <option value={EMPTY_FILTER}>No value</option>
                </select>
              </label>
            ) : (
              <label className="flex items-center gap-2">
                <span className="sr-only">{filterField.name} contains</span>
                <input
                  type="search"
                  value={fieldFilter === EMPTY_FILTER ? "" : fieldFilter}
                  onChange={(e) => filterSetter(setFieldFilter)(e.target.value)}
                  placeholder={`${filterField.name} contains…`}
                  className="h-11 w-44 px-3 rounded-[10px] border border-input bg-white text-sm text-ink placeholder:text-muted"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      {showingDeleted && <RecentlyDeleted onBack={() => filterSetter(setStatus)("all")} />}
      {!showingDeleted && selectable && chosen.length > 0 && (
        <div role="region" aria-label="Ticked products" className="sticky top-2 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-xl bg-navy text-white text-sm">
          <span className="font-semibold">{chosen.length} ticked</span>
          {chosen.length < rows.length && (
            <button type="button" onClick={() => setTicked(new Set(rows.map((r) => r.id)))} className="underline underline-offset-4 cursor-pointer">
              Tick all {rows.length}
              {filtered ? " that match" : ""}
            </button>
          )}
          <button type="button" onClick={() => setTicked(new Set())} className="underline underline-offset-4 cursor-pointer">
            Clear
          </button>
          <span className="flex-1" />
          <Button className="px-4 text-sm bg-danger! text-white! border-danger! hover:brightness-110" onClick={() => setConfirmMany(true)}>
            <Trash2 className="w-4 h-4" />
            Delete {chosen.length}
          </Button>
        </div>
      )}

      <div hidden={showingDeleted} className="bg-white border border-line rounded-[14px] overflow-hidden">
        <div className="overflow-x-auto">
          {/* Fixed column widths (on the header cells), and the product name gets the rest. On laptop-size screens Category and
              Reorder at step aside (the category chips and the Low/Out status say the same); narrow screens scroll sideways. */}
          <table className="w-full min-w-[860px] table-fixed border-collapse text-sm">
            <thead>
              <tr className="bg-table-head text-left text-muted">
                {selectable && (
                  <th scope="col" className="py-3.5 pl-5 w-12">
                    <input
                      type="checkbox"
                      aria-label={pageAll ? "Untick the products on this page" : "Tick the products on this page"}
                      checked={pageAll}
                      ref={(el) => {
                        if (el) el.indeterminate = pageSome && !pageAll;
                      }}
                      onChange={tickPage}
                      className="w-4 h-4 accent-[#0F1E3D] cursor-pointer align-middle"
                    />
                  </th>
                )}
                <th scope="col" className="py-3.5 px-5 font-semibold">Product</th>
                <th scope="col" className="py-3.5 px-3 font-semibold w-[104px]">SKU</th>
                <th scope="col" className="py-3.5 px-3 font-semibold w-[120px] hidden 2xl:table-cell">Category</th>
                <th scope="col" className="py-3.5 px-3 font-semibold w-[104px]">Location</th>
                <th scope="col" className="py-3.5 px-3 font-semibold text-right w-[92px]">On hand</th>
                <th scope="col" className="py-3.5 px-3 font-semibold text-right whitespace-nowrap w-[96px] hidden 2xl:table-cell">Reorder at</th>
                <th scope="col" className="py-3.5 px-3 font-semibold w-[184px]">Status</th>
                <th scope="col" className="py-3.5 px-5 font-semibold text-right w-[100px]">Value</th>
                {canEdit && (
                  <th scope="col" className="py-3.5 pr-5 font-semibold text-right w-[96px]">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => (
                <tr
                  key={r.id}
                  // the whole row opens the product (the buttons in it do their own thing)
                  onClick={(e) => !(e.target as HTMLElement).closest("button, a, input, select") && onNavigate("product", { id: r.id })}
                  className={`group border-t border-line-soft hover:bg-cream/60 cursor-pointer transition-colors duration-700 ${r.id === newProductId || r.id === saved ? "bg-success-100" : ticked.has(r.id) ? "bg-table-head" : ""}`}
                >
                  {selectable && (
                    <td className="py-3 pl-5 w-10">
                      <input type="checkbox" aria-label={`Tick ${r.name}`} checked={ticked.has(r.id)} onChange={() => tick(r.id)} className="w-4 h-4 accent-[#0F1E3D] cursor-pointer align-middle" />
                    </td>
                  )}
                  <td className="py-2.5 px-5">
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductTile initial={r.initial} tint={r.tint} photo={r.photo} />
                      {/* One line: a long name ends in "…", and shows in full on hover */}
                      <button
                        type="button"
                        onClick={() => onNavigate("product", { id: r.id })}
                        title={r.name}
                        className="inline-flex items-center gap-1 min-w-0 font-semibold text-left text-accent cursor-pointer rounded-sm"
                      >
                        <span className="truncate underline decoration-accent/30 decoration-2 underline-offset-4 group-hover:decoration-accent hover:text-accent-800">{r.name}</span>
                        <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-muted font-mono text-[13px] truncate" title={r.id}>
                    {r.id}
                  </td>
                  <td className="py-2.5 px-3 truncate hidden 2xl:table-cell" title={r.cat}>
                    {r.cat}
                  </td>
                  <td className="py-2.5 px-3 truncate" title={r.loc}>
                    {r.loc}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                    {r.qty} {r.unit}
                  </td>
                  <td className="py-2.5 px-3 text-right text-muted hidden 2xl:table-cell">{r.reorder}</td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      <StatusChip status={r.status} />
                      {orders[r.id] && <OrderBadge order={orders[r.id]} product={r.name} onReceive={() => onReceive(r.id)} onView={() => onNavigate("deliveries")} />}
                    </div>
                  </td>
                  <td className="py-2.5 px-5 text-right whitespace-nowrap">{r.value}</td>
                  {canEdit && (
                    <td className="py-2.5 pr-5 text-right whitespace-nowrap">
                      <button type="button" onClick={() => setEditingId(r.id)} aria-label={`Edit ${r.name}`} className="w-9 h-9 inline-grid place-items-center rounded-lg text-muted hover:bg-cream hover:text-ink cursor-pointer">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => setDeletingId(r.id)} aria-label={`Delete ${r.name}`} className="w-9 h-9 inline-grid place-items-center rounded-lg text-muted hover:bg-danger-100 hover:text-danger cursor-pointer">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="border-t border-line-soft">
                  <td colSpan={(canEdit ? 9 : 8) + (selectable ? 1 : 0)} className="py-10 px-5 text-center text-muted">
                    No products match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePager
          total={rows.length}
          page={current}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          note={filtered ? ` (${total} products in total)` : ""}
        />
      </div>
      {importing && (
        <ImportProducts
          onClose={() => setImporting(false)}
          onDone={(message: string) => {
            setImporting(false);
            setImported(message);
            setPage(1);
          }}
        />
      )}
      {confirmExport && (
        <Modal title="Export products" subtitle="Choose a file type" onClose={() => setConfirmExport(false)} maxWidth="sm:max-w-md">
          <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold mb-2">Format</legend>
              {EXPORT_FORMATS.map((f) => (
                <label key={f.key} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${format === f.key ? "border-ink bg-table-head" : "border-input"}`}>
                  <input type="radio" name="format" value={f.key} checked={format === f.key} onChange={() => setFormat(f.key)} className="mt-1 accent-[#0F1E3D]" />
                  <span>
                    <span className="block font-semibold">
                      {f.label} <span className="font-normal text-muted">({f.ext})</span>
                    </span>
                    <span className="block text-[13px] text-muted">{f.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {filtered && (
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-semibold mb-2">Which products?</legend>
                <ul className="flex flex-wrap gap-2 mb-1">
                  {activeFilters.map(([label, value]) => (
                    <li key={label} className="px-3 py-1.5 rounded-full bg-line-soft text-sm">
                      <span className="text-muted">{label}:</span> <span className="font-semibold">{value}</span>
                    </li>
                  ))}
                </ul>
                {[
                  ["filtered", `Only the ${rows.length} that match these filters`],
                  ["all", `All ${total} products`],
                ].map(([key, label]) => (
                  <label key={key} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer ${scope === key ? "border-ink bg-table-head" : "border-input"}`}>
                    <input type="radio" name="scope" value={key} checked={scope === key} onChange={() => setScope(key)} className="accent-[#0F1E3D]" />
                    <span className="font-semibold">{label}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
            <Button onClick={() => setConfirmExport(false)}>Cancel</Button>
            <Button
              variant="primary"
              className="px-[18px]"
              disabled={exporting || (filtered && scope === "filtered" && rows.length === 0)}
              onClick={runExport}
            >
              {exporting ? "Preparing…" : `Export ${(!filtered || scope === "all" ? total : rows.length)} as ${EXPORT_FORMATS.find((f) => f.key === format)?.label}`}
            </Button>
          </div>
        </Modal>
      )}
      {editingProduct && (
        <AddProduct
          product={editingProduct}
          onClose={() => setEditingId(null)}
          onDelete={(id) => {
            setEditingId(null);
            onDelete(id);
          }}
          onSave={(id, changes) => {
            updateProduct(id, changes);
            setEditingId(null);
            setSaved(id);
          }}
        />
      )}
      {confirmMany && chosen.length > 0 && (
        <Modal title={`Delete ${chosen.length} ${chosen.length === 1 ? "product" : "products"}?`} subtitle="You can undo this straight after" onClose={() => setConfirmMany(false)} maxWidth="sm:max-w-md">
          <div className="px-5 py-5 text-[15px] flex flex-col gap-3">
            <p>
              {chosen
                .slice(0, 5)
                .map((p) => p.name)
                .join(", ")}
              {chosen.length > 5 && ` and ${chosen.length - 5} more`}.
            </p>
            <p className="text-muted">They move to Recently deleted (in the Status filter) for 30 days. Their stock history stays, and you'll see an Undo button right after.</p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft">
            <Button onClick={() => setConfirmMany(false)}>Cancel</Button>
            <Button
              className="bg-danger! text-white! border-danger! hover:brightness-110"
              onClick={() => {
                setConfirmMany(false);
                onDeleteMany!(chosen.map((p) => p.id));
                setTicked(new Set());
              }}
            >
              Delete {chosen.length} {chosen.length === 1 ? "product" : "products"}
            </Button>
          </div>
        </Modal>
      )}
      {deletingProduct && (
        <Modal title={`Delete ${deletingProduct.name}?`} subtitle="You can undo this straight after" onClose={() => setDeletingId(null)} maxWidth="sm:max-w-md">
          <p className="px-5 py-5 text-[15px]">
            It moves to Recently deleted (in the Status filter) for 30 days. Its stock history stays, and you'll see an Undo button right after.
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft">
            <Button onClick={() => setDeletingId(null)}>Cancel</Button>
            <Button
              className="bg-danger! text-white! border-danger! hover:brightness-110"
              onClick={() => {
                setDeletingId(null);
                onDelete(deletingProduct.id);
              }}
            >
              Delete product
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
