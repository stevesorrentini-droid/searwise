import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthProvider } from '@/components/AuthProvider';
import FaqSection from '@/components/Faq';
import PricingSection from '@/components/PricingSection';
import { SEARWISE_APP, jsonLd, webPage } from '@/lib/organization';

/** The page itself (schema.org): the app with its two plans. */
const PAGE_DATA = webPage('WebPage', '/pricing', 'Searwise pricing', { mainEntity: SEARWISE_APP });
import Screenshot from '@/components/Screenshot';
import { SCREENS } from '@/lib/screens';
import { FREE_FEATURES, PRICES, PRO_PLAN_FEATURES, PRO_TRIAL_DAYS } from '@/lib/billing';

export const metadata: Metadata = {
  title: 'Pricing: free food cost calculator and Pro plan · Searwise',
  description: `Searwise pricing: plate and recipe costing is free. Searwise Pro is ${PRICES.searwise.label}, with a ${PRO_TRIAL_DAYS}-day free trial. No contract, no setup fee.`,
  alternates: { canonical: '/pricing' },
  openGraph: { type: 'website', siteName: 'Searwise', url: '/pricing', title: 'Pricing: free food cost calculator and Pro plan', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Free and Pro, side by side, then what each one includes, row by row. */
const ROWS: { feature: string; free: boolean | string; pro: boolean | string }[] = [
  ...FREE_FEATURES.map((feature) => ({ feature, free: true, pro: true })),
  { feature: 'Save your ingredients and dishes (free account)', free: true, pro: true },
  ...PRO_PLAN_FEATURES.map((feature) => ({ feature, free: false, pro: true })),
  { feature: 'Price', free: '$0', pro: PRICES.searwise.label },
  { feature: 'With Shakewise Pro for the bar', free: '—', pro: PRICES.bundle.label },
];

export default function PricingPage() {
  return (
    <AuthProvider>
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-12 px-5 py-10 sm:px-8">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <PricingSection place="pricing_page" heading="h1" />

        <section className="flex flex-col gap-4" aria-labelledby="plans-look">
          <h2 id="plans-look" className="font-serif text-3xl text-cream">
            What do Free and Pro look like?
          </h2>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <p className="text-muted">Free: cost a plate after yield, and see the price that hits your target food cost %.</p>
              <Screenshot screen={SCREENS.priceTheMenu} caption="Plate costing, on the free plan. Example numbers." />
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-muted">Pro: count the walk-in, freezer and dry storage by voice or by hand, valued as you go.</p>
              <Screenshot screen={SCREENS.countByVoice} caption="An inventory count, on Pro. Example kitchen, example numbers." />
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-4" aria-labelledby="compare-plans">
          <h2 id="compare-plans" className="font-serif text-3xl text-cream">
            Free and Pro, line by line
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[480px] text-left text-sm" data-testid="plans-table">
              <thead className="bg-panel text-cream">
                <tr>
                  <th className="px-4 py-3 font-medium">What you get</th>
                  <th className="px-4 py-3 font-medium">Free</th>
                  <th className="px-4 py-3 font-medium">Pro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-muted">
                {ROWS.map((r) => (
                  <tr key={r.feature}>
                    <td className="px-4 py-3 text-cream/90">{r.feature}</td>
                    {[r.free, r.pro].map((v, i) => (
                      <td key={i} className="px-4 py-3">
                        {v === true ? <span className="text-good">Yes</span> : v === false ? <span>No</span> : <span className="text-cream">{v}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-muted">
            The full terms, including the trial and cancelling, are on the{' '}
            <Link href="/terms" className="text-copper underline">
              Terms
            </Link>{' '}
            page. Comparing tools? See{' '}
            <Link href="/vs/marketman" className="text-copper underline">
              Searwise vs MarketMan
            </Link>
            .
          </p>
        </section>

        <FaqSection />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
      </main>
    </AuthProvider>
  );
}
