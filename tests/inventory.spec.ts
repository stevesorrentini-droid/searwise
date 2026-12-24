import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

/** Inventory counts against fake tables: what a cook does at close, and what the numbers say. */

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const RICE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Jasmine rice', category: 'dry_goods', price: 24.5, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 2, area: 'dry' };
const LEMONS = { id: 'aaaaaaaa-0000-4000-8000-0000000000e3', name: 'Lemons', category: 'produce', price: 42, pack_size: 115, pack_unit: 'each', yield_pct: 1, par: null, area: null };

const ROAST_CHICKEN = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000f1',
  name: 'Roast chicken',
  kind: 'dish',
  lines: [{ id: 'r1', name: 'Chicken', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '7', unit: 'oz', ingredientId: CHICKEN.id }],
  menu_price: 24,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
};

const countLine = (i: typeof CHICKEN, full: number, loose: number) => ({
  ingredientId: i.id, name: i.name, category: i.category, area: i.area, packSize: i.pack_size, packUnit: i.pack_unit, price: i.price, full, loose, received: 0,
});
// Last Monday's close: 2 cases + 10 lb of chicken (2.25), a bag + 12.5 lb of rice (1.5).
const LAST_COUNT = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000a1',
  counted_at: '2026-12-01T22:00:00Z',
  created_at: '2026-12-01T22:05:00Z',
  note: 'Monday close',
  lines: [countLine(CHICKEN, 2, 10), countLine(RICE, 1, 12.5)],
  sales: [],
};

async function setup(page: Page, opts: { counts?: Record<string, unknown>[]; deliveries?: Record<string, unknown>[]; rice?: Partial<typeof RICE> } = {}) {
  await signInAs(page, 'chef@example.com');
  const ingredientsSent = await mockTable(page, 'food_ingredients', [{ ...CHICKEN }, { ...RICE, ...opts.rice }, { ...LEMONS }]);
  await mockTable(page, 'food_dishes', [structuredClone(ROAST_CHICKEN)]);
  const countsSent = await mockTable(page, 'food_counts', opts.counts ?? []);
  await mockTable(page, 'food_deliveries', opts.deliveries ?? []);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  return { countsSent, ingredientsSent };
}

const line = (page: Page, name: string) => page.getByTestId('count-line').filter({ hasText: name });

