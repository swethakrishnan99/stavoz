// QuickBooks Online: received supplier deliveries go in as bills, finished customer orders as sales
// receipts, and items returned after that as refund receipts. The owner connects on Intuit's page; Stavoz then sends new ones every hour, or on "Send now".
// Runs on the server only. Tokens never leave it.
import { logServerError } from "./errors";
import { isPro, NEEDS_PRO } from "./plan";
import { db, json, makeState, readState, roleOf, MANAGE, type Env } from "./shared";
import { DEFAULT_CHANNELS, docLabel, toSend, type AccountingDoc, type AccountingSettings, type Channel, type DoneOrder, type SaleRecord } from "./accounting";

const AUTHORIZE = "https://appcenter.intuit.com/connect/oauth2";
const TOKENS = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const SCOPE = "com.intuit.quickbooks.accounting";
const MINOR = "75"; // Intuit retired every minor version before 75 in August 2025
/** Documents sent per run, to stay well inside the server's limits; the rest go next run */
export const PER_RUN = 12;

export const quickbooksConfigured = (env: Env) => !!(env.QUICKBOOKS_CLIENT_ID && env.QUICKBOOKS_CLIENT_SECRET && env.SUPABASE_SERVICE_KEY);
const apiBase = (env: Env) => (env.QUICKBOOKS_ENV === "sandbox" ? "https://sandbox-quickbooks.api.intuit.com" : "https://quickbooks.api.intuit.com");

export interface Connection {
  business_id: string;
  realm_id: string;
  company_name: string;
  country: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  settings: AccountingSettings;
  ids: { items?: Record<string, string>; vendors?: Record<string, string> }; // Stavoz product → QuickBooks item, supplier → vendor
  sent: Record<string, string>; // document key → QuickBooks id
  sold: Record<string, Record<string, number>>; // sale key → product → quantity QuickBooks has, so returns can be refunded
  failed: Record<string, string>; // document key → what QuickBooks said
  last_sync_at: string | null;
  last_error: string | null; // why the last run couldn't send anything (signed out, for example)
  connected_at: string;
}

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

// ── Talking to Intuit ─────────────────────────────────────────────────────────────────────────

async function tokenRequest(env: Env, form: Record<string, string>): Promise<Tokens> {
  const res = await fetch(TOKENS, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${env.QUICKBOOKS_CLIENT_ID}:${env.QUICKBOOKS_CLIENT_SECRET}`)}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  if (!res.ok) throw new Error(`QuickBooks sign-in failed (${res.status})`);
  return (await res.json()) as Tokens;
}

/** QuickBooks's words for what went wrong, short enough to show */
export class QuickBooksError extends Error {
  constructor(
    message: string,
    readonly code = "",
    readonly status = 400,
  ) {
    super(message);
  }
}

export function faultMessage(body: unknown, status: number): QuickBooksError {
  const fault = (body as { Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[] } })?.Fault?.Error?.[0];
  if (!fault) return new QuickBooksError(status === 401 ? "QuickBooks needs connecting again." : `QuickBooks didn't answer (${status}).`, "", status);
  const detail = (fault.Detail ?? "").replace(/^.*?:\s*/, "");
  return new QuickBooksError((detail || fault.Message || "QuickBooks said no.").slice(0, 300), fault.code ?? "", status);
}

/** A live access token, refreshed when it's about to run out (QuickBooks gives a new refresh token each time: kept) */
async function accessToken(env: Env, c: Connection): Promise<string> {
  if (new Date(c.expires_at).getTime() - Date.now() > 5 * 60_000) return c.access_token;
  const t = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: c.refresh_token });
  c.access_token = t.access_token;
  c.refresh_token = t.refresh_token;
  c.expires_at = new Date(Date.now() + t.expires_in * 1000).toISOString();
  await save(env, c, { access_token: c.access_token, refresh_token: c.refresh_token, expires_at: c.expires_at });
  return c.access_token;
}

export type Api = (method: "GET" | "POST", path: string, body?: unknown, params?: Record<string, string>) => Promise<Record<string, unknown>>;

