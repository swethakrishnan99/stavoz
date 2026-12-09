---
title: How EasyPost works: cheaper shipping labels for small shops
description: What EasyPost is, how its rates, labels and tracking work, what it costs, how to try it free with a test key, and how to connect it to your inventory app.
date: 2026-12-09
tags: Shipping, Small shops
---

If you ship more than a few parcels a week, the slowest part of packing is usually the label: copy the address into the carrier's website, pick a service, pay, print, then copy the tracking number back to your store. **EasyPost** removes most of that. This post explains what it is, how it works, what it costs, and how to connect it to an inventory app so labels come straight from your orders.

## What EasyPost is

EasyPost is a **shipping service that talks to many carriers at once**: Canada Post, UPS, FedEx, Purolator, DHL and more. Instead of having an account and a website login for each carrier, you have one EasyPost account. Apps (like your inventory app) connect to it and can then:

- **get rates** from every carrier on your account for a parcel, side by side,
- **buy a label** with the rate you pick,
- **give back the tracking number**, so your store can email it to the customer.

You can use EasyPost's own website too, but its real strength is working *inside* the software you already use, so you never leave your order screen.

## How a label gets made

Every label goes through the same four steps, whichever app you use:

1. **The parcel.** Where it's going (the customer's address), where it's coming from (your return address), and the box: length, width, height and weight. Weigh the *packed* box; the carriers charge on weight and size.
2. **Rates.** EasyPost asks each carrier on your account what that parcel costs and how long it takes. You see a list, like *Canada Post Expedited Parcel, 2 business days, $12.84*.
3. **Buy.** You pick a rate and EasyPost buys the label. Your EasyPost account is charged.
4. **Print and track.** You get the label (usually 4 × 6 inches, for a label printer, or on regular paper) and a tracking number. Stick the label on, drop the parcel off or book a pickup, and the tracking starts.

If you print a label and don't use it, you can **void** it before it's scanned, and the postage is refunded.

## Carriers: EasyPost's, or your own

There are two ways to get carriers on your account:

- **EasyPost's own carrier accounts** (EasyPost calls them *wallet* carriers). Turn them on and you get discounted rates straight away, with no contract with each carrier. For a small shop this is the simple choice.
- **Your own carrier accounts.** If you already have a business account with a carrier (and maybe better negotiated rates), you can connect it. The carrier bills you directly.

## What it costs

At the time of writing (December 2026), EasyPost's free plan covers up to **3,000 labels a month** on its own carrier accounts. You pay only the postage. Connecting your own carrier accounts is a paid plan, and there are small extra fees for things like insurance. Prices change, so check EasyPost's pricing page before you rely on them.

The important part: **the postage is charged to your EasyPost account**, by the card you add there. Your inventory app only asks EasyPost to buy the label; it never handles the money.

## Try it free with a test key

Every EasyPost account comes with two keys:

- a **test key** (starts with `EZTK`), which makes **free sample labels** that can't be shipped, and
- a **production key** (starts with `EZAK`), which buys real labels.

Start with the test key. You can try the whole thing, rates, labels, printing, voiding, without adding a card or spending anything. Rates in test mode may not match real ones. When you're happy, add a payment method in EasyPost and switch to the production key.

## Setting up your account

When you sign up, EasyPost asks a few questions:

- **How do you want to ship?** Choose the **Shipping API** if you're connecting an app. (The other choice, EasyPost's own shipping software, is a separate order screen you won't need.)
- **Use EasyPost's carriers?** Yes, for discounted rates without contracts.
- **Insurance** and **tracking emails**: optional, and they cost extra. If your store (Shopify, say) already emails tracking to customers, you don't need EasyPost's.
- **Terms**: read the carriers' terms, especially their lists of items they won't carry.

Then open **Account settings → API Keys** and copy your test key.

## Before you ship anything unusual

Carriers have rules about what they'll take. Two examples that catch small shops out:

- **Live animals** (like aquarium fish and shrimp) generally need special approval or a contract with the carrier, and some won't carry them at all. Postal services that do accept some live animals usually limit the service, the season and the delivery time. Check with the carrier first.
- **Liquids, batteries and anything flammable** often need special labelling, or can't go by air.

## Connecting EasyPost to Stavoz

In [Stavoz](/), go to **Settings → Connected apps → Shipping labels**:

1. Paste your EasyPost key and click **Connect EasyPost**. It's kept on Stavoz's server and never shown again.
2. Add your **ship-from address** and the **boxes** you pack in.
3. Pack an order and click **Ship**. Check the address, pick the box, type the weight, click **Get rates**, and pick a carrier. Each rate also shows how it compares with what the customer paid for shipping.
4. Click **Buy label**, then print the label (or the label and the [packing slip](/blog/what-to-put-on-a-packing-slip/) together).

The order is shipped and its stock comes off. If it's a Shopify order, Shopify marks it fulfilled and emails the customer the tracking link. If QuickBooks is connected, the label's cost goes in as a shipping expense.

More on running orders from one place: [how to connect Shopify to an inventory app](/blog/connect-shopify-inventory-app/), and [selling online and in person from one stock count](/blog/sell-online-and-in-person-one-stock-count/).
