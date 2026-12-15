import { test, expect, type Page } from '@playwright/test';
import { API, TEST_USER_ID, TEST_VENUE, mockTable, openApp, signInAs } from './helpers';

/**
 * Scan an invoice, tested without calling the AI: /api/invoices/read is answered by a mock that
 * returns what the reader gives back for a typical US Foods invoice (already cleaned by the server).
 */

const CHICKEN_ROW = { id: 'aaaaaaaa-0000-4000-8000-0000000000c1', name: 'Chicken breast, boneless skinless', category: 'protein', price: 115.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 2 };
const ROMAINE_ROW = { id: 'aaaaaaaa-0000-4000-8000-0000000000c2', name: 'Romaine', category: 'produce', price: 36.72, pack_size: 36, pack_unit: 'each', yield_pct: 0.85, par: null };

const base = { quantity: 1, catch_weight: false, note: '', include: true };
const READ = {
  vendor: 'US Foods',
  invoiceDate: '12/08/2026',
  lines: [
    { ...base, id: 'l1', name: 'Chicken breast, boneless skinless', category: 'protein', pack_text: '4/10 LB', pack_size: 40, pack_unit: 'lb', price: 129.6, quantity: 2 },
    { ...base, id: 'l2', name: 'Butter, unsalted', category: 'dairy', pack_text: '36/1 LB', pack_size: 36, pack_unit: 'lb', price: 118.8 },
    { ...base, id: 'l3', name: 'Romaine hearts', category: 'produce', pack_text: '12/3 CT', pack_size: 36, pack_unit: 'each', price: 72 },
    { ...base, id: 'l4', name: 'Fuel surcharge', category: 'non_food', pack_text: '', pack_size: null, pack_unit: null, price: 4.95, include: false, note: 'Not food (fees, paper, cleaning). Not saved.' },
    { ...base, id: 'l5', name: 'Lemons', category: 'produce', pack_text: '', pack_size: null, pack_unit: null, price: 42, include: false, note: 'Enter the pack size and unit (a case of 4/5 LB is 20 lb).' },
  ],
};

const PDF = { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake invoice') };
// A real 1×1 PNG, so the photo path (shrink to JPEG in the browser) runs for real.
const PNG = {
  name: 'invoice.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
};

const caesarRow = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000d1',
  name: 'Chicken Caesar',
  kind: 'dish',
  lines: [
    { id: 'd1', name: 'Chicken', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '7', unit: 'oz', ingredientId: CHICKEN_ROW.id },
    { id: 'd2', name: 'Romaine', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '1', unit: 'each', ingredientId: ROMAINE_ROW.id },
  ],
  menu_price: 16,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
};