function apiFor(env: Env, c: Connection): Api {
  return async (method, path, body, params = {}) => {
    const url = new URL(`${apiBase(env)}/v3/company/${c.realm_id}/${path}`);
    url.searchParams.set("minorversion", MINOR);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${await accessToken(env, c)}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data || data.Fault) throw faultMessage(data, res.status);
    return data;
  };
}

/** Text inside a QuickBooks query's quotes */
export const quoted = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

async function query<T>(api: Api, entity: string, sql: string): Promise<T[]> {
  const r = (await api("GET", "query", undefined, { query: sql })) as { QueryResponse?: Record<string, T[]> };
  return r.QueryResponse?.[entity] ?? [];
}

// ── Accounts and tax codes to choose from ──────────────────────────────────────────────────────

export interface Account {
  Id: string;
  Name: string;
  AccountType: string;
  AccountSubType?: string;
}

export interface Options {
  accounts: { id: string; name: string; type: string }[];
  taxCodes: { id: string; name: string }[];
}

async function options(api: Api): Promise<Options & { raw: Account[] }> {
  const raw = await query<Account>(api, "Account", "select * from Account where Active = true maxresults 1000");
  const codes = await query<{ Id: string; Name: string }>(api, "TaxCode", "select * from TaxCode where Active = true maxresults 200").catch(() => []);
  return {
    raw,
    accounts: raw.map((a) => ({ id: a.Id, name: a.Name, type: a.AccountType })).sort((a, b) => a.name.localeCompare(b.name)),
    taxCodes: codes.map((t) => ({ id: t.Id, name: t.Name })),
  };
}

/** Sensible accounts to start with: sales to product income, bills to the inventory asset (or cost of goods sold) */
export function defaultAccounts(accounts: Account[]): Pick<AccountingSettings, "billAccount" | "incomeAccount" | "refundAccount" | "shippingAccount"> {
  const find = (...tests: ((a: Account) => boolean)[]) => tests.map((t) => accounts.find(t)).find(Boolean)?.Id;
  return {
    incomeAccount: find(
      (a) => a.AccountSubType === "SalesOfProductIncome",
      (a) => a.AccountType === "Income",
    ),
    billAccount: find(
      (a) => a.AccountSubType === "Inventory",
      (a) => a.AccountType === "Cost of Goods Sold",
      (a) => a.AccountType === "Expense",
    ),
    refundAccount: find((a) => a.AccountType === "Bank"),
    shippingAccount: find((a) => a.AccountType === "Expense" && /shipping|postage|freight|delivery/i.test(a.Name ?? "")),
  };
}

// ── Building QuickBooks documents ───────────────────────────────────────────────────────────────

const money = (n: number) => `$${n.toFixed(2)}`;
/** QuickBooks item names: up to 100 characters, and a colon would make it a sub-item */
export const itemName = (name: string) => name.replace(/:/g, " -").replace(/\s+/g, " ").trim().slice(0, 100) || "Item";

export function billBody(d: AccountingDoc, vendorId: string, s: AccountingSettings) {
  return {
    VendorRef: { value: vendorId },
    TxnDate: d.date,
    DocNumber: d.number.slice(0, 21),
    PrivateNote: d.note,
    ...(s.purchaseTax && { GlobalTaxCalculation: "TaxExcluded" }),
    Line: d.lines.map((l) => ({
      DetailType: "AccountBasedExpenseLineDetail",
      Amount: l.amount,
      Description: `${l.name}: ${l.qty} ${l.unit} at ${money(l.unitPrice)}`.trim(),
      AccountBasedExpenseLineDetail: { AccountRef: { value: s.billAccount }, ...(s.purchaseTax && { TaxCodeRef: { value: s.purchaseTax } }) },
    })),
  };
}

export function saleBody(d: AccountingDoc, itemIds: Record<string, string>, s: AccountingSettings) {
  return {
    TxnDate: d.date,
    DocNumber: d.number.slice(0, 21),
    PrivateNote: d.note,
    ...(s.salesTax && { GlobalTaxCalculation: "TaxExcluded" }),
    Line: d.lines.map((l) => ({
      DetailType: "SalesItemLineDetail",
      Amount: l.amount,
      Description: l.name,
      SalesItemLineDetail: { ItemRef: { value: itemIds[l.productId] }, Qty: l.qty, UnitPrice: l.unitPrice, ...(s.salesTax && { TaxCodeRef: { value: s.salesTax } }) },
    })),
  };
}

