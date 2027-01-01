import type { Metadata } from 'next';
import Link from 'next/link';
import { FounderBlock } from '@/components/Proof';
import { AUTHOR, AUTHOR_URL, EDITORIAL_NOTE, SHAKEWISE_AUTHOR_URL, authorPerson } from '@/lib/author';
import { jsonLd } from '@/lib/organization';
import { FOUNDER } from '@/lib/proof';

const TITLE = `${AUTHOR.name}, founder of Searwise`;
const DESCRIPTION = `${AUTHOR.name} built Searwise, the free food cost calculator, and Shakewise for the bar. What he has written, and how the pages are made.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: AUTHOR.path },
  openGraph: { type: 'profile', siteName: 'Searwise', url: AUTHOR.path, title: TITLE, description: DESCRIPTION },
};

/** What Steven has written for Searwise. Add a piece here when a new written page goes up. */
const PIECES = [{ href: '/vs/marketman', title: 'Searwise vs MarketMan (2026): pricing and features compared', published: 'December 31, 2026' }];

/** The author page Searwise's written pages link to. Only what Steven has said about himself. */
export default function AuthorPage() {
  const profile = { '@context': 'https://schema.org', '@type': 'ProfilePage', url: AUTHOR_URL, name: TITLE, mainEntity: authorPerson() };
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <h1 className="font-serif text-5xl text-cream">{AUTHOR.name}</h1>
        <p className="text-muted">{AUTHOR.role}</p>
      </header>

      <FounderBlock />

      <section className="flex flex-col gap-3" aria-labelledby="author-who">
        <h2 id="author-who" className="font-serif text-2xl text-cream">
          Who is {AUTHOR.name}?
        </h2>
        <p>
          {AUTHOR.name} is a bartender and the founder of Searwise and Shakewise. He built Shakewise because he was costing pours and batch
          cocktails by hand in spreadsheets, and every invoice change made those numbers wrong. Searwise does the same math for the kitchen:
          plates, recipes, yields and inventory.
        </p>
        <p>
          He runs both as a sole proprietor in Florida. You can read more on the{' '}
          <Link href="/about" className="text-copper underline">
            About page
          </Link>
          .
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="author-pieces">
        <h2 id="author-pieces" className="font-serif text-2xl text-cream">
          What has he written?
        </h2>
        <ul className="flex flex-col divide-y divide-line border-y border-line" data-testid="author-pieces">
          {PIECES.map((p) => (
            <li key={p.href} className="py-4">
              <Link href={p.href} className="text-lg text-cream underline hover:text-copper">
                {p.title}
              </Link>
              <p className="text-xs text-muted">{p.published}</p>
            </li>
          ))}
        </ul>
        <p>
          For the bar, his guides to pour cost and drink pricing are on{' '}
          <a href={SHAKEWISE_AUTHOR_URL} rel="me" className="text-copper underline">
            his Shakewise author page
          </a>
          .
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="author-how">
        <h2 id="author-how" className="font-serif text-2xl text-cream">
          How are the pages written?
        </h2>
        <p data-testid="author-editorial-note">{EDITORIAL_NOTE}</p>
        <p>
          Spot a mistake? Email{' '}
          <a href={`mailto:${FOUNDER.email}`} className="text-copper underline">
            {FOUNDER.email}
          </a>{' '}
          and it gets fixed.
        </p>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(profile) }} />
    </main>
  );
}
