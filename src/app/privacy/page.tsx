import type { Metadata } from 'next';
import Link from 'next/link';
import { jsonLd, webPage } from '@/lib/organization';

const PAGE_DATA = webPage('WebPage', '/privacy', 'Privacy policy: what Searwise keeps and why');
import { pageUpdatedLabel } from '@/lib/pages';
import { HEYCATCH_ON } from '@/lib/heycatch-key';

export const metadata: Metadata = {
  title: { absolute: 'Privacy policy: what Searwise keeps and why' },
  description: 'What Searwise collects, why it needs it, which services help run the app, how long anything is kept, and how to delete your account and data.',
  alternates: { canonical: '/privacy' },
  // Its own title and address when shared; the picture is the site's (a page's own openGraph replaces the inherited one).
  openGraph: { type: 'website', siteName: 'Searwise', url: '/privacy', title: 'Privacy policy: what Searwise keeps and why', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Who to write to about privacy. Also shown on Google's sign-in screen. */
const CONTACT = 'stevesorrentini@gmail.com';
const UPDATED = pageUpdatedLabel('/privacy');

/**
 * The privacy policy, in plain words (the kitchen side of Shakewise's). Keep it true: when the app
 * starts collecting something new or uses a new service, update this page (and its date in lib/pages.ts) in the same
 * change.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Privacy</h1>
        <p className="text-sm text-muted">Last updated {UPDATED}</p>
      </header>

      <Section title="The short version">
        <ul className="list-disc space-y-2 pl-5">
          <li>Plate costing works without an account. Without one, your ingredients and dishes stay on your device.</li>
          <li>
            With an account, we keep your email and your kitchen&apos;s data (ingredients, prices, dishes, counts) so they&apos;re there on
            every device.
          </li>
          <li>We don&apos;t sell your information, show ads, or share your kitchen&apos;s numbers with anyone.</li>
          <li>You can delete your account and everything in it at any time.</li>
        </ul>
      </Section>

      <Section title="What we collect">
        <Item title="Your account">
          Your email address. If you sign in with Google, also the name and profile picture address Google shares. Searwise and its
          sister app Shakewise share one sign-in, so the same account opens both.
        </Item>
        <Item title="Your kitchen's data">
          What you enter or save: ingredients and prices, dishes and sub-recipes, menu prices, allergens, inventory counts, pars,
          deliveries, waste, temperature logs, prep labels, shift handoffs and the plates-sold numbers from sales reports.
        </Item>
        <Item title="Files you upload">
          Invoices, sales reports and inventory sheets are read once to fill in your data, then discarded. We don&apos;t keep the file.
          We keep a small log (the file type, its size, how many lines were read and when) to apply daily limits, and the list of
          what each invoice or report contained on Invoices &amp; sales. A month-end sheet (Add a past month) is read on your device
          and never sent to us; only the numbers you save are.
        </Item>
        <Item title="Counting by voice">
          Your phone or browser turns speech into text (Safari uses Apple&apos;s speech service, Chrome uses Google&apos;s). Searwise only
          receives the text, and only when you tap to fill in your count. We don&apos;t record or keep audio.
        </Item>
        <Item title="How the site is used">
          {HEYCATCH_ON
            ? 'Pages viewed, buttons tapped, device and browser type, which link or post brought you here, and an approximate location (city level, worked out from your internet address). We use this to see which tools help and where people get stuck. We don’t record your screen.'
            : 'Basic hosting logs (pages requested, errors, browser type), kept by our host to run the site. We don’t record your screen or track you across other sites.'}
        </Item>
        <Item title="Contact">
          What you write with Contact and the email address you give (or your account&apos;s, if you&apos;re signed in), so we can reply.
          It&apos;s emailed to Steven.
        </Item>
        <Item title="Payments">
          Pro subscriptions are handled by Stripe. Your card details go straight to Stripe; we never see or store your card number.
          We keep your subscription status and the dates it starts and ends.
        </Item>
      </Section>

      <Section title="Who helps run Searwise">
        <p>These companies process data for us, only to provide the service:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-cream">Supabase</strong>: sign-in and the database that holds your account and kitchen data.
          </li>
          <li>
            <strong className="text-cream">Vercel</strong>: hosts the website.
          </li>
          <li>
            <strong className="text-cream">Anthropic</strong>: the AI that reads uploaded invoices, sales reports, inventory sheets and
            voice counts, and answers questions you type to Expo, the help assistant. Anthropic doesn&apos;t use this data to train its
            models.
          </li>
          {HEYCATCH_ON && (
            <li>
              <strong className="text-cream">HeyCatch</strong>: site usage analytics and which link or post brought you here.
            </li>
          )}
          <li>
            <strong className="text-cream">Stripe</strong>: subscriptions and payments.
          </li>
          <li>
            <strong className="text-cream">Resend</strong>: sends sign-in emails and the messages you send with Contact.
          </li>
          <li>
            <strong className="text-cream">Google</strong>: only if you choose to sign in with it.
          </li>
        </ul>
      </Section>

      <Section title="Keeping and deleting">
        <p>
          We keep your account and kitchen data until you delete it. To delete your account and everything in it, email{' '}
          <a className="text-copper underline" href={`mailto:${CONTACT}?subject=Delete%20my%20Searwise%20account`}>
            {CONTACT}
          </a>{' '}
          from the address you sign in with. We&apos;ll confirm within 7 days. You can also ask for a copy of your data the same way.
          Data saved only on your device is removed when you clear your browser&apos;s site data.
        </p>
      </Section>

      <Section title="Cookies and device storage">
        <p>
          We use your browser&apos;s storage to keep you signed in, remember what you entered (a count in progress, the tab you were on,
          your initials for prep labels), and nothing else. We don&apos;t use advertising cookies or trackers.
        </p>
      </Section>

      <Section title="Who Searwise is for">
        <p>Searwise is a tool for restaurant and food businesses and isn&apos;t meant for children.</p>
      </Section>

      <Section title="Changes and questions">
        <p>
          If this policy changes in a way that matters, we&apos;ll update the date above and tell account holders by email. Questions:{' '}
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
        <Link href="/terms" className="inline-flex min-h-6 items-center underline">
          Terms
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
