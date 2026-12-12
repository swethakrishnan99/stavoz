# Getting Stavoz on the Shopify App Store

What's built, what to set in Shopify, the listing text, and what to hand in for review.
Shopify's rules: https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements

## What the code does now

- **Inside the Shopify admin.** Stavoz opens at `https://stavoz.app/shopify` in the admin, with App Bridge
  (rule 2.2.3). There's no Stavoz sign-in there: the admin's ID token is checked by the server
  (`worker/embedded.ts`), so it works without third-party cookies (1.1.1).
- **Installing.** Installs start from Shopify (2.3.1). The first time Stavoz opens, the server swaps the ID
  token for the store's access token (token exchange, 2.3.2) and makes a business for the store, so the
  merchant lands straight in the app (2.3.3). Installing again later finds the same business (2.3.4).
- **Merchants who already use stavoz.app.** Inside Shopify, Settings → Shopify → **Get a code**; at
  stavoz.app, Settings → Shopify → type the code → the store moves to that business.
- **Uninstalling** removes the connection (webhook `APP_UNINSTALLED`), and the privacy webhooks
  (`customers/data_request`, `customers/redact`, `shop/redact`) are handled.
- **On stavoz.app**, once `SHOPIFY_INSTALL_URL` is set, the Shopify card stops asking for a store address
  and links to the App Store listing instead.
- **Billing:** Free, plus Pro at US$19 a month or US$190 a year with a 14-day free trial, charged through
  Shopify's Billing API inside the admin (1.2.1). Merchants start, switch and cancel Pro themselves in
  Settings → Team and data → Plan (1.2.3), and installing again asks for approval again (1.2.2).

## 1. Settings in the Shopify Dev Dashboard (your app → Versions → new version)

| Setting | Value |
|---|---|
| App URL | `https://stavoz.app/shopify` |
| Embed app in Shopify admin | On |
| Use legacy install flow | **Off** (Shopify installs it and Stavoz finishes on first open) |
| Scopes | `read_orders, read_products, read_inventory, write_inventory, read_locations, read_merchant_managed_fulfillment_orders, write_merchant_managed_fulfillment_orders, write_orders, write_fulfillments, write_returns` |
| Redirect URLs | `https://stavoz.app/api/shopify/callback` (still used by stores connected from stavoz.app) |
| Webhooks API version | `2026-10` |
| Compliance webhooks (all three) | `https://stavoz.app/api/shopify/webhook` |

Release the version. Then open your test store's admin → Apps → Stavoz: it should open inside the admin.

**Protected customer data:** in the Dev Dashboard (API access → Protected customer data), request access
to customer **name**, **address**, **phone** and **email** (Stavoz shows them on orders to pack and on packing slips), and fill in the data
protection questions. Answers that match the privacy policy: data is used only to fulfil orders; kept
until the merchant deletes it or uninstalls; encrypted in transit; staff access limited; customer
redaction requests honoured.

## 2. After it's listed

In Cloudflare → Workers → stavoz → Settings → Variables, add `SHOPIFY_INSTALL_URL` = the listing's address
(like `https://apps.shopify.com/stavoz`).

## 3. Listing text (paste and adjust)

Shopify doesn't allow statistics, "the best/first/only", reviews, prices in images, or Shopify's logo in
the icon or screenshots (rules 4.3, 4.4). The text below follows that.

**App name:** Stavoz Inventory & Purchase Orders

**Subtitle:** Purchase orders, stock counts and reorder dates for small shops and makers

**Introduction:**
Know what you have, what's coming, and when to reorder. Stavoz keeps purchase orders, supplier deliveries,
stock counts and your Shopify stock in one simple place, on your phone or computer.

**Details:**
Stavoz is inventory for small shops and makers. Import your Shopify products in one click, and Stavoz
keeps your store's available stock in line with what's on your shelves, holding stock for orders that
haven't shipped yet. Group what's running low into one purchase order per supplier, track each delivery
until it arrives, and receive it, including part deliveries. Stavoz looks at how fast each product sells
and how long its supplier takes, and tells you when to order so you don't run out. Count stock with your
phone's camera, even without internet. Makers can track recipes, batches and expiry dates.

**Feature list (short lines):**
- One-click import of your Shopify products
- Purchase orders grouped by supplier, with delivery tracking
- Reorder dates from sales speed and supplier lead time
- Barcode stock counts with your phone, even offline
- Recipes, batches and expiry dates for makers
- Store stock kept in line with your shelves

**Tags:** Inventory, Purchase orders, Stock counts (choose the closest ones Shopify offers)

**Pricing (both plans, rule 4.2.1):**
- Free: up to 500 products and 3 people; purchase orders, deliveries, stock counts, recipes, importing from Shopify.
- Pro, US$19/month or US$190/year, 14-day free trial: unlimited products and people, Shopify sync (orders in,
  stock out), Square and QuickBooks, and reorder dates ("order 40 by Friday").

**Languages:** English only (4.3.2).

**Screenshots (1600×900):** the dashboard with "Order 21 bags today", Order by supplier, a purchase order
being received, a product page with "Lasts about", Settings → Shopify with the import. Real app screens,
each different (4.4.4, 4.4.5), no prices in them.

**Keywords people search for:** our blog post on Stocky (`/blog/shopify-stocky-alternative/`) does the
"Stocky replacement" job. Keep "Stocky" out of the app name and images.

## 4. What to hand in for review

- **Screencast** (English, 2 to 4 minutes): install on a development store → Stavoz opens inside the admin
  → import products → a low-stock product shows "order by" → place a purchase order → receive it → see the
  store's stock change in Shopify. (4.5.3)
- **Testing instructions:** "No separate login: Stavoz uses the Shopify admin's login. Install, then open
  Apps → Stavoz. To see orders arrive, place a test order in the store." Nothing to exempt from 2FA,
  because there's no Stavoz login inside Shopify (4.5.4, 4.5.5).
- **Emergency developer contact** in the Partner Dashboard (4.5.6).
- **Privacy policy URL:** `https://stavoz.app/privacy`. **Support:** `hello@stavoz.app`, `https://stavoz.app/help`.
- **App icon:** 1200×1200, the Stavoz mark only.