test.describe('Inventory', () => {
  test('signed out, it explains and asks to sign in', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('inventory-signed-out')).toContainText('Counts are kept with your venue, so sign in first.');
  });

  test('print a blank count sheet to count on paper: every ingredient by area, and empty Full and Open boxes', async ({ page }) => {
    await setup(page);
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('count-print-sheet').click()]);
    const day = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    expect(file.suggestedFilename()).toBe(`test-kitchen-count-sheet-${day}.pdf`);
    const pdf = (await (await import('node:fs/promises')).readFile(await file.path())).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    for (const text of [TEST_VENUE.name + ' count', CHICKEN.name, RICE.name, LEMONS.name, 'Counted by']) expect(pdf).toContain(`(${text}`);
    expect(pdf).not.toContain(`$${CHICKEN.price}`);
  });

  test('the first count: area by area, then what it is worth and what to order', async ({ page }) => {
    const { countsSent } = await setup(page);
    await page.getByTestId('count-start').click();

    await expect(page.getByTestId('count-area')).toHaveText(['Walk-in cooler', 'Dry storage', 'Not placed yet']);
    await expect(page.getByTestId('count-received')).toHaveCount(0);
    await line(page, 'Chicken breast').getByTestId('count-full').fill('1');
    await line(page, 'Chicken breast').getByTestId('count-loose').fill('8');
    // 1 case + 8 lb = 1.2 cases × $129.60.
    await expect(line(page, 'Chicken breast').getByTestId('count-line-value')).toHaveText('48 lb · $155.52');
    await line(page, 'Jasmine rice').getByTestId('count-loose').fill('5');
    await expect(page.getByTestId('count-total')).toHaveText('$160.42');
    await page.getByTestId('count-note').fill('Sunday close');
    await page.getByTestId('count-save').click();

    await expect(page.getByTestId('report-value')).toHaveText('$160.42');
    expect(countsSent[0]).toMatchObject({ method: 'POST', body: { venue_id: TEST_VENUE.id, note: 'Sunday close', sales: [] } });
    expect((countsSent[0].body as { lines: unknown[] }).lines).toHaveLength(3);
    // Chicken 1.2 of par 3: 2 cases. Rice 0.2 of par 2: 2 bags. Lemons have no par.
    await expect(page.getByTestId('order-line')).toHaveText([
      'Chicken breast: order 2 × 40 lb (have 48 lb, par 3) · $259.20',
      'Jasmine rice: order 2 × 25 lb (have 5 lb, par 2) · $49.00',
    ]);
    // Send it to a rep: Email opens the mail app with the order, by category, no prices.
    const mail = decodeURIComponent((await page.getByTestId('order-email').getAttribute('href'))!);
    expect(mail).toContain('- Chicken breast: 2 × 40 lb');
    expect(mail).toContain('- Jasmine rice: 2 × 25 lb');
    expect(mail.split('body=')[1]).not.toContain('$');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.getByTestId('order-copy').click();
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    if (copied !== null) {
      await expect(page.getByTestId('order-copy')).toHaveText('Copied');
      expect(copied).toContain('- Chicken breast: 2 × 40 lb');
    }
    await expect(page.getByTestId('report-first')).toBeVisible();
  });

  test('Enter goes down the column: full box to the next full box, and off the last one', async ({ page }) => {
    await setup(page);
    await page.getByTestId('count-start').click();
    const fulls = page.getByTestId('count-full');
    await expect(fulls).toHaveCount(3);
    await expect(fulls.first()).toHaveAttribute('enterkeyhint', 'next');
    await fulls.nth(0).fill('2');
    await fulls.nth(0).press('Enter');
    await expect(fulls.nth(1)).toBeFocused();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await expect(fulls.nth(2)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(fulls.nth(2)).not.toBeFocused();
    await expect(fulls.nth(0)).toHaveValue('2');
    await expect(fulls.nth(1)).toHaveValue('1');
    // The open column runs on its own.
    await page.getByTestId('count-loose').nth(0).press('Enter');
    await expect(page.getByTestId('count-loose').nth(1)).toBeFocused();
  });

  test('the order list splits by the vendor that last delivered each item, one message per rep', async ({ page }) => {
    await setup(page, {
      deliveries: [
        { ingredient_id: CHICKEN.id, packs: 1, received_at: '2026-11-03T15:00:00Z', vendor: 'US Foods' },
        { ingredient_id: CHICKEN.id, packs: 1, received_at: '2026-12-03T15:00:00Z', vendor: 'Sysco' },
        { ingredient_id: RICE.id, packs: 1, received_at: '2026-12-01T15:00:00Z', vendor: 'US Foods' },
      ],
    });
    await page.getByTestId('count-start').click();
    await line(page, 'Chicken breast').getByTestId('count-full').fill('1');
    await line(page, 'Jasmine rice').getByTestId('count-loose').fill('5');
    await page.getByTestId('count-save').click();

    const groups = page.getByTestId('order-vendor');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0).locator('h4')).toHaveText('Sysco · 1 item');
    await expect(groups.nth(0).getByTestId('order-line')).toHaveText([/^Chicken breast: order 2 × 40 lb/]);
    await expect(groups.nth(1).locator('h4')).toHaveText('US Foods · 1 item');
    await expect(groups.nth(1).getByTestId('order-line')).toHaveText([/^Jasmine rice: order 2 × 25 lb/]);
    const sysco = decodeURIComponent((await groups.nth(0).getByTestId('order-email').getAttribute('href'))!);
    expect(sysco).toContain('- Chicken breast: 2 × 40 lb');
    expect(sysco).not.toContain('Jasmine rice');
  });

  test('the next count: deliveries fill Received, and plates sold show what went missing', async ({ page }) => {
    const { countsSent } = await setup(page, {
      counts: [structuredClone(LAST_COUNT)],
      // A case of chicken came in on Wednesday (after the last count), from a scanned invoice.
      deliveries: [
        { ingredient_id: CHICKEN.id, packs: 1, received_at: '2026-12-03T15:00:00Z' },
        { ingredient_id: CHICKEN.id, packs: 5, received_at: '2026-11-28T15:00:00Z' },
      ],
      rice: { price: 24 },
    });
    await expect(page.getByTestId('report-date')).toHaveText('Count of Dec 1, 2026');

    await page.getByTestId('count-start').click();
    await expect(line(page, 'Chicken breast').getByTestId('count-received')).toHaveValue('1');
    await line(page, 'Chicken breast').getByTestId('count-full').fill('1');
    await line(page, 'Chicken breast').getByTestId('count-loose').fill('8');
    await line(page, 'Jasmine rice').getByTestId('count-loose').fill('6.25');
    await line(page, 'Jasmine rice').getByTestId('count-received').fill('1');
    await page.getByTestId('count-sold').fill('100');
    await page.getByTestId('count-save').click();

    expect((countsSent[0].body as { sales: unknown[] }).sales).toEqual([{ dishId: ROAST_CHICKEN.id, name: 'Roast chicken', sold: 100 }]);
    // Chicken used 2.25 + 1 − 1.2 = 2.05 cases (82 lb). 100 plates × 7 oz at 92% yield = 47.55 lb bought.
    // Gap 34.45 lb ($111.60), 72.4% more than sales explain. Rice: 2.25 bags used, no dish uses it: $54.00.
    await expect(page.getByTestId('variance-line')).toHaveText([
      'Chicken breast: used 82 lb, sales explain 47.55 lb (+34.45 lb, $111.60, 72.4%)',
      'Jasmine rice: used 56.25 lb, sales explain 0 lb (+56.25 lb, $54.00)',
    ]);
    // Used $265.68 + $54.00 = $319.68; sales explain $154.08.
    await expect(page.getByTestId('variance-summary')).toHaveText(
      'Used $319.68. The plates sold explain $154.08, so $165.60 went out that sales don’t explain.',
    );
    await expect(page.getByTestId('report-gap')).toHaveText('$165.60');
    await expect(page.getByTestId('count-history-item')).toHaveCount(2);

    // The old count still opens, and can be deleted.
    await page.getByTestId('count-history-item').filter({ hasText: 'Dec 1, 2026' }).click();
    await expect(page.getByTestId('report-date')).toHaveText('Count of Dec 1, 2026');
    await page.getByTestId('report-delete').click();
    await page.getByTestId('report-delete-confirm').click();
    await expect(page.getByTestId('count-history-item')).toHaveCount(0);
    expect(countsSent.at(-1)).toMatchObject({ method: 'DELETE' });
  });

  test('where an ingredient is kept is saved with it', async ({ page }) => {
    const { ingredientsSent } = await setup(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await page.getByTestId('new-name').fill('Flour, all-purpose');
    await page.getByTestId('new-category').selectOption('dry_goods');
    await page.getByTestId('new-price').fill('18');
    await page.getByTestId('new-pack').fill('50');
    await page.getByTestId('new-area').selectOption('dry');
    await page.getByTestId('new-save').click();
    await expect(page.getByTestId('ingredients-message')).toHaveText('Added Flour, all-purpose.');
    expect(ingredientsSent[0]).toMatchObject({ method: 'POST', body: { name: 'Flour, all-purpose', area: 'dry' } });
  });
});

