import type { ReactNode } from "react";
import PublicPage from "./PublicPage";
import { SUPPORT_EMAIL } from "../lib/site";

const UPDATED = "November 16, 2026";

function Part({ title, children }: { title: string; children: ReactNode }) {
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
            <li>You can export everything, and ask us to delete your account, at any time.</li>
          </ul>
        </Part>

        <Part title="What we keep">
          <p>
            <strong>Without an account</strong> (for example, the demo), everything stays in your own browser on your device. It never reaches
            us.
          </p>
          <p>
            <strong>With an account</strong>, we keep your name, email address and password (stored scrambled, never readable), and the
            business data you enter: products, quantities, stock movements, suppliers, orders, locations, recipes and your team members' names,
            emails and roles.
          </p>
          <p>
            <strong>On the pricing page</strong>, if you ask to hear about Pro, we keep that email address only to send you one message when
            Pro launches.
          </p>
        </Part>

        <Part title="Why we keep it">
          <p>
            Only to run Stavoz for you: to sign you in, keep your team's devices in sync, send account emails (like confirming your email or
            resetting a password) and answer you when you write to us.
          </p>
        </Part>

        <Part title="Who helps us run Stavoz">
          <p>
            <strong>Supabase</strong> stores accounts and business data and sends account emails. <strong>Cloudflare</strong> delivers the
            website. They process data only to provide these services to us, and their servers may be outside Canada.
          </p>
          <p>Your business data is only visible to people you add to your team. Row-level security in our database enforces this.</p>
        </Part>

        <Part title="Your choices">
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>Export your products and history, or download a full backup, from the app at any time.</li>
            <li>Ask for a copy of what we hold about you, ask us to correct it, or ask us to delete your account and data by emailing {mail}.</li>
            <li>Signing out erases the copy of your business saved in that browser.</li>
          </ul>
        </Part>

        <Part title="Keeping it safe">
          <p>
            Connections are encrypted (HTTPS), you can turn on two-step login, and people only see the businesses they belong to. No system is
            perfectly secure, so if we ever learn of a breach that affects you, we'll tell you.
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
