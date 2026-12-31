import { test, expect } from '@playwright/test';

// HeyCatch short links: one letter per channel, sent to the home page with the tags HeyCatch
// reads to credit the visit. Checked at the redirect itself, since the SDK tidies the tags off
// the address bar once the page loads.

const platforms: [string, string][] = [
  ['x', 'x'],
  ['f', 'facebook'],
  ['i', 'instagram'],
  ['r', 'reddit'],
  ['l', 'linkedin'],
  ['t', 'tiktok'],
  ['y', 'youtube'],
  ['h', 'threads'],
  ['p', 'pinterest'],
];

test.describe('HeyCatch short links', () => {
  for (const [letter, platform] of platforms) {
    test(`/${letter} credits ${platform}`, async ({ request }) => {
      const res = await request.get(`/${letter}`, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      expect(res.headers().location).toBe(`/?utm_source=${platform}&utm_campaign=heycatch&utm_content=${letter}`);
    });
  }

  test('any other letter or digit is a HeyCatch link with no channel', async ({ request }) => {
    for (const ch of ['a', 'z', '0', '7']) {
      const res = await request.get(`/${ch}`, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      expect(res.headers().location).toBe(`/?utm_campaign=heycatch&utm_content=${ch}`);
    }
  });

  test('real pages and the Instagram bio link are left alone', async ({ request }) => {
    expect((await request.get('/privacy', { maxRedirects: 0 })).status()).toBe(200);
    const ig = await request.get('/ig', { maxRedirects: 0 });
    expect(ig.headers().location).toBe('/?utm_source=ig&utm_medium=social&utm_content=link_in_bio');
  });
});

test('without Searwise’s own HeyCatch key, nothing from HeyCatch loads and the privacy page leaves it out', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => /heycatch/i.test(r.url()) && calls.push(r.url()));
  await page.goto('/');
  await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
  expect(calls).toEqual([]);
  await page.goto('/privacy');
  await expect(page.getByText('HeyCatch')).toHaveCount(0);
});
