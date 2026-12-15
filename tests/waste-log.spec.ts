import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/** The kitchen's Waste log on Inventory: log it, see it by period, and see it come out of a count's gap. */

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 120, pack_size: 40, pack_unit: 'lb', yield_pct: 1, par: null, area: 'walk_in' };
const line = (full: number) => ({ ingredientId: CHICKEN.id, name: CHICKEN.name, category: 'protein', area: 'walk_in', packSize: 40, packUnit: 'lb', price: 120, full, loose: 0, received: 0 });
const COUNTS = [
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a2', counted_at: '2026-11-15T22:00:00Z', created_at: '2026-11-15T22:05:00Z', note: '', lines: [line(1)], sales: [] },
  { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', counted_at: '2026-11-01T22:00:00Z', created_at: '2026-11-01T22:05:00Z', note: '', lines: [line(3)], sales: [] },
];

async function setup(page: Page, waste: Record<string, unknown>[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...CHICKEN }]);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', structuredClone(COUNTS));
  await mockTable(page, 'food_deliveries', []);
  await mockTable(page, 'food_upload_history', []);
  const sent = await mockTable(page, 'food_waste_log', waste);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return sent;
}

test.describe('Waste log', () => {
  test('log 10 lb of chicken that spoiled: it shows what it cost, and is filed by month', async ({ page }) => {
    const sent = await setup(page);
    const log = page.getByTestId('waste-log');
    await expect(log.getByTestId('waste-empty')).toBeVisible();
    await log.getByTestId('waste-item').selectOption(CHICKEN.id);
    await log.getByTestId('waste-amount').fill('10');
    await expect(log.getByTestId('waste-unit').locator('option').first()).toHaveText('lb');
    await expect(log.getByTestId('waste-preview')).toHaveText('$30.00');
    await log.getByTestId('waste-reason-dropped').click();
    await log.getByTestId('waste-note').fill('tray on the floor');
    await log.getByTestId('waste-submit').click();
    await expect(log.getByTestId('waste-saved')).toContainText('Logged: 10 lb of Chicken breast, dropped or burnt.');
    const post = sent.find((s) => s.method === 'POST');
    expect(post?.body).toMatchObject({ venue_id: TEST_VENUE.id, ingredient_id: CHICKEN.id, amount: 0.25, unit_cost: 120, reason: 'dropped', note: 'tray on the floor' });
    await expect(log.getByTestId('waste-entry-name')).toHaveText('10 lb · Chicken breast');
    await expect(log.getByTestId('waste-period-total')).toHaveText('$30.00');
  });

  test('waste logged between two counts comes out of the gap, and shows on the export', async ({ page }) => {
    await setup(page, [
      { id: 'w1', venue_id: TEST_VENUE.id, user_id: TEST_USER_ID, ingredient_id: CHICKEN.id, amount: 0.5, unit_cost: 120, reason: 'spoiled', note: '', logged_at: '2026-11-10T12:00:00Z', created_at: '2026-11-10T12:00:00Z' },
    ]);
    await expect(page.getByTestId('report-waste')).toContainText('$60.00');
    await expect(page.getByTestId('variance-waste')).toContainText('wasted 20 lb');
  });
});
