---
title: When to reorder: use sales speed and supplier lead time, not guesswork
description: A reorder point tells you what's low. Sales speed and lead time tell you when to order so the delivery lands in time. Here's how to work it out by hand.
date: 2026-11-18
tags: Reordering, Small shops
---

Most small shops reorder when a shelf *looks* empty. That works until a supplier takes longer than usual, a product suddenly sells twice as fast, or three suppliers all need ordering in the same week. Then you're either out of stock or rushing an order at a premium.

A [reorder point](/blog/reorder-point-formula/) fixes part of this: it tells you an item is low. This post goes one step further: working out **the day you need to order by**, so the delivery arrives just before you run out.

## The three numbers you need

1. **On hand:** how many you have right now (count it if you're not sure; our [stock count guide](/blog/how-to-do-a-stock-count/) shows a quick way).
2. **Sales speed:** how many you sell or use on an average day.
3. **Lead time:** how many days it takes from placing the order to having the stock on your shelf.

That's it. Everything else follows from these.

## Step 1: work out sales speed from the last few weeks

Take what you sold (or used, for ingredients) over the **last four weeks** and divide by 28.

- Sold 84 jars of honey in four weeks → 84 ÷ 28 = **3 a day**.
- Used 30 bags of flour in four weeks → 30 ÷ 28 ≈ **1.1 a day**.

Why four weeks? One week is too jumpy: a single big order or a quiet holiday throws it off. Three months is too slow to notice that something has started selling faster. Four weeks is a good middle.

Two things to watch:

- **Count what left, not what you ordered.** Sales, ingredients used in production, and things thrown away all count. Moving stock between your own locations doesn't.
- **New products:** if something has only existed for ten days, divide by ten, not 28, or you'll think it sells far slower than it does.

## Step 2: how long will what's on hand last?

> **Days left = on hand ÷ sales speed**

40 jars on hand, selling 3 a day → about **13 days** left.

## Step 3: the order-by date

> **Order by = today + days left − lead time**

If the supplier takes 5 days, order within **8 days** (13 − 5). Order on day 8 and the delivery arrives on day 13, just as the last jar goes.

If *days left* is already shorter than the lead time, you're late: order today, and think about a faster supplier or a temporary substitute.

## Step 4: how much to order

Order enough to cover the wait **plus** a stretch afterwards, say two weeks:

> **Order quantity = sales speed × (lead time + 14) − on hand**

Honey: 3 × (5 + 14) − 40 = 57 − 40 = **17 jars**, rounded up to the supplier's case size (say 24).

Pick the "afterwards" stretch to suit you. Two weeks keeps cash free and shelves tidy; a month means fewer orders but more money sitting on the shelf. If the supplier has a minimum order, round up to it.

## A worked example for a whole supplier

Ordering one item at a time wastes shipping. Do the sum for everything from the same supplier and order once, on the **earliest** order-by date among them.

| Item | On hand | Sells a day | Lead time | Days left | Order by |
|---|---|---|---|---|---|
| Wildflower honey | 40 | 3 | 5 | 13 | in 8 days |
| Beeswax wraps | 30 | 1 | 5 | 30 | in 25 days |
| Honey sticks | 60 | 10 | 5 | 6 | **tomorrow** |

The honey sticks drive the date: order **tomorrow**, and top up the honey and wraps in the same order so you don't pay for another delivery next week.

## When the simple maths isn't enough

This method assumes next month looks like last month. Adjust by hand when you know it won't:

- **Seasons:** a candle shop in November isn't the same shop as in July. Look at the same weeks last year if you have them.
- **Promotions and markets:** if you're running a sale or have a craft fair booked, add the extra you expect on top.
- **Supplier holidays:** many suppliers close for a week or two in late December. Add those days to the lead time.

## Doing it without a spreadsheet

You can keep this in a spreadsheet, but it only works if someone updates it every week. [Stavoz](/) does the arithmetic for you: it looks at the last four weeks of sales and use for every product, takes the lead time from each supplier, and shows lines like *"Order 24 jars by Fri · runs out Mon"* on the dashboard. Items that aren't low yet but will need ordering this week show up too, and *Order by supplier* groups them into one purchase order each. (Reorder dates are part of Stavoz Pro, with a 14-day free trial.)

Whichever way you do it, the habit is the same: once a week, look at what needs ordering **by when**, not just what's low today.
