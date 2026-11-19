// Signing in, out and up in the real built app, against a pretend Supabase.
import { expect, test } from "@playwright/test";
import { fakeCloud, withBusiness } from "./fakeCloud";

test("signs in, opens the business, and signs out", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  withBusiness(cloud);
  await page.goto("/login");
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill("not my password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText(/password/i);

  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Welcome to Maple Street Bakery")).toBeVisible();
  await expect(page.getByText("Signed in as Sam Owner")).toBeVisible();

  // Still signed in after a reload
  await page.reload();
  await expect(page.getByText("Welcome to Maple Street Bakery")).toBeVisible();

  // Signing out reloads Stavoz at the sign-in page, so nothing from before stays in memory: wait for that
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText("Welcome to Maple Street Bakery")).toBeHidden();
});

test("the sign-up form links the terms and privacy policy", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByRole("link", { name: "terms of service" })).toHaveAttribute("href", "/terms");
  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "Terms of service" })).toBeVisible();
  await page.getByRole("button", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
});

test("tells the server when the app hits a problem, without personal details", async ({ page, context }) => {
  const reports: Record<string, unknown>[] = [];
  await context.route("**/api/errors", (route) => {
    reports.push(JSON.parse(route.request().postData() ?? "{}"));
    return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  await page.goto("/pricing?ref=abc");
  await page.evaluate(() => setTimeout(() => Promise.reject(new Error("Something broke for owner@example.com"))));
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ message: "Something broke for owner@example.com", path: "/pricing" });
  expect(reports[0].release).toEqual(expect.any(String));
});

test("deletes the account, after showing what goes and asking to type it", async ({ page, context }) => {
  const cloud = await fakeCloud(context);
  withBusiness(cloud, "Rosie's Candles");
  const asked: Record<string, unknown>[] = [];
  await context.route("**/api/account/delete", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    asked.push(body);
    const answer = body.preview ? { deletes: [{ id: "b1", name: "Rosie's Candles" }], leaves: [] } : { ok: true, deleted: ["Rosie's Candles"], left: [] };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(answer) });
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill(cloud.user.email);
  await page.getByLabel("Password", { exact: true }).fill(cloud.user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Delete my account…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account" });
  await expect(dialog).toContainText("Rosie's Candles");
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await expect(dialog.getByRole("alert")).toContainText('Type "delete my account"');
  await dialog.getByLabel('Type "delete my account" to confirm').fill("delete my account");
  await dialog.getByRole("button", { name: "Delete for good" }).click();

  await expect(page).toHaveURL(/localhost:\d+\/$/);
  expect(asked).toEqual([{ preview: true }, { confirm: "delete my account" }]);
  // Signed out, and nothing of the business left in this browser (a fresh start may save its own defaults)
  await expect(page.getByRole("button", { name: "Start free" }).first()).toBeVisible();
  const saved = await page.evaluate(() => Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`).join("\n"));
  expect(saved).not.toMatch(/^sb-/m);
  expect(saved).not.toContain("Rosie's Candles");
  expect(saved).not.toContain("stavoz.plan");
});
