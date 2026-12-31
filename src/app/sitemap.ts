import type { MetadataRoute } from 'next';

/** The pages Google should index, at the one address they live on (searwise.app redirects here). */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: 'https://www.searwise.app/', changeFrequency: 'weekly', priority: 1 },
    { url: 'https://www.searwise.app/pricing', changeFrequency: 'monthly', priority: 0.8 },
    { url: 'https://www.searwise.app/vs/marketman', changeFrequency: 'monthly', priority: 0.6 },
    { url: 'https://www.searwise.app/about', changeFrequency: 'monthly', priority: 0.5 },
    { url: 'https://www.searwise.app/terms', changeFrequency: 'yearly', priority: 0.3 },
    { url: 'https://www.searwise.app/privacy', changeFrequency: 'yearly', priority: 0.3 },
  ];
}
