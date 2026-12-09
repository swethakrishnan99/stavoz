---
title: How to connect Shopify to an inventory app (without messing up your stock)
description: Connecting Shopify to an inventory app: which side keeps the stock, how Shopify locations work, and the order to set it up so no counts get overwritten.
date: 2026-12-08
tags: Shopify, Small shops
---

Connecting your Shopify store to an inventory app should mean less work: sell online, and the stock takes care of itself. But the first hour can go wrong in a frustrating way. You type in your counts, connect the app, and everything drops to zero. Or the numbers look right in one place and wrong in the other.

It nearly always comes down to two questions: **which side keeps the stock**, and **which Shopify location the app updates**. Get those clear and the rest is simple.

## One place keeps the stock

When two systems both hold stock numbers, one of them has to be in charge. Otherwise each one keeps overwriting the other.

With an inventory app connected, **the app is in charge**:

- You count, receive deliveries and adjust stock **in the app**.
- The app sends the number that's available to Shopify, so customers only see what you really have.
- Shopify orders come back to the app, which takes the stock off.

Typing stock straight into Shopify after connecting doesn't stick: the next time the app sends its numbers, yours are replaced. If Shopify's number looks wrong, fix it in the app.

## Shopify locations, explained

This is the part that confuses most people. A **Shopify location** is a place that holds stock and fulfils orders, like a shop, a warehouse or a fulfilment company. Every store starts with one, and some new and test stores come with an extra one already set up.

That's different from the places *inside* your shop: shelves, tanks, the back room. Your inventory app tracks those so you can find things and count them. Shopify doesn't need to know about them, because a customer only cares whether something is in stock.

So a typical small shop looks like this:

| In your inventory app | In Shopify |
|---|---|
| Front shelves, Back room, Storage | **One location**: your shop |

The app adds up each product's stock from all your shelves and sends that total to **one Shopify location**: the one your online orders ship from.

If your store shows two locations and you only really have one place, the second is usually a leftover. Remove it in Shopify under **Settings → Locations → Deactivate location**, then **Delete location**.

## Set it up in this order

Most "everything went to zero" problems come from doing these steps out of order:

1. **Connect your store** to the app.
2. **Choose the Shopify location** the app should update, if your store has more than one. Do this before anything else, because switching later sends the app's numbers to the new location.
3. **Import your products** from Shopify into the app. Products the app already has (same SKU or barcode) are linked and keep the app's stock; new ones come in with Shopify's stock.
4. **Check a few counts** in the app, then make a test order in Shopify and watch the stock come off.

If you already sell on Shopify and your stock there is right, importing brings it across. If the app's numbers are the right ones, set them in the app first, then connect.

## Common mistakes

- **Typing stock in Shopify after connecting.** It gets replaced by the app's numbers. Count in the app.
- **The app updating the wrong location.** Your numbers are in one Shopify location and the app reads another, so everything looks like zero. Check which location the app uses.
- **Importing products into Shopify from a spreadsheet and expecting stock to come with them.** Shopify often leaves stock out of product files; set stock through the app or Shopify's inventory import instead. Our [Shopify CSV import guide](/blog/import-products-into-shopify-csv/) covers the details.
- **Products that don't match.** The app links products by SKU or barcode. If they differ between the two, orders can't take stock off the right product.

## Doing it in Stavoz

In [Stavoz](/), go to **Settings → Connected apps → Shopify** and click **Connect Shopify**. The card shows **"Stock goes to"** the Shopify location it updates; with more than one location, you can pick it there. Then click **Import products**: your Shopify products come in with their stock, prices, costs and pictures, and you see the list before anything changes. After that, Shopify orders show up in **Orders** to pack, and Shopify shows what's available in Stavoz a few seconds after any change.

Before you go live, [place a few test orders](/blog/test-shopify-orders-without-paying/) to see the whole thing work. If you offer local pickup or cash on delivery, here's [a simple routine for both](/blog/shopify-local-pickup-cash-on-delivery/).

More on running one stock count across channels: [selling online and in person from one stock count](/blog/sell-online-and-in-person-one-stock-count/), and [what to use now that Shopify Stocky is gone](/blog/shopify-stocky-alternative/).
