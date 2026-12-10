import { test, expect } from '@playwright/test';

/** searwise.vercel.app forwards to www.searwise.app; any other address (previews, this test server) doesn't. */

test('the old vercel.app address forwards permanently, keeping the path', async ({ request }) => {
  const res = await request.get('/api/switch?x=1', { headers: { host: 'searwise.vercel.app' }, maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers()['location']).toBe('https://www.searwise.app/api/switch?x=1');
});

test('other addresses are left alone', async ({ request }) => {
  const res = await request.get('/', { maxRedirects: 0 });
  expect(res.status()).toBe(200);
});
