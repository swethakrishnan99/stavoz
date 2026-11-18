import PublicPage from "./PublicPage";
import { Part } from "./Privacy";
import { SUPPORT_EMAIL } from "../lib/site";

const UPDATED = "November 18, 2026";

export default function Terms() {
  const mail = (
    <a className="text-accent underline underline-offset-2" href={`mailto:${SUPPORT_EMAIL}`}>
      {SUPPORT_EMAIL}
    </a>
  );
  const link = (to: string, text: string) => (
    <a className="text-accent underline underline-offset-2" href={to}>
      {text}
    </a>
  );
  return (
    <PublicPage title="Terms of service" intro={`The agreement between you and Stavoz, in plain words. Last updated ${UPDATED}.`}>
      <div className="bg-white border border-line rounded-2xl p-6 sm:p-8">
        <Part title="The agreement">
          <p>
            These terms apply when you use Stavoz: the website, the app on your phone or computer, and its connections to other services. By
            creating an account or using Stavoz, you agree to them. If you use Stavoz for a business, you agree on behalf of that business, and
            you confirm you're allowed to.
          </p>
          <p>Our {link("/privacy", "privacy policy")} explains what we keep and why. It's part of these terms.</p>
        </Part>

        <Part title="Your account">
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>Give a real email address, keep your password to yourself, and tell us at {mail} if you think someone else got into your account.</li>
            <li>Owners decide who joins their business and what each person can do. You're responsible for what your team does in Stavoz.</li>
            <li>You need to be old enough to agree to these terms where you live, and at least 13.</li>
          </ul>
        </Part>

        <Part title="Your data">
          <p>
            What you put into Stavoz stays yours. You let us store it, copy it between your devices and send it to the services you connect,
            only so we can run Stavoz for you. You can export it at any time, and when you delete your account, we delete it as the privacy
            policy describes.
          </p>
          <p>
            Make sure you're allowed to put in what you put in. In particular, use your customers' names and addresses only to serve those
            customers, as privacy law requires.
          </p>
        </Part>

        <Part title="Using Stavoz fairly">
          <p>Don't use Stavoz to break the law, to sell things that are illegal where you are, or to harm others. Don't try to:</p>
          <ul className="list-disc pl-5 flex flex-col gap-1.5">
            <li>get into other people's accounts or businesses, or our systems,</li>
            <li>overload, disrupt or copy the service, or get around its limits,</li>
            <li>send us harmful code, or resell Stavoz without our written permission.</li>
          </ul>
        </Part>

        <Part title="Free and Pro plans">
          <p>
            The Free plan costs nothing and has the limits shown on the {link("/pricing", "pricing page")}. Pro isn't charged yet. Before we
            start charging for it, we'll show the price and ask you to agree; nothing is charged without that. Prices may change, with at least
            30 days' notice for anyone already paying.
          </p>
        </Part>

        <Part title="Connected services">
          <p>
            Shopify, Square, QuickBooks and the other services you connect are run by other companies, under their own terms. Stavoz exchanges
            data with them as you ask, but we don't control them, and we're not responsible for their service or for changes they make that
            stop a connection working.
          </p>
          <p>
            Syncing can be delayed, and other people or apps can change stock too. Check the numbers before decisions that matter, like
            promising stock to a big order or filing taxes. Stavoz helps with your records; it doesn't replace your accountant.
          </p>
        </Part>

        <Part title="Keeping Stavoz running">
          <p>
            We work to keep Stavoz available and your data safe, but we can't promise it will always be available or free of mistakes. We may
            change or improve features. If we ever stop offering Stavoz, we'll tell you at least 60 days ahead so you can export your data.
          </p>
        </Part>

        <Part title="Our responsibility">
          <p>
            Stavoz is provided "as is". As far as the law allows, we don't give warranties beyond what these terms say, and we're not responsible
            for lost profits, lost sales or indirect losses. Our total responsibility for any claim is limited to what you paid us in the 12
            months before it, or CA$100 if that's more. Nothing in these terms limits rights you have that the law doesn't allow to be limited.
          </p>
        </Part>

        <Part title="Ending">
          <p>
            You can stop using Stavoz and delete your account at any time. We may suspend or close an account that breaks these terms, after
            warning you when we reasonably can. Where possible, we'll give you a chance to export your data first.
          </p>
        </Part>

        <Part title="Changes, law and questions">
          <p>
            If we change these terms, we'll update the date at the top. For important changes, we'll email account holders at least 30 days
            ahead; using Stavoz after that means you accept them.
          </p>
          <p>These terms are governed by the laws of Ontario and of Canada that apply there, and disputes go to the courts of Ontario.</p>
          <p>Questions? Email {mail}.</p>
        </Part>
      </div>
    </PublicPage>
  );
}
