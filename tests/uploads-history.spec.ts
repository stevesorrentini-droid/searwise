import { test, expect, type Page, type Route } from '@playwright/test';
import { API, mockTable, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/** Invoices & sales on Inventory: every invoice saved and sales report used, by period, with totals. */

const row = (o: Record<string, unknown>) => ({
  venue_id: TEST_VENUE.id,
  invoice_date: null as string | null,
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

type Row = ReturnType<typeof row> & { id: string; doc_date: string; invoice_date: string | null; created_at: string };

/** A fake food_upload_history that refiles an invoice under a fixed date, as the database does. */
async function mockHistory(page: Page, rows: Row[]) {
  await page.route(`${API}/rest/v1/food_upload_history**`, (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'PATCH') {
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      const r = rows.find((x) => x.id === id);
      if (!r) return route.fulfill({ json: [] });
      const { invoice_date } = req.postDataJSON() as { invoice_date: string | null };
      r.invoice_date = invoice_date;
      r.doc_date = invoice_date ?? r.created_at.slice(0, 10);
      return route.fulfill({ json: [{ doc_date: r.doc_date, invoice_date: r.invoice_date }] });
    }
    return route.fulfill({ status: 204 });
  });
}

async function open(page: Page, rows: Row[]) {
  await signInAs(page, 'chef@example.com');
  for (const t of ['food_ingredients', 'food_dishes', 'food_counts', 'food_deliveries'] as const) await mockTable(page, t, []);
  await mockHistory(page, rows);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
}

const period = (page: Page, label: string) => page.getByTestId('uploads-period').filter({ has: page.getByTestId('uploads-period-label').filter({ hasText: label }) });

test.describe('Invoice dates', () => {
  test('each invoice shows the date on it and when it was uploaded', async ({ page }) => {
    await open(page, [
      row({ id: 'a1', kind: 'invoice', vendor: 'Sysco', doc_date: '2026-11-28', invoice_date: '2026-11-28', created_at: '2026-12-14T19:58:00Z', total: 10 }) as Row,
      row({ id: 'a2', kind: 'invoice', vendor: 'US Foods', doc_date: '2026-12-14', created_at: '2026-12-14T17:00:00Z', total: 10 }) as Row,
      row({ id: 'a3', kind: 'invoice', vendor: 'Baldor', doc_date: '2026-12-09', created_at: '2026-12-09T18:00:00Z', source_key: 'deliveries:v:1', total: 10 }) as Row,
    ]);
    const doc = (vendor: string) => page.getByTestId('uploads-doc').filter({ hasText: vendor });
    await expect(doc('Sysco').getByTestId('uploads-doc-invoice-date')).toHaveText('Nov 28, 2026');
    await expect(doc('Sysco').getByTestId('uploads-doc-uploaded')).toHaveText(/^Dec 14, 2026, \d{1,2}:58 (AM|PM)$/);
    await expect(doc('US Foods').getByTestId('uploads-doc-invoice-date')).toHaveText('none read');
    await expect(doc('Baldor').getByTestId('uploads-doc-invoice-date')).toHaveText('not kept');
  });

  test('the date on a past invoice can be fixed; it moves to that month, and clearing it moves it back', async ({ page }) => {
    const rows = [
      row({ id: 'sy', kind: 'invoice', vendor: 'Sysco', doc_date: '2026-12-14', created_at: '2026-12-14T19:58:00Z', source_key: 'deliveries:v:1', total: 700 }) as Row,
      row({ id: 'us', kind: 'invoice', vendor: 'US Foods', doc_date: '2026-12-02', invoice_date: '2026-12-02', total: 100 }) as Row,
    ];
    await open(page, rows);
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026']);
    const sy = page.getByTestId('uploads-doc').filter({ hasText: 'Sysco' });
    await sy.getByTestId('uploads-doc-toggle').click();
    await expect(sy.getByTestId('uploads-date-editor')).toContainText('Add the invoice date');
    await sy.getByTestId('uploads-date-input').fill('2026-11-28');
    await sy.getByTestId('uploads-date-save').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026', 'Nov 2026']);
    await expect(period(page, 'Nov 2026').getByTestId('uploads-period-invoices')).toContainText('$700.00');
    expect(rows.find((r) => r.id === 'sy')).toMatchObject({ invoice_date: '2026-11-28', doc_date: '2026-11-28' });

    await sy.getByTestId('uploads-date-input').fill('');
    await sy.getByTestId('uploads-date-save').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026']);
  });
});
