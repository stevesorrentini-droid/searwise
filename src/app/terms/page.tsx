import type { Metadata } from 'next';
import Link from 'next/link';
import { jsonLd, webPage } from '@/lib/organization';

const PAGE_DATA = webPage('WebPage', '/terms', 'Terms of service for Searwise and Searwise Pro');
import { pageUpdatedLabel } from '@/lib/pages';
import { PRICES, PRO_TRIAL_DAYS } from '@/lib/billing';

export const metadata: Metadata = {
  title: { absolute: 'Terms of service for Searwise and Searwise Pro' },
  description: 'The terms for using Searwise: the free costing tools, Searwise Pro, billing and the free trial, cancelling, and what happens to your data.',
  alternates: { canonical: '/terms' },
  // Its own title and address when shared; the picture is the site's (a page's own openGraph replaces the inherited one).
  openGraph: { type: 'website', siteName: 'Searwise', url: '/terms', title: 'Terms of service for Searwise and Searwise Pro', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Who runs Searwise, and where to write. Steven runs it as a sole proprietor, as he does Shakewise. */
const COMPANY = 'Steven Sorrentini';
const CONTACT = 'stevesorrentini@gmail.com';
const UPDATED = pageUpdatedLabel('/terms');
const BETA_ENDS_LABEL = 'December 14, 2026';
/** Accounts from the beta were promised Pro free until January 1, so each has a pass (a Pro code row) to then. */
const BETA_PASS_UNTIL_LABEL = 'January 1, 2027';

/**
 * The terms of service, in plain words. Keep them true to how the app and billing actually work:
 * when a price, the trial or cancelling changes, update this page (and UPDATED) in the same change.
 */
export default function TermsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Terms of Service</h1>
        <p className="text-sm text-muted">Last updated {UPDATED}</p>
      </header>

      <Section title="The short version">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Costing, yield tests, sub-recipes, the menu check-up and the food matrix are free. Searwise Pro is{' '}
            {PRICES.searwise.label}, or {PRICES.bundle.label} together with Shakewise Pro, billed monthly.
          </li>
          <li>Pro starts with a {PRO_TRIAL_DAYS}-day free trial. Cancel before it ends and you pay nothing.</li>
          <li>Cancel anytime. Pro stays on until the end of the month you&apos;ve paid for. We don&apos;t refund part months.</li>
          <li>Your kitchen&apos;s data is yours. You can delete it whenever you like.</li>
          <li>Searwise does the math on the numbers you give it, and allergen suggestions are only suggestions. Check them.</li>
        </ul>
      </Section>

      <Section title="Who we are">
        <p>
          Searwise is run by {COMPANY}, a sole proprietor in Florida, doing business as Searwise. &quot;We&quot; and &quot;us&quot;
          on this page means {COMPANY}, who also runs Shakewise; the two apps share one sign-in. By using Searwise, you agree
          to these terms. If you use Searwise for a business, you agree for that business too.
        </p>
      </Section>

      <Section title="Using Searwise">
        <ul className="list-disc space-y-2 pl-5">
          <li>Searwise is a tool for restaurant and food businesses.</li>
          <li>Keep your sign-in to yourself. You&apos;re responsible for what happens in your account.</li>
          <li>
            Don&apos;t misuse it: no breaking or overloading the site, getting around its limits, copying it to build a competing
            product, reselling access, or uploading anything you don&apos;t have the right to share.
          </li>
          <li>Reading invoices and inventory files has daily limits, so it stays fast for everyone.</li>
        </ul>
      </Section>

      <Section title="Your data">
        <p>
          Everything you enter or upload stays yours. You let us store and process it only to run Searwise for you. Files you
          ask Searwise to read are sent to our AI provider to read them, and aren&apos;t kept by Searwise beyond what you save.
          Questions you type to Expo, the help assistant, go to the same provider; Expo never sees your prices, counts or files.
          Contact messages are emailed to Steven through Shakewise, Searwise&apos;s sister app.
          We don&apos;t sell your data or share your kitchen&apos;s numbers. To delete your account and everything in it, email{' '}
          <a className="text-copper underline" href={`mailto:${CONTACT}?subject=Delete%20my%20Searwise%20account`}>
            {CONTACT}
          </a>
          .
        </p>
      </Section>

      <Section title="The numbers and allergens are estimates">
        <p>
          Searwise works out plate costs, food cost percentages, suggested prices, yields, counts and variance from the
          prices, weights and counts you give it. When it reads an invoice or an inventory file, it can misread something, so
          you check every line before it&apos;s saved. The results are only as good as what goes in. They&apos;re a tool for your
          decisions, not accounting, tax or legal advice, and you&apos;re responsible for the prices you set.
        </p>
        <p>
          Allergen suggestions come from ingredient and dish names, and can miss an allergen or flag one that isn&apos;t there.
          The food matrix shows what you confirm. You, not Searwise, are responsible for the allergen information you give
          your staff and guests.
        </p>
      </Section>

      <Section title="Free and Pro">
        <Item title="Free">
          Plate costing, yield tests, sub-recipes, pricing to a target food cost, the menu check-up and the food matrix are
          free.
        </Item>
        <Item title="Searwise Pro">
          Pro adds invoice scanning and inventory: counts, order lists, variance, uploads and downloads. It costs{' '}
          {PRICES.searwise.label}. Each venue in your account is its own subscription. Prices are in US dollars, plus any tax
          that applies.
        </Item>
        <Item title="Searwise + Shakewise Pro">
          Both apps&apos; Pro features for one venue cost {PRICES.bundle.label}. If a venue already has Shakewise Pro, adding
          Searwise switches that same subscription to the combined price, and Stripe charges or credits the difference for
          the rest of the month.
        </Item>
        <Item title="The free trial">
          Your first Pro subscription starts with {PRO_TRIAL_DAYS} days free. A card is needed to start it. If you don&apos;t
          cancel before the trial ends, the card is charged and Pro renews every month. One free trial per account, across
          Searwise and Shakewise.
        </Item>
        <Item title="During the beta">
          The free beta ended on {BETA_ENDS_LABEL}. Accounts that signed up during the beta keep Pro free until{' '}
          {BETA_PASS_UNTIL_LABEL}. After that, Pro needs a subscription or a Pro code. Nothing is charged unless you start a
          subscription yourself.
        </Item>
        <Item title="Pro codes">
          A Pro code gives one account Pro in both apps free for the number of days it comes with, with no card. Codes
          can&apos;t be sold or exchanged for money, and Pro from a code simply ends when its days run out; nothing is charged.
        </Item>
        <Item title="Billing">
          Payments are handled by Stripe. Pro renews automatically each month on the same date until you cancel. If a payment
          fails, Stripe tries again for a short time, and Pro may pause if it still doesn&apos;t go through.
        </Item>
        <Item title="Cancelling and refunds">
          Cancel anytime with Manage billing in Searwise, or by emailing us. Pro stays on until the end of the month you&apos;ve
          paid for, then stops, and you won&apos;t be charged again. We don&apos;t refund part months. Your data stays in your
          account after Pro ends, and the free features keep working.
        </Item>
        <Item title="Price changes">
          If the price of Pro changes, we&apos;ll email you at least 30 days before your first charge at the new price, so you
          can cancel first if you want to.
        </Item>
      </Section>

      <Section title="Changes to Searwise">
        <p>
          We keep improving Searwise, so features can change. We work to keep it running, but we can&apos;t promise it will never
          be down or that every feature will always be there. If we ever shut Searwise down, we&apos;ll give account holders at
          least 30 days&apos; notice and a way to download their data.
        </p>
      </Section>

      <Section title="Ending your account">
        <p>
          You can stop using Searwise and delete your account at any time. We may suspend or close an account that breaks
          these terms or puts the service or other users at risk. If we close a paid account for any other reason, we&apos;ll
          refund the unused part of the month you paid for.
        </p>
      </Section>

      <Section title="Our responsibility">
        <p>
          Searwise is provided as it is, without warranties beyond what the law requires. To the extent the law allows, we
          aren&apos;t liable for lost profits, lost data or indirect losses, and our total liability for any claim is limited to
          what you paid us for Searwise in the 12 months before it. Nothing here limits rights you have that the law
          doesn&apos;t allow us to limit.
        </p>
      </Section>

      <Section title="Florida law">
        <p>
          These terms are governed by the laws of the State of Florida. Any dispute will be handled in the state or federal
          courts located in Florida. If you have a problem, please email us first; most things can be sorted out quickly.
        </p>
      </Section>

      <Section title="Changes and questions">
        <p>
          If these terms change in a way that matters, we&apos;ll update the date above and tell account holders by email before
          the change takes effect. Questions:{' '}
          <a className="text-copper underline" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>
          .
        </p>
      </Section>

      <footer className="mt-auto flex gap-4 border-t border-line pt-6 text-xs text-muted/70">
        <Link href="/" className="inline-flex min-h-6 items-center underline">
          Back to Searwise
        </Link>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 leading-relaxed">
      <h2 className="font-serif text-2xl text-cream">{title}</h2>
      {children}
    </section>
  );
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium text-cream">{title}</h3>
      <p className="text-cream/80">{children}</p>
    </div>
  );
}
