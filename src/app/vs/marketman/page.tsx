import type { Metadata } from 'next';
import Link from 'next/link';
import { PRICES, PRO_TRIAL_DAYS } from '@/lib/billing';
import { FOUNDER_PERSON, ORGANIZATION_ID, jsonLd } from '@/lib/organization';

const CHECKED = 'December 30, 2026';

export const metadata: Metadata = {
  title: { absolute: 'Searwise vs MarketMan (2026): pricing and features compared' },
  description: 'Searwise vs MarketMan for one restaurant: price, getting started, recipe costing, counting, invoices and POS sales, plus when MarketMan is the better fit.',
  alternates: { canonical: '/vs/marketman' },
  openGraph: {
    type: 'article',
    siteName: 'Searwise',
    url: '/vs/marketman',
    title: 'Searwise vs MarketMan (2026): pricing and features compared',
    images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }],
  },
};

/** The comparison as an article (schema.org): who wrote it and when it was last checked. */
const PAGE_DATA = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'Searwise vs MarketMan (2026): pricing and features compared',
  url: 'https://www.searwise.app/vs/marketman',
  mainEntityOfPage: 'https://www.searwise.app/vs/marketman',
  dateModified: '2026-12-30',
  author: FOUNDER_PERSON,
  publisher: { '@id': ORGANIZATION_ID },
};

/**
 * One honest comparison page (the kitchen side of Shakewise's vs Backbar). MarketMan's side is only
 * what its own pricing page says (marketman.com/pricing, checked on CHECKED): re-check it and update
 * CHECKED whenever this page changes.
 */
const ROWS: { topic: string; searwise: string; marketman: string }[] = [
  {
    topic: 'Price for one restaurant',
    searwise: `Free costing. Pro is ${PRICES.searwise.label}, billed monthly: $${PRICES.searwise.monthly * 12} a year.`,
    marketman: 'Starter $249/month (for independent operators). Growth $299/month. Enterprise from $449/month.',
  },
  {
    topic: 'Getting started',
    searwise: `Cost a plate now, no account. Pro starts with a ${PRO_TRIAL_DAYS}-day free trial (a card is needed to start it). Month to month, no setup fee.`,
    marketman: 'Each plan starts by booking a demo, with implementation guided by its team. No free plan or trial is listed on its pricing page.',
  },
  {
    topic: 'Recipe costing',
    searwise: 'Plates, sauces and sub-recipes costed after yield, priced to your target food cost %. Free.',
    marketman: 'Real-time recipe costing on every plan; AI recipe suggestions from Growth up.',
  },
  {
    topic: 'Counting inventory',
    searwise: 'Count by voice ("chicken thighs, three cases and ten pounds") or by hand, by storage area. Printable count sheet. Pro.',
    marketman: 'Counts and transfers in its web and mobile app on every plan. Voice counting is not listed on its pricing page.',
  },
  {
    topic: 'Invoices',
    searwise: 'Scan a PDF or photo of an invoice; each line is read and matched to your ingredients. Up to 30 a day. Pro.',
    marketman: 'AI invoice scans: 50 a month on Starter, unlimited from Growth up. Vendor EDI integrations (1 on Starter, 2 on Growth).',
  },
  {
    topic: 'POS sales',
    searwise: 'Upload the item sales report from any POS (Excel, CSV, PDF or a photo). No direct POS connection yet.',
    marketman: 'POS and accounting integrations included (Square, Toast, Lightspeed and Clover among them).',
  },
  {
    topic: 'Variance and waste',
    searwise: 'Variance by ingredient, food cost % by month, and a waste log that comes out of the gap. Pro.',
    marketman: 'Actual vs theoretical (AvT) reporting and waste tracking on every plan.',
  },
  {
    topic: 'Allergens',
    searwise: 'An allergen food matrix for every dish, suggested from the ingredients and confirmed by you. Free.',
    marketman: 'Digital cookbook with allergens on every plan.',
  },
  {
    topic: 'More than one location',
    searwise: 'Priced per venue, but built for single-venue restaurants and kitchens.',
    marketman: 'Built to scale to chains, with commissary add-ons from $499/month.',
  },
];

