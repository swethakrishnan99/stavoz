import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { isDemoSite, isMainSite } from "../lib/site";
import { planBatch, round3 } from "../lib/recipes";
import { planVariants } from "../lib/variants";
import { bundleAvailable, bundleCost } from "../lib/bundles";
import { isOpen, reservedByProduct, sampleSales, stockForLines, returnSummary, withReturns } from "../lib/sales";
import { sampleDeliveries, stillToCome, withEvent } from "../lib/deliveries";
import { InventoryContext, type Inventory } from "./inventoryContext";
import usePersistentState, { hasSavedData } from "./usePersistentState";
import { DEFAULT_ALERTS, DEFAULT_BUSINESS, TEAM, FIRST_PO_NUMBER, SAMPLE_SUPPLIERS, newOnHand } from "../lib/sampleData";
import { buildSampleData, sampleBatches } from "../lib/sampleHistory";
import { addDays, daysBetween, nowStamp, shortDate, todayISO } from "../lib/dates";
import { withDerived, summarize, needsReorder, reorderItem, recentActivity, valueByCategory, locationSummary } from "../lib/inventory";
import { forecastAll, orderSoon } from "../lib/forecast";
import { isEmbedded } from "../lib/embedded";
import PlanProvider from "./PlanProvider";
import { can as roleCan, type Permission } from "../lib/permissions";
import { crossedReorder, TRANSFER } from "../lib/alerts";
import { notifyDevice } from "../lib/deviceNotify";
import { nextSku } from "../lib/productCsv";
import { restored, stillKept } from "../lib/trash";
import { templateFor } from "../lib/templates";
import { upgradeBusiness, upgradeTeam } from "../lib/upgradeSaved";
import { useAuth } from "./authContext";
import useShopifyAutoSend from "./useShopifyAutoSend";
import useCloudSync from "./useCloudSync";
import type { SyncedState } from "../lib/cloud/records";
import type { DeletedProduct, ShippingLabel, ShopifyStep,
  Alerts,
  BackupData,
  Batch,
  Business,
  ImportRow,
  LocationInfo,
  Mode,
  Movement,
  MovementInput,
  Product,
  PurchaseOrder,
  Role,
  SalesOrder,
  Supplier,
  TeamMember,
} from "../types";

// The single source of truth for the app. Every screen reads from here, so a change
// made on one screen (a stock movement, a new product, an order) shows up everywhere.

// The sample is built for today's date the first time it is needed
let sample: ReturnType<typeof buildSampleData> | null = null;
const minutesNow = () => new Date().getHours() * 60 + new Date().getMinutes();
const getSample = () => (sample ??= buildSampleData(todayISO(), minutesNow()));

/** Owners start numbering their own purchase orders here */
export const OWN_FIRST_PO = 1001;

