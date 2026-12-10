import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// The example plate: salmon $5.14 + asparagus $1.59 + rice $0.19 + butter $0.30 + lemon $0.23 = $7.44.

test.describe('Plate cost', () => {
  test.beforeEach(async ({ page }) => {
    // Wait for React to hydrate before clicking, or a click can be lost (Shakewise bug #6).
    await openApp(page);
  });

  test('costs the example plate with no login', async ({ page }) => {
    await expect(page.getByTestId('plate-cost')).toHaveText('$7.44');
    await expect(page.getByTestId('food-cost-pct')).toHaveText('26.6%');
    await expect(page.getByTestId('status')).toHaveText('On target');
    await expect(page.getByTestId('suggested')).toHaveText('$25.00');
  });

  test('shows each ingredient cost after yield', async ({ page }) => {
    const costs = page.getByTestId('ing-cost');
    await expect(costs.nth(0)).toHaveText('$5.14');
    await expect(costs.nth(1)).toHaveText('$1.59');
  });

  test('a lower menu price goes over target and says by how much to raise it', async ({ page }) => {
    await page.getByTestId('menu-price').fill('22');
    await expect(page.getByTestId('status')).toHaveText('Over target');
    await expect(page.getByTestId('summary')).toContainText('Raising it to $25.00 adds $3.00 per plate');
  });

  test('a better yield lowers the plate cost', async ({ page }) => {
    await page.getByTestId('ing-yield').first().fill('80');
    await expect(page.getByTestId('ing-cost').first()).toHaveText('$3.98');
    await expect(page.getByTestId('plate-cost')).toHaveText('$6.29');
  });

  test('weight to volume shows a plain message instead of a wrong cost', async ({ page }) => {
    await page.getByTestId('ing-unit').first().selectOption('cup');
    await expect(page.getByTestId('ing-error')).toContainText("Can't turn lb into cup");
    await expect(page.getByTestId('plate-cost')).toHaveText('—');
  });

  test('builds a plate from blank', async ({ page }) => {
    await page.getByTestId('clear').click();
    await page.getByTestId('dish').fill('Short rib');
    await page.getByTestId('ing-name').fill('Bone-in short rib');
    await page.getByTestId('ing-price').fill('120');
    await page.getByTestId('ing-pack').fill('20');
    await page.getByTestId('ing-yield').fill('50');
    await page.getByTestId('ing-qty').fill('10');
    // $6/lb at 50% yield = $12 per usable lb; 10 oz = $7.50.
    await expect(page.getByTestId('plate-cost')).toHaveText('$7.50');
    await expect(page.getByTestId('summary')).toContainText('Charge at least $25.00 for Short rib');
  });

  test('adds and removes ingredients', async ({ page }) => {
    await expect(page.getByTestId('ingredient')).toHaveCount(5);
    await page.getByTestId('add-ingredient').click();
    await expect(page.getByTestId('ingredient')).toHaveCount(6);
    await page.getByRole('button', { name: 'Remove Lemon' }).click();
    await expect(page.getByTestId('ingredient')).toHaveCount(5);
  });

  test('a target outside 1% to 99% is explained', async ({ page }) => {
    await page.getByTestId('target').fill('0');
    await expect(page.getByTestId('target-error')).toBeVisible();
  });
});
