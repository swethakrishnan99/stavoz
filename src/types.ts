// The shapes of Stavoz's data. Products, movements, orders and settings are saved in
// localStorage exactly as described here.

/** Categories are set per business (see Business.categories), e.g. "Ingredients" or "Retail products" */
export type Category = string;
export type StockStatus = "ok" | "low" | "out";
export type MovementKind = "in" | "out" | "count";

/** A product as it is saved */
export interface Product {
  id: string; // SKU, e.g. ING-0012
  name: string;
  initial: string; // letter on the product tile
  tint: string; // tile colour
  cat: Category;
  loc: string;
  qty: number;
  unit: string;
  reorder: number; // reorder when on hand is at or below this
  unitCost: number;
  supplier?: string;
  barcode?: string;
  photo?: string; // small JPEG as a data URL
  fields?: Record<string, string>; // custom field id → value (see Business.customFields)
  recipe?: Recipe; // for things made in-house: what one batch uses
  groupId?: string; // variants of one product share this (see lib/variants)
  option?: string; // this variant's size, colour or flavour, also at the end of its name
  price?: number; // selling price per unit, CAD
  bundle?: RecipeLine[]; // a set sold together: its items and how many of each (no stock of its own)
  shopify?: { variant: string; item: string }; // the Shopify variant it's linked to (set by importing from Shopify)
  pack?: Pack; // how the supplier sells it, e.g. a case of 24 (stock is still counted in single units)
}

/** A supplier's pack: `size` units in one `name` (e.g. 24 in a "case") */
export interface Pack {
  name: string;
  size: number;
}

/** One ingredient of a recipe: how much of another product one batch uses, in that product's unit */
export interface RecipeLine {
  productId: string;
  qty: number;
}

/** One batch makes `makes` of the product (in its unit) from these ingredients */
export interface Recipe {
  makes: number;
  lines: RecipeLine[];
}

/** A product with the values worked out from its quantity */
export interface DerivedProduct extends Product {
  status: StockStatus;
  valueNum: number;
  value: string; // formatted money
}

export interface Movement {
  id: string;
  kind: MovementKind;
  qty: number; // for a count, the new quantity
  unit: string;
  productId: string | null;
  product: string; // product name when recorded
  reason: string;
  note: string;
  loc: string;
  who: string;
  at: string; // local timestamp, YYYY-MM-DDTHH:MM
  unitCost?: number; // cost when recorded
  before?: number; // quantity just before this movement (recorded in the app), so it can be undone
}

/** What the Update stock form and the scanner send */
export interface MovementInput {
  mode: MovementKind;
  qty: number;
  reason: string;
  note: string;
}

/** Something that happened to a supplier order, for its timeline */
export interface PoEvent {
  at: string; // local timestamp, YYYY-MM-DDTHH:MM
  what: string; // e.g. "Shipped with Canada Post · 7023 4410 8892"
  who?: string;
}

export interface PurchaseOrder {
  po: number;
  productId: string;
  item: string;
  supplier: string;
  qty: number;
  unit: string;
  due: string; // YYYY-MM-DD, when it's expected to arrive (changes if the supplier gives a new date)
  total: number;
  note: string;
  // Tracking (missing on orders placed before deliveries were tracked)
  placedAt?: string; // local timestamp
  shippedAt?: string; // when the supplier sent it
  carrier?: string; // e.g. "Canada Post", or "Supplier's own delivery"
  tracking?: string;
  received?: number; // how much has arrived so far
  pack?: Pack; // ordered in these packs (qty is still in single units)
  events?: PoEvent[]; // oldest first
  // Finished orders (kept in the delivery history)
  closedAt?: string;
  outcome?: "received" | "cancelled";
}

/** Where a customer order came from */
export type SalesChannel = "Manual" | "Shopify" | "Square" | "WooCommerce" | "Etsy";
export type SalesStatus = "toPack" | "packed" | "shipped" | "cancelled";

/** One product on a customer order, with the price it sold for */
export interface SalesLine {
  productId: string;
  name: string; // product name when ordered
  qty: number;
  price: number; // per unit, CAD, after any discount
  listPrice?: number; // per unit before the discount, when there was one
  uid?: string; // the line's id in the store it came from (to match refunds)
  returned?: number; // how many came back
  refunded?: number; // how many the store refunded
}

