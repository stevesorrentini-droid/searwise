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

const TIP_DELAY_MS = 4000; // as in src/components/InstallButton.tsx
const SAFARI_18 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SAFARI_26 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

test.describe('On an iPhone', () => {
  test.use({ userAgent: SAFARI_18, viewport: { width: 390, height: 760 } });

  test('Get the app points at Share in the bottom bar', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('install-app').click();
    const tip = page.getByTestId('install-tip');
    await expect(tip).toHaveAttribute('data-layout', 'iphone-bottom');
    await expect(tip).toContainText('Add to Home Screen');
    await expect(tip.getByRole('img', { name: 'Share' })).toBeVisible();
    // It sits at the bottom of the screen, over Safari's toolbar.
    const box = (await tip.boundingBox())!;
    expect(box.y + box.height).toBeGreaterThan(760 - 40);
    await page.getByTestId('install-tip-close').click();
    await expect(tip).toHaveCount(0);
  });

  test('a first visit shows it once, a few seconds in', async ({ page }) => {
    await page.clock.install();
    await openApp(page);
    await expect(page.getByTestId('install-tip')).toHaveCount(0);
    await page.clock.runFor(TIP_DELAY_MS + 100);
    await expect(page.getByTestId('install-tip')).toBeVisible();
    await page.getByTestId('install-tip-close').click();
    await page.reload();
    await page.clock.runFor(TIP_DELAY_MS + 100);
    await expect(page.getByTestId('install-tip')).toHaveCount(0);
  });
});

test.describe('On an iPhone with Safari 26', () => {
  test.use({ userAgent: SAFARI_26 });

  test('it points at ⋯ at the bottom right', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('install-app').click();
    await expect(page.getByTestId('install-tip')).toHaveAttribute('data-layout', 'iphone-compact');
    await expect(page.getByTestId('install-tip')).toContainText('⋯');
  });
});

test.describe('In Instagram on an iPhone', () => {
  test.use({ userAgent: `${SAFARI_18} Instagram 350.0.0.0` });

  test('it says to open the page in Safari first', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('install-app').click();
    await expect(page.getByTestId('install-tip')).toHaveAttribute('data-layout', 'in-app');
    await expect(page.getByTestId('install-tip')).toContainText('Open this page in Safari');
  });
});
