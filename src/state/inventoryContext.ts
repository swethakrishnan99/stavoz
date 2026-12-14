import { createContext, useContext } from "react";
import type { Permission } from "../lib/permissions";
import type { Forecast } from "../lib/forecast";
import type { NewBusiness } from "./InventoryProvider";
import type { CloudSync } from "./useCloudSync";
import type { DeletedProduct, ShippingLabel,
  ActivityRow,
  Alerts,
  BackupData,
  Batch,
  Mode,
  Role,
  Supplier,
  Business,
  CategoryValue,
  DerivedProduct,
  ImportRow,
  LocationSummary,
  Movement,
  MovementInput,
  Product,
  PurchaseOrder,
  ReorderItem,
  SalesOrder,
  Summary,
  TeamMember,
  ShopifyStep,
} from "../types";

export interface Inventory {
  mode: Mode;
  products: DerivedProduct[];
  movements: Movement[];
  orders: Record<string, PurchaseOrder>; // open purchase order lines by product id
  business: Business;
  summary: Summary;
  reorderList: ReorderItem[];
  forecasts: Record<string, Forecast>; // by product id, for products being used (see lib/forecast)
  orderSoonList: ReorderItem[]; // not low yet, but to order within a week so it arrives in time
  recent: ActivityRow[];
  categoryValues: CategoryValue[];
  locations: LocationSummary[];
  locationNames: string[];
  nextPo: number;
  team: TeamMember[];
  currentUser: TeamMember | undefined; // who is using this device
  can: (permission: Permission) => boolean;
  suppliers: Supplier[];
  batches: Batch[];
  alerts: Alerts;
  sales: SalesOrder[]; // customer orders, newest first
  reserved: Map<string, number>; // how much of each product open customer orders hold

  /** Adds a customer order to pack; an order already brought in from the same store is skipped */
  addSale: (order: Omit<SalesOrder, "id" | "status"> & { id?: string }) => void;
  packSale: (id: string) => void;
  unpackSale: (id: string) => void;
  /** Ships an order: its items leave stock as "Sold" */
  shipSale: (id: string, shipped?: { carrier?: string; tracking?: string; pickedUp?: boolean; label?: ShippingLabel }) => void;
  /** The parcel arrived */
  markDelivered: (id: string) => void;
  markPaid: (id: string) => void;
  /** Records how telling Shopify went: a line in the order's history, and a Try again if it didn't */
  noteShopify: (id: string, update: { step: ShopifyStep; ok: boolean; what: string; error?: string }) => void;
  markLabelVoided: (id: string) => void;
  cancelSale: (id: string) => void;
  /** Puts returned items back in stock as "Customer return" */
  returnSale: (id: string, back: { productId: string; qty: number }[], note?: string, returnId?: string) => void;
  /** Records the answer given to a return request (Stavoz has told Shopify) */
  answerReturn: (id: string, returnId: string, status: "approved" | "declined", note?: string, sent?: { label: ShippingLabel; paidBy: "customer" | "shop" }) => void;
  /** The returned items were checked and don't go back in stock (damaged, not resellable) */
  keepReturnOut: (id: string, returnId: string, note?: string) => void;
  markReturnRefunded: (id: string, returnId: string, amount: number | null, words?: string) => void;

  /** Adds a line to every product's history on one purchase order (e.g. "Emailed to orders@…") */
  notePo: (po: number, what: string) => void;
  /** Returns the new movements' ids (none when nothing was recorded) */
  recordMovement: (productId: string, input: MovementInput) => string[];
  undoMovement: (movementId: string) => boolean;
  transferStock: (productId: string, toLocation: string, qty: number) => string | null; // id of the entry the stock went to
  addProduct: (product: Product) => void;
  updateProduct: (productId: string, changes: Partial<Product>) => void;
  /** Makes batches of a product from its recipe: ingredients out, the product in */
  makeBatches: (productId: string, batches: number) => void;
  /** Adds sizes, colours… of a product; returns the new products' SKUs */
  addVariants: (productId: string, options: string[], baseOption?: string) => string[];
  importProducts: (rows: ImportRow[]) => void;
  deleteProduct: (productId: string) => void;
  restoreProduct: (product: Product) => void;
  /** Products → Recently deleted: kept 30 days, newest first */
  trash: DeletedProduct[];
  /** Puts a product back from Recently deleted (newSku: its SKU was taken meanwhile, so it got a new one) */
  restoreDeleted: (productId: string) => { name: string; newSku?: string } | null;
  /** Removes products from Recently deleted for good */
  deleteForever: (productIds: string[]) => void;
  rawProduct: (productId: string) => Product | undefined;
  placeOrder: (order: PurchaseOrder) => void;
  placeOrders: (lines: PurchaseOrder[]) => void;
  /** Records a delivery; with moreComing (and some still to come) the order stays open */
  receiveOrder: (productId: string, received: { qty: number; note: string; batch?: { code: string; bestBefore: string }; moreComing?: boolean }) => void;
  /** Cancels an open supplier order (it moves to the delivery history) */
  cancelOrder: (productId: string) => void;
  pastOrders: PurchaseOrder[]; // received and cancelled supplier orders, newest first
  /** The supplier sent it: carrier, tracking number, and maybe a new expected date */
  markShipped: (productId: string, shipped: { carrier: string; tracking: string; due?: string }) => void;
  /** The supplier gave a new expected date */
  changeDue: (productId: string, due: string, why?: string) => void;
  addLocation: (location: { name: string; kind: string }) => void;
  /** Renames or redescribes a location; its products, batches and history move to the new name */
  updateLocation: (name: string, changes: { name: string; kind: string }) => void;
  /** Removes a location; anything still there moves to `moveTo` first */
  removeLocation: (name: string, moveTo?: string) => void;
  inviteMember: (member: TeamMember) => void;
  setMemberRole: (email: string, role: Role) => void;
  removeMember: (email: string) => void;
  switchUser: (email: string) => void;
  setBusiness: (business: Business) => void;
  saveSupplier: (supplier: Supplier, previousName?: string) => void;
  removeSupplier: (name: string) => void;
  addBatch: (batch: Omit<Batch, "id">) => void;
  removeBatch: (id: string) => void;
  setAlerts: (alerts: Alerts) => void;
  loadDemo: () => void;
  startOver: () => void;
  startOwnBusiness: (business: NewBusiness) => void;
  exportBackup: () => BackupData;
  restoreBackup: (data: BackupData) => void;
  cloud: CloudSync;
}

export const InventoryContext = createContext<Inventory | null>(null);

/** Products, movements and orders, plus the actions that change them. */
export function useInventory(): Inventory {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error("useInventory must be used inside <InventoryProvider>");
  return ctx;
}
