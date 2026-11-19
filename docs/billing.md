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

1. Create a Stripe account (stripe.com), business in Canada. Start in **test mode**.
2. **Product catalogue → Add product:** "Stavoz Pro", with two prices: **CA$19 monthly** and **CA$190 yearly**
   (recurring). Copy each price's id (`price_…`).
3. **Settings → Billing → Customer portal:** turn on *cancel subscriptions*, *update payment methods*, and
   *switch plans* between the two prices. Save.
4. **Developers → Webhooks → Add endpoint:** `https://stavoz.app/api/billing/webhook`, events
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Copy the **signing secret** (`whsec_…`).
5. Cloudflare → Workers → stavoz → Settings → Variables and Secrets, add:
   `STRIPE_SECRET_KEY` (sk_test_… for now), `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY`.
6. Test: Settings → Account → Plan → Start 14-day free trial → card `4242 4242 4242 4242`, any future date,
   any CVC. You come back to Stavoz on Pro.
7. Going live: repeat 2 to 5 in live mode with the live keys.

## 3. Shopify (inside the Shopify admin)

Nothing to set up: Shopify bills the store and pays you through your Partner account. On development
stores Shopify makes test charges, so you can try it on your test store for free.
