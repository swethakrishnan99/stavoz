---
title: How to test Shopify orders without paying (test payment gateway)
description: Place test orders in Shopify without real money: turn on the test payment gateway, the test card numbers to use, and what to check before you open.
date: 2026-12-14
tags: Shopify, Small shops
---

Before you open a Shopify store, or after connecting a new app, you want to see a real order go all the way through: checkout, the order email, stock coming off, packing and shipping. You can do all of that **without spending money** by placing test orders. Here's how, including the part that trips most people up: the test option is hidden.

## Two ways to place test orders

Shopify gives you two:

1. **The test payment gateway** (it used to be called the *Bogus Gateway*). It pretends to be a card payment, works on development and test stores, and costs nothing.
2. **Shopify Payments test mode.** It uses Shopify's real card payment set-up in a test mode, with test card numbers. It can need a paid plan and business details first, depending on your country.

If you're not sure, use the test payment gateway.

## Turn on the test payment gateway

This is where people get stuck: **it doesn't show up while Shopify Payments (or another card provider) is switched on**, and it doesn't show in the list until you search for it.

1. In your Shopify admin, go to **Settings → Payments**.
2. Switch off your card provider. For Shopify Payments: **Manage → Manage payment methods**, then **Switch to a third-party provider** at the bottom, and confirm. Nothing is deleted; you can switch back later.
3. In the payment provider search, type **Bogus** and choose **Test payment gateway**.
4. Click **Activate**.

## Place a test order

Open your store (an incognito window works well, so you see it like a customer) and buy something. At checkout, use:

| Field | What to type |
|---|---|
| Name on card | Test payment gateway |
| Card number | **1** for a successful payment, **2** for a declined one, **3** for an error |
| Security code | any 3 digits, like 111 |
| Expiry | any date in the future |

The order shows in **Orders**, marked as a test order. Try a failed one too (card **2**) to see what your customer sees.

## Shopify Payments test mode

If your store can use Shopify Payments: **Settings → Payments → Shopify Payments → Manage**, then under **Test mode** choose **Enable test mode** and save. Then pay with a test card such as **4242 4242 4242 4242** (Visa), a name with two words, any future expiry and any three-digit code. Test purchases need to be more than about US$1.

## What to check with test orders

Don't just check that the order appears. Run through the whole day-to-day:

- **Card and pay-later orders.** Try a card order and, if you offer it, cash on delivery. They behave differently: a card order is paid at once, a cash order stays unpaid until you mark it paid.
- **Shipping and pickup.** Place one order of each. Check the shipping rate the customer is charged, and that pickup shows your shop's address.
- **Stock.** The items should come off your available stock (in your inventory app too, if you use one).
- **Emails.** Look at the confirmation the customer gets, then the "ready for pickup" and shipping emails as you go.
- **Your apps.** If an inventory or shipping app is connected, check the order shows up there, and that packing and shipping in the app updates the order in Shopify.

## When you're done

- **Deactivate the test payment gateway** (Settings → Payments → Manage → Deactivate) and switch your real card provider back on.
- If you used Shopify Payments test mode, **turn test mode off**.
- Archive or cancel the test orders, and check your stock counts are back where they should be.

## Testing with Stavoz

If [Stavoz](/) is connected to your store, test orders show up in **Orders** like real ones: card orders as *Paid*, cash on delivery as *not paid yet* with a **Mark paid** button. Pack and ship them in Stavoz and watch Shopify follow. You can even try buying a shipping label for free with an EasyPost test key: the order is fulfilled in Shopify with the sample tracking on test orders and on any order in a development store. On a real order it's still fulfilled, but the made-up tracking isn't sent and the customer isn't emailed. See [how EasyPost works](/blog/easypost-shipping-labels-small-business/).

Setting up the connection first? Read [how to connect Shopify to an inventory app](/blog/connect-shopify-inventory-app/).
