import type { ReactNode } from "react";
import PublicPage from "./PublicPage";
import { SUPPORT_EMAIL } from "../lib/site";

const UPDATED = "December 9, 2026";

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-2 flex flex-col gap-3 text-[16px] leading-relaxed text-ink/85">{children}</div>
    </section>
  );
}

export default function Privacy() {
  const mail = (
    <a className="text-accent underline underline-offset-2" href={`mailto:${SUPPORT_EMAIL}`}>
      {SUPPORT_EMAIL}
    </a>
  );
  return (
    <PublicPage title="Privacy policy" intro={`In plain words: what Stavoz keeps, why, and what you can do about it. Last updated ${UPDATED}.`}>
      <div className="bg-white border border-line rounded-2xl p-6 sm:p-8">
        <Part title="The short version">
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>Your inventory is yours. We don't sell it, rent it or use it for advertising.</li>
            <li>There are no ads, no tracking cookies and no third-party analytics in Stavoz.</li>
            <li>Stores and apps you connect (Shopify, Square, QuickBooks) only share what Stavoz needs, and you can disconnect them at any time.</li>
            <li>You can export everything, and ask us to delete your account, at any time.</li>
          </ul>
        </Part>

        <Part title="Who we are">
          <p>
            Stavoz is a small Canadian business run from Toronto, Ontario. In this policy, "we" means Stavoz. We follow Canada's privacy law
            for businesses (PIPEDA). For anything about your privacy, email {mail}.
          </p>
        </Part>

        <Part title="What we keep">
          <p>
            <strong>Without an account</strong> (for example, the demo), everything stays in your own browser on your device. It never reaches
            us.
          </p>
          <p>
            <strong>With an account</strong>, we keep your name, email address and password (stored scrambled, never readable), and the
            business data you enter: products, quantities, stock movements, suppliers, purchase and customer orders, locations, recipes and your
            team members' names, emails and roles.
          </p>
          <p>
            <strong>Customer orders</strong> you enter or that come in from a store include the customer's name, and for orders to ship, their
            address and tracking details. You decide what to enter; we keep it only to show it to your team.
          </p>
          <p>
            <strong>Emailing purchase orders.</strong> When you use Email supplier, Stavoz sends the purchase order (your message and its PDF)
            to the supplier's email you saved, through <strong>Resend</strong>, from orders@stavoz.app with your business's name. The
            supplier's reply goes to your business email, or to yours if the business has none, and never through Stavoz. We keep a record
            of when a purchase order was emailed and to which address for 90 days, to limit how many emails go out a day; we don't keep a
            copy of the email.
          </p>
          <p>
            <strong>Chat with us.</strong> Messages you send to Stavoz support, with your name, email and business name, are kept for 30 days
            so we can answer and follow up, then deleted. If you turn on notifications, your browser gives us an address to send them to,
            which we keep until you turn them off. If you've left when we reply, we email you the reply through <strong>Resend</strong>.
          </p>
          <p>
            <strong>Paying for Pro.</strong> Card payments are handled by <strong>Stripe</strong>, and payments inside the Shopify admin by{" "}
            <strong>Shopify</strong>. We never see or keep your card number; we keep which plan you're on, when it renews, and Stripe's or
            Shopify's reference for it. If you joined the Pro waiting list before Pro launched, we keep that email address only for that one
            message.
          </p>
          <p>
            <strong>Ask Stavoz (the AI assistant).</strong> When you ask it a question, your question and a summary of the business (products,
            quantities, costs and prices, recent stock movements, open orders and suppliers' names) are sent to{" "}
            <strong>Cloudflare Workers AI</strong> to write the answer. Customers' names, addresses and emails are never included. We don't
            keep your questions or the answers; we only count how many questions each business asks a day (for visitors without an account, a
            scrambled form of the internet address, never the address itself), and delete those counts after a week. Cloudflare doesn't use
            them to train AI models. Don't use the assistant if you'd rather this data isn't sent.
          </p>
          <p>
            <strong>Questions on the blog.</strong> If you ask a question at the end of a blog post, we keep the question, which post it was
            on, and the name and email address you choose to give, and email them to ourselves so we can answer. We use your email only to
            answer that question, never for marketing. We may add the question (never your name or email) and our answer to the post. To stop
            spam, we count questions per visitor using a scrambled form of the internet address, never the address itself. Questions are
            deleted after a year, or sooner if you ask.
          </p>
          <p>
            <strong>Problem reports.</strong> If the app or our server runs into an error, it sends us a short note: what went wrong, on which
            page, which version, and your browser type. Before saving it, our server removes email addresses, sign-in tokens, long numbers and
            anything after a "?" in addresses. We use these notes only to fix problems, and delete them after 30 days.
          </p>
        </Part>

        <Part title="Stores and apps you connect">
          <p>Connecting is always your choice, made by an owner or manager, and you can disconnect at any time in Settings.</p>
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>
              <strong>Shopify:</strong> we receive your store's products, stock and new orders (items, the customer's name and shipping
              address, and shipping updates), and we send your store how much of each product is available. If a customer asks Shopify to
              delete their data, we remove their name and address from the order too. If you uninstall Stavoz from Shopify, we delete the
              connection.
            </li>
            <li>
              <strong>Square:</strong> we receive the items on each completed sale, to take them off your stock. We never see card details.
            </li>
            <li>
              <strong>QuickBooks:</strong> we send received supplier deliveries as bills, finished orders as sales receipts and returns as
              refunds, including supplier and customer names, items and amounts. We read your list of accounts and tax codes so you can choose
              where things go.
            </li>
          </ul>
          <p>
            The keys these services give us to act for you are kept on our server only. They are never sent to the app or shown to anyone, and
            are deleted when you disconnect. Each service also has its own privacy policy for what it does with your data.
          </p>
        </Part>

        <Part title="Why we keep it">
          <p>
            Only to run Stavoz for you: to sign you in, keep your team's devices in sync, exchange data with the services you connect, send
            account emails (like confirming your email or resetting a password), fix problems, and answer you when you write to us.
          </p>
        </Part>

        <Part title="Who helps us run Stavoz">
          <p>
            <strong>Supabase</strong> stores accounts and business data and sends account emails. <strong>Cloudflare</strong> delivers the
            website, runs our server and answers Ask Stavoz questions with its AI. <strong>Stripe</strong> takes card payments for Pro. <strong>Resend</strong> delivers the purchase orders you email to suppliers. They process data only to provide these services to us, and their servers may be outside Canada, so
            your data may be stored or processed in other countries, such as the United States.
          </p>
          <p>Your business data is only visible to people you add to your team. Row-level security in our database enforces this.</p>
        </Part>

        <Part title="How long we keep it">
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>Your account and business data: until you delete them or ask us to.</li>
            <li>
              When you delete your account (Settings → Account → Delete my account), your sign-in and the businesses you own are deleted
              straight away. If you'd rather, email us and we'll do it within 30 days. Copies in our database provider's backups expire on
              their own schedule.
            </li>
            <li>Problem reports: 30 days. We get an email summary of them, without personal details.</li>
            <li>Keys for connected services: until you disconnect.</li>
          </ul>
        </Part>

        <Part title="Your choices">
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>Export your products and history, or download a full backup, from the app at any time.</li>
            <li>Delete your account yourself in Settings → Account, or ask us to by emailing {mail}.</li>
            <li>Ask for a copy of what we hold about you, or ask us to correct it, by emailing {mail}.</li>
            <li>Signing out erases the copy of your business saved in that browser.</li>
            <li>
              If you're not happy with how we handled a privacy question, you can also contact the Office of the Privacy Commissioner of Canada.
            </li>
          </ul>
        </Part>

        <Part title="Keeping it safe">
          <p>
            Connections are encrypted (HTTPS), you can turn on two-step login, and people only see the businesses they belong to. No system is
            perfectly secure, so if we ever learn of a breach that affects you, we'll tell you and, where the law requires, the Privacy
            Commissioner.
          </p>
        </Part>

        <Part title="Children">
          <p>Stavoz is a tool for businesses and isn't meant for children under 13.</p>
        </Part>

        <Part title="Changes and questions">
          <p>If we change this policy, we'll update the date at the top, and tell account holders by email about important changes.</p>
          <p>Questions about your privacy? Email {mail}.</p>
        </Part>
      </div>
    </PublicPage>
  );
}