/** Money back for returned items: like a sales receipt, paid from the chosen bank account */
export function refundBody(d: AccountingDoc, itemIds: Record<string, string>, s: AccountingSettings) {
  return { ...saleBody(d, itemIds, s), DepositToAccountRef: { value: s.refundAccount } };
}

/** Same document, same id: QuickBooks makes it once even if a run is retried (up to 50 characters) */
export async function requestId(realm: string, key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${realm} ${key}`));
  return [...new Uint8Array(digest)]
    .slice(0, 20)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function vendorId(api: Api, c: Connection, name: string): Promise<string> {
  const known = c.ids.vendors?.[name];
  if (known) return known;
  const display = name.slice(0, 500) || "Supplier";
  const found = await query<{ Id: string }>(api, "Vendor", `select Id from Vendor where DisplayName = ${quoted(display)}`);
  let id = found[0]?.Id;
  if (!id) {
    try {
      id = ((await api("POST", "vendor", { DisplayName: display })) as { Vendor: { Id: string } }).Vendor.Id;
    } catch (e) {
      // The name is taken by a customer or employee (names are shared across them in QuickBooks)
      if (!(e instanceof QuickBooksError && e.code === "6240")) throw e;
      id = ((await api("POST", "vendor", { DisplayName: `${display} (supplier)`.slice(0, 500) })) as { Vendor: { Id: string } }).Vendor.Id;
    }
  }
  c.ids.vendors = { ...c.ids.vendors, [name]: id };
  return id;
}

async function itemId(api: Api, c: Connection, productId: string, name: string, income: string): Promise<string> {
  const known = c.ids.items?.[productId];
  if (known) return known;
  const n = itemName(name);
  const found = await query<{ Id: string }>(api, "Item", `select Id from Item where Name = ${quoted(n)}`);
  const id = found[0]?.Id ?? ((await api("POST", "item", { Name: n, Type: "NonInventory", Sku: productId.slice(0, 100), IncomeAccountRef: { value: income } })) as { Item: { Id: string } }).Item.Id;
  c.ids.items = { ...c.ids.items, [productId]: id };
  return id;
}

/** Send one document; returns its QuickBooks id */
export async function sendDoc(api: Api, c: Connection, d: AccountingDoc): Promise<string> {
  const s = c.settings;
  const params = { requestid: await requestId(c.realm_id, d.key) };
  if (d.kind === "bill") {
    // A shipping label's cost goes to the shipping account, when one is chosen
    const label = d.key.startsWith("label:");
    const account = label ? (s.shippingAccount ?? s.billAccount) : s.billAccount;
    if (!account) throw new QuickBooksError(label ? "Choose an account for shipping labels in Settings → Connected apps → QuickBooks." : "Choose an account for supplier bills in Settings → Connected apps → QuickBooks.");
    const r = (await api("POST", "bill", billBody(d, await vendorId(api, c, d.contact), { ...s, billAccount: account }), params)) as { Bill: { Id: string } };
    return r.Bill.Id;
  }
  if (!s.incomeAccount) throw new QuickBooksError("Choose an account for sales in Settings → Connected apps → QuickBooks.");
  if (d.kind === "refund" && !s.refundAccount) throw new QuickBooksError("Choose the bank account refunds are paid from in Settings → Connected apps → QuickBooks.");
  const ids: Record<string, string> = {};
  for (const l of d.lines) ids[l.productId] = await itemId(api, c, l.productId, l.name, s.incomeAccount);
  if (d.kind === "refund") {
    const r = (await api("POST", "refundreceipt", refundBody(d, ids, s), params)) as { RefundReceipt: { Id: string } };
    return r.RefundReceipt.Id;
  }
  const r = (await api("POST", "salesreceipt", saleBody(d, ids, s), params)) as { SalesReceipt: { Id: string } };
  return r.SalesReceipt.Id;
}

// ── Database ──────────────────────────────────────────────────────────────────────────────────

async function connectionOf(env: Env, businessId: string): Promise<Connection | null> {
  const res = await db(env, `quickbooks_connections?business_id=eq.${businessId}&select=*`);
  const rows = res.ok ? ((await res.json()) as Connection[]) : [];
  return rows[0] ?? null;
}

async function save(env: Env, c: Connection, fields: Partial<Connection>) {
  await db(env, `quickbooks_connections?business_id=eq.${c.business_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(fields) });
}

