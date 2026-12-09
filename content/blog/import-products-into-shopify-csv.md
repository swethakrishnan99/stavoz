---
title: How to import products into Shopify with a CSV file (and fix the errors)
description: Import products into Shopify from a spreadsheet: the columns that matter, how variants work, and how to fix the most common CSV import errors.
date: 2026-12-07
updated: 2026-12-08
tags: Shopify, Small shops
---

Typing 200 products into Shopify one at a time takes days. A **CSV import** does it in minutes, but only if the file is set up the way Shopify expects. Most failed imports come down to a handful of small things: a missing title, a repeated handle, a blank price or the wrong file encoding.

This guide covers how to import products into Shopify from a spreadsheet, how to write variants, and what the common error messages actually mean.

## Start from Shopify's own file

The easiest way to get the columns right is to **not build them yourself**. In Shopify admin, go to **Products → Export** and export one or two products, or download the sample CSV from the import window. Open it in Google Sheets or Excel, delete the example rows, and fill in your own products under the same headings.

You don't need to fill in every column. When you create new products, **Title is the only column Shopify requires**. Add a URL handle too once you have variants (more on that below). A practical starting set is:

| Column | What to put in it |
|---|---|
| Title | The product's name, as customers will see it |
| URL handle | A short, unique name with dashes: `lavender-candle-8oz` |
| Description | Optional; plain text is fine |
| Vendor, Type | Who makes it and what it is; handy for filtering later |
| Price | The selling price, as a plain number: `24.00` |
| SKU | Your own product code |
| Status | `draft` if you want to check products before they go live |

## How to write variants (sizes, colours, scents)

Variants are where most imports go wrong. The rule: **one row per variant, and every row of the same product shares the same URL handle.**

- The **first row** has the title, description and other product details, plus the first variant.
- **Each extra row** repeats the handle and fills in only the variant columns: the option value, its own SKU, price and stock.
- Name the option in **Option1 name** (Size, Scent) and put the value in **Option1 value** (Small, Lavender).
- A product with no options still needs one: Shopify uses **Default Title** for products that only come one way.

So a candle in two sizes is two rows with the handle `lavender-candle`: one with Option1 value `8 oz`, the other with `12 oz`.

## Stock quantities and locations

If your store has **one location**, you can put stock in the inventory quantity column of the product file. If you sell from **more than one location**, Shopify ignores that column. Import the products first, then use the separate **inventory CSV** (Products → Inventory → Import) to set the quantity at each location.

## Fixing the common import errors

These are the messages small stores hit most often, and what to do about each:

- **"Validation failed: price can't be blank"**: one of the rows has no price. Every variant row needs one, even if it's the same as the row above.
- **Duplicate options, or a product appears twice**: two rows with the same handle have the same option value (two "Medium" rows), or two different products accidentally share a handle. Every handle must be unique to one product, and every variant's options must be different.
- **"Ignored line … because it did not contain product data"**: a row has a handle but no title, and isn't a variant of a product above it. Check for stray rows at the bottom of the sheet, or a handle that's spelled differently from its first row.
- **Strange characters (é becomes Ã©)**: the file isn't saved as **UTF-8**. In Google Sheets, *File → Download → CSV* is already UTF-8; in Excel, choose *CSV UTF-8* when you save.
- **"Choose column headings" appears**: a heading in your file doesn't match Shopify's. Pick the right one from the list, or copy the exact headings from Shopify's own export.
- **Product category errors**: the category must match Shopify's product taxonomy exactly. If in doubt, leave the category column empty and set it in Shopify afterwards.

Shopify's help centre has the [full list of import problems](https://help.shopify.com/en/manual/products/import-export/common-import-issues) if you see something not covered here.

## Updating products you've already imported

If you import a file with handles that **already exist** in your store, Shopify skips them unless you tick **Overwrite products with matching handles**. Be careful with that box: when it's ticked, an **empty cell overwrites** what's in Shopify with nothing. To change just prices, export your products first, edit the prices in that file and import it back, so every other column stays filled in.

## A safe way to import

1. **Test with five products** before importing hundreds.
2. **Import as drafts** (Status: `draft`), then check a few on the product page before you publish.
3. **Keep the file.** If something goes wrong, you can fix the sheet and import again with overwrite on.

## Moving products between Shopify, QuickBooks and an inventory app

A CSV file is also how products move between apps, and every app names its columns differently: Shopify says *Variant Price*, QuickBooks says *Sales Price / Rate*. That's usually why a file exported from one app fails to import into another.

There's a catch with stock, too: Shopify only reads the inventory quantity column for stores with a single location, and in practice many store owners find it comes in as 0 anyway. Stock is set separately, with the inventory CSV (*Products → Inventory → Export*, fill in **On hand (new)**, then *Import*).

That's why, for an inventory app, a **direct connection** beats files (see [how to connect Shopify to an inventory app](/blog/connect-shopify-inventory-app/)). In [Stavoz](/), connect your store in *Settings → Shopify* and click **Import products**: your Shopify products come in with their stock, prices, costs, SKUs and barcodes, and you see the list before anything is added. After that, Shopify orders take stock off by themselves and stock changes in Stavoz go back to Shopify, so there's nothing to export or import again. Moving from **QuickBooks** instead? Upload its products export to *Products → Import* as it is.

Once your products are in, the next jobs are keeping the numbers right: see our guides to [selling online and in person from one stock count](/blog/sell-online-and-in-person-one-stock-count/) and [replacing Shopify Stocky](/blog/shopify-stocky-alternative/).
