import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Add to Home Screen: a manifest and icons so it opens full screen like an app, and "Get the app".

test.describe('Install on a phone', () => {
  test('the manifest names the app, opens it standalone, and its icons are served', async ({ page, request }) => {
    await openApp(page);
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await request.get(href!)).json();
    expect(manifest).toMatchObject({ name: 'Searwise', short_name: 'Searwise', start_url: '/', display: 'standalone', theme_color: '#0e0d0c' });
    for (const icon of manifest.icons as { src: string }[]) {
      const res = await request.get(icon.src);
      expect(res.status(), icon.src).toBe(200);
      expect(res.headers()['content-type']).toBe('image/png');
    }
    expect(manifest.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
    // iPhone: its own icon and full screen from the home screen.
    const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect((await request.get(apple!)).status()).toBe(200);
    await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Searwise');
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);
  });

  test('Chrome: Get the app opens the browser install prompt', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => {
        (window as unknown as { prompted: boolean }).prompted = true;
      };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await page.getByTestId('install-app').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
    await expect(page.getByTestId('install-help')).toHaveCount(0);
  });
});

test.describe('On an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });

  test('Get the app says the two taps in Safari', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('install-app').click();
    await expect(page.getByTestId('install-help')).toContainText('tap Share');
    await expect(page.getByTestId('install-help')).toContainText('Add to Home Screen');
    await page.getByTestId('install-help-close').click();
    await expect(page.getByTestId('install-help')).toHaveCount(0);
  });
});

test.describe('Opens where you left off', () => {
  test('the last tab is the one it opens on next time', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Mise' }).click();
    await openApp(page);
    await expect(page.getByRole('tab', { name: 'Mise' })).toHaveAttribute('aria-selected', 'true');
  });
});