async function recordsOf<T>(env: Env, businessId: string, filter: string): Promise<T[]> {
  const res = await db(env, `records?business_id=eq.${businessId}&${filter}&deleted=eq.false&select=id,data`);
  if (!res.ok) throw new Error(`Couldn't read records (${res.status})`);
  return ((await res.json()) as { id: string; data: T }[]).map((r) => ({ ...r.data, id: r.id }));
}

const doneOrders = (env: Env, b: string) => recordsOf<DoneOrder>(env, b, "collection=eq.orders&id=like.done-*");
const salesOf = (env: Env, b: string) => recordsOf<SaleRecord>(env, b, "collection=eq.sales");

// ── Sending ───────────────────────────────────────────────────────────────────────────────────

export interface SyncResult {
  sent: number;
  failed: number;
  waiting: number; // still to send after this run
  error?: string; // why nothing could be sent (connection or settings)
}

/** Send what's new (up to PER_RUN documents) and remember what was sent */
export async function syncConnection(env: Env, c: Connection, api: Api = apiFor(env, c)): Promise<SyncResult> {
  c.ids ??= {};
  c.sent ??= {};
  c.failed ??= {};
  c.sold ??= {};
  const docs = toSend(await doneOrders(env, c.business_id), await salesOf(env, c.business_id), c.settings, c.sent, c.failed, c.sold);
  let sent = 0;
  let failed = 0;
  let error: string | undefined;
  if (!docs.length) {
    c.last_error = null;
    await save(env, c, { last_sync_at: new Date().toISOString(), last_error: null });
    return { sent, failed, waiting: 0 };
  }
  for (const d of docs.slice(0, PER_RUN)) {
    try {
      c.sent[d.key] = await sendDoc(api, c, d);
      if (d.sale && d.after) c.sold[d.sale] = d.after;
      delete c.failed[d.key];
      // An earlier refund attempt for the same order is replaced by this one
      if (d.kind === "refund") for (const k of Object.keys(c.failed)) if (k.startsWith(d.key.split("@")[0] + "@")) delete c.failed[k];
      sent++;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong";
      // Signed out or not allowed: nothing else will go through either
      if (e instanceof QuickBooksError && (e.status === 401 || e.status === 403)) {
        error = message;
        break;
      }
      if (!(e instanceof QuickBooksError)) {
        error = message;
        break;
      }
      c.failed[d.key] = `${docLabel(d)}: ${message}`;
      failed++;
    }
  }
  c.last_sync_at = new Date().toISOString();
  c.last_error = error ?? null;
  await save(env, c, { ids: c.ids, sent: c.sent, sold: c.sold, failed: c.failed, last_sync_at: c.last_sync_at, last_error: c.last_error });
  return { sent, failed, waiting: Math.max(0, docs.length - sent - failed), ...(error && { error }) };
}

/** Every connected business: run hourly by the scheduler */
export async function syncAll(env: Env) {
  if (!quickbooksConfigured(env)) return;
  const res = await db(env, "quickbooks_connections?select=*");
  if (!res.ok) return;
  for (const c of (await res.json()) as Connection[]) {
    try {
      // Sending to QuickBooks is Pro: what's waiting goes once Pro starts
      if (!(await isPro(env, c.business_id))) continue;
      await syncConnection(env, c);
    } catch (e) {
      console.error("quickbooks sync", c.business_id, e);
    }
  }
}

// ── Requests from the app ─────────────────────────────────────────────────────────────────────

const CHANNELS: Channel[] = ["Manual", "Shopify", "Square", "WooCommerce", "Etsy"];