/** A customer order to pack and ship. Its stock is held (reserved) until it ships. */
export interface SalesOrder {
  id: string;
  number: string; // shown to people, e.g. "1001" or Shopify's "#1042"
  channel: SalesChannel;
  customer: string;
  address?: string;
  at: string; // local timestamp when ordered, YYYY-MM-DDTHH:MM
  lines: SalesLine[];
  status: SalesStatus;
  packedAt?: string;
  shippedAt?: string;
  carrier?: string; // e.g. "Canada Post"
  tracking?: string;
  trackingUrl?: string; // the carrier's page, when the store gave one (Shopify does)
  delivery?: string; // latest word from the carrier, e.g. "Out for delivery"
  deliveredAt?: string;
  events?: PoEvent[]; // its history, oldest first
  note?: string;
  externalId?: string; // the order's id in the store it came from
  phone?: string; // the customer's, from the store
  email?: string;
  shipping?: SaleShipping;
  shipTo?: Address; // the address in parts, for shipping labels
  test?: boolean; // a test order from the store (placed with a test payment)
  label?: ShippingLabel; // bought in Stavoz
  payment?: { method?: string; paid: boolean; refunded?: number }; // e.g. { method: "Cash on delivery", paid: false }; refunded: money given back in the store
  customerPaid?: number; // the store's total: items after discounts, plus shipping and tax
  refunds?: string[]; // the store's refunds already recorded
  shopify?: ShopifyUpdate; // the last time Stavoz told Shopify something about this order, and how it went
  returns?: SaleReturn[]; // returns the customer asked for in the store, oldest first
}

/** Where a return is: asked for, approved (the customer sends it back), declined, closed (done) or cancelled */
export type ReturnStatus = "requested" | "approved" | "declined" | "closed" | "cancelled";

/** A return the customer asked for in the store (Shopify), with what they're sending back and why */
export interface SaleReturn {
  id: string; // the store's return id
  name?: string; // the store's name for it, like "#1011-R1"
  status: ReturnStatus;
  at: string; // local timestamp when the customer asked
  lines: { uid?: string; productId: string; name: string; qty: number; reason?: string; note?: string }[];
  declineNote?: string; // what the customer was told when it was declined
  /** The shop checked what came back: put back in stock, or kept out (damaged, not resellable) */
  checked?: "restocked" | "keptOut";
  /** Refunded from Stavoz (what went back to the customer), or left to do in Shopify */
  refunded?: number;
  refundLater?: boolean;
  /** A return label bought in Stavoz and sent with the return, and who pays for it (the customer: off their refund) */
  label?: ShippingLabel;
  labelPaidBy?: "customer" | "shop";
}

/** What Stavoz tells Shopify about an order */
export type ShopifyStep = "ready" | "pickedUp" | "shipped" | "delivered" | "paid";

/** The last thing Stavoz told (or tried to tell) Shopify about an order */
export interface ShopifyUpdate {
  step: ShopifyStep;
  ok: boolean;
  at: string; // local timestamp
  error?: string; // why Shopify wasn't updated
}

/** A postal address in parts, as carriers want it */
export interface Address {
  name: string;
  company?: string;
  street1: string;
  street2?: string;
  city: string;
  state: string; // province or state, like ON
  zip: string;
  country: string; // CA, US
  phone?: string;
  email?: string;
}

/** A shipping label bought through EasyPost */
export interface ShippingLabel {
  shipment: string; // EasyPost's id, to void it
  carrier: string;
  service: string;
  tracking: string;
  cost: number;
  currency: string;
  url: string; // the 4×6 label picture
  trackingUrl?: string;
  at: string; // when it was bought
  test?: boolean; // a free sample label from a test key
  voided?: string; // when it was voided
}

/** A box size kept for shipping labels, in centimetres */
export interface Box {
  name: string;
  length: number;
  width: number;
  height: number;
  weight?: number; // the last weight used with it, kg
}

/** How an order reaches the customer: picked up in store (and where), or shipped (and how) */
export interface SaleShipping {
  kind: "pickup" | "ship";
  name: string; // "Store pickup", "Standard shipping"
  place?: string; // the pickup location
  charged?: number; // what the customer paid for shipping
}

export interface LocationInfo {
  name: string;
  kind: string;
  lastCount: string | null; // YYYY-MM-DD
}

