import type { MetadataRoute } from 'next';

/** Crawl the pages, not the API; and here is the sitemap. (As Shakewise.) */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: 'https://www.searwise.app/sitemap.xml',
    host: 'https://www.searwise.app',
  };
}
