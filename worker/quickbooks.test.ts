// @vitest-environment node
import { billBody, cleanSettings, defaultAccounts, faultMessage, itemName, quoted, refundBody, requestId, saleBody, sendDoc, syncConnection, QuickBooksError, type Api, type Connection } from "./quickbooks";
import type { AccountingDoc } from "./accounting";
import type { Env } from "./shared";

const settings = { since: "2026-11-01", bills: true, channels: ["Manual" as const], billAccount: "81", incomeAccount: "79", refundAccount: "35" };
const bill: AccountingDoc = { key: "bill:1046", kind: "bill", number: "PO-1046", date: "2026-11-18", contact: "Prairie Mills", note: "Stavoz purchase order #1046", lines: [{ productId: "ING-0001", name: "Flour, 10 kg", qty: 8, unit: "bags", unitPrice: 3.5, amount: 28 }] };
const sale: AccountingDoc = { key: "sale:a", kind: "sale", number: "S-1001", date: "2026-11-18", contact: "Ana", note: "Stavoz order 1001", lines: [{ productId: "BKD-0009", name: "Croissant", qty: 4, unit: "", unitPrice: 3.75, amount: 15 }] };
const conn = (over: Partial<Connection> = {}): Connection => ({
  business_id: "6f1c2a8e-0000-4000-8000-000000000001",
  realm_id: "9130",
  company_name: "Maple Street Bakery",
  country: "CA",
  access_token: "tok",
  refresh_token: "ref",
  expires_at: new Date(Date.now() + 3600_000).toISOString(),
  settings,
  ids: {},
  sent: {},
  sold: {},
  failed: {},
  last_sync_at: null,
  last_error: null,
  connected_at: "2026-11-18T12:00:00Z",
  ...over,
});

/** A pretend QuickBooks: answers queries from a list, makes ids for everything created, and remembers each call */
function fakeApi(existing: Record<string, { Id: string }[]> = {}, fail?: (path: string) => QuickBooksError | null) {
  const calls: { method: string; path: string; body?: unknown; params?: Record<string, string> }[] = [];
  let next = 100;
  const api: Api = async (method, path, body, params) => {
    calls.push({ method, path, body, params });
    const err = fail?.(path);
    if (err) throw err;
    if (path === "query") {
      const entity = /from (\w+)/.exec(params!.query)![1];
      return { QueryResponse: existing[entity] ? { [entity]: existing[entity] } : {} };
    }
    const entity = { bill: "Bill", salesreceipt: "SalesReceipt", refundreceipt: "RefundReceipt", vendor: "Vendor", item: "Item" }[path]!;
    return { [entity]: { Id: String(next++) } };
  };
  return { api, calls };
}

