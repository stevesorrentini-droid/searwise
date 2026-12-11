import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { readXlsx } from '../src/lib/table-files';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

/**
 * Bringing in an old inventory (Excel, a Google Sheets link, a PDF read by the AI) and downloading
 * a count (Excel, PDF, Google Sheets), against fake tables. The AI and Google are mocked.
 */

const fixture = (name: string) => join(__dirname, 'fixtures', name);

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const RICE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Jasmine rice', category: 'dry_goods', price: 24.5, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 2, area: 'dry' };
const LEMONS = { id: 'aaaaaaaa-0000-4000-8000-0000000000e3', name: 'Lemons', category: 'produce', price: 42, pack_size: 115, pack_unit: 'each', yield_pct: 1, par: null, area: null };
const ROMAINE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e4', name: 'Romaine', category: 'produce', price: 29.4, pack_size: 28, pack_unit: 'lb', yield_pct: 0.8, par: null, area: 'walk_in' };

const countLine = (i: typeof CHICKEN, full: number, loose: number) => ({
  ingredientId: i.id, name: i.name, category: i.category, area: i.area, packSize: i.pack_size, packUnit: i.pack_unit, price: i.price, full, loose, received: 0,
});
const LAST_COUNT = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000a1',
  counted_at: '2026-12-01T17:00:00Z',
  created_at: '2026-12-01T17:05:00Z',
  note: 'Monday close',
  lines: [countLine(CHICKEN, 2, 10), countLine(RICE, 1, 12.5)],
  sales: [],
};

async function setup(page: Page, opts: { counts?: Record<string, unknown>[]; items?: Record<string, unknown>[] } = {}) {
  await signInAs(page, 'chef@example.com');
  const ingredientsSent = await mockTable(page, 'food_ingredients', opts.items ?? [{ ...CHICKEN }, { ...RICE }, { ...LEMONS }]);
  await mockTable(page, 'food_dishes', []);
  const countsSent = await mockTable(page, 'food_counts', opts.counts ?? []);
  await mockTable(page, 'food_deliveries', []);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return { countsSent, ingredientsSent };
}

const line = (page: Page, name: string) => page.getByTestId('import-line').filter({ has: page.locator(`input[value="${name}"]`) });

