import { test, expect } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// The Mise prep list: each sub-recipe's par less what the last count found, onto the to-dos in a tap.

const MARINARA = {
  id: 'bbbbbbbb-0000-4000-8000-0000000000m1',
  venue_id: TEST_VENUE.id,
  name: 'Marinara',
  kind: 'sub',
  lines: [{ id: 'l1', name: 'Tomatoes', price: '30', packSize: '6', packUnit: 'each', yieldPct: '100', qty: '2', unit: 'each' }],
  menu_price: null,
  target_pct: null,
  makes_qty: 1,
  makes_unit: 'gal',
  prep_par: 3,
  sold: null,
  matrix: {},
  course: null,
  signature: false,
};
const AIOLI = { ...MARINARA, id: 'bbbbbbbb-0000-4000-8000-0000000000a2', name: 'Aioli', prep_par: 1 };

test.describe('Prep list', () => {
  test('as a guest: set a par on a sub-recipe, and Mise says to make all of it, onto the to-dos', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('new-sub').click();
    await page.getByTestId('dish').fill('Chimichurri');
    const line = page.getByTestId('ingredient').first();
    await line.getByTestId('ing-name').fill('Parsley');
    await line.getByTestId('ing-price').fill('2');
    await line.getByTestId('ing-pack').fill('1');
    await line.getByTestId('ing-pack-unit').selectOption('each');
    await line.getByTestId('ing-qty').fill('2');
    await line.getByTestId('ing-unit').selectOption('each');
    await page.getByTestId('makes-qty').fill('32');
    await page.getByTestId('prep-par').fill('2');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Chimichurri');

    await page.getByRole('tab', { name: 'Mise' }).click();
    await expect(page.getByTestId('prep-list-line')).toHaveText([/Chimichurri.*Make 2 batches · par 2/]);
    await expect(page.getByTestId('prep-list-from')).toContainText('From your pars');
    await page.getByTestId('prep-list-add').click();
    await expect(page.getByTestId('mise-text')).toHaveText(['Make 2 batches Chimichurri']);
    await expect(page.getByTestId('prep-list-add')).toHaveText('On your to-dos');
    await expect(page.getByTestId('prep-list-add')).toBeDisabled();
  });

  test('signed in: what the last count found comes off, and what is at par is left out', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    await mockTable(page, 'food_dishes', [structuredClone(MARINARA), structuredClone(AIOLI)]);
    await mockTable(page, 'food_counts', [
      {
        id: 'cccccccc-0000-4000-8000-000000000001',
        venue_id: TEST_VENUE.id,
        user_id: null,
        counted_at: '2026-12-22T22:00:00Z',
        note: '',
        lines: [],
        sales: [],
        prep: [
          { dishId: MARINARA.id, name: 'Marinara', makes: '1 gal', cost: 10, full: 1, partial: 0.4, parts: [] },
          { dishId: AIOLI.id, name: 'Aioli', makes: '1 gal', cost: 10, full: 1, partial: 0, parts: [] },
        ],
        created_at: '2026-12-22T22:00:00Z',
      },
    ]);
    const rows: Record<string, unknown>[] = [];
    await mockTable(page, 'food_notes', rows);
    await openApp(page);
    await page.getByRole('tab', { name: 'Mise' }).click();

    // Marinara: par 3 − 1.4 = 1.6, so 2 batches. Aioli is at par.
    await expect(page.getByTestId('prep-list-line')).toHaveText([/Marinara.*Make 2 batches · have 1.4 · par 3/]);
    await expect(page.getByTestId('prep-list-from')).toContainText('Par less what was counted');
    await page.getByTestId('prep-list-add').click();
    await expect.poll(() => rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ venue_id: TEST_VENUE.id, body: 'Make 2 batches Marinara', kind: 'todo', done: false });
  });
});
