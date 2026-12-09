import { useMemo, useState, type ChangeEvent } from "react";
import { FileSpreadsheet, AlertTriangle } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import { downloadCsv, parseCsv } from "../lib/csv";
import { readSpreadsheet } from "../lib/exporters";
import { productHeader, readProductRows } from "../lib/productCsv";
import { planImport } from "../lib/importChanges";
import { fromOtherApps, SHOPIFY_FILE, SOURCE_NAMES, type FileSource } from "../lib/otherApps";
import { useInventory } from "../state/inventoryContext";
import type { ImportError, ImportRow } from "../types";
import { productLimitMessage } from "../lib/plans";
import { usePlan } from "../state/planContext";

const TEMPLATE_ROWS = [
  ["", "Rye flour, 5 kg", "Ingredients", "Pantry", "8", "bags", "4", "11.50", "", "Prairie Mills", ""],
  ["", "Cupcake liners, 500", "Packaging", "Storage room", "3", "packs", "2", "6.25", "", "PackRight", ""],
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Upload a spreadsheet of products, check it, then add or update them in one go. */
export default function ImportProducts({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const { products, locationNames, importProducts, business } = useInventory();
  const planInfo = usePlan();
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<{ rows: ImportRow[]; errors: ImportError[]; source?: FileSource; skipped?: number } | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set()); // SKUs unticked: left as they are

  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setKeep(new Set());
    try {
      let table: string[][];
      if (/\.csv$/i.test(file.name)) table = parseCsv(await file.text());
      else if (/\.xlsx$/i.test(file.name)) table = await readSpreadsheet(file);
      else if (/\.xls$/i.test(file.name)) {
        throw new Error("This is an old Excel file (.xls). Open it in Excel and save it as .xlsx, or as CSV.");
      } else throw new Error("Choose an Excel (.xlsx) or CSV file.");
      // A file exported from QuickBooks is read as it is
      const converted = fromOtherApps(table, locationNames[0] ?? "Main", new Set(products.map((p) => p.id)));
      setResult({ ...readProductRows(converted.table, products, locationNames, business.categories, business.customFields), source: converted.source, skipped: converted.skipped });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setResult({ rows: [], errors: [{ line: 0, message: message.startsWith("This is") || message.startsWith("Choose") || message === SHOPIFY_FILE ? message : "That file couldn't be read. Check it's a valid Excel (.xlsx) or CSV file." }] });
    }
  }

  const all = result?.rows;
  const preview = useMemo(() => planImport(all ?? [], products, business.customFields), [all, products, business.customFields]);
  const rows = [...preview.added, ...preview.changed.filter((c) => !keep.has(c.row.product.id)).map((c) => c.row)];
  const added = preview.added.length;
  const updated = rows.length - added;
  const newLocations = [...new Set(rows.filter((r) => r.newLocation).map((r) => r.product.loc))];
  const toggle = (sku: string) =>
    setKeep((k) => {
      const next = new Set(k);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });

  const full = productLimitMessage(planInfo.pro, planInfo.limits.products, products.length, added);

  function confirm() {
    if (full) return;
    importProducts(rows);
    const parts: string[] = [];
    if (added) parts.push(`added ${plural(added, "product")}`);
    if (updated) parts.push(`updated ${updated}`);
    onDone(`Imported ${fileName}: ${parts.join(" and ")}.`);
  }

  return (
    <Modal title="Import products" subtitle="From Excel (.xlsx) or CSV" onClose={onClose}>
      <div className="overflow-y-auto px-5 py-5 flex flex-col gap-4 text-sm">
        <p className="text-muted leading-relaxed">
          Use an Excel (.xlsx) or CSV file with the columns <strong className="text-ink">Name, Category, Location, On hand</strong> and{" "}
          <strong className="text-ink">Unit</strong>. SKU, Reorder at, Unit cost, Price, Supplier and Barcode are optional
          {business.customFields.length > 0 && <>, and so are columns for your custom fields ({business.customFields.map((f) => f.name).join(", ")})</>}. A row with an
          existing SKU updates that product, and you'll see every change before anything is saved; other rows add new products. Products → Export gives you a file in this format.
        </p>
        <p className="text-muted leading-relaxed">
          <strong className="text-ink">Changing just a few details?</strong> A file with only <strong className="text-ink">SKU</strong> and the columns to change
          (for example SKU and Unit cost) works too. Everything else stays as it is, and empty cells are left alone.
        </p>
        <p className="text-muted leading-relaxed">
          <strong className="text-ink">Moving from QuickBooks?</strong> Upload the products file you exported from it as it is.
          New products go to {locationNames[0] ?? "your first location"}, counted in pcs, and you can change either afterwards.{" "}
          <strong className="text-ink">Selling on Shopify?</strong> Connect your store in Settings → Connected apps → Shopify and choose Import products there instead: it brings in your stock too.
        </p>
        <button
          type="button"
          onClick={() => downloadCsv("stavoz-import-template.csv", productHeader(business.customFields), TEMPLATE_ROWS.map((r) => [...r, ...business.customFields.map(() => "")]))}
          className="self-start text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer min-h-11"
        >
          Download a template
        </button>

        <label className="flex flex-col items-center justify-center gap-2 min-h-[120px] px-4 py-5 rounded-xl border-2 border-dashed border-input bg-table-head text-center cursor-pointer hover:border-ink focus-within:border-ink">
          <FileSpreadsheet className="w-7 h-7 text-navy-700" aria-hidden="true" />
          <span className="font-semibold text-[15px]">{fileName || "Choose an Excel or CSV file"}</span>
          <span className="text-[13px] text-muted">{fileName ? "Choose a different file" : "From your computer or phone"}</span>
          <input type="file" accept=".xlsx,.csv,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={chooseFile} className="sr-only" />
        </label>

        {result && (
          <div aria-live="polite" className="flex flex-col gap-3">
            {(rows.length > 0 || preview.changed.length > 0 || preview.same > 0) && (
              <div className="p-3.5 rounded-xl bg-success-100 text-success font-semibold">
                {result.source && result.source !== "stavoz" && <span className="block font-normal mb-1">Read as a {SOURCE_NAMES[result.source]} export.</span>}
                {rows.length ? "Ready: " : "Nothing to import. "}
                {added > 0 && `${plural(added, "new product")}`}
                {added > 0 && updated > 0 && " and "}
                {updated > 0 && `${updated} to update`}
                {preview.same > 0 && <span className="block font-normal mt-1">{plural(preview.same, "product")} already up to date, left as {preview.same === 1 ? "it is" : "they are"}.</span>}
                {keep.size > 0 && <span className="block font-normal mt-1">{plural(keep.size, "product")} unticked, left as {keep.size === 1 ? "it is" : "they are"}.</span>}
                {newLocations.length > 0 && (
                  <span className="block font-normal mt-1">
                    New {newLocations.length === 1 ? "location" : "locations"} will be added: {newLocations.join(", ")}
                  </span>
                )}
                {!!result.skipped && result.source === "quickbooks" && (
                  <span className="block font-normal mt-1">{plural(result.skipped, "service")} left out: services have no stock to count.</span>
                )}
              </div>
            )}
            {preview.changed.length > 0 && (
              <section aria-labelledby="changes-h" className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 id="changes-h" className="font-semibold text-ink text-[15px]">
                    Check the changes
                  </h3>
                  <button
                    type="button"
                    onClick={() => setKeep(keep.size ? new Set() : new Set(preview.changed.map((c) => c.row.product.id)))}
                    className="text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer min-h-11"
                  >
                    {keep.size ? "Tick all" : "Untick all"}
                  </button>
                </div>
                <p className="text-muted">Untick any product you don't want changed. Changes to on hand are saved in each product's history as a count correction.</p>
                <ul className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1" aria-label="Products the file changes">
                  {preview.changed.map(({ row, before, changes }) => {
                    const sku = row.product.id;
                    const on = !keep.has(sku);
                    return (
                      <li key={sku} className={`rounded-xl border p-3 ${on ? "border-line bg-white" : "border-line-soft bg-table-head opacity-70"}`}>
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input type="checkbox" checked={on} onChange={() => toggle(sku)} className="mt-1 w-4 h-4 accent-accent shrink-0" aria-label={`Update ${before.name}`} />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-ink">
                              {before.name} <span className="font-normal text-muted">· {sku}</span>
                            </span>
                            <span className="mt-1 flex flex-col gap-0.5">
                              {changes.map((c) => (
                                <span key={c.label} className="text-[13px] text-ink/85 break-words">
                                  <span className="text-muted">{c.label}:</span> <span className={on ? "line-through text-muted" : ""}>{c.from}</span> → <strong className={on ? "" : "font-normal"}>{c.to}</strong>
                                </span>
                              ))}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {result.errors.length > 0 && (
              <div className="p-3.5 rounded-xl bg-warning-100 text-warning">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  {rows.length || preview.changed.length || preview.same ? `${plural(result.errors.length, "row")} will be skipped` : "Nothing can be imported"}
                </div>
                <ul className="mt-2 flex flex-col gap-1 list-disc pl-5">
                  {result.errors.slice(0, 8).map((er) => (
                    <li key={er.line}>{er.line > 0 && result.source === "stavoz" ? `Row ${er.line}: ${er.message}` : er.message}</li>
                  ))}
                  {result.errors.length > 8 && <li>…and {result.errors.length - 8} more</li>}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {full && rows.length > 0 && (
        <p role="alert" className="mx-5 mb-3 text-sm font-semibold text-danger">
          {full}
        </p>
      )}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" className="px-[18px]" disabled={rows.length === 0 || !!full} onClick={confirm}>
          {rows.length ? `Import ${plural(rows.length, "product")}` : "Import"}
        </Button>
      </div>
    </Modal>
  );
}