/** Only known fields, in the right shape */
export function cleanSettings(input: Partial<AccountingSettings>, current: AccountingSettings): AccountingSettings {
  const id = (v: unknown) => (typeof v === "string" && /^\d{1,20}$/.test(v) ? v : undefined);
  return {
    since: typeof input.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.since) ? input.since : current.since,
    bills: typeof input.bills === "boolean" ? input.bills : current.bills,
    channels: Array.isArray(input.channels) ? CHANNELS.filter((ch) => input.channels!.includes(ch)) : current.channels,
    billAccount: "billAccount" in input ? id(input.billAccount) : current.billAccount,
    incomeAccount: "incomeAccount" in input ? id(input.incomeAccount) : current.incomeAccount,
    refundAccount: "refundAccount" in input ? id(input.refundAccount) : current.refundAccount,
    salesTax: "salesTax" in input ? id(input.salesTax) : current.salesTax,
    purchaseTax: "purchaseTax" in input ? id(input.purchaseTax) : current.purchaseTax,
    labels: typeof input.labels === "boolean" ? input.labels : current.labels,
    shippingAccount: "shippingAccount" in input ? id(input.shippingAccount) : current.shippingAccount,
  };
}

async function status(env: Env, request: Request) {
  if (!quickbooksConfigured(env)) return json({ configured: false });
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const c = await connectionOf(env, businessId);
  if (!c) return json({ configured: true, connected: false });
  const waiting = toSend(await doneOrders(env, businessId), await salesOf(env, businessId), c.settings, c.sent ?? {}, {}, c.sold ?? {}).length;
  const keys = Object.keys(c.sent ?? {});
  return json({
    configured: true,
    connected: true,
    companyName: c.company_name,
    sandbox: env.QUICKBOOKS_ENV === "sandbox",
    connectedAt: c.connected_at,
    lastSyncAt: c.last_sync_at,
    lastError: c.last_error,
    settings: c.settings,
    sent: { bills: keys.filter((k) => k.startsWith("bill:")).length, sales: keys.filter((k) => k.startsWith("sale:")).length, refunds: keys.filter((k) => k.startsWith("refund:")).length },
    failed: Object.values(c.failed ?? {}),
    waiting,
  });
}

/** POST /api/quickbooks/connect { businessId } → Intuit's page where the owner allows Stavoz in */
async function connect(env: Env, request: Request) {
  if (!quickbooksConfigured(env)) return json({ error: "QuickBooks isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can connect QuickBooks" }, 403);
  if (!(await isPro(env, businessId))) return json({ error: NEEDS_PRO }, 402);
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", env.QUICKBOOKS_CLIENT_ID!);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("redirect_uri", `${new URL(request.url).origin}/api/quickbooks/callback`);
  url.searchParams.set("state", await makeState(businessId, env.QUICKBOOKS_CLIENT_SECRET!));
  return json({ url: url.toString() });
}

/** GET /api/quickbooks/callback?code&realmId&state: Intuit sends the owner back here */
async function callback(env: Env, request: Request) {
  const url = new URL(request.url);
  const back = (result: string) => Response.redirect(`${url.origin}/settings/apps?quickbooks=${result}`, 302);
  if (!quickbooksConfigured(env)) return back("failed");
  if (url.searchParams.get("error") === "access_denied") return back("cancelled");
  const code = url.searchParams.get("code");
  const realm = url.searchParams.get("realmId") ?? "";
  const businessId = await readState(url.searchParams.get("state") ?? "", env.QUICKBOOKS_CLIENT_SECRET!);
  if (!code || !businessId || !/^\d{1,30}$/.test(realm)) return back("failed");
  try {
    const t = await tokenRequest(env, { grant_type: "authorization_code", code, redirect_uri: `${url.origin}/api/quickbooks/callback` });
    const c: Connection = {
      business_id: businessId,
      realm_id: realm,
      company_name: "",
      country: "",
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      settings: { since: new Date().toISOString().slice(0, 10), bills: true, channels: DEFAULT_CHANNELS },
      ids: {},
      sent: {},
      sold: {},
      failed: {},
      last_sync_at: null,
      last_error: null,
      connected_at: new Date().toISOString(),
    };
    const api = apiFor(env, c);
    const info = ((await api("GET", `companyinfo/${realm}`)) as { CompanyInfo?: { CompanyName?: string; Country?: string } }).CompanyInfo;
    c.company_name = info?.CompanyName ?? "";
    c.country = info?.Country ?? "";
    c.settings = { ...c.settings, ...defaultAccounts((await options(api)).raw) };
    // Connecting again (or another business had this company): one QuickBooks company follows one business
    const taken = await db(env, `quickbooks_connections?realm_id=eq.${realm}&business_id=neq.${businessId}&select=business_id`);
    if (taken.ok && ((await taken.json()) as unknown[]).length) return back("taken");
    const old = await connectionOf(env, businessId);
    if (old?.realm_id === realm) Object.assign(c, { settings: { ...c.settings, ...old.settings, refundAccount: old.settings.refundAccount ?? c.settings.refundAccount }, ids: old.ids, sent: old.sent, sold: old.sold ?? {}, connected_at: old.connected_at });
    const res = await db(env, "quickbooks_connections", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(c) });
    if (!res.ok) throw new Error(`Couldn't save the connection (${res.status})`);
    return back("connected");
  } catch (e) {
    console.error("quickbooks callback", e);
    return back("failed");
  }
}