export default function VsMarketManPage() {
  const searwiseYear = PRICES.searwise.monthly * 12;
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-10 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-3">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-copper">
          Searwise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Searwise vs MarketMan</h1>
        <p className="max-w-2xl text-muted">
          Searwise and MarketMan are both apps that help a restaurant cost its recipes and count its inventory. Here is how they differ on price, getting started, counting,
          invoices and sales reports, side by side. MarketMan&apos;s details are from{' '}
          <a href="https://www.marketman.com/pricing" className="text-copper underline" rel="noopener" target="_blank">
            its pricing page
          </a>
          , checked on {CHECKED}.
        </p>
      </header>

      <section className="flex flex-col gap-4" aria-labelledby="side-by-side">
        <h2 id="side-by-side" className="font-serif text-3xl text-cream">
          How do Searwise and MarketMan compare side by side?
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[560px] text-left text-sm" data-testid="vs-table">
            <thead className="bg-panel text-cream">
              <tr>
                <th className="w-1/5 px-4 py-3 font-medium"> </th>
                <th className="px-4 py-3 font-medium">Searwise</th>
                <th className="px-4 py-3 font-medium">MarketMan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {ROWS.map((r) => (
                <tr key={r.topic}>
                  <th scope="row" className="px-4 py-3 font-medium text-cream">
                    {r.topic}
                  </th>
                  <td className="px-4 py-3 text-cream/90">{r.searwise}</td>
                  <td className="px-4 py-3 text-muted">{r.marketman}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How much do Searwise and MarketMan cost over a year?</h2>
        <p>
          For one restaurant, Searwise Pro is ${PRICES.searwise.monthly} × 12 = <b className="text-cream">${searwiseYear.toLocaleString('en-US')} a year</b>.
          At its listed monthly prices, MarketMan Starter is $2,988 a year and Growth is $3,588.
        </p>
        <p>
          Over three years, that is ${(searwiseYear * 3).toLocaleString('en-US')} for Searwise Pro and $8,964 for MarketMan Starter. Searwise
          is priced per venue. MarketMan also lists commissary add-ons from $499 a month for a central kitchen.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How do you get started with each one?</h2>
        <p>
          Searwise starts with a plate. You can cost one right now on the free calculator, with no account. Pro starts with a{' '}
          {PRO_TRIAL_DAYS}-day free trial, and a card is needed to start it. It runs month to month, with no setup fee.
        </p>
        <p>
          MarketMan starts with a demo. Each plan begins by booking one, and its team guides the setup. Its pricing page lists no free plan and
          no trial.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How does counting inventory work in each app?</h2>
        <p>
          In Searwise, a count goes by storage area: the walk-in, the freezer and dry storage. You can type it, or say it out loud as you walk
          the shelves: &ldquo;chicken thighs, three cases and ten pounds.&rdquo; Full cases and loose pounds, quarts or each go on the same
          line. The count gives stock value by category and an order list from your pars, split by vendor.
        </p>
        <p>
          MarketMan does counts and transfers in its web and mobile app on every plan. Its pricing page doesn&apos;t list voice counting, so ask
          to see a count in the demo.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How do invoices and POS sales get into each app?</h2>
        <p>
          Searwise reads what you give it. Scan a PDF or a photo of an invoice, up to 30 a day, and each line is matched to your ingredients.
          For sales, upload the item sales report from any POS as Excel, CSV, PDF or a photo. Searwise has no direct POS connection yet.
        </p>
        <p>
          MarketMan connects directly. Its plans include POS and accounting integrations, with Square, Toast, Lightspeed and Clover among them.
          Starter includes 50 AI invoice scans a month and one vendor EDI connection; Growth has unlimited scans and two.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How do you switch to Searwise from a spreadsheet or another app?</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Cost a few of your plates on the free calculator. No account is needed.</li>
          <li>Start the {PRO_TRIAL_DAYS}-day Pro trial. A card is needed to start it.</li>
          <li>
            Upload the inventory you already keep: an Excel or CSV file, a Google Sheets link, or a PDF or photo of the sheet. If you are leaving
            another app, export your inventory as a spreadsheet first.
          </li>
          <li>Scan your latest invoices, so every ingredient has its current cost.</li>
          <li>Do your first count, by voice or by hand.</li>
          <li>After your next count, upload your sales report to see variance by ingredient.</li>
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">When is MarketMan the better fit?</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>You want your POS and your vendors connected directly, so sales and invoices come in on their own. Searwise reads uploaded reports and invoices instead.</li>
          <li>You run several locations or a central kitchen: MarketMan is built to scale to chains, and Searwise is built for one venue.</li>
          <li>You want hands-on onboarding from a team, and a tool with a large customer base behind it.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">When is Searwise the better fit?</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>You run one restaurant or kitchen and want the costing free and the counting for {PRICES.searwise.label}.</li>
          <li>You&apos;d rather say the count out loud than tap through every item.</li>
          <li>You want to cost a plate right now, without booking a demo or making an account.</li>
        </ul>
        <div className="mt-2 flex flex-wrap gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center rounded-full bg-copper px-6 font-medium text-ink" data-testid="vs-try">
            Cost a plate now, free
          </Link>
          <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-full border border-copper px-6 font-medium text-copper hover:bg-copper/10">
            See pricing
          </Link>
        </div>
      </section>

      <p className="text-xs text-muted">
        Prices are in US dollars, before tax. MarketMan is a trademark of its owner; Searwise isn&apos;t affiliated with it. Spot something out of
        date? Email stevesorrentini@gmail.com and it gets fixed.
      </p>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
    </main>
  );
}
