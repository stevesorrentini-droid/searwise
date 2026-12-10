import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Example: $180 for a 12 lb tenderloin, 3 lb trim, 1.5 lb cooking loss, 8 oz portions.

test.describe('Yield test', () => {
  test.beforeEach(async ({ page }) => {
    // Wait for React to hydrate before clicking, or a click can be lost (Shakewise bug #6).
    await openApp(page);
    await page.getByRole('tab', { name: 'Yield test' }).click();
  });

  test('works out yield, real cost and portions', async ({ page }) => {
    await expect(page.getByTestId('y-yield')).toHaveText('62.5%');
    await expect(page.getByTestId('y-usable')).toHaveText('7.5');
    await expect(page.getByTestId('y-per-unit')).toHaveText('$24.00');
    await expect(page.getByTestId('y-per-portion')).toHaveText('$12.00');
    await expect(page.getByTestId('y-summary')).toContainText('The invoice says $15.00 per lb');
    await expect(page.getByTestId('y-summary')).toContainText('15 portions at $12.00 each');
  });

  test('works in kilograms and grams too', async ({ page }) => {
    await page.getByTestId('y-unit').selectOption('kg');
    await page.getByTestId('y-portion-unit').selectOption('g');
    await page.getByTestId('y-portion').fill('200');
    // 7.5 kg usable for $180 = $24/kg; 200 g = $4.80; 7500 g / 200 g = 37 portions.
    await expect(page.getByTestId('y-per-portion')).toHaveText('$4.80');
    await expect(page.getByTestId('y-summary')).toContainText('37 portions');
  });

  test('losses bigger than the purchase are explained', async ({ page }) => {
    await page.getByTestId('y-trim').fill('11');
    await expect(page.getByTestId('y-error')).toContainText('use up everything you bought');
  });
});
