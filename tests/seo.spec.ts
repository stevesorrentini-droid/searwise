import { test, expect } from '@playwright/test';

/**
 * Getting found on Google: searwise.app redirects to www.searwise.app, so each page names its www
 * address, the sitemap lists only those, and robots.txt points to it. The title, description and
 * structured data say what Searwise is in the words people search.
 */
test.describe('Search engines', () => {
  test('each page names its www address as the one to index', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.searwise.app');
    await page.goto('/terms');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.searwise.app/terms');
  });

  test('the sitemap lists the pages at their www address, and robots.txt points to it', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>https://www.searwise.app/</loc>');
    expect(sitemap).toContain('<loc>https://www.searwise.app/terms</loc>');
    expect(sitemap).not.toContain('://searwise.app');
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Sitemap: https://www.searwise.app/sitemap.xml');
    expect(robots).toContain('Disallow: /api/');
  });

  test('the title and description say what people search for; structured data says it is a free web app', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Searwise: free food cost calculator and kitchen inventory');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /food cost and plate cost calculator/);
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
    expect(blocks.find((b) => b['@type'] === 'FAQPage')?.mainEntity).toHaveLength(8);
    const app = blocks.find((b) => b['@type'] === 'WebPage')?.mainEntity;
    expect(app).toMatchObject({ name: 'Searwise', url: 'https://www.searwise.app/', offers: [{ price: '0' }, { name: 'Searwise Pro', price: '49' }] });
    expect(blocks.find((b) => b['@type'] === 'Organization')).toMatchObject({ '@id': 'https://www.searwise.app/#org', founder: { name: 'Steven Sorrentini' } });
    await expect(page.getByTestId('about-searwise')).toContainText('free food cost calculator and kitchen inventory app');
    await expect(page.getByTestId('terms-link')).toHaveAttribute('href', '/terms');
    await expect(page.locator('meta[name="google-site-verification"]')).toHaveCount(0);
  });
});

test('Google Search Console can see its ownership file', async ({ request }) => {
  const res = await request.get('/google8ffa18089eb39ee3.html');
  expect(res.status()).toBe(200);
  expect(await res.text()).toBe('google-site-verification: google8ffa18089eb39ee3.html');
});

test.describe('Link previews', () => {
  test('a shared link shows a title, a description and a 1200×627 picture', async ({ page, request }) => {
    await page.goto('/');
    const meta = (p: string) => page.locator(`meta[property="${p}"]`).first();
    await expect(meta('og:title')).toHaveAttribute('content', 'Searwise: free food cost calculator and kitchen inventory');
    await expect(meta('og:url')).toHaveAttribute('content', 'https://www.searwise.app');
    await expect(meta('og:image:width')).toHaveAttribute('content', '1200');
    await expect(meta('og:image:height')).toHaveAttribute('content', '627');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    const image = new URL((await meta('og:image').getAttribute('content'))!);
    const res = await request.get(image.pathname + image.search);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  });

  test('the terms page shares as itself, with the same picture', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Terms of service for Searwise and Searwise Pro');
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://www.searwise.app/terms');
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute('content', /opengraph-image/);
  });
});

test('every page sends the security headers', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('SAMEORIGIN');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'self'");
  // Dictation needs the microphone; nothing else sensitive is allowed.
  expect(headers['permissions-policy']).toContain('microphone=(self)');
  expect(headers['permissions-policy']).toContain('geolocation=()');
});

test.describe('What search and AI tools read on each page', () => {
  for (const path of ['/', '/pricing', '/about', '/vs/marketman', '/privacy', '/terms', '/author/steven-sorrentini']) {
    test(`${path}: a 30-60 character title, a 110-160 character description, no skipped heading levels, its own markup`, async ({ page }) => {
      await page.goto(path);
      const title = await page.title();
      expect(title.length, title).toBeGreaterThanOrEqual(30);
      expect(title.length, title).toBeLessThanOrEqual(60);
      const description = (await page.locator('meta[name="description"]').getAttribute('content')) ?? '';
      expect(description.length, description).toBeGreaterThanOrEqual(110);
      expect(description.length, description).toBeLessThanOrEqual(160);
      const skips = await page.evaluate(() => {
        const found: string[] = [];
        let prev = 0;
        document.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
          const level = Number(h.tagName[1]);
          if (prev && level > prev + 1) found.push(`h${prev} → h${level} "${h.textContent?.trim()}"`);
          prev = level;
        });
        return found;
      });
      expect(skips).toEqual([]);
      const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
      const types = blocks.map((b) => b['@type']);
      // One Organization, the same on every page, from the root layout.
      expect(types.filter((t) => t === 'Organization')).toHaveLength(1);
      expect(types.filter((t) => t !== 'Organization' && t !== 'FAQPage').length).toBeGreaterThan(0);
    });
  }

  test('the MarketMan comparison names its author and asks its questions as questions', async ({ page }) => {
    await page.goto('/vs/marketman');
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
    expect(blocks.find((b) => b['@type'] === 'Article')?.author).toMatchObject({ '@type': 'Person', name: 'Steven Sorrentini' });
    await expect(page.getByRole('heading', { name: 'How do you get started with each one?' })).toBeVisible();
  });
});

test.describe('Audit round two: dates, sources, visuals, author', () => {
  test('the sitemap gives every page the date it last changed', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text();
    const urls = xml.split('<url>').slice(1);
    expect(urls.length).toBe(7);
    for (const u of urls) expect(u).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(xml).toContain('<loc>https://www.searwise.app/author/steven-sorrentini</loc>');
  });

  test('the IndexNow key file is served', async ({ request }) => {
    const res = await request.get('/03c15613a7b2b6c727ba8a6771ab7536.txt');
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe('03c15613a7b2b6c727ba8a6771ab7536');
  });

  test('the MarketMan comparison: byline, dates, two primary sources, screenshots, a complete Article', async ({ page }) => {
    await page.goto('/vs/marketman');
    await expect(page.getByTestId('byline').getByRole('link', { name: 'Steven Sorrentini' })).toHaveAttribute('href', '/author/steven-sorrentini');
    await expect(page.getByTestId('dates').locator('time').first()).toHaveAttribute('datetime', '2026-12-31');
    const hosts = await page.locator('main a[href^="https://"]').evaluateAll((as) => [...new Set(as.map((a) => new URL((a as HTMLAnchorElement).href).hostname))]);
    expect(hosts).toEqual(expect.arrayContaining(['www.fda.gov', 'foodbuyingguide.fns.usda.gov']));
    await expect(page.getByTestId('screenshot').locator('img')).toHaveCount(2);
    for (const alt of await page.getByTestId('screenshot').locator('img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).alt))) {
      expect(alt.length).toBeGreaterThan(30);
    }
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
    const article = blocks.find((b) => b['@type'] === 'Article');
    expect(article).toMatchObject({ headline: expect.any(String), datePublished: '2026-12-31', image: expect.stringContaining('https://') });
    expect(article.author).toMatchObject({ '@type': 'Person', name: 'Steven Sorrentini', url: 'https://www.searwise.app/author/steven-sorrentini' });
  });

  test('pricing shows what Free and Pro look like', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.getByTestId('screenshot').locator('img')).toHaveCount(2);
  });

  test('the author page: who he is, what he wrote, how the pages are made', async ({ page }) => {
    await page.goto('/author/steven-sorrentini');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Steven Sorrentini');
    await expect(page.getByTestId('author-pieces').getByRole('link', { name: /Searwise vs MarketMan/ })).toBeVisible();
    await expect(page.getByTestId('author-editorial-note')).toContainText('drafted with AI help');
  });
});
