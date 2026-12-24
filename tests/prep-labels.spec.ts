import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Prep labels on the Mise tab: what, how many, use within, initials; a PDF of Avery 5160 labels.

test.describe('Prep labels', () => {
  test('print labels for two items, initials remembered for next time', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Mise' }).click();
    await page.getByTestId('prep-labels-toggle').click();

    await page.getByTestId('label-made').fill('2026-12-24');
    await page.getByTestId('label-by').fill('SS');
    await page.getByTestId('label-name').first().fill('Marinara');
    await page.getByTestId('label-days').first().fill('3');
    await page.getByTestId('label-add').click();
    await page.getByTestId('label-name').nth(1).fill('Pickled onions');
    await page.getByTestId('label-copies').nth(1).fill('1');
    await page.getByTestId('label-days').nth(1).fill('7');

    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('label-print').click()]);
    expect(file.suggestedFilename()).toBe('prep-labels-2026-12-24.pdf');
    const pdf = readFileSync(await file.path()).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('(Marinara)');
    expect(pdf).toContain('(Use by Sun 12/27)');
    expect(pdf).toContain('(Pickled onions)');
    expect(pdf).toContain('(Use by Thu 12/31)');
    expect(pdf).toContain('By SS');

    // A removed row is gone; nothing to print says so.
    await page.getByTestId('label-remove').nth(1).click();
    await page.getByTestId('label-name').first().fill('');
    await page.getByTestId('label-print').click();
    await expect(page.getByTestId('label-error')).toHaveText('Add what you prepped and how many labels.');

    await openApp(page);
    await page.getByRole('tab', { name: 'Mise' }).click();
    await page.getByTestId('prep-labels-toggle').click();
    await expect(page.getByTestId('label-by')).toHaveValue('SS');
  });
});
