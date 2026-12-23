import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

/** Prep on the count sheet: sub-recipes counted in batches, and what's in them still on hand. */

const RICE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Jasmine rice', category: 'dry_goods', price: 24.5, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 2, area: 'dry' };
const LEMONS = { id: 'aaaaaaaa-0000-4000-8000-0000000000e3', name: 'Lemons', category: 'produce', price: 42, pack_size: 115, pack_unit: 'each', yield_pct: 1, par: null, area: null };

/** 5 lb of rice (a fifth of a $24.50 bag) makes 1 gal: $4.90 a batch. */
const PILAF_BASE = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000f2',
  name: 'Rice pilaf base',
  kind: 'sub',
  lines: [{ id: 'p1', name: 'Rice', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '5', unit: 'lb', ingredientId: RICE.id }],
  menu_price: null,
  target_pct: 30,
  makes_qty: '1',
  makes_unit: 'gal',
  sold: null,
};

// Last week: a bag and a half of rice, no prep.
const LAST_COUNT = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000a1',
  counted_at: '2026-12-01T22:00:00Z',
  created_at: '2026-12-01T22:05:00Z',
  note: '',
  lines: [{ ingredientId: RICE.id, name: RICE.name, category: RICE.category, area: RICE.area, packSize: 25, packUnit: 'lb', price: 24.5, full: 1, loose: 12.5, received: 0 }],
  sales: [],
};

async function setup(page: Page, dishes: Record<string, unknown>[], counts: Record<string, unknown>[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...RICE }, { ...LEMONS }]);
  await mockTable(page, 'food_dishes', dishes.map((d) => structuredClone(d)));
  const countsSent = await mockTable(page, 'food_counts', counts);
  await mockTable(page, 'food_deliveries', []);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return countsSent;
}

const prepLine = (page: Page, name: string) => page.locator(`[data-testid="count-prep-line"][data-prep="${name}"]`);

test.describe('Prep on the count', () => {
  test('sub-recipes are counted in batches, and the rice in them is still on hand', async ({ page }) => {
    const countsSent = await setup(page, [PILAF_BASE], [structuredClone(LAST_COUNT)]);
    await page.getByTestId('count-start').click();

    const pilaf = prepLine(page, 'Rice pilaf base');
    await expect(pilaf).toContainText('Makes 1 gal · $4.90 a batch');
    await pilaf.getByTestId('count-prep-plus').click();
    await pilaf.getByTestId('count-prep-plus').click();
    await expect(pilaf.getByTestId('count-prep-full')).toHaveText('2');
    await expect(pilaf.getByTestId('count-prep-value')).toHaveText('$9.80');

    // One bag on the shelf ($24.50) and two batches of pilaf base ($9.80).
    await page.getByTestId('count-line').filter({ hasText: 'Jasmine rice' }).getByTestId('count-full').fill('1');
    await expect(page.getByTestId('count-total')).toHaveText('$34.30');
    await page.getByTestId('count-save').click();

    await expect(page.getByTestId('report-value')).toHaveText('$34.30');
    await expect(page.getByTestId('report-prep')).toHaveText('$9.80');
    await expect(page.getByTestId('report-prep-line')).toHaveText('Rice pilaf base: 2 batches (makes 1 gal) · $9.80');

    // Saved with what was in a batch that day.
    const posted = countsSent.find((s) => s.method === 'POST')!.body as { venue_id: string; prep: Record<string, unknown>[] };
    expect(posted.venue_id).toBe(TEST_VENUE.id);
    expect(posted.prep).toEqual([
      { dishId: PILAF_BASE.id, name: 'Rice pilaf base', makes: '1 gal', cost: 4.9, full: 2, partial: 0, parts: [{ ingredientId: RICE.id, packs: 0.2 }] },
    ]);

    // Rice: 1.5 bags then; 1 on the shelf + 0.4 in prep now = 0.1 bag (2.5 lb) used, not 0.5.
    const rice = page.getByTestId('variance-line').filter({ hasText: 'Jasmine rice' });
    await expect(rice).toContainText('used 2.5 lb');
    await expect(rice.getByTestId('variance-in-prep')).toHaveText('(in prep: 0 lb then, 10 lb now)');
  });

  test('the open batch is counted in tenths', async ({ page }) => {
    await setup(page, [PILAF_BASE]);
    await page.getByTestId('count-start').click();
    const pilaf = prepLine(page, 'Rice pilaf base');
    await pilaf.getByTestId('count-prep-partial').selectOption('0.5');
    // Half a batch: $2.45.
    await expect(pilaf.getByTestId('count-prep-value')).toHaveText('$2.45');
    await expect(page.getByTestId('count-total')).toHaveText('$2.45');
  });

  test('no sub-recipes with a batch size yet: the sheet is ingredients only', async ({ page }) => {
    await setup(page, [{ ...PILAF_BASE, makes_qty: null }]);
    await page.getByTestId('count-start').click();
    await expect(page.getByTestId('count-line')).toHaveCount(2);
    await expect(page.getByTestId('count-prep')).toHaveCount(0);
  });
});