async function disconnect(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can disconnect QuickBooks" }, 403);
  const c = await connectionOf(env, businessId);
  if (c && quickbooksConfigured(env)) {
    // Tell Intuit too, so the connection disappears from the owner's QuickBooks apps list
    await fetch(REVOKE, {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${env.QUICKBOOKS_CLIENT_ID}:${env.QUICKBOOKS_CLIENT_SECRET}`)}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ token: c.refresh_token }),
    }).catch(() => undefined);
  }
  await db(env, `quickbooks_connections?business_id=eq.${businessId}`, { method: "DELETE" });
  return json({ ok: true });
}

/** POST /api/quickbooks/options { businessId }: accounts and tax codes to choose from */
async function getOptions(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can change QuickBooks settings" }, 403);
  const c = await connectionOf(env, businessId);
  if (!c) return json({ error: "QuickBooks isn't connected" }, 404);
  const { accounts, taxCodes } = await options(apiFor(env, c));
  return json({ accounts, taxCodes });
}

/** POST /api/quickbooks/settings { businessId, settings } */
async function saveSettings(env: Env, request: Request) {
  const { businessId, settings } = (await request.json()) as { businessId: string; settings: Partial<AccountingSettings> };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can change QuickBooks settings" }, 403);
  const c = await connectionOf(env, businessId);
  if (!c) return json({ error: "QuickBooks isn't connected" }, 404);
  const next = cleanSettings(settings ?? {}, c.settings);
  // New settings may fix what failed before: try those again
  await save(env, c, { settings: next, failed: {} });
  return json({ settings: next });
}

/** POST /api/quickbooks/sync { businessId }: send now (owners and managers) */
async function sync(env: Env, request: Request) {
  if (!quickbooksConfigured(env)) return json({ error: "QuickBooks isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can send to QuickBooks" }, 403);
  const c = await connectionOf(env, businessId);
  if (!c) return json({ error: "QuickBooks isn't connected" }, 404);
  if (!(await isPro(env, businessId))) return json({ error: NEEDS_PRO }, 402);
  return json(await syncConnection(env, c));
}

export async function handleQuickBooks(request: Request, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/quickbooks/callback" && request.method === "GET") return await callback(env, request);
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    if (path === "/api/quickbooks/status") return await status(env, request);
    if (path === "/api/quickbooks/connect") return await connect(env, request);
    if (path === "/api/quickbooks/disconnect") return await disconnect(env, request);
    if (path === "/api/quickbooks/options") return await getOptions(env, request);
    if (path === "/api/quickbooks/settings") return await saveSettings(env, request);
    if (path === "/api/quickbooks/sync") return await sync(env, request);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    // QuickBooks saying no (a missing account, for example) is for the owner, not a problem in Stavoz
    if (!(e instanceof QuickBooksError)) ctx?.waitUntil(logServerError(env, path, e));
    const message = e instanceof QuickBooksError ? e.message : "Something went wrong";
    return json({ error: message }, 500);
  }
}