describe("QuickBooks documents", () => {
  it("writes a bill against the chosen account, with the tax code when there is one", () => {
    expect(billBody(bill, "56", settings)).toEqual({
      VendorRef: { value: "56" },
      TxnDate: "2026-11-18",
      DocNumber: "PO-1046",
      PrivateNote: "Stavoz purchase order #1046",
      Line: [{ DetailType: "AccountBasedExpenseLineDetail", Amount: 28, Description: "Flour, 10 kg: 8 bags at $3.50", AccountBasedExpenseLineDetail: { AccountRef: { value: "81" } } }],
    });
    const taxed = billBody(bill, "56", { ...settings, purchaseTax: "5" });
    expect(taxed.GlobalTaxCalculation).toBe("TaxExcluded");
    expect(taxed.Line[0].AccountBasedExpenseLineDetail).toEqual({ AccountRef: { value: "81" }, TaxCodeRef: { value: "5" } });
  });

  it("writes a sales receipt with one item per product", () => {
    expect(saleBody(sale, { "BKD-0009": "7" }, settings).Line).toEqual([{ DetailType: "SalesItemLineDetail", Amount: 15, Description: "Croissant", SalesItemLineDetail: { ItemRef: { value: "7" }, Qty: 4, UnitPrice: 3.75 } }]);
  });

  it("writes a refund receipt paid from the chosen bank account", () => {
    expect(refundBody({ ...sale, kind: "refund" }, { "BKD-0009": "7" }, settings)).toMatchObject({ DepositToAccountRef: { value: "35" }, Line: [{ SalesItemLineDetail: { ItemRef: { value: "7" }, Qty: 4 } }] });
  });

  it("picks sensible accounts to start with", () => {
    const accounts = [
      { Id: "1", Name: "Services", AccountType: "Income", AccountSubType: "ServiceFeeIncome" },
      { Id: "2", Name: "Sales of Product Income", AccountType: "Income", AccountSubType: "SalesOfProductIncome" },
      { Id: "3", Name: "Cost of Goods Sold", AccountType: "Cost of Goods Sold" },
      { Id: "4", Name: "Inventory Asset", AccountType: "Other Current Asset", AccountSubType: "Inventory" },
      { Id: "5", Name: "Chequing", AccountType: "Bank" },
    ];
    expect(defaultAccounts(accounts)).toEqual({ incomeAccount: "2", billAccount: "4", refundAccount: "5" });
    expect(defaultAccounts(accounts.slice(0, 1).concat(accounts[2]))).toEqual({ incomeAccount: "1", billAccount: "3", refundAccount: undefined });
  });

  it("reads QuickBooks's errors, and keeps names and queries safe", async () => {
    const e = faultMessage({ Fault: { Error: [{ Message: "Duplicate Name Exists Error", Detail: "The name supplied already exists. : Another product, service, or category is already using this name.", code: "6240" }] } }, 400);
    expect([e.message, e.code]).toEqual(["Another product, service, or category is already using this name.", "6240"]);
    expect(faultMessage(null, 401).message).toBe("QuickBooks needs connecting again.");
    expect(quoted("Baker's Pantry")).toBe("'Baker\\'s Pantry'");
    expect(itemName("Tote: Blue  ")).toBe("Tote - Blue");
    expect(await requestId("9130", "bill:1")).toMatch(/^[0-9a-f]{40}$/);
    expect(await requestId("9130", "bill:1")).toBe(await requestId("9130", "bill:1"));
  });

  it("only keeps settings it knows, in the right shape", () => {
    const next = cleanSettings({ since: "nope", bills: false, channels: ["Shopify", "Hack"] as never, billAccount: "12; drop", incomeAccount: "79" }, settings);
    expect(next).toEqual({ since: "2026-11-01", bills: false, channels: ["Shopify"], billAccount: undefined, incomeAccount: "79", refundAccount: "35", salesTax: undefined, purchaseTax: undefined });
  });
});

