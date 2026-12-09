// Stavoz inside the Shopify admin (/shopify): App Bridge vouches for the person, so there's no Stavoz
// sign-in. App Bridge and Stavoz's server are pretend here; the page is the real built one.
import { expect, test } from "@playwright/test";
import { fakeCloud } from "./fakeCloud";

const SHOP = "maple-bakery.myshopify.com";
const BIZ = "00000000-0000-4000-8000-0000000000e1";

test("opens the store's business inside Shopify, with Shopify's login", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  const calls: { action: string; auth: string; body: Record<string, unknown> }[] = [];
  const records = new Map<string, { collection: string; id: string; data: unknown; deleted: boolean; updated_at: string }>();
  records.set("settings/business", { collection: "settings", id: "business", data: { name: "Maple Bakery", currency: "CAD", timeZone: "America/Toronto", defaultReorder: "5", type: "retail", categories: ["Candles"] }, deleted: false, updated_at: "2026-11-18T10:00:00Z" });

  // Shopify's App Bridge: hands out ID tokens
  await context.route("https://cdn.shopify.com/shopifycloud/app-bridge.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: `window.shopify = { idToken: async () => "id-token-from-shopify", config: { shop: "${SHOP}" } };` }),
  );
  // The server sends the Shopify page for /shopify/… (the preview server here doesn't know to)
  await context.route(/\/shopify(\/[^?]*)?(\?.*)?$/, (route) => (route.request().resourceType() === "document" ? route.fulfill({ path: "dist/shopify.html" }) : route.fallback()));
  // Stavoz's server, for the store
  await context.route("**/api/embedded/*", async (route) => {
    const action = new URL(route.request().url()).pathname.split("/").pop()!;
    const body = JSON.parse(route.request().postData() ?? "{}");
    calls.push({ action, auth: route.request().headers().authorization, body });
    const reply = (data: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
    if (action === "session") return reply({ business: { id: BIZ, name: "Maple Bakery", role: "Owner" }, shop: SHOP, userId: "42" });
    if (action === "businesses") return reply([{ id: BIZ, name: "Maple Bakery", role: "Owner" }]);
    if (action === "pull") return reply({ records: [...records.values()], latest: "2026-11-18T10:00:00Z" });
    if (action === "push") return reply({ ok: true });
    if (action === "members" || action === "invites") return reply([]);
    if (action === "linkCode") return reply({ code: "KX7P2M9Q", expires: "2026-11-18T11:00:00Z" });
    return route.fulfill({ status: 404, body: "{}" });
  });
  cloud.answers["/api/shopify/status"] = () => ({ configured: true, connected: true, shop: SHOP, shopName: "Maple Bakery", matched: 3, unmatched: [] });

  await page.goto(`/shopify?embedded=1&host=YWRtaW4&shop=${SHOP}`);
  await expect(page).toHaveURL(/\/shopify\/dashboard\?/);
  await expect(page.getByText("Welcome to Maple Bakery")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
  expect(calls[0]).toMatchObject({ action: "session", auth: "Bearer id-token-from-shopify" });
  expect(calls.find((c) => c.action === "pull")!.body).toMatchObject({ businessId: BIZ });

  // Settings: the store is the one you're in; no disconnecting from here, and a code to link another business
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/shopify\/settings/);
  await page.getByRole("tab", { name: "Connected apps" }).click();
  const card = page.getByRole("region", { name: "Shopify" });
  await expect(card).toContainText("Connected to Maple Bakery");
  await expect(card.getByRole("button", { name: "Disconnect Shopify" })).toBeHidden();
  await card.getByRole("button", { name: "Get a code" }).click();
  await expect(card).toContainText("KX7P2M9Q");
  expect(cloud.api.find((c) => c.path === "/api/shopify/status")).toBeTruthy();

  await expect(page.getByRole("tab", { name: "Team and data" })).toBeVisible();
});
