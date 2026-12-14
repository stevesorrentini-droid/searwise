import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs } from './helpers';

/**
 * POS sales reports on Inventory: read (the reader is mocked), checked line by line, and put on the
 * count that closes their period, or on the next count. Food cost % then shows by month.
 */

const STEAK = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Strip steak', category: 'protein', price: 100, pack_size: 10, pack_unit: 'lb', yield_pct: 1, par: null, area: 'walk_in' };
const SF = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000f1',
  name: 'Steak frites',
  kind: 'dish',
  lines: [{ id: 'r1', name: 'Steak', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '8', unit: 'oz', ingredientId: STEAK.id }],
  menu_price: 22,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
};
const line = (full: number, received = 0) => ({ ingredientId: STEAK.id, name: STEAK.name, category: 'protein', area: 'walk_in', packSize: 10, packUnit: 'lb', price: 100, full, loose: 0, received });
// Nov 1: 5 cases. Nov 15: 3 cases (2 used, $200).
const COUNTS = [
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a2', counted_at: '2026-11-15T12:00:00', created_at: '2026-11-15T12:05:00', note: '', lines: [line(3)], sales: [] },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', counted_at: '2026-11-01T12:00:00', created_at: '2026-11-01T12:05:00', note: '', lines: [line(5)], sales: [] },
];

async function setup(page: Page, reply: { from: string; to: string; sold: number }) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...STEAK }]);
  await mockTable(page, 'food_dishes', [structuredClone(SF)]);
  const counts = await mockTable(page, 'food_counts', structuredClone(COUNTS));
  await mockTable(page, 'food_deliveries', []);
  const reads: string[] = [];
  await page.route('**/api/sales/read', (route) => {
    reads.push(route.request().postDataBuffer()?.toString('latin1') ?? '');
    return route.fulfill({ json: { from: reply.from, to: reply.to, lines: [{ name: 'STK FRITES', sold: reply.sold, match: SF.id, note: '' }, { name: 'IPA draft', sold: 30, match: '', note: '' }] } });
  });
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return { counts, reads };
}

const CSV = { name: 'product-mix.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,Qty\nSTK FRITES,40\nIPA draft,30\n') };

test.describe('Sales reports', () => {
  test('a report goes on the count that closes its period, and food cost shows for the month', async ({ page }) => {
    const { counts, reads } = await setup(page, { from: '2026-11-01', to: '2026-11-15', sold: 40 });
    await expect(page.getByTestId('food-cost').getByTestId('food-cost-pct').first()).toHaveText('Add sales');

    await page.getByTestId('sales-file').setInputFiles(CSV);
    await expect(page.getByTestId('sales-review-summary')).toContainText('Nov 1 to Nov 15 · 2 items, 1 matched');
    expect(reads[0]).toContain('name="text"');
    expect(reads[0]).toContain('STK FRITES');
    await expect(page.getByTestId('sales-line').nth(1).getByTestId('sales-line-match')).toHaveValue('');
    await page.getByTestId('sales-apply').click();
    await expect(page.getByTestId('sales-saved')).toContainText('on the Nov 1 to Nov 15 count');

    const patch = counts.find((s) => s.method === 'PATCH');
    expect(patch?.url).toContain(`id=eq.${COUNTS[0].id}`);
    expect(patch?.body).toEqual({ sales: [{ dishId: SF.id, name: 'Steak frites', sold: 40 }] });
    // $200 used over 40 × $22 = $880.
    await expect(page.getByTestId('food-cost').getByTestId('food-cost-label').first()).toHaveText('November 2026');
    await expect(page.getByTestId('food-cost').getByTestId('food-cost-pct').first()).toHaveText('22.7%');
    await expect(page.getByTestId('food-cost').getByTestId('food-cost-sales').first()).toHaveText('$880.00');
  });

  test('a report for a period not counted yet waits for the next count, and fills its plates sold', async ({ page }) => {
    const { counts } = await setup(page, { from: '2026-11-16', to: '2026-11-30', sold: 25 });
    await page.getByTestId('sales-file').setInputFiles(CSV);
    await page.getByTestId('sales-apply').click();
    await expect(page.getByTestId('sales-saved')).toContainText("Nov 16 to Nov 30 isn't counted yet, so these go on your next count.");
    await expect(page.getByTestId('sales-pending')).toContainText('1 dish sold (Nov 16 to Nov 30) wait for your next count.');

    await page.getByTestId('count-start').click();
    await expect(page.getByTestId('count-sold')).toHaveValue('25');
    await page.getByTestId('count-full').fill('1');
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-sheet')).toHaveCount(0);
    const post = counts.find((s) => s.method === 'POST');
    expect((post?.body as { sales: unknown }).sales).toEqual([{ dishId: SF.id, name: 'Steak frites', sold: 25 }]);
    // Used up by that count.
    await expect(page.getByTestId('sales-pending')).toHaveCount(0);
  });

  test('during a count, a report fills in plates sold', async ({ page }) => {
    await setup(page, { from: '', to: '', sold: 17 });
    await page.getByTestId('count-start').click();
    await page.getByTestId('count-sheet').getByTestId('sales-file').setInputFiles(CSV);
    await page.getByTestId('sales-apply').click();
    await expect(page.getByTestId('count-sold')).toHaveValue('17');
  });
});
