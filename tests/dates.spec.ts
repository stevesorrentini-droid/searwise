import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/**
 * Everything on Inventory by the date it happened, however late it was entered: a count's Received
 * fills in from the invoices dated between the count before and its own date (and follows the date
 * when it changes), and the food cost summary takes any dates, with purchases by invoice date and
 * waste by the day it happened.
 */

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 100, pack_size: 40, pack_unit: 'lb', yield_pct: 1, par: null, area: 'walk_in' };
const RICE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Jasmine rice', category: 'dry_goods', price: 20, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: null, area: 'dry' };
const LEMONS = { id: 'aaaaaaaa-0000-4000-8000-0000000000e3', name: 'Lemons', category: 'produce', price: 40, pack_size: 100, pack_unit: 'each', yield_pct: 1, par: null, area: 'walk_in' };
const DISH = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000f1',
  name: 'Roast chicken',
  kind: 'dish',
  lines: [{ id: 'r1', name: 'Chicken', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '8', unit: 'oz', ingredientId: CHICKEN.id }],
  menu_price: 20,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
};

const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();
const countLine = (i: typeof CHICKEN, full: number, received = 0) => ({
  ingredientId: i.id, name: i.name, category: i.category, area: i.area, packSize: i.pack_size, packUnit: i.pack_unit, price: i.price, full, loose: 0, received,
});
// Nov 1: 5 cases of chicken. Nov 15: 3 (entered on Dec 10), 20 plates sold. Dec 1: 2, 10 plates sold.
const counts = () => [
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', counted_at: noon('2026-11-01'), created_at: noon('2026-11-01'), note: '', lines: [countLine(CHICKEN, 5)], sales: [] },
  {
    id: 'aaaaaaaa-0000-4000-8000-0000000000a2',
    counted_at: noon('2026-11-15'),
    created_at: '2026-12-10T15:00:00.000Z',
    note: 'Entered late',
    lines: [countLine(CHICKEN, 3)],
    sales: [{ dishId: DISH.id, name: DISH.name, sold: 20 }],
  },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a3', counted_at: noon('2026-12-01'), created_at: noon('2026-12-01'), note: '', lines: [countLine(CHICKEN, 2)], sales: [{ dishId: DISH.id, name: DISH.name, sold: 10 }] },
];

async function setup(page: Page, deliveries: Record<string, unknown>[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...CHICKEN }, { ...RICE }, { ...LEMONS }]);
  await mockTable(page, 'food_dishes', [structuredClone(DISH)]);
  const countsSent = await mockTable(page, 'food_counts', counts());
  await mockTable(page, 'food_deliveries', deliveries);
  await mockTable(page, 'food_upload_history', [
    // Scanned on Dec 14, dated Nov 12: November's purchases.
    { id: 'bbbbbbbb-0000-4000-8000-000000000001', kind: 'invoice', doc_date: '2026-11-12', invoice_date: '2026-11-12', date_from: null, vendor: 'Sysco', file_name: '', total: 300, quantity: 3, lines: [], created_at: '2026-12-14T15:00:00.000Z', user_id: TEST_USER_ID, source_key: null },
    { id: 'bbbbbbbb-0000-4000-8000-000000000002', kind: 'invoice', doc_date: '2026-10-20', invoice_date: '2026-10-20', date_from: null, vendor: 'US Foods', file_name: '', total: 120, quantity: 1, lines: [], created_at: '2026-12-14T15:00:00.000Z', user_id: TEST_USER_ID, source_key: null },
  ]);
  await mockTable(page, 'food_waste_log', [
    { id: 'cccccccc-0000-4000-8000-000000000001', venue_id: TEST_VENUE.id, user_id: TEST_USER_ID, ingredient_id: CHICKEN.id, amount: 0.25, unit_cost: 100, reason: 'spoiled', note: '', logged_at: noon('2026-11-20'), created_at: '2026-12-14T15:00:00.000Z' },
  ]);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return { countsSent };
}

const line = (page: Page, name: string) => page.getByTestId('count-line').filter({ hasText: name });

