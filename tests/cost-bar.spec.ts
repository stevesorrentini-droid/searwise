import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// On a phone the price check is a long scroll below the lines, so a slim bar keeps the numbers in view.

test.describe('Cost bar on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('shows the live plate cost while working on the lines, steps aside at the price check, and jumps there', async ({ page }) => {
    await openApp(page);
    const bar = page.getByTestId('cost-bar');
    await expect(bar).toHaveCount(0);

    // Down among the ingredients: the bar shows the same numbers as the panel below.
    await page.getByTestId('ingredient').nth(2).scrollIntoViewIfNeeded();
    await expect(bar).toBeVisible();
    await expect(page.getByTestId('cost-bar-cost')).toHaveText(await page.getByTestId('plate-cost').innerText());
    await expect(page.getByTestId('cost-bar-pct')).toHaveText(await page.getByTestId('food-cost-pct').innerText());

    // A change to a line shows up in the bar right away.
    const before = await page.getByTestId('cost-bar-cost').innerText();
    await page.getByTestId('ingredient').nth(2).getByTestId('ing-qty').fill('9');
    await expect(page.getByTestId('cost-bar-cost')).not.toHaveText(before);

    await bar.click();
    await expect(page.getByTestId('plate-cost')).toBeInViewport();
    await expect(bar).toHaveCount(0);
  });
});

test.describe('Cost bar on a wide screen', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('is not shown', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('ingredient').nth(2).scrollIntoViewIfNeeded();
    await expect(page.getByTestId('cost-bar')).toBeHidden();
  });
});
