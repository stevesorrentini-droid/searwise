import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/** Invoices & sales on Inventory: every invoice saved and sales report used, by period, with totals. */

const row = (o: Record<string, unknown>) => ({
  venue_id: TEST_VENUE.id,
  user_id: TEST_USER_ID,
  date_from: null,
  vendor: '',
  file_name: '',
  quantity: 0,
  lines: [],
  created_at: '2026-12-01T12:00:00Z',
  source_key: null,
  ...o,
});

const UPLOADS = [
  row({ id: 'aaaaaaaa-0000-4000-8000-000000000a01', kind: 'invoice', doc_date: '2026-11-03', vendor: 'Sysco', total: 300, quantity: 4, lines: [{ name: 'Chicken breast', quantity: 2, price: 129.6, amount: 259.2 }, { name: 'Lemons', quantity: 1, price: 40.8, amount: 40.8 }] }),
  row({ id: 'aaaaaaaa-0000-4000-8000-000000000a02', kind: 'invoice', doc_date: '2026-11-20', vendor: 'US Foods', total: 100, quantity: 1, lines: [{ name: 'Rice', quantity: 1, price: 100, amount: 100 }] }),
  row({ id: 'aaaaaaaa-0000-4000-8000-000000000a03', kind: 'sales', doc_date: '2026-11-30', date_from: '2026-11-01', file_name: 'pmix.xlsx', total: 2000, quantity: 90, lines: [{ name: 'Roast chicken', quantity: 90, price: 22.22, amount: 2000 }] }),
  row({ id: 'aaaaaaaa-0000-4000-8000-000000000a04', kind: 'invoice', doc_date: '2026-12-02', vendor: 'Sysco', total: 50, quantity: 1, lines: [], source_key: 'deliveries:x:1' }),
];

async function setup(page: Page) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', []);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  const sent = await mockTable(page, 'food_upload_history', structuredClone(UPLOADS));
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return sent;
}

test.describe('Invoices & sales', () => {
  test('by month: what the invoices cost, what the plates sold for, and each one’s lines', async ({ page }) => {
    const sent = await setup(page);
    const history = page.getByTestId('uploads-history');
    await expect(history.getByTestId('uploads-period-label')).toHaveText(['Dec 2026', 'Nov 2026']);
    const nov = history.getByTestId('uploads-period').nth(1);
    await expect(nov.getByTestId('uploads-period-invoices')).toContainText('$400.00');
    await expect(nov.getByTestId('uploads-period-sales')).toContainText('$2,000.00');
    await expect(nov.getByTestId('uploads-period-pct')).toContainText('20.0%');

    // An invoice opens to its lines, each quantity × price.
    await nov.getByTestId('uploads-doc-toggle').filter({ hasText: 'Sysco' }).click();
    await expect(nov.getByTestId('uploads-lines')).toContainText('Chicken breast');
    await expect(nov.getByTestId('uploads-lines-total')).toHaveText('$300.00');

    // Weekly, then only sales reports.
    await history.getByTestId('uploads-grain-week').click();
    await expect(history.getByTestId('uploads-period-label').first()).toHaveText('Week of Nov 30, 2026');
    await history.getByTestId('uploads-show-sales').click();
    await expect(history.getByTestId('uploads-doc')).toHaveCount(1);
    await expect(history.getByTestId('uploads-doc-name')).toContainText('Sales report');

    // Deleting one.
    await history.getByTestId('uploads-show-all').click();
    await history.getByTestId('uploads-grain-month').click();
    const dec = history.getByTestId('uploads-period').first();
    await dec.getByTestId('uploads-doc-toggle').click();
    await dec.getByTestId('uploads-doc-delete').click();
    await expect.poll(() => sent.filter((s) => s.method === 'DELETE').length).toBe(1);
    await expect(history.getByTestId('uploads-period-label')).toHaveText(['Nov 2026']);
  });

  test('the whole list downloads as Excel', async ({ page }) => {
    await setup(page);
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-uploads-xlsx').click()]);
    expect(file.suggestedFilename()).toMatch(/^Searwise invoices and sales - month - \d{4}-\d{2}-\d{2}\.xlsx$/);
  });
});