describe("sending to QuickBooks", () => {
  it("finds or adds the supplier once, then sends the bill with a repeat-safe request id", async () => {
    const c = conn();
    const { api, calls } = fakeApi({ Vendor: [{ Id: "56" }] });
    expect(await sendDoc(api, c, bill)).toBe("100");
    expect(await sendDoc(api, c, { ...bill, key: "bill:1047" })).toBe("101");
    expect(calls.filter((x) => x.path === "query")).toHaveLength(1); // the supplier is remembered
    expect(calls[0].params!.query).toBe("select Id from Vendor where DisplayName = 'Prairie Mills'");
    expect(calls[1]).toMatchObject({ method: "POST", path: "bill", params: { requestid: await requestId("9130", "bill:1046") } });
    expect(c.ids.vendors).toEqual({ "Prairie Mills": "56" });
  });

  it("adds a QuickBooks item for a product the first time it's sold", async () => {
    const c = conn();
    const { api, calls } = fakeApi();
    expect(await sendDoc(api, c, sale)).toBe("101");
    expect(calls[1]).toMatchObject({ path: "item", body: { Name: "Croissant", Type: "NonInventory", Sku: "BKD-0009", IncomeAccountRef: { value: "79" } } });
    expect(c.ids.items).toEqual({ "BKD-0009": "100" });
  });

  it("uses another name when a customer already has the supplier's", async () => {
    const c = conn();
    let first = true;
    const { api, calls } = fakeApi({}, (path) => (path === "vendor" && first ? ((first = false), new QuickBooksError("Duplicate", "6240")) : null));
    await sendDoc(api, c, bill);
    expect(calls.filter((x) => x.path === "vendor").map((x) => x.body)).toEqual([{ DisplayName: "Prairie Mills" }, { DisplayName: "Prairie Mills (supplier)" }]);
  });

  it("asks for an account before sending without one", async () => {
    await expect(sendDoc(fakeApi().api, conn({ settings: { ...settings, billAccount: undefined } }), bill)).rejects.toThrow("Choose an account for supplier bills");
  });

  describe("a run", () => {
    const records: Record<string, unknown[]> = {
      orders: [{ id: "done-1046-ING-0001", data: { po: 1046, productId: "ING-0001", item: "Flour", supplier: "Prairie Mills", qty: 10, unit: "bags", total: 35, received: 10, closedAt: "2026-11-18T09:00", outcome: "received" } }],
      sales: [
        { id: "s1", data: { number: "1001", channel: "Manual", customer: "Ana", at: "2026-11-18T10:00", status: "shipped", shippedAt: "2026-11-18T11:00", lines: [{ productId: "P1", name: "Mug", qty: 1, price: 12 }] } },
        { id: "s2", data: { number: "1002", channel: "Manual", customer: "Bo", at: "2026-11-18T10:00", status: "shipped", shippedAt: "2026-11-18T11:00", lines: [{ productId: "P2", name: "Bowl", qty: 1, price: 9 }] } },
      ],
    };
    const env = { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_KEY: "k" } as Env;
    let saved: Record<string, unknown> = {};
    beforeEach(() => {
      saved = {};
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (init?.method === "PATCH") return (Object.assign(saved, JSON.parse(String(init.body))), new Response(null, { status: 204 }));
          const collection = /collection=eq\.(\w+)/.exec(url)![1];
          return new Response(JSON.stringify(records[collection]), { headers: { "Content-Type": "application/json" } });
        }),
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it("sends what's new, notes what QuickBooks turned down, and remembers both", async () => {
      const c = conn();
      const { api } = fakeApi({}, (path) => (path === "salesreceipt" && c.ids.items?.P2 ? new QuickBooksError("A tax code is required") : null));
      const r = await syncConnection(env, c, api);
      expect(r).toEqual({ sent: 2, failed: 1, waiting: 0 });
      expect(Object.keys(c.sent)).toEqual(["bill:1046", "sale:s1"]);
      expect(saved.failed).toEqual({ "sale:s2": "Order #1002 for Bo: A tax code is required" });
      expect(saved.last_error).toBeNull();

      // Next run: only the one that failed is tried again
      const again = fakeApi();
      expect(await syncConnection(env, c, again.api)).toEqual({ sent: 1, failed: 0, waiting: 0 });
      expect(again.calls.filter((x) => x.method === "POST").map((x) => x.path)).toEqual(["salesreceipt"]);
      expect(saved.failed).toEqual({});
    });

      it("refunds items returned after the sale was sent, then nothing more", async () => {
      const c = conn();
      await syncConnection(env, c, fakeApi().api);
      expect(c.sold).toEqual({ "sale:s1": { P1: 1 }, "sale:s2": { P2: 1 } });

      const s1 = records.sales[0] as { data: { lines: { returned?: number }[] } };
      s1.data.lines[0].returned = 1; // the mug came back
      try {
        const run = fakeApi();
        expect(await syncConnection(env, c, run.api)).toEqual({ sent: 1, failed: 0, waiting: 0 });
        const refund = run.calls.find((x) => x.path === "refundreceipt")!;
        expect(refund.body).toMatchObject({ DocNumber: "R-1001", DepositToAccountRef: { value: "35" }, Line: [{ Amount: 12, SalesItemLineDetail: { Qty: 1, UnitPrice: 12 } }] });
        expect(c.sold["sale:s1"]).toEqual({ P1: 0 });
        expect(Object.keys(c.sent)).toContain("refund:s1@0");
        expect(await syncConnection(env, c, fakeApi().api)).toEqual({ sent: 0, failed: 0, waiting: 0 });
      } finally {
        delete s1.data.lines[0].returned;
      }
    });

    it("asks for a refund account before refunding", async () => {
      const c = conn({ settings: { ...settings, refundAccount: undefined }, sent: { "sale:s1": "9", "sale:s2": "10", "bill:1046": "8" }, sold: { "sale:s1": { P1: 2 }, "sale:s2": { P2: 1 } } });
      expect(await syncConnection(env, c, fakeApi().api)).toEqual({ sent: 0, failed: 1, waiting: 0 });
      expect(Object.values(c.failed)).toEqual(["Refund on order #1001 for Ana: Choose the bank account refunds are paid from in Settings → Connected apps → QuickBooks."]);
    });

    it("stops at the first sign the connection is gone", async () => {
      const c = conn();
      const { api, calls } = fakeApi({}, () => new QuickBooksError("QuickBooks needs connecting again.", "", 401));
      expect(await syncConnection(env, c, api)).toEqual({ sent: 0, failed: 0, waiting: 3, error: "QuickBooks needs connecting again." });
      expect(calls).toHaveLength(1);
      expect(saved.last_error).toBe("QuickBooks needs connecting again.");
    });
  });
});
