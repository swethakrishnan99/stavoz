// Starting Pro by card: out to Stripe's page and back, in the real built app (Stripe and the server are pretend)
import { expect, test } from "@playwright/test";
import { fakeCloud, withBusiness } from "./fakeCloud";

const app = () => String(test.info().project.use.baseURL);

test("a Free business starts its 14-day Pro trial by card", async ({ page, context }) => {
  // Paid plans start once the free beta is over
  await context.clock.setFixedTime(new Date("2027-05-01T12:00:00Z"));
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  let paid = false;
  const prices = { currency: "CAD", month: 19, year: 190 };
  cloud.answers["/api/billing/status"] = () =>
    paid
      ? { pro: true, source: "stripe", status: "trialing", interval: "year", trialEndsAt: "2026-12-02T12:00:00Z", canTrial: false, payWith: "stripe", owner: true, prices, limits: { products: 500, team: 3 } }
      : { pro: false, canTrial: true, payWith: "stripe", owner: true, prices, limits: { products: 500, team: 3 } };
  let checkout: Record<string, unknown> | null = null;
  await context.route("**/api/billing/checkout", (route) => {
    checkout = JSON.parse(route.request().postData() ?? "{}");
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ url: "https://checkout.stripe.com/c/pay/cs_test_1" }) });
  });
  // Stripe's page: paying sends the owner back to Stavoz
  await context.route("https://checkout.stripe.com/**", (route) => ((paid = true), route.fulfill({ status: 302, headers: { Location: `${app()}/settings/account?billing=success` } })));

  await page.goto("/login");
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Free plan ·")).toBeVisible();

  await page.goto("/settings/account");
  const card = page.getByRole("region", { name: "Plan" });
  await expect(card).toContainText("You're on Free");
  await card.getByRole("button", { name: "Start 14-day free trial" }).click();

  await expect(page.getByText("Thanks! Pro is on.")).toBeVisible();
  await expect(card).toContainText("free trial until December 2, 2026");
  expect(checkout).toEqual({ businessId: "00000000-0000-4000-8000-0000000000b1", interval: "year" });
  await expect(page.getByText("Pro trial ·")).toBeVisible();
});

test("during the free beta, every business has Pro for free and can't be charged", async ({ page, context }) => {
  await context.clock.setFixedTime(new Date("2026-12-10T12:00:00Z"));
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  const prices = { currency: "CAD", month: 19, year: 190 };
  cloud.answers["/api/billing/status"] = () => ({ pro: true, canTrial: true, payWith: "stripe", owner: true, prices, limits: { products: 500, team: 3 }, beta: "2027-04-01T00:00:00-04:00" });

  await page.goto("/login");
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/settings/account");
  const card = page.getByRole("region", { name: "Plan" });
  await expect(card).toContainText("Pro, free during the beta");
  await expect(card).toContainText("until April 1, 2027");
  await expect(card.getByRole("button")).toHaveCount(0);

  await page.goto("/pricing");
  await expect(page.getByText("Free beta: every Pro feature is free until April 1, 2027. No card needed.")).toBeVisible();
});