async function setup(page: Page, reply: { status?: number; json: unknown } = { json: READ }) {
  const uploads: { contentType: string; auth: string; body: Buffer | null }[] = [];
  await signInAs(page, 'chef@example.com');
  const ingredientsSent = await mockTable(page, 'food_ingredients', [{ ...CHICKEN_ROW }, { ...ROMAINE_ROW }]);
  await mockTable(page, 'food_dishes', [structuredClone(caesarRow)]);
  const deliveriesSent = await mockTable(page, 'food_deliveries', []);
  const historySent = await mockTable(page, 'food_upload_history', []);
  await page.route('**/api/invoices/read', (route) => {
    const req = route.request();
    uploads.push({ contentType: req.headers()['content-type'] ?? '', auth: req.headers()['authorization'] ?? '', body: req.postDataBuffer() });
    return route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  await openApp(page);
  await page.getByRole('tab', { name: 'Ingredients' }).click();
  await expect(page.getByTestId('ingredient-row')).toHaveCount(2);
  await page.getByTestId('invoice-open').click();
  return { uploads, ingredientsSent, deliveriesSent, historySent };
}

const line = (page: Page, name: string) => page.getByTestId('invoice-line').filter({ has: page.locator(`input[value="${name}"]`) });

test.describe('Scan an invoice', () => {
  test('new prices and new ingredients are checked line by line, then saved, with what they move', async ({ page }) => {
    const { uploads, ingredientsSent, deliveriesSent, historySent } = await setup(page);
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    await expect(page.getByTestId('invoice-review')).toHaveText('US Foods · 5 lines');
    await expect(page.getByTestId('invoice-date')).toHaveValue('2026-12-08');
    expect(uploads[0].auth).toBe('Bearer test-access-token');
    // $115.60 / 40 lb = $2.89; $129.60 / 40 lb = $3.24.
    await expect(line(page, 'Chicken breast, boneless skinless').getByTestId('invoice-line-match')).toContainText(
      'Updates your Chicken breast, boneless skinless: $2.89 / lb → $3.24 / lb (+12%)',
    );
    await expect(line(page, 'Butter, unsalted').getByTestId('invoice-line-match')).toHaveText('New ingredient.');
    // $2.00 a heart vs your $1.02 Romaine: too different to overwrite without asking.
    await expect(line(page, 'Romaine hearts').getByTestId('invoice-line-match')).toContainText('Looks like your Romaine, but +96% on price');
    await line(page, 'Romaine hearts').getByTestId('invoice-line-use-match').click();
    await expect(line(page, 'Romaine hearts').getByTestId('invoice-line-match')).toContainText('Updates your Romaine: $1.02 / each → $2.00 / each');
    await expect(line(page, 'Fuel surcharge').getByTestId('invoice-line-include')).not.toBeChecked();
    await expect(line(page, 'Fuel surcharge').getByTestId('invoice-line-note')).toHaveText('Not food (fees, paper, cleaning). Not saved.');

    // Lemons have no pack size yet: ticking them and saving says what's missing, and saves nothing.
    await line(page, 'Lemons').getByTestId('invoice-line-include').check();
    await page.getByTestId('invoice-save').click();
    await expect(line(page, 'Lemons').getByTestId('invoice-line-problem')).toHaveText('Enter the pack size and unit.');
    await expect(page.getByTestId('invoice-save-error')).toHaveText('Fix the lines marked below, or untick them.');
    expect(ingredientsSent).toHaveLength(0);

    await line(page, 'Lemons').getByTestId('invoice-line-pack').fill('115');
    await line(page, 'Lemons').getByTestId('invoice-line-unit').selectOption('each');
    await expect(page.getByTestId('invoice-save')).toHaveText('Save 4 to my ingredients');
    await page.getByTestId('invoice-save').click();

    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 4 to your ingredient list: 2 new, 2 price updates.');
    // A match keeps your yield; a new one starts at 100%.
    expect(ingredientsSent.find((s) => s.method === 'PATCH' && (s.body as { name: string }).name === CHICKEN_ROW.name)?.body).toMatchObject({
      price: 129.6,
      yield_pct: 0.92,
      par: 2,
    });
    expect(ingredientsSent.find((s) => s.method === 'POST' && (s.body as { name: string }).name === 'Butter, unsalted')?.body).toMatchObject({
      category: 'dairy',
      price: 118.8,
      pack_size: 36,
      pack_unit: 'lb',
      yield_pct: 1,
    });
    await expect(page.getByTestId('invoice-rise')).toHaveText([
      'Romaine: $1.02 → $2.00 / each (+96%)',
      'Chicken breast, boneless skinless: $2.89 → $3.24 / lb (+12%)',
    ]);
    // Before: 7 oz chicken at $2.89/lb, 92% yield ($1.37) + a heart at $1.02, 85% yield ($1.20) = $2.57 on $16.
    // After: $1.54 + $2.35 = $3.89, 24.3%.
    await expect(page.getByTestId('invoice-dish')).toHaveText(['Chicken Caesar: 16.1% → 24.3%']);
    await expect(page.getByTestId('ingredient-row')).toHaveCount(4);
    // What came in is logged for the next inventory count: 2 cases of chicken, 1 of everything else.
    await expect(page.getByTestId('invoice-delivered')).toHaveText('Logged what came in (4 items), so your next inventory count fills in Received.');
    const logged = deliveriesSent[0].body as { ingredient_id: string; packs: number; vendor: string }[];
    expect(logged.map((d) => d.packs)).toEqual([2, 1, 1, 1]);
    expect(logged[0]).toMatchObject({ ingredient_id: CHICKEN_ROW.id, vendor: 'US Foods', venue_id: TEST_VENUE.id });
    // And filed under Invoices & sales: the vendor, the date on it, its lines and what it cost.
    await expect.poll(() => historySent.length).toBe(1);
    const filed = historySent[0].body as { kind: string; vendor: string; doc_date: string; lines: unknown[]; total: number };
    expect(filed).toMatchObject({ kind: 'invoice', vendor: 'US Foods', doc_date: '2026-12-08', invoice_date: '2026-12-08', venue_id: TEST_VENUE.id });
    expect(filed.lines).toHaveLength(4);
    expect(filed.total).toBeGreaterThan(0);
    // What came in counts on the date printed on the invoice (midday), not the day it was scanned,
    // and carries the invoice's id, so fixing its date on Invoices & sales moves it too.
    const id = (filed as unknown as { id: string }).id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    for (const d of logged as unknown as { received_at: string; upload_id: string }[]) {
      expect(d.upload_id).toBe(id);
      expect(d.received_at).toBe(new Date(2026, 11, 8, 12).toISOString());
    }
  });

  test('an invoice being checked survives a reload, and clears once saved or thrown away', async ({ page }) => {
    await setup(page);
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-review')).toHaveText('US Foods · 5 lines');
    await expect(page.getByTestId('invoice-date')).toHaveValue('2026-12-08');
    await line(page, 'Romaine hearts').getByTestId('invoice-line-use-match').click();

    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('invoice-resumed')).toContainText('Picked up where you left off');
    await expect(page.getByTestId('invoice-review')).toHaveText('US Foods · 5 lines');
    await expect(page.getByTestId('invoice-date')).toHaveValue('2026-12-08');
    // The choice made before the reload is still there.
    await expect(line(page, 'Romaine hearts').getByTestId('invoice-line-match')).toContainText('Updates your Romaine');

    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toBeVisible();
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('invoice-resumed')).toHaveCount(0);
    await expect(page.getByTestId('invoice-open')).toBeVisible();
  });

  test('no date read on an invoice: the review says so, and a date put in is the one kept', async ({ page }) => {
    const { historySent } = await setup(page);
    await page.unroute('**/api/invoices/read');
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'Baldor',
          invoiceDate: '',
          lines: [{ id: 'l1', name: 'Lemons', category: 'produce', pack_text: '115 CT', pack_size: 115, pack_unit: 'each', price: 40.8, quantity: 1, catch_weight: false, note: '', include: true }],
        },
      }),
    );
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-no-date')).toBeVisible();
    await expect(page.getByTestId('invoice-uploaded-date')).toHaveText(new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
    await page.getByTestId('invoice-date').fill('2026-12-01');
    await expect(page.getByTestId('invoice-no-date')).toHaveCount(0);
    await page.getByTestId('invoice-save').click();
    await expect.poll(() => historySent.length).toBe(1);
    expect(historySent[0].body).toMatchObject({ doc_date: '2026-12-01', invoice_date: '2026-12-01', vendor: 'Baldor' });
  });

  test('a photo is shrunk to a JPEG in the browser before upload', async ({ page }) => {
    const { uploads } = await setup(page);
    await page.getByTestId('invoice-file').setInputFiles(PNG);
    await expect(page.getByTestId('invoice-review')).toBeVisible();
    expect(uploads[0].contentType).toContain('multipart/form-data');
    expect(uploads[0].body?.toString('latin1')).toContain('Content-Type: image/jpeg');
  });

  test('a PDF over 4 MB goes straight to Storage (Vercel takes 4.5 MB per request), then is read as usual', async ({ page }) => {
    const { uploads } = await setup(page);
    const stored: { path: string; bytes: number }[] = [];
    await page.route(`${API}/storage/v1/object/uploads/**`, (route) => {
      const req = route.request();
      stored.push({ path: decodeURIComponent(new URL(req.url()).pathname.replace('/storage/v1/object/uploads/', '')), bytes: req.postDataBuffer()?.length ?? 0 });
      return route.fulfill({ json: { Key: 'uploads/x', Id: 'x' } });
    });
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(6 * 1024 * 1024, 1) });
    await expect(page.getByTestId('invoice-review')).toBeVisible();
    expect(stored).toHaveLength(1);
    expect(stored[0].path).toMatch(new RegExp(`^${TEST_USER_ID}/[0-9a-f-]{36}\\.pdf$`));
    expect(stored[0].bytes).toBeGreaterThan(6 * 1024 * 1024 - 1);
    // The read request carries only where the file is, not the file.
    const body = uploads[0].body?.toString('latin1') ?? '';
    expect(body).toContain('name="upload"');
    expect(body).toContain(stored[0].path);
    expect(body).not.toContain('name="file"');
    expect(uploads[0].body!.length).toBeLessThan(10_000);
  });

  test('a PDF over 20 MB is stopped before upload', async ({ page }) => {
    const { uploads } = await setup(page);
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(20 * 1024 * 1024 + 1) });
    await expect(page.getByTestId('invoice-error')).toHaveText('That file is over 20 MB. Try fewer pages, or a photo of each page.');
    expect(uploads).toHaveLength(0);
  });

  test("if the big file can't be uploaded, it says so and nothing is read", async ({ page }) => {
    const { uploads } = await setup(page);
    await page.route(`${API}/storage/v1/object/uploads/**`, (route) => route.abort('internetdisconnected'));
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(5 * 1024 * 1024, 1) });
    await expect(page.getByTestId('invoice-error')).toHaveText("Couldn't upload that file. Check your connection and try again.");
    expect(uploads).toHaveLength(0);
  });

  test("the server's reason is shown when an invoice can't be read", async ({ page }) => {
    await setup(page, { status: 429, json: { error: "That's 30 invoices today, the daily limit. Try again tomorrow." } });
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-error')).toHaveText("That's 30 invoices today, the daily limit. Try again tomorrow.");
  });

  test('losing the connection while reading says so in plain words', async ({ page }) => {
    await setup(page);
    await page.unroute('**/api/invoices/read');
    await page.route('**/api/invoices/read', (route) => route.abort('internetdisconnected'));
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-error')).toHaveText('Lost the connection while reading. Check your signal and try again.');
  });
});

