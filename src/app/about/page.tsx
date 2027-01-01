import type { Metadata } from 'next';
import Link from 'next/link';
import { FounderBlock } from '@/components/Proof';
import { PRICES } from '@/lib/billing';
import { FOUNDER_PERSON, ORGANIZATION_ID, jsonLd, webPage } from '@/lib/organization';

/** The page itself (schema.org): about Searwise, run by Steven. */
const PAGE_DATA = webPage('AboutPage', '/about', 'About Searwise', { about: { '@id': ORGANIZATION_ID }, author: FOUNDER_PERSON });
import { FOUNDER } from '@/lib/proof';

export const metadata: Metadata = {
  title: { absolute: 'About Searwise: the kitchen side of Shakewise' },
  description: `Who runs Searwise and why: ${FOUNDER.name}, who built a free food cost calculator and kitchen inventory app for restaurants, the kitchen side of Shakewise.`,
  alternates: { canonical: '/about' },
  openGraph: { type: 'website', siteName: 'Searwise', url: '/about', title: 'About Searwise: the kitchen side of Shakewise', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Who's behind Searwise, in plain words. Keep it true: only what Steven has said about himself. */
export default function AboutPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <h1 className="font-serif text-5xl text-cream">About Searwise</h1>
      </header>

      <FounderBlock withAboutLink={false} />

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl text-cream">Why it exists</h2>
        <p>
          Most kitchens don&apos;t know their real food cost until the month is over, and by then the money is gone. Plate costs live in
          spreadsheets that go wrong the moment a vendor changes a price, yields get guessed, and the walk-in gets counted on paper and added
          up by hand.
        </p>
        <p>
          Searwise does that math for you: what every plate, sauce and sub-recipe costs after trim and yield, the price that keeps you at your
          target food cost %, and, with Pro, a count of the walk-in by voice and a look at what was used against what the plates sold.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl text-cream">How it&apos;s run</h2>
        <p>
          Searwise is run by {FOUNDER.name}, a sole proprietor in Florida, doing business as Searwise. Costing is free. Searwise Pro is{' '}
          {PRICES.searwise.label}; see{' '}
          <Link href="/pricing" className="text-copper underline">
            Pricing
          </Link>
          . It&apos;s built for single-venue restaurants and kitchens.
        </p>
        <p>
          For the bar, its sister app{' '}
          <a href="https://www.shakewise.app" className="text-copper underline">
            Shakewise
          </a>{' '}
          does the same for drinks: pour and cocktail costing to a target pour cost %. One sign-in opens both.
        </p>
        <p>
          Questions, ideas or a bug? Email{' '}
          <a href={`mailto:${FOUNDER.email}`} className="text-copper underline">
            {FOUNDER.email}
          </a>
          . It goes straight to Steven.
        </p>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
    </main>
  );
}
