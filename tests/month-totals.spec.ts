import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// Add a past month: upload a month-end sheet, check what was read, save it, and see it as that
// month's food cost. Numbers are made up.

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 100, pack_size: 40, pack_unit: 'lb', yield_pct: 1, par: null, area: 'walk_in' };

const SHEET = {
  name: 'november.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    [
      'November Inventory Breakdown:',
      '"October Ending Inventory: $12,000.00"',
      '"November Food Purchases: $14,000.00"',
      '"November Ending Inventory: $11,500.00"',
      'Staff Meals: $300.00',
      '"Total Food Cost: $14,200.00"',
      '"Food Sales: $40,000.00"',
      '"Catering Sales: $5,000.00"',
      '"Liquor Sales: $9,000.00"',
      '"Total Food Sales: $45,000.00"',
      'November Food Cost Percentage: 31.56%',
    ].join('\n'),
  ),
};

async function openInventory(page: Page, rows: Record<string, unknown>[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...CHICKEN }]);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  const sent = await mockTable(page, 'food_month_totals', rows);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return sent;
}

test.describe('Add a past month', () => {
  test('upload a month-end sheet, check it, save it, and see the month', async ({ page }) => {
    const sent = await openInventory(page);
    await page.getByTestId('inventory-add-month').click();
    const form = page.getByTestId('month-totals-form');
    await form.getByTestId('month-totals-file').setInputFiles(SHEET);
    await expect(form.getByTestId('month-totals-read')).toHaveText(
      'Read 9 numbers for November 2026. Check them, then save. Bar lines left out: Liquor Sales.',
    );
    await expect(form.getByTestId('month-totals-month')).toHaveValue('2026-11');
    await expect(form.getByTestId('month-totals-opening')).toHaveValue('12000');
    await expect(form.getByTestId('month-totals-otherOut')).toHaveValue('300');
    await expect(form.getByTestId('month-totals-other-note')).toHaveValue('Staff Meals');
    await expect(form.getByTestId('month-totals-cost')).toHaveText('$14,200.00');
    await expect(form.getByTestId('month-totals-sales')).toHaveText('$45,000.00');
    await expect(form.getByTestId('month-totals-pct')).toHaveText('31.56%');
    await expect(form.getByTestId('month-totals-check')).toHaveCount(0);
    await form.getByTestId('month-totals-save').click();

    await expect(form).toHaveCount(0);
    expect(sent[0].body).toMatchObject({
      venue_id: TEST_VENUE.id,
      month: '2026-11',
      opening_stock: 12000,
      purchases: 14000,
      closing_stock: 11500,
      other_out: 300,
      sales_food: 40000,
      sales_catering: 5000,
      sales_other: 0,
      source: 'november.csv',
    });
    const cost = page.getByTestId('food-cost');
    await expect(cost.getByTestId('food-cost-from-sheet')).toHaveText('From your sheet');
    const card = cost.getByTestId('month-card');
    await expect(card.getByTestId('month-name')).toContainText('November 2026 food cost');
    await expect(card.getByTestId('month-pct')).toHaveText('31.56%');
    await expect(card.getByTestId('month-used')).toHaveText('$14,200.00');
    await expect(card.getByTestId('month-sales')).toHaveText('$45,000.00');
    await expect(cost.getByTestId('food-cost-pct')).toHaveText('31.6%');
  });

  test('typed in by hand, with a mistake caught before saving', async ({ page }) => {
    const sent = await openInventory(page);
    await page.getByTestId('inventory-add-month').click();
    const form = page.getByTestId('month-totals-form');
    await form.getByTestId('month-totals-month').fill('2026-10');
    await form.getByTestId('month-totals-opening').fill('1,000');
    await form.getByTestId('month-totals-purchases').fill('400');
    await form.getByTestId('month-totals-closing').fill('900');
    await form.getByTestId('month-totals-save').click();
    await expect(form.getByTestId('month-totals-error')).toHaveText('Add the month’s food sales to see its %.');
    await form.getByTestId('month-totals-food').fill('2000');
    await expect(form.getByTestId('month-totals-pct')).toHaveText('25.00%');
    await form.getByTestId('month-totals-save').click();
    await expect(form).toHaveCount(0);
    expect(sent[0].body).toMatchObject({ month: '2026-10', opening_stock: 1000, sales_food: 2000, source: '' });
    await expect(page.getByTestId('month-card').getByTestId('month-pct')).toHaveText('25.00%');
  });

  test('a saved month shows from the sheet, can be edited, and removed after asking', async ({ page }) => {
    const sent = await openInventory(page, [
      { venue_id: TEST_VENUE.id, month: '2026-11', opening_stock: 12000, purchases: 14000, closing_stock: 11500, other_out: 300, other_out_note: 'Staff meals', sales_food: 40000, sales_catering: 5000, sales_other: 0, source: 'nov.xlsx' },
    ]);
    const card = page.getByTestId('month-card');
    await expect(card.getByTestId('month-pct')).toHaveText('31.56%');
    await expect(card.getByTestId('month-other-out')).toHaveText('$300.00');
    await expect(card.getByTestId('month-counts')).toContainText('Entered from “nov.xlsx”');
    await card.getByTestId('month-sheet-edit').click();
    await expect(page.getByTestId('month-totals-form').getByTestId('month-totals-opening')).toHaveValue('12000');
    await page.getByTestId('month-totals-close').click();
    await card.getByTestId('month-sheet-remove').click();
    await card.getByTestId('month-sheet-remove-confirm').click();
    await expect(page.getByTestId('month-card')).toHaveCount(0);
    expect(sent.find((r) => r.method === 'DELETE')?.url).toContain('month=eq.2026-11');
  });
});