export interface LocationSummary extends LocationInfo {
  products: number;
  value: string;
  low: number;
  out: number;
}

export interface Business {
  name: string;
  currency: string;
  timeZone: string;
  defaultReorder: string;
  type: string; // template id, e.g. "bakery" or "retail"
  categories: string[];
  customFields: CustomField[];
  /** Shown on packing slips */
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  logo?: string; // a small image as a data URL
  /** Shipping labels: where parcels leave from, the boxes used, and the label paper */
  shipFrom?: Address;
  boxes?: Box[];
  labelPaper?: "4x6" | "letter";
  /** How often each device checks the cloud for the team's changes, in seconds; 0 is manual (missing: 5 minutes) */
  syncEvery?: SyncEvery;
  /** Team Messages: "on" or "off" when chosen; missing means it's on once someone else has joined the team */
  teamMessages?: "on" | "off";
}

export type SyncEvery = 0 | 30 | 60 | 300;

export type CustomFieldType = "text" | "number" | "date" | "choice";

/** A detail the business tracks on its products, like "Size" or "Allergens" */
export interface CustomField {
  id: string; // stays the same when the field is renamed
  name: string;
  type: CustomFieldType;
  options?: string[]; // for "choice"
}

/** demo: the sample bakery; own: the user's own business; null: not chosen yet (shows Welcome) */
export type Mode = "demo" | "own" | null;

export type Role = "Owner" | "Manager" | "Staff";

export interface TeamMember {
  name: string;
  email: string;
  role: Role;
  pending?: boolean;
}

/** A product in the shape the Reorder pop-up and reorder lists use */
export interface ReorderItem {
  id: string;
  name: string;
  left: number;
  reorder: number;
  loc: string;
  status: StockStatus;
  unit: string;
  unitCost: number;
  supplier?: string;
  pack?: Pack;
}

export interface Summary {
  products: number;
  categories: number;
  stockValue: string;
  low: number;
  out: number;
}

export interface ActivityRow {
  id: string;
  kind: MovementKind;
  signed: string;
  tone: string;
  name: string;
  short: string;
  detail: string;
  when: string;
}

export interface CategoryValue {
  name: string;
  valueNum: number;
  value: string;
  pct: number;
}

/** A row read from an import file */
export interface ImportRow {
  line: number;
  product: Product;
  isNew: boolean;
  newLocation: boolean;
}

export interface ImportError {
  line: number;
  message: string;
}

/** Screens the app can open, with an optional filter */
export type Screen = "dashboard" | "products" | "product" | "movements" | "locations" | "reports" | "settings" | "scan" | "sales" | "deliveries" | "assistant" | "messages";

export interface NavFilter {
  id?: string;
  status?: string;
  loc?: string;
  query?: string;
}

export type Navigate = (screen: Screen, filter?: NavFilter) => void;

export interface Supplier {
  name: string;
  email: string;
  phone: string;
  leadDays: number; // days from ordering to delivery
}

export interface Batch {
  id: string;
  productId: string;
  code: string; // batch or lot number
  bestBefore: string; // YYYY-MM-DD
  qty: number;
  loc: string;
}

export interface Alerts {
  lowStock: boolean; // notify on this device when a product reaches its reorder point
  dailySummary: boolean; // show yesterday's summary on the Dashboard
  expiry: boolean;
  expiryDays: number;
}

/** Everything Stavoz saves, as written to a backup file */
export interface BackupData {
  app: "Stavoz" | "Stakko" | "StockNest"; // older names, in backups made before the renames
  version: 2;
  savedAt: string;
  mode: Mode;
  business: Business;
  products: Product[];
  movements: Movement[];
  orders: Record<string, PurchaseOrder>;
  pastOrders?: PurchaseOrder[]; // received and cancelled supplier orders (missing in older backups)
  locations: LocationInfo[];
  team: TeamMember[];
  suppliers: Supplier[];
  batches: Batch[];
  alerts: Alerts;
  nextPo: number;
  sales?: SalesOrder[]; // customer orders (missing in backups made before orders existed)
}

/** A deleted product, kept for 30 days in Products → Recently deleted so it can be put back */
export interface DeletedProduct {
  product: Product;
  deletedAt: string; // ISO time
  by?: string; // who deleted it
}