export interface NewBusiness {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  templateId: string;
  locations: string[];
  /** "Me and my team" at setup: Team Messages is on from the start */
  withTeam?: boolean;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Someone";
/** The demo bakery's supplier orders, dated around today */
function demoDeliveries() {
  const today = todayISO();
  return sampleDeliveries(today, (daysAgo, time) => `${addDays(today, -daysAgo)}T${time}`, (n) => addDays(today, n));
}

let idCounter = 0;
// Unique across devices too, since movements from several devices meet in the cloud
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export default function InventoryProvider({ children }: { children: ReactNode }) {
  // Anyone who already has saved data has been using the demo
  const [mode, setMode] = usePersistentState<Mode>("mode", () => (hasSavedData("products") ? "demo" : null));
  const [rawProducts, setProducts] = usePersistentState<Product[]>("products", () => getSample().products);
  const [savedTrash, setTrash] = usePersistentState<DeletedProduct[]>("trash", []);
  const [movements, setMovements] = usePersistentState<Movement[]>("movements", () => getSample().movements);
  const [orders, setOrders] = usePersistentState<Record<string, PurchaseOrder>>("orders", () => (hasSavedData("products") ? {} : demoDeliveries().open)); // open purchase order lines by product id
  const [savedBusiness, setBusiness] = usePersistentState<Business>("business", DEFAULT_BUSINESS);
  const [locationInfo, setLocationInfo] = usePersistentState<LocationInfo[]>("locations", () => getSample().locations);
  const [savedTeam, setTeam] = usePersistentState<TeamMember[]>("team", TEAM);
  const [me, setMe] = usePersistentState<string>("me", TEAM[0].email); // who is using this device
  const [suppliers, setSuppliers] = usePersistentState<Supplier[]>("suppliers", SAMPLE_SUPPLIERS);
  const [batches, setBatches] = usePersistentState<Batch[]>("batches", () => sampleBatches(todayISO()));
  const [alerts, setAlerts] = usePersistentState<Alerts>("alerts", DEFAULT_ALERTS);
  const [nextPo, setNextPo] = usePersistentState<number>("nextPo", FIRST_PO_NUMBER); // PO numbers never repeat
  const [pastOrders, setPastOrders] = usePersistentState<PurchaseOrder[]>("pastOrders", () => (hasSavedData("products") ? [] : demoDeliveries().past)); // received and cancelled supplier orders, newest first
  const [sales, setSales] = usePersistentState<SalesOrder[]>("sales", () => (hasSavedData("products") ? [] : sampleSales(todayISO()))); // customer orders, newest first

  const products = useMemo(
    () => rawProducts.map((p) => withDerived(p.bundle ? { ...p, qty: bundleAvailable(p.bundle, rawProducts), unitCost: bundleCost(p.bundle, rawProducts) } : p)),
    [rawProducts]
  );
  // Saved data from older versions may be missing newer fields
  const business = useMemo(() => upgradeBusiness(savedBusiness, rawProducts), [savedBusiness, rawProducts]);

  // ── Cloud sync (only while signed in and connected to a cloud business) ──
  const auth = useAuth();
  const snapshot = useMemo(
    (): SyncedState => ({ products: rawProducts, movements, orders, pastOrders, locations: locationInfo, suppliers, batches, sales, business, alerts, nextPo, trash: savedTrash }),
    [rawProducts, movements, orders, pastOrders, locationInfo, suppliers, batches, sales, business, alerts, nextPo, savedTrash]
  );
  const emptyBusiness = useMemo(
    (): SyncedState => ({ products: [], movements: [], orders: {}, pastOrders: [], locations: [], suppliers: [], batches: [], sales: [], business: { ...DEFAULT_BUSINESS, categories: [], customFields: [] }, alerts: DEFAULT_ALERTS, nextPo: OWN_FIRST_PO, trash: [] }),
    []
  );
  const applySynced = useCallback(
    (s: SyncedState) => {
      setProducts(s.products);
      setMovements(s.movements);
      setOrders(s.orders);
      setPastOrders(s.pastOrders);
      setLocationInfo(s.locations);
      setSuppliers(s.suppliers);
      setBatches(s.batches);
      setSales(s.sales);
      setBusiness(s.business);
      setAlerts(s.alerts);
      setNextPo(s.nextPo);
      setTrash(s.trash ?? []);
    },
    [setProducts, setMovements, setOrders, setPastOrders, setLocationInfo, setSuppliers, setBatches, setSales, setBusiness, setAlerts, setNextPo, setTrash]
  );
  const shopifyAutoSend = useShopifyAutoSend(auth.accessToken);
  const cloud = useCloudSync({
    auth,
    snapshot,
    empty: emptyBusiness,
    apply: applySynced,
    businessName: business.name,
    canUpload: mode === "own",
    autoOpen: mode !== "own",
    fresh: mode === null,
    pollSeconds: business.syncEvery ?? 300,
    onSynced: shopifyAutoSend,
    onLinked: useCallback(() => setMode("own"), [setMode]),
  });

  // Connected to the cloud, the team and roles come from there; otherwise from this device
  const localTeam = useMemo(() => upgradeTeam(savedTeam), [savedTeam]);
  const team = useMemo(
    (): TeamMember[] =>
      cloud.linked
        ? [...cloud.members.map((m) => ({ name: m.name || m.email, email: m.email, role: m.role })), ...cloud.invites.map((i) => ({ name: i.name || i.email, email: i.email, role: i.role, pending: true }))]
        : localTeam,
    [cloud.linked, cloud.members, cloud.invites, localTeam]
  );
  const signedInEmail = cloud.linked ? auth.user?.email : undefined;
  const signedInName = auth.user?.name;
  const embeddedUser = isEmbedded() && auth.status === "signedIn";
  const currentUser = useMemo(
    (): TeamMember | undefined =>
      // Inside the Shopify admin, Shopify decides who may open Stavoz: they run the store
      embeddedUser
        ? { name: signedInName || "Store staff", email: "", role: "Owner" }
        : signedInEmail
        ? (team.find((m) => !m.pending && m.email.toLowerCase() === signedInEmail.toLowerCase()) ?? { name: signedInName || signedInEmail, email: signedInEmail, role: "Staff" })
        : (team.find((m) => m.email === me) ?? team.find((m) => m.role === "Owner") ?? team[0]),
    [embeddedUser, signedInEmail, signedInName, team, me]
  );
  const who = firstName(currentUser?.name ?? "");
  const can = useCallback((permission: Permission) => roleCan(currentUser?.role, permission), [currentUser?.role]);

  /** A movement with the usual fields filled in */
  const makeMovement = useCallback(
    (p: Product, fields: Pick<Movement, "kind" | "qty" | "reason" | "note"> & { loc?: string; before?: number }): Movement => ({
      id: newId("m"),
      unit: p.unit,
      productId: p.id,
      product: p.name,
      loc: p.loc,
      who,
      at: nowStamp(),
      unitCost: p.unitCost,
      ...fields,
    }),
    [who]
  );

  /** Records a stock in, stock out or count for one product and updates its quantity. */
  const recordMovement = useCallback(
    (productId: string, { mode: kind, qty, reason, note }: MovementInput) => {
      const product = rawProducts.find((p) => p.id === productId);
      if (!product) return [];
      if (product.bundle) {
        // Selling a bundle takes each of its items out; a bundle has no stock of its own to add or count
        if (kind !== "out") return [];
        const after = new Map<string, number>();
        const moves = product.bundle.flatMap((l) => {
          const item = rawProducts.find((p) => p.id === l.productId);
          if (!item) return [];
          const used = round3(l.qty * qty);
          after.set(item.id, round3(Math.max(0, item.qty - used)));
          return [makeMovement(item, { kind: "out", qty: used, reason, note: [`${qty} × ${product.name}`, note].filter(Boolean).join(" · "), before: item.qty })];
        });
        setProducts((list) => list.map((p) => (after.has(p.id) ? { ...p, qty: after.get(p.id)! } : p)));
        setMovements((list) => [...moves, ...list]);
        return moves.map((m) => m.id);
      }
      const after = newOnHand(product.qty, kind, qty);
      setProducts((list) => list.map((p) => (p.id === productId ? { ...p, qty: after } : p)));
      const made = makeMovement(product, { kind, qty, reason, note, before: product.qty });
      setMovements((list) => [made, ...list]);
      if (kind === "count") {
        setLocationInfo((list) => list.map((l) => (l.name === product.loc ? { ...l, lastCount: todayISO() } : l)));
      }
      if (alerts.lowStock && crossedReorder(product.qty, after, product.reorder)) {
        notifyDevice(after === 0 ? `${product.name} is out of stock` : `${product.name} is running low`, `${after} ${product.unit} left · reorder at ${product.reorder}`);
      }
      return [made.id];
    },
    [rawProducts, setProducts, setMovements, setLocationInfo, makeMovement, alerts.lowStock]
  );

  /**
   * Makes batches from a product's recipe: each ingredient goes out as "Used in production" and the
   * product comes in as "Made in-house", all at once.
   */
  const makeBatches = useCallback(
    (productId: string, batches: number) => {
      const made = rawProducts.find((p) => p.id === productId);
      if (!made?.recipe || !(batches > 0)) return;
      const plan = planBatch(made.recipe, rawProducts, batches);
      const note = `Made ${plan.makes} ${made.unit} of ${made.name}`;
      const after = new Map<string, number>();
      const made_ = makeMovement(made, { kind: "in", qty: plan.makes, reason: "Made in-house", note: batches === 1 ? "1 batch" : `${batches} batches`, before: made.qty });
      const used = plan.lines.map((l) => {
        const p = rawProducts.find((x) => x.id === l.productId)!;
        after.set(p.id, round3(Math.max(0, p.qty - l.needed)));
        if (alerts.lowStock && crossedReorder(p.qty, after.get(p.id)!, p.reorder)) {
          notifyDevice(after.get(p.id) === 0 ? `${p.name} is out of stock` : `${p.name} is running low`, `${after.get(p.id)} ${p.unit} left · reorder at ${p.reorder}`);
        }
        return makeMovement(p, { kind: "out", qty: l.needed, reason: "Used in production", note, before: p.qty });
      });
      after.set(made.id, round3(made.qty + plan.makes));
      setProducts((list) => list.map((p) => (after.has(p.id) ? { ...p, qty: after.get(p.id)! } : p)));
      setMovements((list) => [made_, ...used, ...list]);
    },
    [rawProducts, setProducts, setMovements, makeMovement, alerts.lowStock]
  );

  /**
   * Takes back a movement. Only the latest movement of a product can be undone, so the quantity is
   * exactly what it was before. Returns false when it can't be undone.
   */
  const undoMovement = useCallback(
    (movementId: string) => {
      const m = movements.find((x) => x.id === movementId);
      if (!m || !m.productId) return false;
      const latest = movements.find((x) => x.productId === m.productId);
      const product = rawProducts.find((p) => p.id === m.productId);
      if (latest?.id !== m.id || !product || m.reason === TRANSFER) return false;
      let before = m.before;
      if (before === undefined) {
        if (m.kind === "count") return false; // older counts don't record what was there before
        before = m.kind === "in" ? Math.max(0, product.qty - m.qty) : product.qty + m.qty;
      }
      const restored = before;
      setProducts((list) => list.map((p) => (p.id === product.id ? { ...p, qty: restored } : p)));
      setMovements((list) => list.filter((x) => x.id !== m.id));
      return true;
    },
    [movements, rawProducts, setProducts, setMovements]
  );

  const addProduct = useCallback((product: Product) => setProducts((list) => [product, ...list]), [setProducts]);

  /** Changes a product's details. Quantity is not edited here; it only changes through movements. */
  const updateProduct = useCallback(
    (productId: string, changes: Partial<Product>) => {
      setProducts((list) => list.map((p) => (p.id === productId ? { ...p, ...changes, qty: p.qty } : p)));
      const { name } = changes;
      if (name) {
        setMovements((list) => list.map((m) => (m.productId === productId ? { ...m, product: name } : m)));
      }
    },
    [setProducts, setMovements]
  );

  const addVariants = useCallback(
    (productId: string, options: string[], baseOption?: string) => {
      const base = rawProducts.find((p) => p.id === productId);
      if (!base) return [];
      const { baseChanges, created } = planVariants(base, rawProducts, options, baseOption);
      if (baseChanges) updateProduct(base.id, baseChanges);
      if (created.length) setProducts((list) => [...created, ...list]);
      return created.map((p) => p.id);
    },
    [rawProducts, updateProduct, setProducts]
  );

  /**
   * Moves stock to another location. Moving everything simply changes the product's location;
   * moving part of it puts that part on a second entry for the same product at the new location
   * (created if needed), the way a shelf label would.
   */
  const transferStock = useCallback(
    (productId: string, toLoc: string, qty: number) => {
      const from = rawProducts.find((p) => p.id === productId);
      if (!from || from.loc === toLoc || qty <= 0) return null;
      const moved = Math.min(qty, from.qty);
      let twin = rawProducts.find((p) => p.id !== from.id && p.name === from.name && p.unit === from.unit && p.loc === toLoc);
      const note = `${from.loc} → ${toLoc}`;

      if (!twin && moved === from.qty) {
        const after = { ...from, loc: toLoc };
        setProducts((list) => list.map((p) => (p.id === from.id ? after : p)));
        setMovements((list) => [
          makeMovement(after, { kind: "in", qty: moved, reason: TRANSFER, note, before: 0 }),
          makeMovement(from, { kind: "out", qty: moved, reason: TRANSFER, note, before: from.qty }),
          ...list,
        ]);
        return from.id;
      }

      const isNew = !twin;
      twin ??= { ...from, id: nextSku(rawProducts, from.cat), loc: toLoc, qty: 0, barcode: from.barcode };
      const target = twin;
      setProducts((list) => {
        const updated = list.map((p) => (p.id === from.id ? { ...p, qty: p.qty - moved } : p.id === target.id ? { ...p, qty: p.qty + moved } : p));
        return isNew ? [{ ...target, qty: moved }, ...updated] : updated;
      });
      setMovements((list) => [
        makeMovement(target, { kind: "in", qty: moved, reason: TRANSFER, note, before: target.qty }),
        makeMovement(from, { kind: "out", qty: moved, reason: TRANSFER, note, before: from.qty }),
        ...list,
      ]);
      return target.id;
    },
    [rawProducts, setProducts, setMovements, makeMovement]
  );

  /**
   * Adds or updates products from a spreadsheet (rows come from readProductRows).
   * A changed quantity is recorded as a count, so stock history stays complete.
   */
  const importProducts = useCallback(
    (rows: ImportRow[]) => {
      const byId = new Map(rawProducts.map((p) => [p.id, p]));
      const counts = rows
        .filter((r) => !r.isNew && byId.get(r.product.id)?.qty !== r.product.qty)
        .map((r) =>
          makeMovement(r.product, {
            kind: "count",
            qty: r.product.qty,
            reason: "Stock count correction",
            note: "Imported from a spreadsheet",
            before: byId.get(r.product.id)?.qty,
          })
        );
      const updates = new Map(rows.filter((r) => !r.isNew).map((r) => [r.product.id, r.product]));
      const added = rows.filter((r) => r.isNew).map((r) => r.product);
      setProducts((list) => [...added, ...list.map((p) => updates.get(p.id) ?? p)]);
      if (counts.length) setMovements((list) => [...counts, ...list]);
      const newCategories = [...new Set(rows.map((r) => r.product.cat))].filter((c) => !business.categories.includes(c));
      if (newCategories.length) setBusiness((b) => ({ ...b, categories: [...b.categories, ...newCategories] }));
      const newLocations = [...new Set(rows.filter((r) => r.newLocation).map((r) => r.product.loc))];
      if (newLocations.length) {
        setLocationInfo((list) => [
          ...list,
          ...newLocations
            .filter((n) => !list.some((l) => l.name.toLowerCase() === n.toLowerCase()))
            .map((name) => ({ name, kind: "Added by import", lastCount: null })),
        ]);
      }
    },
    [rawProducts, setProducts, setMovements, setLocationInfo, makeMovement, business.categories, setBusiness]
  );

  const inviteMember = useCallback((member: TeamMember) => setTeam((list) => [...list, member]), [setTeam]);
  const setMemberRole = useCallback(
    (email: string, role: Role) => setTeam((list) => list.map((m) => (m.email === email ? { ...m, role } : m))),
    [setTeam]
  );
  const removeMember = useCallback((email: string) => setTeam((list) => list.filter((m) => m.email !== email || m.role === "Owner")), [setTeam]);

  /** Adds a storage location; it appears in every location list straight away. */
  const addLocation = useCallback(
    ({ name, kind }: { name: string; kind: string }) => setLocationInfo((list) => [...list, { name, kind, lastCount: null }]),
    [setLocationInfo]
  );

  const updateLocation = useCallback(
    (name: string, changes: { name: string; kind: string }) => {
      setLocationInfo((list) => list.map((l) => (l.name === name ? { ...l, name: changes.name, kind: changes.kind } : l)));
      if (changes.name === name) return;
      const rename = <T extends { loc: string }>(items: T[]) => (items.some((i) => i.loc === name) ? items.map((i) => (i.loc === name ? { ...i, loc: changes.name } : i)) : items);
      setProducts(rename);
      setBatches(rename);
      setMovements(rename);
    },
    [setLocationInfo, setProducts, setBatches, setMovements]
  );

  const removeLocation = useCallback(
    (name: string, moveTo?: string) => {
      if (moveTo && moveTo !== name) {
        const move = <T extends { loc: string }>(items: T[]) => (items.some((i) => i.loc === name) ? items.map((i) => (i.loc === name ? { ...i, loc: moveTo } : i)) : items);
        setProducts(move);
        setBatches(move);
      }
      setLocationInfo((list) => list.filter((l) => l.name !== name));
    },
    [setLocationInfo, setProducts, setBatches]
  );

  /** Places a purchase order: one line per product, all with the same PO number. */
  const placeOrders = useCallback(
    (lines: PurchaseOrder[]) => {
      if (!lines.length) return;
      const at = nowStamp();
      const placed = lines.map((l) => (l.events?.length ? l : withEvent({ ...l, placedAt: l.placedAt ?? at }, `Ordered ${l.qty} ${l.unit} from ${l.supplier}, due ${shortDate(l.due)}`, at, who)));
      setOrders((o) => ({ ...o, ...Object.fromEntries(placed.map((l) => [l.productId, l])) }));
      setNextPo((n) => Math.max(n, ...lines.map((l) => l.po + 1)));
      // A supplier typed in for the first time becomes a supplier, so its email and lead time can be saved
      setSuppliers((list) => {
        const added: Supplier[] = [];
        for (const l of lines) {
          const name = l.supplier.trim();
          const known = (s: Supplier) => s.name.trim().toLowerCase() === name.toLowerCase();
          if (name && !list.some(known) && !added.some(known)) added.push({ name, email: "", phone: "", leadDays: Math.max(1, daysBetween(todayISO(), l.due)) });
        }
        return added.length ? [...list, ...added] : list;
      });
    },
    [setOrders, setNextPo, setSuppliers, who]
  );
  const placeOrder = useCallback((order: PurchaseOrder) => placeOrders([order]), [placeOrders]);

  const removeOrder = useCallback(
    (productId: string) =>
      setOrders((o) => {
        const rest = { ...o };
        delete rest[productId];
        return rest;
      }),
    [setOrders]
  );

  const addBatch = useCallback((batch: Omit<Batch, "id">) => setBatches((list) => [...list, { ...batch, id: newId("b") }]), [setBatches]);
  const removeBatch = useCallback((id: string) => setBatches((list) => list.filter((b) => b.id !== id)), [setBatches]);

  /** Moves a supplier order into the delivery history */
  const closeOrder = useCallback(
    (order: PurchaseOrder, outcome: "received" | "cancelled", what: string) => {
      const at = nowStamp();
      setPastOrders((list) => [{ ...withEvent(order, what, at, who), closedAt: at, outcome }, ...list.filter((o) => !(o.po === order.po && o.productId === order.productId))]);
      removeOrder(order.productId);
    },
    [setPastOrders, removeOrder, who]
  );

  /** The supplier has sent it: when, how, and the tracking number (and maybe a new expected date) */
  const notePo = useCallback(
    (po: number, what: string) => {
      const at = nowStamp();
      setOrders((all) => Object.fromEntries(Object.entries(all).map(([id, o]) => [id, o.po === po ? withEvent(o, what, at, who) : o])));
    },
    [setOrders, who]
  );

  const markShipped = useCallback(
    (productId: string, { carrier, tracking, due }: { carrier: string; tracking: string; due?: string }) => {
      const at = nowStamp();
      setOrders((all) => {
        const o = all[productId];
        if (!o) return all;
        const number = tracking.trim();
        let next = withEvent({ ...o, shippedAt: o.shippedAt ?? at, carrier, tracking: number || undefined }, `${o.shippedAt ? "Tracking updated" : "Shipped"} with ${carrier}${number ? ` · ${number}` : ""}`, at, who);
        if (due && due !== o.due) next = withEvent({ ...next, due }, `Expected date moved to ${shortDate(due)}`, at, who);
        return { ...all, [productId]: next };
      });
    },
    [setOrders, who]
  );

  /** The supplier gave a new date */
  const changeDue = useCallback(
    (productId: string, due: string, why = "") => {
      const at = nowStamp();
      setOrders((all) => {
        const o = all[productId];
        if (!o || o.due === due) return all;
        return { ...all, [productId]: withEvent({ ...o, due }, `Expected date moved to ${shortDate(due)}${why.trim() ? ` · ${why.trim()}` : ""}`, at, who) };
      });
    },
    [setOrders, who]
  );

  const cancelOrder = useCallback(
    (productId: string) => {
      const order = orders[productId];
      if (order) closeOrder(order, "cancelled", order.received ? `Cancelled. ${order.received} of ${order.qty} ${order.unit} had arrived.` : "Cancelled");
    },
    [orders, closeOrder]
  );

  /**
   * Records a delivery: adds the stock as a "Supplier delivery". The order closes into the history,
   * unless only part arrived and more is coming.
   */
  const receiveOrder = useCallback(
    (productId: string, { qty, note, batch, moreComing = false }: { qty: number; note: string; batch?: { code: string; bestBefore: string }; moreComing?: boolean }) => {
      const order = orders[productId];
      const product = rawProducts.find((p) => p.id === productId);
      if (!order) return;
      if (qty > 0) {
        recordMovement(productId, {
          mode: "in",
          qty,
          reason: "Supplier delivery",
          note: [`PO #${order.po} · ${order.supplier}`, (order.received ?? 0) + qty < order.qty && `${(order.received ?? 0) + qty} of ${order.qty} received`, note].filter(Boolean).join(" · "),
        });
        if (batch?.bestBefore && product) {
          addBatch({ productId, code: batch.code || `PO${order.po}`, bestBefore: batch.bestBefore, qty, loc: product.loc });
        }
      }
      const received = Math.round(((order.received ?? 0) + qty) * 1000) / 1000;
      const updated = { ...order, received };
      const what = `Received ${qty} ${order.unit}${received !== qty ? ` (${received} of ${order.qty} so far)` : ""}`;
      if (moreComing && stillToCome(updated) > 0) {
        const at = nowStamp();
        setOrders((all) => ({ ...all, [productId]: withEvent(updated, `${what}. The rest is coming.`, at, who) }));
      } else {
        closeOrder(updated, "received", `${what}. Order complete.`);
      }
    },
    [orders, rawProducts, recordMovement, closeOrder, addBatch, setOrders, who]
  );

  // ── Customer orders ──
  const reserved = useMemo(() => reservedByProduct(sales, rawProducts), [sales, rawProducts]);

  /** Adds a customer order (or skips it when an order from the same store is already here) */
  const addSale = useCallback(
    (order: Omit<SalesOrder, "id" | "status"> & { id?: string }) =>
      setSales((list) =>
        order.externalId && list.some((o) => o.channel === order.channel && o.externalId === order.externalId)
          ? list
          : [{ ...withEvent(order, order.channel === "Manual" ? "Order taken" : `Ordered on ${order.channel}`, order.at, order.channel === "Manual" ? who : undefined), id: order.id ?? newId("so"), status: "toPack" as const }, ...list]
      ),
    [setSales, who]
  );


  /** Takes stock in or out for some lines at once, one movement per product */
  const moveForLines = useCallback(
    (lines: { productId: string; qty: number }[], kind: "in" | "out", reason: string, note: string) => {
      const plan = stockForLines(lines, rawProducts).filter((s) => s.qty > 0);
      const after = new Map(plan.map((s) => [s.product.id, kind === "in" ? round3(s.product.qty + s.qty) : round3(Math.max(0, s.product.qty - s.qty))]));
      setProducts((list) => list.map((p) => (after.has(p.id) ? { ...p, qty: after.get(p.id)! } : p)));
      setMovements((list) => [...plan.map((s) => makeMovement(s.product, { kind, qty: s.qty, reason, note, before: s.product.qty })), ...list]);
      if (kind === "out" && alerts.lowStock) {
        for (const s of plan) {
          const left = after.get(s.product.id)!;
          if (crossedReorder(s.product.qty, left, s.product.reorder)) notifyDevice(left === 0 ? `${s.product.name} is out of stock` : `${s.product.name} is running low`, `${left} ${s.product.unit} left · reorder at ${s.product.reorder}`);
        }
      }
    },
    [rawProducts, setProducts, setMovements, makeMovement, alerts.lowStock]
  );

  /** Changes an order and adds a line to its history */
  const stepSale = useCallback(
    (id: string, changes: Partial<SalesOrder>, what: string) => {
      const at = nowStamp();
      setSales((list) => list.map((o) => (o.id === id ? withEvent({ ...o, ...changes }, what, at, who) : o)));
    },
    [setSales, who]
  );
  const packSale = useCallback((id: string) => stepSale(id, { status: "packed", packedAt: nowStamp() }, "Packed"), [stepSale]);
  const unpackSale = useCallback((id: string) => stepSale(id, { status: "toPack", packedAt: undefined }, "Moved back to To pack"), [stepSale]);
  /** The customer has it (from the carrier's page, or they said so) */
  const markDelivered = useCallback(
    (id: string) => {
      const order = sales.find((o) => o.id === id);
      if (order?.status === "shipped" && !order.deliveredAt) stepSale(id, { deliveredAt: nowStamp(), delivery: "Delivered" }, "Marked delivered");
    },
    [sales, stepSale]
  );

  /** Ships an order: its stock leaves on hand as "Sold" */
  const shipSale = useCallback(
    (id: string, { carrier = "", tracking = "", pickedUp = false, label }: { carrier?: string; tracking?: string; pickedUp?: boolean; label?: ShippingLabel } = {}) => {
      const order = sales.find((o) => o.id === id);
      if (!order || !isOpen(order)) return;
      // Already shipped in the store (its movements came from the server), but this device hadn't heard yet
      const shippedThere = order.externalId && movements.some((m) => m.id.startsWith(`${order.channel.toLowerCase()}-${order.externalId}-`));
      if (!shippedThere) moveForLines(order.lines, "out", "Sold", `Order ${order.number} · ${order.channel}${order.customer ? ` · ${order.customer}` : ""}`);
      const number = tracking.trim();
      const at = nowStamp();
      // Collected in the shop: it's out the door and with the customer at once
      if (pickedUp) return stepSale(id, { status: "shipped", shippedAt: at, deliveredAt: at, delivery: "Picked up" }, "Picked up");
      stepSale(
        id,
        { status: "shipped", shippedAt: at, carrier: carrier || undefined, tracking: number || undefined, ...(label && { label, ...(label.trackingUrl && { trackingUrl: label.trackingUrl }) }) },
        `Shipped${carrier ? ` with ${carrier}` : ""}${number ? ` · ${number}` : ""}${label ? ` · label ${label.test ? "(test) " : ""}bought` : ""}`
      );
    },
    [sales, movements, moveForLines, stepSale]
  );

  /** A label was voided at the carrier: it stays on the order, marked voided (its money comes back through EasyPost) */
  const markLabelVoided = useCallback(
    (id: string) => {
      const order = sales.find((o) => o.id === id);
      if (order?.label && !order.label.voided) stepSale(id, { label: { ...order.label, voided: nowStamp() } }, `Label voided · ${order.label.tracking}`);
    },
    [sales, stepSale]
  );

  /** The customer paid (cash on delivery, say): the order says Paid */
  const markPaid = useCallback(
    (id: string) => {
      const order = sales.find((o) => o.id === id);
      if (order && !order.payment?.paid) stepSale(id, { payment: { ...order.payment, paid: true } }, "Marked paid");
    },
    [sales, stepSale]
  );

  const noteShopify = useCallback(
    (id: string, { step, ok, what, error }: { step: ShopifyStep; ok: boolean; what: string; error?: string }) => {
      const at = nowStamp();
      setSales((list) => list.map((o) => (o.id === id ? withEvent({ ...o, shopify: { step, ok, at, ...(error && { error }) } }, what, at, "Shopify") : o)));
    },
    [setSales]
  );

  /** Cancels an order that hasn't shipped; the stock it held is free again */
  const cancelSale = useCallback(
    (id: string) => {
      const order = sales.find((o) => o.id === id);
      if (order && isOpen(order)) stepSale(id, { status: "cancelled" }, "Cancelled");
    },
    [sales, stepSale]
  );

  /** Puts returned items from a shipped order back on hand as "Customer return" */
  const returnSale = useCallback(
    (id: string, back: { productId: string; qty: number }[], note = "", returnId?: string) => {
      const order = sales.find((o) => o.id === id);
      const lines = back.filter((b) => b.qty > 0);
      if (!order || order.status !== "shipped" || !lines.length) return;
      moveForLines(lines, "in", "Customer return", [`Order ${order.number} · ${order.channel}`, note.trim()].filter(Boolean).join(" · "));
      const count = lines.reduce((n, l) => n + l.qty, 0);
      stepSale(
        id,
        {
          lines: withReturns(order.lines, lines),
          ...(returnId && { returns: order.returns?.map((r) => (r.id === returnId ? { ...r, checked: "restocked" as const } : r)) }),
        },
        `${count} ${count === 1 ? "item" : "items"} ${returnId ? "checked and put back in stock" : "returned"}${note.trim() ? ` · ${note.trim()}` : ""}`
      );
    },
    [sales, moveForLines, stepSale]
  );

  const answerReturn = useCallback(
    (id: string, returnId: string, status: "approved" | "declined", note = "", sent?: { label: ShippingLabel; paidBy: "customer" | "shop" }) => {
      const order = sales.find((o) => o.id === id);
      if (!order?.returns?.some((r) => r.id === returnId)) return;
      stepSale(
        id,
        {
          returns: order.returns.map((r) =>
            r.id === returnId ? { ...r, status, ...(status === "declined" && note.trim() && { declineNote: note.trim() }), ...(sent && { label: sent.label, labelPaidBy: sent.paidBy }) } : r
          ),
        },
        status === "approved"
          ? `Return approved${sent ? ` · return label sent (${sent.label.carrier}, ${sent.label.tracking}), ${sent.paidBy === "customer" ? "customer pays it" : "shop pays it"}` : ""}`
          : `Return declined${note.trim() ? ` · ${note.trim()}` : ""}`
      );
    },
    [sales, stepSale]
  );

  const keepReturnOut = useCallback(
    (id: string, returnId: string, note = "") => {
      const order = sales.find((o) => o.id === id);
      if (!order?.returns?.some((r) => r.id === returnId)) return;
      stepSale(id, { returns: order.returns.map((r) => (r.id === returnId ? { ...r, checked: "keptOut" as const } : r)) }, `Returned items checked, not put back in stock${note.trim() ? ` · ${note.trim()}` : ""}`);
    },
    [sales, stepSale]
  );

  /** The return was refunded (amount sent back), or the shop will do it in the store (null) */
  const markReturnRefunded = useCallback(
    (id: string, returnId: string, amount: number | null, words = "") => {
      const order = sales.find((o) => o.id === id);
      if (!order?.returns?.some((r) => r.id === returnId)) return;
      stepSale(
        id,
        { returns: order.returns.map((r) => (r.id === returnId ? (amount === null ? { ...r, refundLater: true } : { ...r, refunded: amount, status: "closed" as const }) : r)) },
        amount === null ? "Refund left to do in Shopify" : `Refunded ${words || amount.toFixed(2)} · return closed`
      );
    },
    [sales, stepSale]
  );

  // A return request that just came in from the store: a notification on this device (not the ones already here)
  const seenReturns = useRef<Set<string> | null>(null);
  useEffect(() => {
    const asked = sales.flatMap((o) => (o.returns ?? []).filter((r) => r.status === "requested").map((r) => ({ o, r })));
    if (!seenReturns.current) {
      seenReturns.current = new Set(asked.map((a) => a.r.id));
      return;
    }
    for (const { o, r } of asked) {
      if (seenReturns.current.has(r.id)) continue;
      seenReturns.current.add(r.id);
      notifyDevice(`Return requested · Order ${o.number}`, returnSummary(r));
    }
  }, [sales]);

  /**
   * Removes a product to Recently deleted, where it stays 30 days. Its past movements stay in Stock
   * movements; an open order for it is cancelled.
   */
  const deleteProduct = useCallback(
    (productId: string) => {
      const product = rawProducts.find((p) => p.id === productId);
      const by = currentUser?.name;
      setProducts((list) => list.filter((p) => p.id !== productId));
      removeOrder(productId);
      if (product) setTrash((t) => [{ product, deletedAt: new Date().toISOString(), ...(by && { by }) }, ...t.filter((d) => d.product.id !== productId)]);
    },
    [rawProducts, setProducts, removeOrder, setTrash, currentUser?.name]
  );

  /** Puts a deleted product back as it was (used by Undo). */
  const restoreProduct = useCallback(
    (product: Product) => {
      setProducts((list) => (list.some((p) => p.id === product.id) ? list : [product, ...list]));
      setTrash((t) => t.filter((d) => d.product.id !== product.id));
    },
    [setProducts, setTrash]
  );

  // Recently deleted: what's still within 30 days (older ones go when the app is next open)
  const trash = useMemo(() => stillKept(savedTrash), [savedTrash]);
  useEffect(() => {
    if (trash.length !== savedTrash.length) setTrash(trash);
  }, [trash, savedTrash.length, setTrash]);

  /** Puts a product back from Recently deleted; says the new SKU if its old one was taken meanwhile */
  const restoreDeleted = useCallback(
    (productId: string): { name: string; newSku?: string } | null => {
      const d = savedTrash.find((x) => x.product.id === productId);
      if (!d) return null;
      const { product, newSku } = restored(d, rawProducts);
      setProducts((list) => [product, ...list]);
      setTrash((t) => t.filter((x) => x.product.id !== productId));
      return { name: product.name, ...(newSku && { newSku }) };
    },
    [savedTrash, rawProducts, setProducts, setTrash]
  );

  /** Removes products from Recently deleted for good */
  const deleteForever = useCallback((productIds: string[]) => setTrash((t) => t.filter((d) => !productIds.includes(d.product.id))), [setTrash]);

  const saveSupplier = useCallback(
    (supplier: Supplier, previousName?: string) => {
      setSuppliers((list) => {
        const i = list.findIndex((s) => s.name === (previousName ?? supplier.name));
        return i === -1 ? [...list, supplier] : list.map((s, j) => (j === i ? supplier : s));
      });
      if (previousName && previousName !== supplier.name) {
        setProducts((list) => list.map((p) => (p.supplier === previousName ? { ...p, supplier: supplier.name } : p)));
      }
    },
    [setSuppliers, setProducts]
  );
  const removeSupplier = useCallback((name: string) => setSuppliers((list) => list.filter((s) => s.name !== name)), [setSuppliers]);

  /** Everything at once (used by the demo, a new business and restoring a backup) */
  const loadAll = useCallback(
    (d: Omit<BackupData, "app" | "version" | "savedAt">, user: string) => {
      setMode(d.mode);
      setBusiness(d.business);
      setProducts(d.products);
      setMovements(d.movements);
      setOrders(d.orders);
      setPastOrders(d.pastOrders ?? []);
      setLocationInfo(d.locations);
      setTeam(d.team);
      setSuppliers(d.suppliers);
      setBatches(d.batches);
      setAlerts(d.alerts);
      setNextPo(d.nextPo);
      setSales(d.sales ?? []);
      setTrash([]);
      setMe(user);
    },
    [setMode, setBusiness, setProducts, setMovements, setOrders, setPastOrders, setLocationInfo, setTeam, setSuppliers, setBatches, setAlerts, setNextPo, setSales, setMe, setTrash]
  );

  const { disconnect } = cloud;

  /** Switches to the sample bakery (also used to reset it). Stops syncing first. */
  const loadDemo = useCallback(() => {
    disconnect();
    const fresh = (sample = buildSampleData(todayISO(), minutesNow()));
    loadAll(
      {
        mode: "demo",
        business: DEFAULT_BUSINESS,
        products: fresh.products,
        movements: fresh.movements,
        orders: demoDeliveries().open,
        pastOrders: demoDeliveries().past,
        locations: fresh.locations,
        team: TEAM,
        suppliers: SAMPLE_SUPPLIERS,
        batches: sampleBatches(todayISO()),
        alerts: DEFAULT_ALERTS,
        nextPo: FIRST_PO_NUMBER,
        sales: sampleSales(todayISO()),
      },
      TEAM[0].email
    );
  }, [loadAll, disconnect]);

  // demo.stavoz.app only ever shows the demo bakery; stavoz.app never does (the demo has its own address)
  useEffect(() => {
    if (isDemoSite() && mode !== "demo") loadDemo();
    if (isMainSite() && mode === "demo") setMode(null);
  }, [mode, loadDemo, setMode]);

  /** Back to the Welcome screen (the data is replaced by whatever is chosen there) */
  const startOver = useCallback(() => {
    loadDemo();
    setMode(null);
  }, [loadDemo, setMode]);

  /** Starts an empty business of the person's own */
  const startOwnBusiness = useCallback(
    (b: NewBusiness) => {
      disconnect();
      const template = templateFor(b.templateId);
      const owner: TeamMember = { name: b.ownerName.trim() || "Owner", email: b.ownerEmail.trim() || "owner@example.com", role: "Owner" };
      loadAll(
        {
          mode: "own",
          business: { ...DEFAULT_BUSINESS, name: b.businessName.trim() || "My business", type: template.id, categories: template.categories, customFields: template.fields ?? [], ...(b.withTeam && { teamMessages: "on" as const }) },
          products: [],
          movements: [],
          orders: {},
          pastOrders: [],
          locations: b.locations.map((name) => ({ name, kind: template.locations.find((l) => l.name === name)?.kind ?? "", lastCount: null })),
          team: [owner],
          suppliers: [],
          batches: [],
          alerts: DEFAULT_ALERTS,
          nextPo: OWN_FIRST_PO,
          sales: [],
        },
        owner.email
      );
    },
    [loadAll, disconnect]
  );

  const exportBackup = useCallback(
    (): BackupData => ({
      app: "Stavoz",
      version: 2,
      savedAt: nowStamp(),
      mode,
      business,
      products: rawProducts,
      movements,
      orders,
      pastOrders,
      locations: locationInfo,
      team,
      suppliers,
      batches,
      alerts,
      nextPo,
      sales,
    }),
    [mode, business, rawProducts, movements, orders, pastOrders, locationInfo, team, suppliers, batches, alerts, nextPo, sales]
  );

  const restoreBackup = useCallback(
    (data: BackupData) => {
      disconnect();
      loadAll(data, data.team.some((m) => m.email === me) ? me : (data.team.find((m) => m.role === "Owner") ?? data.team[0])?.email ?? "");
    },
    [loadAll, me, disconnect]
  );

  // How fast each product goes and when to order it; worked out again when stock or suppliers change
  const forecasts = useMemo(() => forecastAll(products, movements, suppliers, todayISO()), [products, movements, suppliers]);

  const value = useMemo(
    (): Inventory => ({
      mode,
      products,
      movements,
      orders,
      business,
      summary: summarize(products),
      reorderList: needsReorder(products),
      forecasts,
      orderSoonList: orderSoon(products, forecasts, orders, todayISO()).map(reorderItem),
      recent: recentActivity(movements),
      categoryValues: valueByCategory(products, business.categories),
      locations: locationSummary(products, locationInfo),
      locationNames: locationInfo.map((l) => l.name),
      nextPo,
      team,
      currentUser,
      can,
      suppliers,
      batches,
      alerts,
      sales,
      reserved,
      addSale,
      packSale,
      unpackSale,
      shipSale,
      cancelSale,
      returnSale,
      answerReturn,
      keepReturnOut,
      markReturnRefunded,
      markDelivered,
      markPaid,
      noteShopify,
      notePo,
      markLabelVoided,
      recordMovement,
      undoMovement,
      transferStock,
      addProduct,
      updateProduct,
      makeBatches,
      addVariants,
      importProducts,
      deleteProduct,
      restoreProduct,
      trash,
      restoreDeleted,
      deleteForever,
      rawProduct: (id: string) => rawProducts.find((p) => p.id === id),
      placeOrder,
      placeOrders,
      receiveOrder,
      cancelOrder,
      pastOrders,
      markShipped,
      changeDue,
      addLocation,
      updateLocation,
      removeLocation,
      inviteMember,
      setMemberRole,
      removeMember,
      switchUser: setMe,
      setBusiness,
      saveSupplier,
      removeSupplier,
      addBatch,
      removeBatch,
      setAlerts,
      loadDemo,
      startOver,
      startOwnBusiness,
      exportBackup,
      restoreBackup,
      cloud,
    }),
    [mode, products, rawProducts, movements, orders, forecasts, nextPo, business, locationInfo, team, currentUser, can, suppliers, batches, alerts, sales, reserved, addSale, packSale, unpackSale, shipSale, cancelSale, returnSale, answerReturn, keepReturnOut, markReturnRefunded, markDelivered, markPaid, noteShopify, notePo, markLabelVoided, recordMovement, undoMovement, transferStock, addProduct, updateProduct, makeBatches, addVariants, importProducts, deleteProduct, restoreProduct, trash, restoreDeleted, deleteForever, placeOrder, placeOrders, receiveOrder, cancelOrder, pastOrders, markShipped, changeDue, addLocation, updateLocation, removeLocation, inviteMember, setMemberRole, removeMember, setMe, setBusiness, saveSupplier, removeSupplier, addBatch, removeBatch, setAlerts, loadDemo, startOver, startOwnBusiness, exportBackup, restoreBackup, cloud]
  );

  return (
    <InventoryContext.Provider value={value}>
      <PlanProvider businessId={cloud.linked ? cloud.businessId : null} demo={mode === "demo"}>
        {children}
      </PlanProvider>
    </InventoryContext.Provider>
  );
}