test.describe('Sample invoice', () => {
  test('works signed out, shows the price rises and the dish pushed over target, and saves nothing', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-sign-in')).toContainText('Sign in to scan your invoices');

    await page.getByTestId('invoice-close').click();
    await page.getByTestId('invoice-sample').click();
    await expect(page.getByTestId('invoice-sample-banner')).toBeVisible();
    await expect(page.getByTestId('invoice-review')).toHaveText('Sysco (sample) · 12/07/2026 · 9 lines');
    await expect(line(page, 'Salmon fillet, skin-on').getByTestId('invoice-line-note')).toHaveText('Catch weight: saved as the price per lb.');
    await expect(line(page, 'Chicken thighs, boneless').getByTestId('invoice-line-note')).toHaveText('returned Credit or return. Not saved.');

    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toHaveText(
      'Sample only: nothing was saved. Would save 7 to your ingredient list: 2 new, 5 price updates.',
    );
    await expect(page.getByTestId('invoice-rise')).toHaveText([
      'Salmon fillet, skin-on: $10.50 → $11.85 / lb (+13%)',
      'Chicken breast, boneless skinless: $2.89 → $3.24 / lb (+12%)',
      'Jasmine rice: $0.92 → $0.98 / lb (+7%)',
      'Romaine hearts: $1.02 → $1.08 / each (+6%)',
    ]);
    await expect(page.getByTestId('invoice-dish')).toHaveText([
      'Grilled chicken Caesar: 29.9% → 31.2% Now over target. Price it at $16.75.',
      'Seared salmon: 21.3% → 23.2%',
    ]);
    await expect(page.getByTestId('ingredients-empty')).toBeVisible();
  });
});

test.describe('Invoice reading API', () => {
  test('requires signing in (reading costs AI time)', async ({ request }) => {
    const res = await request.post('/api/invoices/read', { multipart: { file: { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: PDF.buffer } } });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sign in first, then try again.' });
  });
});
