import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Search } from "lucide-react";
import PublicPage from "./PublicPage";
import { SUPPORT_EMAIL } from "../lib/site";

// Short answers to what people ask most. Button names match the app exactly.
const TOPICS: { group: string; q: string; a: string; id?: string }[] = [
  { group: "Getting started", q: "How do I set up my business?", a: "Click Try it free, create your account, then pick the template closest to your business (bakery, retail and more). It fills in categories and locations you can change any time." },
  { group: "Getting started", q: "How do I add my products?", a: "On Products, click Add product. To add many at once, click Import and upload a spreadsheet (CSV) with a name, quantity and unit for each product." },
  { group: "Getting started", q: "Can I try it without signing up?", a: "Yes. Open the demo bakery at demo.stavoz.app. It's full of sample data, and nothing you do there affects a real account." },
  { group: "Recording stock", q: "How do I record a delivery or a sale?", a: "Open the product and use Update stock: choose Stock in or Stock out, the amount and a reason, then Save movement. Or click Record movement on Stock movements." },
  { group: "Recording stock", q: "How do I scan barcodes?", a: "Tap Scan (on a phone it's in the bottom bar), allow the camera, and point it at the barcode. Stavoz opens that product so you can count it or record stock in or out." },
  { group: "Recording stock", q: "How do I do a stock count?", a: "On the product, choose Set count in Update stock and enter what's actually on the shelf. Stavoz records the difference and the date of the count." },
  { group: "Recording stock", q: "I made a mistake. Can I undo it?", a: "Right after saving, click Undo in the green message. Later, the latest movement of a product can be undone from Stock movements." },
  { group: "Recipes", q: "How do recipes work?", a: "On a product you make yourself, click Add recipe. Enter how much one batch makes and the ingredients it uses. Then Make N takes the ingredients out of stock and adds what you made, in one step." },
  { group: "Recipes", q: "What unit do recipe amounts use?", a: "Each ingredient's own unit. If flour is counted in 20 kg bags, half a bag is 0.5. The recipe shows the ingredient cost per batch and per item." },
  { group: "Ordering", q: "How do I know what to reorder?", a: "Products at or below their reorder point show as Low or Out on the Dashboard and in the reorder list on Reports, with a suggested amount to order." },
  { group: "Ordering", q: "How do purchase orders work?", a: "Click Order by supplier to create one order per supplier from everything that needs reordering. When the delivery arrives, click Receive on the product to add it to stock." },
  { group: "Ordering", q: "How do best-before dates work?", a: "On a product, click Add batch and enter the batch's best-before date. Stavoz warns you before it expires (set how early in Settings, Business tab, Alerts)." },
  { group: "Ordering from suppliers", q: "How do I follow a supplier order until it arrives?", a: "Deliveries lists every supplier order with when it's expected. When the supplier sends it, click Mark shipped and add the carrier and tracking number; Track parcel then opens the carrier's page. If the date changes, click New date. Late orders are marked in red." },
  { group: "Ordering from suppliers", q: "Only part of my order arrived. What do I do?", a: "Click Receive and enter what came. Choose 'The rest is still coming' and the order stays open, showing how much is still to come. Received and cancelled orders stay in the history, with how long they took and whether they were on time." },
  { group: "Selling online", q: "How do customer orders work?", a: "Orders lists what customers have ordered. Click Mark packed when it's boxed (Packing slip prints a list to put inside), then Ship. Shipping takes the items out of stock as Sold. Until then their stock is held, so the product page shows how much is still available." },
  { group: "Selling online", id: "shopify-setup", q: "How do I connect my Shopify store?", a: "In this order, so no stock is overwritten: 1. Settings, Connected apps tab, Shopify: type your store's address and click Connect Shopify. 2. If your store has more than one location, check \"Stock goes to\" on the same card and pick the location you sell from. 3. Click Import products to bring your Shopify products into Stavoz with their stock, prices, costs and pictures (products you already have, with the same SKU or barcode, are linked and keep Stavoz's stock). From then on, Stavoz is where stock is kept: new web orders appear in Orders, and your store shows what's available in Stavoz a few seconds after any change." },
  { group: "Selling online", id: "shopify-location", q: "Which Shopify location does Stavoz update?", a: "One: the location shown as \"Stock goes to\" in Settings, Connected apps tab, Shopify. Stavoz adds up each product's stock across all your Stavoz locations (shelves, tanks, back room) and sends that total to this one Shopify location. Your other Shopify locations are never changed. Pick the location your online orders ship from. If you switch, Stavoz sends its stock to the new location straight away, so set your counts in Stavoz first." },
  { group: "Selling online", id: "shipping-labels", q: "How do I buy shipping labels in Stavoz?", a: "Connect your own EasyPost account once: Settings, Connected apps tab, Shipping labels. Make a free account at easypost.com, add a payment method there, copy your API key (production keys start with EZAK; test keys, EZTK, make free sample labels to try it out) and paste it in. Then add your ship-from address and the boxes you use. From then on, Ship on an order opens the label window: check the address, pick the box and type its weight, click Get rates, pick a carrier and click Buy label. The order is shipped, its stock comes out, and a Shopify order is fulfilled there with the tracking (Shopify emails the customer). If QuickBooks is connected, the label's cost goes in as a bill from the carrier. Labels are paid by your EasyPost account, not through Stavoz. A label you didn't use can be voided from the order before it's scanned, for a refund." },
  { group: "Selling online", id: "shopify-orders", q: "My Shopify orders aren't showing up in Stavoz", a: "New Shopify orders appear in Orders, To pack, a few seconds after they're placed, paid or not, shipping or pickup. If Settings, Connected apps tab, Shopify says orders aren't coming in yet, Shopify hasn't let Stavoz see order details (the customer's name and address, which go on the packing slip), so it isn't sending orders. Stock still goes to Shopify as usual. Stavoz asks again each time you open Settings, so once access is given, new orders start coming in by themselves. Orders placed before that aren't sent later. If the message stays, email us." },
  { group: "Selling online", id: "shopify-locations", q: "My Shopify store has more than one location", a: "Shopify locations are places with their own stock, like a shop and a warehouse. Stavoz keeps one of them up to date, the one in \"Stock goes to\"; your Stavoz locations (Aquarium 1, Back room and so on) are just where things sit inside it. If the extra location isn't real (some new and test stores come with one), remove it in Shopify: Settings, Locations, open it, Deactivate location, then Delete location. If you truly sell from several places with separate stock, email us: we'd like to hear how you work." },
  { group: "Selling online", q: "A customer sent something back. What do I do?", a: "On Orders, open the Shipped tab, find the order and click Return items. Choose how many came back; they go back in stock as Customer return." },
  { group: "Selling online", q: "A customer asked for a return in Shopify. Where do I see it?", a: "It shows in Alerts and on the order in Orders, with the items, the reason and the customer's note. Approve or decline it there: Shopify emails the customer. When the parcel arrives, check the items on the order, then click Put back in stock, or Don't put back if they can't be sold again. Nothing goes back in stock until you check." },
  { group: "Team and account", q: "How do I add my team?", a: "Settings, Account tab, Team: click Add someone and enter their email and role. Staff record stock; Managers also add products, order and see reports." },
  { group: "Team and account", q: "How do I keep my account secure?", a: "Settings, Account tab: click Turn on two-step login and scan the code with an authenticator app. You'll be asked for a code when you sign in." },
  { group: "Getting started", q: "Can I install Stavoz on my computer?", a: "Yes, as an app with its own window and icon. In Chrome or Edge, click the install icon at the right of the address bar (or Install app at the bottom of the menu on the left in Stavoz). On a Mac in Safari, choose File, then Add to Dock. Firefox can't install apps, so use Chrome or Edge. It works offline too." },
  { group: "Getting started", q: "How do I put Stavoz on my phone?", a: "On iPhone or iPad, open stavoz.app in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome and choose Install app in the menu. Then you can scan barcodes with the camera." },
  { group: "Team and account", q: "Does it work without internet?", a: "Yes. Keep working offline; your changes sync when you're back online. Choose how often Stavoz checks for your team's changes in Settings, Account tab, under Check for your team's changes." },
  { group: "Your data", q: "How do I back up or export my data?", a: "Settings, Account tab, Your data: Download backup saves everything in one file, and Restore from backup brings it back. Products and Stock movements also have Export for spreadsheets." },
];

