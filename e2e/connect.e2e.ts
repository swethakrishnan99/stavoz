// Connecting Shopify and QuickBooks in the real built app, with its offline copy (service worker) running,
// the way people use it. These are the flows that broke this week: the offline copy answered Shopify's
// return address itself, and an install from Shopify while signed out got lost.
import { expect, test, type Page } from "@playwright/test";
import { fakeCloud, withBusiness, type FakeCloud } from "./fakeCloud";

/** Where the app runs in these tests (outside pages send people back here) */
const app = () => String(test.info().project.use.baseURL);

async function signIn(page: Page, cloud: FakeCloud) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** The offline copy is installed and in charge of this tab, as for anyone who's opened Stavoz before */
async function offlineCopyRunning(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("connects Shopify: out to Shopify's page and back through the server", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  let connected = false;
  cloud.answers["/api/shopify/status"] = () => ({ configured: true, connected, ...(connected && { shop: "maple-bakery.myshopify.com", shopName: "Maple Bakery", matched: 0, unmatched: [] }) });
  cloud.answers["/api/shopify/connect"] = () => ({ url: "https://maple-bakery.myshopify.com/admin/oauth/authorize?client_id=x" });
  // Shopify's permission page sends the owner back to Stavoz's server…
  await context.route("https://maple-bakery.myshopify.com/**", (route) => route.fulfill({ status: 302, headers: { Location: `${app()}/api/shopify/callback?code=abc&shop=maple-bakery.myshopify.com` } }));
  // …which must get the request (not the offline copy), finish, and send them to Settings
  let serverSawCallback = false;
  await context.route("**/api/shopify/callback?*", (route) => {
    serverSawCallback = true;
    connected = true;
    return route.fulfill({ status: 302, headers: { Location: "/settings/apps?shopify=connected" } });
  });

  await signIn(page, cloud);
  await expect(page).toHaveURL(/\/dashboard$/);
  await offlineCopyRunning(page);
  await page.goto("/settings/apps?open=shopify");
  const card = page.getByRole("region", { name: "Shopify" });
  await card.getByLabel("Store address").fill("maple-bakery");
  await card.getByRole("button", { name: "Connect Shopify" }).click();

  // The page was already on /settings/apps before the click, so wait for the result, not the address
  await expect(page.getByText("Shopify is connected.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/apps$/);
  expect(serverSawCallback).toBe(true);
  await expect(card).toContainText("Connected to Maple Bakery");
  expect(cloud.api.find((c) => c.path === "/api/shopify/connect")!.body).toEqual({ businessId: "00000000-0000-4000-8000-0000000000b1", shop: "maple-bakery" });
});

test("opened from Shopify while signed out: signs in, then finishes connecting", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  let connected = false;
  cloud.answers["/api/shopify/status"] = () => ({ configured: true, connected, ...(connected && { shop: "maple-bakery.myshopify.com", shopName: "Maple Bakery", matched: 0, unmatched: [] }) });
  cloud.answers["/api/shopify/installed"] = () => ((connected = true), { result: "connected" });

  const launch = "embedded=1&hmac=abc123&host=YWRtaW4&shop=maple-bakery.myshopify.com&timestamp=1763500000";
  await page.goto(`/?${launch}`);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/settings\/apps$/);
  await expect(page.getByText("Shopify is connected.")).toBeVisible();
  expect(cloud.api.find((c) => c.path === "/api/shopify/installed")!.body).toEqual({ businessId: "00000000-0000-4000-8000-0000000000b1", launch });
});

test("connects QuickBooks: out to Intuit's page and back through the server", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  let connected = false;
  cloud.answers["/api/quickbooks/status"] = () =>
    connected
      ? { configured: true, connected: true, companyName: "Maple Street Bakery Ltd", connectedAt: new Date().toISOString(), lastSyncAt: null, lastError: null, settings: { since: "2026-11-18", bills: true, channels: ["Manual"], billAccount: "4", incomeAccount: "2", refundAccount: "7" }, sent: { bills: 0, sales: 0, refunds: 0 }, failed: [], waiting: 0 }
      : { configured: true, connected: false };
  cloud.answers["/api/quickbooks/connect"] = () => ({ url: "https://appcenter.intuit.com/connect/oauth2?client_id=x" });
  await context.route("https://appcenter.intuit.com/**", (route) => route.fulfill({ status: 302, headers: { Location: `${app()}/api/quickbooks/callback?code=abc&realmId=9130&state=s` } }));
  await context.route("**/api/quickbooks/callback?*", (route) => ((connected = true), route.fulfill({ status: 302, headers: { Location: "/settings/apps?quickbooks=connected" } })));

  await signIn(page, cloud);
  await expect(page).toHaveURL(/\/dashboard$/);
  await offlineCopyRunning(page);
  await page.goto("/settings/apps?open=quickbooks");
  await page.getByRole("region", { name: "QuickBooks" }).getByRole("button", { name: "Connect QuickBooks" }).click();

  await expect(page.getByText("QuickBooks is connected.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/apps$/);
  await expect(page.getByRole("region", { name: "QuickBooks" })).toContainText("Connected to Maple Street Bakery Ltd");
});
