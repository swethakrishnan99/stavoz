---
title: Shopify order status explained: unfulfilled, fulfilled, shipped and delivered
description: What Shopify's order statuses mean, why "fulfilled" means shipped, when an order says delivered, and why fulfilled orders disappear from the list.
date: 2026-12-18
tags: Shopify, Shipping, Small shops
---

Shopify shows each order with a few statuses, and the words don't always mean what you'd guess. "Fulfilled" sounds like "done", but it really means "on its way". Here's what each one means, so you always know which orders still need you.

## Payment status and fulfillment status are separate

Every order has **two** statuses side by side:

- **Payment status:** has the money come in? *Paid*, *Payment pending* (cash on delivery, bank transfer), *Partially refunded*, *Refunded*.
- **Fulfillment status:** has the order left you? *Unfulfilled*, *Partially fulfilled*, *Fulfilled*.

They change independently. A cash-on-delivery order can be *Fulfilled* (shipped) but still *Payment pending*. That's normal until the courier hands you the cash.

## Unfulfilled

The order is waiting for you: pick it, pack it, ship it or hand it over. **These are the orders to work on.** If you sort your order list by fulfillment status, everything you owe customers is at the top.

## Fulfilled means shipped (or picked up)

**Fulfilled** means the items have left your hands:

- **Shipping:** you've sent it, usually with a tracking number. The customer gets a shipping email with the tracking link, if you leave customer notifications on.
- **Local pickup:** the customer has collected it.
- **Local delivery:** it's out with your driver, or delivered.

So in everyday terms, *fulfilled = shipped*. If your inventory or shipping app says "Shipped", Shopify should say "Fulfilled", and the other way round. If they don't match, one of them hasn't been told, and the customer may not have their shipping email.

## Partially fulfilled

Some items have shipped and some haven't: a split shipment, or one item is back-ordered. The order stays in your to-do list until the rest goes out.

## Delivered

**Delivered** isn't a separate fulfillment status; it's a **shipment status** under *Fulfilled*. With tracking from a carrier Shopify can follow, the shipment moves through *In transit*, *Out for delivery* and *Delivered* on its own. Without tracking, it stays at *Fulfilled*, and that's fine.

## Why fulfilled orders disappear from the list

By default, Shopify **archives** an order once it's fulfilled and paid, to keep your list short. It isn't deleted: choose **Archived** in the order filters to see it. You can switch auto-archiving off in **Settings → Checkout**, under **Order processing**, if you'd rather archive by hand.

## Returns and refunds

- A **return** goes with the fulfilled items: asked for, approved, then closed once handled. See [how to handle Shopify return requests](/blog/shopify-return-requests/).
- A **refund** changes the payment status (*Refunded* or *Partially refunded*), not the fulfillment status.

## A simple daily routine

1. Filter by **Unfulfilled**, oldest first.
2. Pack them using the [packing slip](/blog/what-to-put-on-a-packing-slip/) so nothing gets missed.
3. Mark each one fulfilled with its tracking as it leaves.
4. Glance at **Payment pending** for cash-on-delivery orders to follow up on.

## In Stavoz

[Stavoz](/) uses the same idea in plainer words: **To pack**, **Packed**, **Shipped** (that's *Fulfilled* in Shopify) and **Delivered**. When you mark an order shipped or buy its label in Stavoz, it's fulfilled in Shopify with the tracking, and the customer gets Shopify's shipping email. Local pickup orders are fulfilled when you mark them picked up. If Shopify ever can't be updated, the order says so with a **Try again** button, so the two never quietly disagree.

Testing your set-up first? See [how to test Shopify orders without paying](/blog/test-shopify-orders-without-paying/).