test.describe('Inventory by voice', () => {
  test('say the count, check the matches, and it fills in the sheet', async ({ page }) => {
    const sent: unknown[] = [];
    await page.route('**/api/inventory/voice', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          lines: [
            { id: 'v0', heard: 'chicken breast one case eight pounds', itemId: CHICKEN.id, full: 1, loose: 8, note: '' },
            { id: 'v1', heard: 'rice half a bag', itemId: RICE.id, full: 0, loose: 12.5, note: '' },
            { id: 'v2', heard: 'saffron a pinch', itemId: null, full: 0, loose: 0.1, note: '' },
            { id: 'v3', heard: 'and two more lemons', itemId: null, full: 0, loose: 2, note: 'not sure which item' },
          ],
        },
      });
    });
    await setup(page);
    await page.getByTestId('count-start').click();

    await expect(page.getByTestId('voice-count')).toBeVisible();
    await page.getByTestId('voice-transcript').fill('Chicken breast one case eight pounds. Rice half a bag. Saffron a pinch. And two more lemons.');
    await page.getByTestId('voice-read').click();

    await expect(page.getByTestId('voice-review-summary')).toHaveText(
      'Heard 4 items, 2 not matched to your ingredients. Check each one; anything left as “Not on my list” is skipped.',
    );
    expect(sent).toEqual([{ transcript: 'Chicken breast one case eight pounds. Rice half a bag. Saffron a pinch. And two more lemons.', venue: TEST_VENUE.id }]);
    await expect(page.getByTestId('voice-review-amount')).toHaveText(['1 pack + 8 lb', '12.5 lb', '0.1 open', '2 open']);
    // The cook fixes one match by hand.
    await page.getByTestId('voice-review-match').nth(3).selectOption({ label: 'Lemons' });
    await page.getByTestId('voice-review-apply').click();

    await expect(page.getByTestId('voice-filled')).toHaveText('Filled in 3 items. Check them below, then save.');
    await expect(line(page, 'Chicken breast').getByTestId('count-full')).toHaveValue('1');
    await expect(line(page, 'Chicken breast').getByTestId('count-loose')).toHaveValue('8');
    await expect(line(page, 'Jasmine rice').getByTestId('count-loose')).toHaveValue('12.5');
    await expect(line(page, 'Lemons').getByTestId('count-loose')).toHaveValue('2');
    // 1.2 × $129.60 + 0.5 × $24.50 + 2/115 × $42 = $155.52 + $12.25 + $0.73.
    await expect(page.getByTestId('count-total')).toHaveText('$168.50');
  });

  test('a reading problem is explained, and the sheet is untouched', async ({ page }) => {
    await page.route('**/api/inventory/voice', (route) => route.fulfill({ status: 429, json: { error: "That's 40 voice counts today, the daily limit. Count on the sheet for now." } }));
    await setup(page);
    await page.getByTestId('count-start').click();
    await page.getByTestId('voice-transcript').fill('Chicken two cases');
    await page.getByTestId('voice-read').click();
    await expect(page.getByTestId('voice-error')).toHaveText("That's 40 voice counts today, the daily limit. Count on the sheet for now.");
    await expect(line(page, 'Chicken breast').getByTestId('count-full')).toHaveValue('');
  });
});