test.describe('Bring in an old inventory', () => {
  test('an Excel sheet: matched to the price list, new items added, saved as a count on its day', async ({ page }) => {
    const { countsSent, ingredientsSent } = await setup(page);
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-file').setInputFiles(fixture('inventory-nov-libreoffice.xlsx'));

    await expect(page.getByTestId('import-summary')).toHaveText('inventory-nov-libreoffice.xlsx · 7 lines · 3 on your price list · 3 new');
    await expect(page.getByTestId('import-date')).toHaveValue('2026-11-30');
    await expect(page.getByTestId('import-line')).toHaveCount(7);
    await expect(line(page, 'Chicken Breast').getByTestId('import-line-outcome')).toContainText('Counts your Chicken breast (40 lb pack).');
    await expect(line(page, 'Shrimp 16/20').getByTestId('import-line-outcome')).toContainText('New on your price list: 10 lb pack at $92.50.');
    await expect(line(page, 'Shrimp 16/20').getByTestId('import-line-area')).toHaveValue('freezer');
    await expect(line(page, 'Shrimp 16/20').getByTestId('import-line-category')).toHaveValue('seafood');
    await page.getByTestId('import-save').click();

    await expect(page.getByTestId('import-done')).toHaveText('Imported the inventory: 6 items counted, 3 new on your price list.');
    await expect(page.getByTestId('report-date')).toHaveText('Count of Nov 30, 2026');
    await expect(page.getByTestId('report-value')).toHaveText('$610.75');
    expect(ingredientsSent.map((s) => (s.body as { name: string }).name)).toEqual(['Heavy Cream 40%', 'Butter, unsalted', 'Shrimp 16/20']);
    expect(ingredientsSent[1].body).toMatchObject({ category: 'dairy', price: 111.6, pack_size: 36, pack_unit: 'lb', yield_pct: 1, area: 'walk_in', venue_id: TEST_VENUE.id });
    const saved = countsSent[0].body as { counted_at: string; note: string; lines: { name: string; full: number; loose: number }[] };
    expect(countsSent[0].method).toBe('POST');
    expect(saved.note).toBe('Imported from inventory-nov-libreoffice.xlsx');
    expect(new Date(saved.counted_at).getDate()).toBe(30);
    expect(saved.lines.map((l) => `${l.name} ${l.full}+${l.loose}`)).toEqual([
      'Chicken breast 2+20',
      'Heavy Cream 40% 1+0',
      'Butter, unsalted 0+18',
      'Shrimp 16/20 1+5',
      'Jasmine rice 1+5',
      'Lemons 0+40',
    ]);
  });

  test('a Google Sheets link: a similar name is only matched when you say so', async ({ page }) => {
    const { countsSent, ingredientsSent } = await setup(page, { items: [{ ...CHICKEN }, { ...ROMAINE }] });
    const sent: unknown[] = [];
    await page.route('**/api/inventory/sheet', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { csv: readFileSync(fixture('inventory-sheets.csv'), 'utf8'), tab: null } });
    });
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-link').fill('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0');
    await page.getByTestId('import-link-go').click();
    await expect(page.getByTestId('import-summary')).toHaveText('your Google Sheet · 3 lines · 1 on your price list · 2 new');
    expect(sent[0]).toEqual({ link: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0', venueId: TEST_VENUE.id });

    await line(page, 'Romaine hearts').getByTestId('import-line-use-match').click();
    await expect(line(page, 'Romaine hearts').getByTestId('import-line-outcome')).toContainText('Counts your Romaine (28 lb pack).');
    await expect(page.getByTestId('import-summary')).toContainText('2 on your price list · 1 new');
    // The CSV has no date: it has to be picked.
    await page.getByTestId('import-save').click();
    await expect(page.getByTestId('import-save-error')).toHaveText('Pick the day this inventory was taken.');
    await page.getByTestId('import-date').fill('2026-11-23');
    await page.getByTestId('import-save').click();

    await expect(page.getByTestId('report-date')).toHaveText('Count of Nov 23, 2026');
    expect(ingredientsSent.map((s) => (s.body as { name: string }).name)).toEqual(['Flour, all-purpose']);
    expect(ingredientsSent[0].body).toMatchObject({ pack_size: 50, pack_unit: 'lb', price: 18, category: 'dry_goods', area: 'dry' });
    const lines = (countsSent[0].body as { lines: { name: string; full: number; loose: number; price: number }[] }).lines;
    // 1 1/2 cases of chicken; 12 lb of Romaine at $1.05 = $29.40 a 28 lb case; 2 bags of flour.
    expect(lines.map((l) => `${l.name} ${l.full}+${l.loose} @${l.price}`)).toEqual(['Chicken breast 1+20 @129.6', 'Romaine 0+12 @29.4', 'Flour, all-purpose 2+0 @18']);
  });

  test('a PDF read by the AI: every line can be fixed or left out first', async ({ page }) => {
    const { countsSent } = await setup(page);
    let upload = '';
    await page.route('**/api/inventory/read', (route) => {
      upload = route.request().headers()['content-type'] ?? '';
      return route.fulfill({
        json: {
          inventory_date: '2026-11-16',
          rows: [
            { name: 'Chicken breast', category: 'protein', area: 'walk_in', quantity: 3, count_unit: 'cs', pack_text: '4/10 LB', pack_size: 40, pack_unit: 'lb', unit_price: 125, total: 375, par: null, note: '' },
            { name: 'Lemons', category: 'produce', area: null, quantity: 1, count_unit: 'cs', pack_text: '', pack_size: null, pack_unit: null, unit_price: null, total: null, par: null, note: 'count hard to read' },
            { name: 'Fryer oil', category: 'dry_goods', area: 'dry', quantity: 4, count_unit: 'jug', pack_text: '35 LB', pack_size: 35, pack_unit: 'lb', unit_price: 41, total: null, par: null, note: '' },
          ],
        },
      });
    });
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-file').setInputFiles({ name: 'November count.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake') });
    await expect(page.getByTestId('import-summary')).toContainText('read by AI, so check the numbers');
    expect(upload).toContain('multipart/form-data');
    await expect(line(page, 'Lemons').getByTestId('import-line-note')).toHaveText('count hard to read');
    await line(page, 'Lemons').getByTestId('import-line-qty').fill('2');
    await line(page, 'Fryer oil').getByTestId('import-line-include').uncheck();
    await page.getByTestId('import-save').click();

    await expect(page.getByTestId('report-date')).toHaveText('Count of Nov 16, 2026');
    const lines = (countsSent[0].body as { lines: { name: string; full: number; loose: number; price: number }[] }).lines;
    // Chicken at the file's price that day ($125), not today's; Lemons at the price list's.
    expect(lines.map((l) => `${l.name} ${l.full}+${l.loose} @${l.price}`)).toEqual(['Chicken breast 3+0 @125', 'Lemons 2+0 @42']);
  });

  test('files it cannot use, and a sheet that is not shared', async ({ page }) => {
    await setup(page);
    await page.route('**/api/inventory/sheet', (route) =>
      route.fulfill({ status: 403, json: { error: 'Google wouldn\'t share that sheet. In Google Sheets, click Share, set General access to "Anyone with the link" (Viewer), then paste the link again.' } }),
    );
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-file').setInputFiles(fixture('inventory-old.xls'));
    await expect(page.getByTestId('import-error')).toContainText('Older Excel files (.xls) can’t be opened here.');
    await page.getByTestId('import-file').setInputFiles({ name: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('x') });
    await expect(page.getByTestId('import-error')).toHaveText('Use an Excel file (.xlsx), a CSV, a PDF or a photo of the sheet.');
    await page.getByTestId('import-link').fill('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit');
    await page.getByTestId('import-link-go').click();
    await expect(page.getByTestId('import-error')).toContainText('set General access to "Anyone with the link"');
    await page.getByTestId('import-close').click();
    await expect(page.getByTestId('count-start')).toBeVisible();
  });
});

