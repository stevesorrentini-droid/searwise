import { test, expect, type Page } from '@playwright/test';
import { openApp } from './helpers';

/**
 * Phones: on the smallest screens in use and sideways, every tab fits with nothing to scroll sideways,
 * no box small enough that iPhone zooms in when it's tapped, and nothing too small to tap.
 * Firefox can't pretend to be a phone (no isMobile), so these run in Chrome.
 */

const SCREENS = [
  { name: 'small iPhone (320)', width: 320, height: 568 },
  { name: 'iPhone (390)', width: 390, height: 844 },
  { name: 'iPhone sideways', width: 844, height: 390 },
];

/** Problems a phone user would hit on what's on screen now. Empty means none. */
function phoneProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const name = (el: Element) => el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? (el as HTMLElement).innerText.trim().slice(0, 30);
    const shown = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    };
    if (document.documentElement.scrollWidth > width + 1) problems.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px on a ${width}px screen)`);
    for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (shown(el) && size < 16) problems.push(`${name(el)}: ${size}px text, so iPhone zooms in when it's tapped`);
    }
    for (const el of document.querySelectorAll('button, a, select, [role=tab]')) {
      const box = el.getBoundingClientRect();
      if (shown(el) && (box.width < 24 || box.height < 24)) problems.push(`${name(el)}: ${Math.round(box.width)}×${Math.round(box.height)}px is too small to tap (24px minimum)`);
    }
    return [...new Set(problems)];
  });
}

for (const screen of SCREENS) {
  test.describe(`On a ${screen.name}`, () => {
    test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no phone mode');
    test.use({ viewport: { width: screen.width, height: screen.height }, isMobile: true, hasTouch: true });

    test('every tab fits and every box and button can be used', async ({ page }) => {
      await openApp(page);
      const tabs = page.getByRole('tab');
      const found: Record<string, string[]> = {};
      for (let i = 0; i < (await tabs.count()); i++) {
        const tab = tabs.nth(i);
        const label = (await tab.innerText()).trim();
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        // Open the folded sections so what's inside is checked too.
        const fold = page.locator('[data-testid="prep-labels-toggle"][aria-expanded="false"]:visible');
        if (await fold.count()) await fold.first().click();
        const problems = await phoneProblems(page);
        if (problems.length) found[label] = problems;
      }
      expect(found).toEqual({});
    });
  });
}
