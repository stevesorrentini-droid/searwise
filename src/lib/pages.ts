/**
 * When each indexed page last really changed (YYYY-MM-DD). The sitemap's lastmod, the "Last updated"
 * lines on Privacy and Terms, and the MarketMan page's dates all read from here, so they can't
 * disagree. Update a page's date in the same change that changes the page itself; a deploy that
 * doesn't touch a page leaves its date alone. The IndexNow workflow pings the pages dated today.
 */
export const PAGE_UPDATED = {
  '/': '2027-01-01',
  '/pricing': '2027-01-01',
  '/vs/marketman': '2027-01-01',
  '/about': '2027-01-01',
  '/author/steven-sorrentini': '2027-01-01',
  '/terms': '2026-12-13',
  '/privacy': '2026-12-31',
} as const;

export type IndexedPage = keyof typeof PAGE_UPDATED;

/** "December 31, 2026", the same in every time zone. */
export function pageUpdatedLabel(path: IndexedPage): string {
  return new Date(`${PAGE_UPDATED[path]}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