test.describe('Finding the upload', () => {
  test('from the Ingredients tab, the upload card opens Inventory with the upload ready', async ({ page }) => {
    await setup(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('upload-card')).toContainText('Last month');
    await page.getByTestId('upload-card-open').click();
    await expect(page.getByRole('tab', { name: 'Inventory' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('import-panel')).toBeVisible();
    await expect(page.getByTestId('import-drop')).toContainText('Choose a file, or drop it here');
  });

  test('a kitchen with nothing on its price list is pointed at the upload first', async ({ page }) => {
    await setup(page, { items: [] });
    await expect(page.getByTestId('count-start')).toBeDisabled();
    await expect(page.getByTestId('import-open')).toHaveText('Upload inventory');
    await expect(page.getByTestId('import-open')).toHaveClass(/bg-copper/);
  });

  test('signed out, the card asks to sign in first', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('upload-card-open')).toHaveText('Sign in to upload');
  });

  test('a workbook with a tab per month: pick the tab, and the date follows it', async ({ page }) => {
    await setup(page);
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-file').setInputFiles(fixture('kitchen-monthly.xlsx'));
    await expect(page.getByTestId('import-sheet')).toHaveValue('0');
    await expect(page.getByTestId('import-sheet').locator('option')).toHaveText([
      'KITCHEN INV OCT 25 (3 items)',
      'KITCHEN INV NOV 25 (3 items)',
      'ORDER NOTES (2 items)',
    ]);
    await expect(page.getByTestId('import-date')).toHaveValue('2025-10-31');
    await expect(line(page, 'Lemons').getByTestId('import-line-note')).toHaveText('ACTUAL TOTAL (CT) is blank, so the count is from EOM TOTAL.');
    await page.getByTestId('import-sheet').selectOption('1');
    await expect(page.getByTestId('import-date')).toHaveValue('2025-11-30');
    await expect(line(page, 'Jasmine rice').getByTestId('import-line-qty')).toHaveValue('4');
  });
});

test.describe('Download a count', () => {
  test('the whole report, as Excel and PDF, named for the venue and day', async ({ page }) => {
    await setup(page, { counts: [structuredClone(LAST_COUNT)] });
    await expect(page.getByTestId('report-date')).toHaveText('Count of Dec 1, 2026');
    // No bar counts in Shakewise: no bar + kitchen download.
    await expect(page.getByTestId('export-both')).toHaveCount(0);

    const [excel] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-excel').click()]);
    expect(excel.suggestedFilename()).toBe('Searwise count - Test Kitchen - 2026-12-01.xlsx');
    const sheets = readXlsx(new Uint8Array(readFileSync(await excel.path())));
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Count', 'Value by category', 'Order list']);
    expect(sheets[0].rows[0]).toEqual(['Searwise · Kitchen inventory']);
    expect(sheets[0].rows[1]).toEqual(['Test Kitchen · Tue, Dec 1, 2026']);
    expect(sheets[1].rows).toContainEqual(['Chicken breast', 'Meat and poultry', '40 lb', '2', '10', '90', 'lb', '129.6', '291.6', '3']);

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-pdf').click()]);
    expect(pdf.suggestedFilename()).toBe('Searwise count - Test Kitchen - 2026-12-01.pdf');
    expect(readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('Google Sheets: copied, and a new sheet opens to paste into', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Clipboard permissions are Chromium-only in Playwright.');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route('https://sheets.new/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>New sheet</title>' }));
    await setup(page, { counts: [structuredClone(LAST_COUNT)] });
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('export-sheets').click()]);
    expect(popup.url()).toContain('sheets.new');
    await expect(page.getByTestId('export-message')).toContainText('A new Google Sheet is opening: click cell A1 and paste (Ctrl+V, or ⌘V on a Mac).');
    const pasted = await page.evaluate(() => navigator.clipboard.readText());
    expect(pasted.split('\n')[0]).toBe('Searwise · Kitchen inventory');
    expect(pasted).toContain('Item\tCategory\tPack\tFull packs\tOpen\tOn hand\tUnit\tPrice per pack\tValue\tPar (packs)\tReceived (packs)');
    expect(pasted).toContain('Chicken breast\tMeat and poultry\t40 lb\t2\t10\t90\tlb\t129.6\t291.6\t3');
  });
});

