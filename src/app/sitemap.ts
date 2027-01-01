import type { MetadataRoute } from 'next';
import { PAGE_UPDATED, type IndexedPage } from '@/lib/pages';

const PAGES: { path: IndexedPage; changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency']; priority: number }[] = [
  { path: '/', changeFrequency: 'weekly', priority: 1 },
  { path: '/pricing', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/vs/marketman', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/about', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/author/steven-sorrentini', changeFrequency: 'monthly', priority: 0.4 },
  { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
];

/**
 * The pages Google should index, at the one address they live on (searwise.app redirects here),
 * each with the date it last really changed (lib/pages.ts), not the build date.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({
    url: `https://www.searwise.app${p.path === '/' ? '/' : p.path}`,
    lastModified: PAGE_UPDATED[p.path],
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}
