import { test, expect } from '@playwright/test';
import { readXlsx } from '../src/lib/table-files';
import { mockTable, openApp, signInAs } from './helpers';
import { readFile } from 'node:fs/promises';

/** Menu check-up as Excel or PDF, and the "Not saved yet" bar for work done signed out. */

const line = (id: string, price: string, qty: string) => ({ id, name: id, price, packSize: '1', packUnit: 'lb', yieldPct: '100', qty, unit: 'oz' });
const dish = (id: string, name: string, lines: unknown[], menuPrice: number) => ({
  id,
  name,
  kind: 'dish',
  lines,
  menu_price: menuPrice,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
});

test('the menu check-up downloads as Excel and PDF, worst food cost % first', async ({ page }) => {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', []);
  await mockTable(page, 'food_dishes', [
    // $8 of steak on a $20 plate: 40%, over the 30% target, charge $26.75. $3 of pasta on $15: 20%.
    dish('aaaaaaaa-0000-4000-8000-0000000000d1', 'Steak frites', [line('Steak', '16', '8')], 20),
    dish('aaaaaaaa-0000-4000-8000-0000000000d2', 'Cacio e pepe', [line('Pasta', '6', '8')], 15),
  ]);
  await openApp(page);
  await page.getByRole('tab', { name: 'Menu check-up' }).click();
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu-xlsx').click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^Searwise menu check-up - Full menu - \d{4}-\d{2}-\d{2}\.xlsx$/);
  const sheets = readXlsx(new Uint8Array(await readFile(await xlsx.path())));
  const menu = sheets.find((s) => s.name === 'Full menu')!;
  const names = menu.rows.map((r) => r[0]);
  expect(names.indexOf('Steak frites')).toBeLessThan(names.indexOf('Cacio e pepe'));
  const steak = menu.rows.find((r) => r[0] === 'Steak frites')!;
  expect(steak.slice(1, 6).map(Number)).toEqual([8, 20, 0.4, 0.3, 26.75]);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu-pdf').click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
});

test('signed out, a saved dish is only kept in this tab: the bar says so and takes an email right there', async ({ page }) => {
  await openApp(page);
  await expect(page.getByTestId('unsaved-banner')).toHaveCount(0);
  await page.getByTestId('save-dish').click();
  const bar = page.getByTestId('unsaved-banner');
  await expect(bar).toContainText('Not saved yet: your 1 dish is only here until you close this tab.');
  await bar.getByTestId('unsaved-sign-in').click();
  await expect(bar.getByTestId('unsaved-email')).toBeVisible();
});