test.describe('Bar + kitchen in one file', () => {
  const BAR = {
    report: {
      title: 'Inventory',
      subtitle: 'Test Kitchen',
      fileName: 'shakewise-inventory-2026-12-01',
      summary: [['Count date', 'Tue, Dec 1, 2026']],
      sections: [
        {
          title: 'Count',
          columns: [{ header: 'Bottle', kind: 'text', width: 28 }, { header: 'Value', kind: 'money', width: 11 }],
          rows: [{ heading: 'Spirits · Vodka' }, ["Tito's Handmade Vodka", 54]],
          total: ['Total', 54],
        },
      ],
    },
    totals: { countedAt: '2026-12-01T23:00:00Z', previousAt: null, onHand: 54, toOrder: 0, orderItems: 0, used: null, explained: null, unaccounted: null },
  };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

  test('with a bar count in Shakewise, both go into one file, bar first', async ({ page }) => {
    const asked: { url: string; auth?: string; venue?: string }[] = [];
    await page.route('https://www.shakewise.app/api/report/inventory**', (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      asked.push({ url: req.url(), auth: req.headers()['authorization'], venue: req.headers()['x-shakewise-venue'] });
      return route.fulfill({ json: BAR, headers: cors });
    });
    await mockTable(page, 'inventory_counts', [{ counted_at: '2026-12-01T23:00:00Z', venue_id: TEST_VENUE.id }]);
    await setup(page, { counts: [structuredClone(LAST_COUNT)] });

    await expect(page.getByTestId('export-both')).toContainText('With your Shakewise bar count, in one file.');
    const [excel] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-both-excel').click()]);
    expect(excel.suggestedFilename()).toBe('Bar and kitchen inventory - Test Kitchen - 2026-12-01.xlsx');
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toContain(`near=${encodeURIComponent('2026-12-01T17:00:00Z')}`);
    expect(asked[0].auth).toMatch(/^Bearer .+/);
    expect(asked[0].venue).toBe(TEST_VENUE.id);

    const sheets = readXlsx(new Uint8Array(readFileSync(await excel.path())));
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Overview', 'Bar · Count', 'Kitchen · Count', 'Kitchen · Value by category', 'Kitchen · Order list']);
    expect(sheets[0].rows[0]).toEqual(['Shakewise + Searwise · Bar and kitchen inventory']);
    expect(sheets[1].rows).toContainEqual(['On hand', '54', '328.35', '382.35']);
    expect(sheets[2].rows).toContainEqual(["Tito's Handmade Vodka", '54']);
  });

  test('if Shakewise can’t send the bar count, it says why', async ({ page }) => {
    await page.route('https://www.shakewise.app/api/report/inventory**', (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ status: 402, json: { error: 'Inventory is part of Shakewise Pro.' }, headers: cors }),
    );
    await mockTable(page, 'inventory_counts', [{ counted_at: '2026-12-01T23:00:00Z', venue_id: TEST_VENUE.id }]);
    await setup(page, { counts: [structuredClone(LAST_COUNT)] });
    await page.getByTestId('export-both-pdf').click();
    await expect(page.getByTestId('export-error')).toHaveText('Inventory is part of Shakewise Pro.');
  });
});

test.describe('The import endpoints', () => {
  test('both need a signed-in user, so they cannot be used to read or fetch for anyone else', async ({ request }) => {
    const read = await request.post('/api/inventory/read', { multipart: { file: { name: 'count.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake') } } });
    expect(read.status()).toBe(401);
    expect(await read.json()).toEqual({ error: 'Sign in first, then try again.' });
    const sheet = await request.post('/api/inventory/sheet', { data: { link: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit' } });
    expect(sheet.status()).toBe(401);
  });
});

test.describe('The kitchen report endpoint (for Shakewise)', () => {
  test('needs a sign-in, and only Shakewise’s pages may read it from another site', async ({ request }) => {
    const res = await request.get('/api/report/inventory', { headers: { origin: 'https://www.shakewise.app' } });
    expect(res.status()).toBe(401);
    expect(res.headers()['access-control-allow-origin']).toBe('https://www.shakewise.app');
    const other = await request.fetch('/api/report/inventory', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    expect(other.status()).toBe(204);
    expect(other.headers()['access-control-allow-origin']).toBeUndefined();
    const voice = await request.post('/api/inventory/voice', { data: { transcript: 'chicken two cases' } });
    expect(voice.status()).toBe(401);
  });
});
