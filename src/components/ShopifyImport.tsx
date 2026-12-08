import { useState } from "react";
import { Download } from "lucide-react";
import Button from "./Button";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { shopifyProducts } from "../lib/shopifyApi";
import { planShopifyImport, productsAmong, type ShopifyImportPlan } from "../lib/shopifyImport";
import { photosFor } from "../lib/photo";
import { productLimitMessage } from "../lib/plans";
import { usePlan } from "../state/planContext";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Shopify card, connected: bring the store's products into Stavoz, with a look before anything changes */
export default function ShopifyImport({ businessId }: { businessId: string }) {
  const { products, locationNames, business, importProducts } = useInventory();
  const billing = usePlan();
  const auth = useAuth();
  const [plan, setPlan] = useState<ShopifyImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function look() {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const token = await auth.accessToken();
      if (!token) throw new Error("Sign in again to continue.");
      const items = await shopifyProducts(businessId, token);
      setPlan(planShopifyImport(items, products, business.categories, locationNames));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const full = plan ? productLimitMessage(billing.pro, billing.limits.products, products.length, plan.added.length) : null;

  const [adding, setAdding] = useState(false);
  async function confirm() {
    if (!plan || full) return;
    // Their Shopify pictures, for products without a photo; any that can't be had are skipped
    const wanted = Object.keys(plan.pictures).length;
    let photos: Record<string, string> = {};
    if (wanted) {
      setAdding(true);
      photos = await photosFor(plan.pictures);
      setAdding(false);
    }
    // Already linked, without a photo: only their picture changes
    const pictureRows = plan.pictureOnly.filter((p) => photos[p.id]).map((p, i) => ({ line: plan.rows.length + i + 1, product: p, isNew: false, newLocation: false }));
    importProducts([...plan.rows, ...pictureRows].map((r) => (photos[r.product.id] ? { ...r, product: { ...r.product, photo: photos[r.product.id] } } : r)));
    const parts = [plan.added.length && `added ${plural(plan.added.length, "product")}`, plan.linked.length && `linked ${plural(plan.linked.length, "product")} you already had`].filter(Boolean);
    if (!parts.length) {
      setDone(`Done: ${plural(Object.keys(photos).length, "picture")} added from Shopify.`);
      setPlan(null);
      return;
    }
    const got = Object.keys(photos).length;
    const pictures = wanted ? ` ${got === wanted ? `${plural(got, "picture")} came with them.` : `${got} of ${plural(wanted, "picture")} came with them.`}` : "";
    setDone(`Done: ${parts.join(" and ")}. Their stock and orders now follow Shopify.${pictures}`);
    setPlan(null);
  }

  const nothing = plan && !plan.rows.length && !plan.pictureOnly.length;
  const groups = plan ? productsAmong(plan.added) : 0;
  return (
    <div className="rounded-xl border border-line p-4 flex flex-col gap-3">
      <div>
        <p className="font-semibold">Import products from Shopify</p>
        <p className="text-sm text-muted">Adds your Shopify products to Stavoz with their stock, price and cost. Products you already have here (same SKU or barcode) are linked, and keep the stock Stavoz has.</p>
      </div>
      {plan && (
        <div role="status" className="text-sm flex flex-col gap-2">
          {nothing ? (
            <p className="font-semibold">Nothing new to import. {plan.already ? `All ${plural(plan.already, "Shopify item")} already follow Stavoz.` : "Your Shopify store has no products yet."}</p>
          ) : (
            <ul className="list-disc pl-5 flex flex-col gap-1">
              {!!plan.added.length && (
                <li>
                  <strong>{plural(groups, "new product")}</strong>
                  {groups < plan.added.length && ` (${plan.added.length} with their sizes)`} will be added
                  {plan.added.length <= 6 && `: ${plan.added.map((p) => p.name).join(", ")}`}
                </li>
              )}
              {!!plan.linked.length && (
                <li>
                  <strong>{plural(plan.linked.length, "product")}</strong> you already have will be linked: {plan.linked.slice(0, 6).map((l) => `${l.product.name} (by ${l.by})`).join(", ")}
                  {plan.linked.length > 6 && ", …"}
                </li>
              )}
              {!!plan.already && <li>{plural(plan.already, "item")} already linked, left as they are</li>}
              {!!plan.pictureOnly.length && <li>{plural(plan.pictureOnly.length, "linked product")} without a photo will get {plan.pictureOnly.length === 1 ? "its" : "their"} Shopify picture</li>}
            </ul>
          )}
          {!!plan.untracked.length && (
            <p className="text-muted">
              Left out, because Shopify doesn't count their stock: {plan.untracked.slice(0, 6).join(", ")}
              {plan.untracked.length > 6 && ", …"}. Turn on "Track quantity" for them in Shopify to import them.
            </p>
          )}
        </div>
      )}
      {full && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {full}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm font-semibold text-success">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {plan && !nothing ? (
          <>
            <Button variant="primary" className="px-4 text-sm" disabled={!!full || adding} onClick={() => void confirm()}>
              {adding ? "Adding pictures…" : plan.rows.length ? `Import ${plural(plan.rows.length, "product")}` : `Add ${plural(plan.pictureOnly.length, "picture")}`}
            </Button>
            <Button className="px-4 text-sm" disabled={adding} onClick={() => setPlan(null)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button className="px-4 text-sm" disabled={busy} onClick={look}>
            <Download className="w-4 h-4" />
            {busy ? "Reading your Shopify products…" : plan ? "Check again" : "Import products"}
          </Button>
        )}
      </div>
    </div>
  );
}
