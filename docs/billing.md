# Pro billing: what to set up

Pro is CA$19 a month or CA$190 a year by card (Stripe), and US$19 / US$190 inside the Shopify admin
(Shopify's billing, which Shopify requires there). Each business gets one 14-day free trial.
Code: `worker/billing.ts` (server), `src/components/PlanCard.tsx` (Settings → Account → Plan).

## What Pro unlocks

| | Free | Pro |
|---|---|---|
| Products | up to 500 | unlimited |
| People on the team | up to 3 | unlimited |
| Shopify sync, Square, QuickBooks | paused (importing from Shopify still works) | on |
| Reorder dates ("order 40 by Friday") | hidden | on |

Going back to Free deletes nothing; it just pauses those features.

## 1. Database

Run `supabase/setup.sql` again (it adds the `subscriptions` table, server-only).

To give a business Pro by hand (your own test store, a friend), in Supabase → SQL Editor:

```sql
insert into public.subscriptions (business_id, source, status) values ('<business id>', 'manual', 'active')
on conflict (business_id) do update set source = 'manual', status = 'active';
```

The business id is in Supabase → Table Editor → `businesses`.

## 2. Stripe (card payments)

Stavoz talks to Stripe with API version `2026-10-28.endive` (pinned in `worker/billing.ts`).

1. Create a Stripe account (stripe.com), business in Canada. Build and test in a **sandbox**
   (Stripe's test environment: the account menu → Sandboxes → Create).
2. **Product catalogue → Add product:** "Stavoz Pro", with two prices: **CA$19 monthly** and **CA$190 yearly**
   (recurring). On each price set **Include tax in price → No** (tax is added on top, as the terms say).
   Copy each price's id (`price_…`).
3. **Settings → Billing → Customer portal:** turn on *cancel subscriptions*, *update payment methods*,
   *invoice history*, and *switch plans* between the two prices. Save.
4. **Settings → Billing → Subscriptions and emails:** turn on emails for *successful payments*
   (receipts), *failed payments*, *upcoming renewals* and *trial ending* (7 days before). Stripe sends
   these; Stavoz doesn't need to.
5. **Developers → Webhooks → Add destination:** `https://stavoz.app/api/billing/webhook`, these events:
   - `checkout.session.completed`
   - `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
     `customer.subscription.paused`, `customer.subscription.resumed`
   - `invoice.paid`, `invoice.payment_failed`
   - `charge.dispute.created`, `charge.refunded`, `radar.early_fraud_warning.created` (these come to you in
     the alert email, docs/alerts.md, so a dispute isn't missed)

   Copy the **signing secret** (`whsec_…`).
6. **Developers → API keys → Create restricted key** (safer than the secret key: it can only do what
   Stavoz needs). Permissions, *Write*: Customers, Checkout Sessions, Customer portal, Subscriptions.
   Everything else: None. Copy it (`rk_test_…`).
7. Cloudflare → Workers → stavoz → Settings → Variables and Secrets, add as **secrets**:
   `STRIPE_SECRET_KEY` (the restricted key), `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY`.
   Never paste these anywhere else (chat, code, email).
8. Test: Settings → Account → Plan → Start 14-day free trial → card `4242 4242 4242 4242`, any future date,
   any CVC. You come back to Stavoz on Pro. Card `4000 0000 0000 0341` tests a renewal that fails.
9. Going live: repeat 2 to 7 in live mode with live keys.

### Sales tax (Stripe Tax)

Off until you turn it on, because Stripe refuses checkouts with tax on while it isn't set up.

1. **Tax → Settings:** your head office address (Ontario), and the product tax code for "Stavoz Pro": pick the
   software-as-a-service code for *business use* from Stripe's list (search "SaaS"); ask your accountant if unsure.
2. **Tax → Registrations:** add Canada (GST/HST) with your GST/HST number once you have one. Under CA$30,000
   of sales over four quarters in a row you're a "small supplier" and don't have to register yet. Without a
   registration Stripe adds **no** tax, with no error, so check this step. Stripe watches the thresholds
   (Tax → Locations) and emails you when you need to register somewhere else (US states, for example).
3. Cloudflare: add the variable `STRIPE_TAX` = `on`. Checkout then asks for the billing address, adds the
   tax, lets businesses add their GST/HST or VAT number, and puts it all on the invoice. The plan card says
   "plus sales tax where it applies".
4. Check: in the sandbox, start a trial with an Ontario address; the invoice in Stripe shows HST 13%.
5. Subscriptions started before tax was on don't get tax by themselves: Stripe → Tax → *Update subscriptions*
   (live mode) moves them over.

### Invoices

Stripe makes an invoice for every Pro payment by itself (numbered, with tax and the customer's tax number),
emails the receipt (step 4), and the owner can download every invoice from **Manage billing** (the portal).

## 3. Shopify (inside the Shopify admin)

Nothing to set up: Shopify bills the store and pays you through your Partner account. On development
stores Shopify makes test charges, so you can try it on your test store for free.
