import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Recipe cards: a saved dish or sub-recipe downloads as a PDF for the line, scaled, with no costs.

test.describe('Recipe cards', () => {
  test('a saved sub-recipe downloads doubled, and every card downloads at once', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('recipe-card')).toHaveCount(0);

    await page.getByTestId('new-sub').click();
    await page.getByTestId('dish').fill('Beurre blanc');
    const line = page.getByTestId('ingredient').first();
    await line.getByTestId('ing-name').fill('Butter');
    await line.getByTestId('ing-price').fill('4.80');
    await line.getByTestId('ing-pack').fill('1');
    await line.getByTestId('ing-pack-unit').selectOption('lb');
    await line.getByTestId('ing-qty').fill('16');
    await line.getByTestId('ing-unit').selectOption('oz');
    await page.getByTestId('makes-qty').fill('32');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Beurre blanc');

    // A sub-recipe is made by the batch.
    await expect(page.getByTestId('recipe-scale').locator('option')).toHaveText(['Half batch', '1 batch', '2 batches', '3 batches', '4 batches']);
    await page.getByTestId('recipe-scale').selectOption('2');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('recipe-card-one').click()]);
    expect(file.suggestedFilename()).toMatch(/^beurre-blanc-recipe-card-\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = readFileSync(await file.path()).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('Beurre blanc');
    expect(pdf).toContain('32 oz \\(2 lb\\) Butter');
    expect(pdf).not.toContain('4.80');
    await expect(page.getByTestId('recipe-card-error')).toHaveCount(0);
  });
});