export default function Help() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  // Linked from the app (/help#shopify-location): that answer opens and comes into view
  const linked = decodeURIComponent(useLocation().hash.slice(1));
  useEffect(() => {
    if (linked) document.getElementById(linked)?.scrollIntoView?.({ block: "center" });
  }, [linked]);
  const shown = TOPICS.filter((t) => !q || t.q.toLowerCase().includes(q) || t.a.toLowerCase().includes(q));
  const groups = [...new Set(shown.map((t) => t.group))];

  return (
    <PublicPage title="Help" intro="Quick answers to common questions. Can't find yours? Email us and we'll help.">
      <label className="relative block max-w-[520px]">
        <span className="sr-only">Search help</span>
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-muted" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, e.g. barcode, recipe, backup"
          className="w-full h-12 pl-10 pr-3 rounded-xl border border-input bg-white text-[15px] outline-none focus:border-ink"
        />
      </label>

      {groups.map((g) => (
        <section key={g} aria-label={g} className="mt-8">
          <h2 className="text-xl font-bold">{g}</h2>
          <div className="mt-3 bg-white border border-line rounded-2xl divide-y divide-line-soft">
            {shown
              .filter((t) => t.group === g)
              .map((t) => (
                <details key={t.q} id={t.id} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden scroll-mt-24" open={!!q || (!!t.id && t.id === linked)}>
                  <summary className="flex justify-between gap-4 font-semibold cursor-pointer list-none">
                    {t.q}
                    <span className="text-muted transition-transform group-open:rotate-45" aria-hidden="true">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-muted">{t.a}</p>
                </details>
              ))}
          </div>
        </section>
      ))}
      {shown.length === 0 && <p className="mt-8 text-muted">Nothing matches "{query}". Try another word, or email us.</p>}

      <section aria-labelledby="contact-h" className="mt-10 bg-navy text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="contact-h" className="text-lg font-bold">Still stuck?</h2>
          <p className="text-navy-text">Tell us what you were trying to do, and we'll help.</p>
        </div>
        <a href={`mailto:${SUPPORT_EMAIL}`} className="h-11 px-5 inline-flex items-center rounded-xl bg-accent font-bold hover:bg-accent-800">
          Email {SUPPORT_EMAIL}
        </a>
      </section>
    </PublicPage>
  );
}