test.describe('By the date it happened', () => {
  test('Received fills in from the invoices dated since the count before, and follows the count date', async ({ page }) => {
    const { countsSent } = await setup(page, [
      // Dated Dec 3 and Dec 9 (after the Dec 1 count); rice dated Nov 20, between Nov 15 and Dec 1.
      { ingredient_id: CHICKEN.id, packs: 1, received_at: noon('2026-12-03') },
      { ingredient_id: LEMONS.id, packs: 4, received_at: noon('2026-12-09') },
      { ingredient_id: RICE.id, packs: 3, received_at: noon('2026-11-20') },
    ]);
    await page.getByTestId('count-start').click();
    await expect(line(page, 'Chicken breast').getByTestId('count-received')).toHaveValue('1');
    await expect(line(page, 'Lemons').getByTestId('count-received')).toHaveValue('4');
    await expect(line(page, 'Jasmine rice').getByTestId('count-received')).toHaveValue('');
    await expect(page.getByTestId('count-sheet')).toContainText('by the dates on your invoices');

    // Something came in another way: typed by hand, and kept whatever the date.
    await line(page, 'Lemons').getByTestId('count-received').fill('6');

    // Counted on Dec 5 instead: the Dec 9 invoice isn't in it yet.
    await page.getByTestId('count-date').fill('2026-12-05');
    await expect(line(page, 'Chicken breast').getByTestId('count-received')).toHaveValue('1');
    await expect(line(page, 'Lemons').getByTestId('count-received')).toHaveValue('6');

    // A count for Nov 28, entered late: it follows the Nov 15 count, so the rice dated Nov 20 is in it.
    await page.getByTestId('count-date').fill('2026-11-28');
    await expect(line(page, 'Jasmine rice').getByTestId('count-received')).toHaveValue('3');
    await expect(line(page, 'Chicken breast').getByTestId('count-received')).toHaveValue('');

    await line(page, 'Chicken breast').getByTestId('count-full').fill('2');
    await page.getByTestId('count-save').click();
    await expect.poll(() => countsSent.filter((r) => r.method === 'POST').length).toBe(1);
    const saved = countsSent.find((r) => r.method === 'POST')!.body as { counted_at: string; lines: { ingredientId: string; received: number }[] };
    expect(saved.counted_at).toBe(noon('2026-11-28'));
    expect(saved.lines.find((l) => l.ingredientId === RICE.id)?.received).toBe(3);
    expect(saved.lines.find((l) => l.ingredientId === LEMONS.id)?.received).toBe(6);
  });

  test('food cost for a month or any dates: purchases by invoice date, waste by the day it happened', async ({ page }) => {
    await setup(page);
    const cost = page.getByTestId('food-cost');
    // November: the period ending Nov 15. Used 2 cases ($200), 20 plates × $20 = $400: 50%.
    await cost.getByTestId('food-cost-row').filter({ hasText: 'November 2026' }).click();
    await expect(cost.getByTestId('food-cost-purchases')).toHaveText('$300.00'); // dated Nov 12, scanned Dec 14
    await expect(cost.getByTestId('food-cost-waste')).toHaveText('$25.00');
    await expect(cost.getByTestId('food-cost-by-date')).toBeVisible();

    // Any dates: Nov 10 – Dec 5 takes both periods ending in it.
    await cost.getByTestId('food-cost-grain-dates').click();
    await cost.getByTestId('food-cost-from').fill('2026-11-10');
    await cost.getByTestId('food-cost-to').fill('2026-12-05');
    await expect(cost.getByTestId('food-cost-label')).toHaveText('Nov 10 – Dec 5, 2026');
    await expect(cost.getByTestId('food-cost-used')).toHaveText('$300.00');
    await expect(cost.getByTestId('food-cost-sales')).toHaveText('$600.00');
    await expect(cost.getByTestId('food-cost-pct')).toHaveText('50.0%');
    await expect(cost.getByTestId('food-cost-purchases')).toHaveText('$300.00');
    await expect(cost.getByTestId('food-cost-waste')).toHaveText('$25.00');
    await expect(cost.getByTestId('food-cost-range-counts')).toHaveText('2 counts, 2 periods ending in these dates.');
    await expect(cost.getByTestId('food-cost-detail')).toContainText('on hand $500.00 (Nov 1) → $200.00 (Dec 1)');

    // October has no counts, only an invoice: stock is where the last count before left it (none here).
    await cost.getByTestId('food-cost-from').fill('2026-10-01');
    await cost.getByTestId('food-cost-to').fill('2026-10-31');
    await expect(cost.getByTestId('food-cost-range-counts')).toHaveText('No counts in these dates. Stock shown is from your last count before them.');
    await expect(cost.getByTestId('food-cost-purchases')).toHaveText('$120.00');

    // Back to months.
    await cost.getByTestId('food-cost-grain-month').click();
    await expect(cost.getByTestId('food-cost-from')).toHaveCount(0);
  });

  test('an invoice dated into a saved count shows on it, and Update Received fixes what the period used', async ({ page }) => {
    // Scanned after the Dec 1 count was saved, but dated Nov 20: it belongs to the period Nov 15 → Dec 1.
    const { countsSent } = await setup(page, [
      { ingredient_id: CHICKEN.id, packs: 2, received_at: noon('2026-11-20') },
      { ingredient_id: CHICKEN.id, packs: 1, received_at: noon('2026-12-03') }, // after the Dec 1 count: not this one
    ]);
    await page.getByTestId('count-history-item').filter({ hasText: 'Dec 1, 2026' }).click();
    await expect(page.getByTestId('report-date')).toHaveText('Count of Dec 1, 2026');
    const missing = page.getByTestId('count-invoices-missing');
    await expect(missing).toContainText('Invoices dated between Nov 15, 2026 and this count');
    await expect(missing.getByTestId('count-invoices-missing-line')).toHaveText(['Chicken breast: 80 lb on invoices, Received 0 lb']);
    await missing.getByTestId('count-invoices-apply').click();
    await expect(page.getByTestId('count-invoices-updated')).toBeVisible();
    await expect(missing).toHaveCount(0);
    const patch = countsSent.find((r) => r.method === 'PATCH')!;
    expect((patch.body as { lines: { ingredientId: string; received: number }[] }).lines.find((l) => l.ingredientId === CHICKEN.id)?.received).toBe(2);
  });
});
