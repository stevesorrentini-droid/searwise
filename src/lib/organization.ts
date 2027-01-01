import { PRICES } from '@/lib/billing';
import { authorPerson } from '@/lib/author';
import { FOUNDER } from '@/lib/proof';

/**
 * Who is behind Searwise (schema.org Organization), rendered once in the root layout so every page
 * carries it. Other structured data points here with { '@id': ORGANIZATION_ID }. Always spelled
 * "Searwise". Add profiles to sameAs only once Searwise actually owns them.
 */
export const ORGANIZATION_ID = 'https://www.searwise.app/#org';

/** Steven as a schema.org Person, with his author page here and his one on Shakewise (lib/author.ts). */
export const FOUNDER_PERSON = authorPerson();

export const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ORGANIZATION_ID,
  name: 'Searwise',
  url: 'https://www.searwise.app/',
  logo: 'https://www.searwise.app/icon-512.png',
  email: FOUNDER.email,
  founder: FOUNDER_PERSON,
};

/** Searwise the web app, with its two plans. On the homepage and the pricing page. */
export const SEARWISE_APP = {
  '@type': 'WebApplication',
  '@id': 'https://www.searwise.app/#app',
  name: 'Searwise',
  url: 'https://www.searwise.app/',
  description:
    'Free food cost and plate cost calculator and kitchen inventory app for restaurants: recipe costing, yield tests, inventory counts by voice, invoice scanning, temperature logs and menu pricing to your target food cost.',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Any (web browser)',
  offers: [
    { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
    {
      '@type': 'Offer',
      name: 'Searwise Pro',
      price: String(PRICES.searwise.monthly),
      priceCurrency: 'USD',
      priceSpecification: { '@type': 'UnitPriceSpecification', price: String(PRICES.searwise.monthly), priceCurrency: 'USD', unitText: 'month per venue' },
    },
  ],
  publisher: { '@id': ORGANIZATION_ID },
};

/** JSON for a <script type="application/ld+json">, with "<" escaped so no value can close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** A plain schema.org page node for a site page, pointing to the Organization. */
export function webPage(type: string, path: string, name: string, extra: Record<string, unknown> = {}) {
  return { '@context': 'https://schema.org', '@type': type, url: `https://www.searwise.app${path}`, name, publisher: { '@id': ORGANIZATION_ID }, ...extra };
}
