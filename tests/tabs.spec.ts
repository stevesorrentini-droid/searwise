import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

/** Every tab is on screen at once on a phone: nothing to swipe sideways to find. */
for (const width of [320, 375, 412]) {
  test(`all tabs show without swiping on a ${width}px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openApp(page);
    const list = page.getByRole('tablist', { name: 'Calculators' });
    const tabs = list.getByRole('tab');
    await expect(tabs).toHaveCount(7);
    // The row doesn't scroll, and every tab is inside the screen.
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const box of await tabs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()))) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // Still works as tabs.
    await tabs.filter({ hasText: 'Inventory' }).click();
    await expect(tabs.filter({ hasText: 'Inventory' })).toHaveAttribute('aria-selected', 'true');
  });
}
