import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs } from '../tests/helpers';

/**
 * The three screenshots on the homepage (components/JobSections.tsx), from the real app with an
 * example kitchen. Run with `npx playwright test -c screens.config.ts`; it overwrites public/screens.
 */

const ing = (id: string, name: string, category: string, price: number, pack_size: number, pack_unit: string, area: string, par: number | null, vendor_note = '') => ({
  id: `aaaaaaaa-0000-4000-8000-${id.padStart(12, '0')}`,
  name,
  category,
  price,
  pack_size,
  pack_unit,
  yield_pct: 1,
  par,
  area,
  vendor_note,
});
const KITCHEN = [
  ing('1', 'Chicken thighs, boneless', 'protein', 96, 40, 'lb', 'walk_in', 3),
  ing('2', 'Salmon fillet', 'protein', 214, 20, 'lb', 'walk_in', 2),
  ing('3', 'Heavy cream', 'dairy', 38, 4, 'qt', 'walk_in', 2),
  ing('4', 'Romaine hearts', 'produce', 42, 24, 'each', 'walk_in', 2),
  ing('5', 'Lemons', 'produce', 40, 115, 'each', 'walk_in', 1),
  ing('6', 'Jasmine rice', 'dry_goods', 24.5, 25, 'lb', 'dry', 2),
  ing('7', 'Olive oil', 'dry_goods', 58, 3, 'L', 'dry', 1),
  ing('8', 'French fries', 'frozen', 36, 30, 'lb', 'freezer', 3),
];
const line = (i: (typeof KITCHEN)[number], full: number, loose: number, received = 0) => ({
  ingredientId: i.id, name: i.name, category: i.category, area: i.area, packSize: i.pack_size, packUnit: i.pack_unit, price: i.price, full, loose, received,
});
const DISH = (id: string, name: string, price: number, lines: { name: string; qty: string; unit: string; ingredientId: string }[]) => ({
  id: `aaaaaaaa-0000-4000-8000-0000000f${id.padStart(4, '0')}`,
  name,
  kind: 'dish',
  lines: lines.map((l, n) => ({ id: `r${n}`, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', ...l })),
  menu_price: price,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
});
const DISHES = [
  DISH('1', 'Chicken rice bowl', 18, [
    { name: 'Chicken', qty: '7', unit: 'oz', ingredientId: KITCHEN[0].id },
    { name: 'Rice', qty: '6', unit: 'oz', ingredientId: KITCHEN[5].id },
  ]),
  DISH('2', 'Salmon Caesar', 26, [
    { name: 'Salmon', qty: '6', unit: 'oz', ingredientId: KITCHEN[1].id },
    { name: 'Romaine', qty: '1', unit: 'each', ingredientId: KITCHEN[3].id },
  ]),
];

async function kitchen(page: Page, counts: Record<string, unknown>[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', structuredClone(KITCHEN));
  await mockTable(page, 'food_dishes', structuredClone(DISHES));
  await mockTable(page, 'food_counts', counts);
  await mockTable(page, 'food_deliveries', []);
  await openApp(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
}

test.describe.configure({ mode: 'serial' });

test('price the menu: the example plate on a phone', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 384, height: 592 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
  await openApp(page);
  await page.addStyleTag({ content: '[data-testid="help-open"], [data-testid="help-agent"] { display: none !important; }' });
  await page.locator('#calculator').scrollIntoViewIfNeeded();
  await page.getByTestId('ingredient').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'public/screens/price-the-menu.png' });
  await page.close();
});

test('count by voice: the count sheet, part way through', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 868, height: 900 } });
  const last = { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', counted_at: new Date(Date.now() - 7 * 864e5).toISOString(), created_at: new Date().toISOString(), note: '', lines: KITCHEN.map((i) => line(i, 2, 0)), sales: [] };
  await kitchen(page, [last]);
  await page.getByTestId('count-start').click();
  const sheet = page.getByTestId('count-sheet');
  await expect(sheet).toBeVisible();
  const lines = page.getByTestId('count-line');
  const amounts: [string, string][] = [['1', '10'], ['1', '2'], ['0', '40'], ['0', '18'], ['1', '8']];
  for (let n = 0; n < amounts.length; n++) {
    await lines.nth(n).getByTestId('count-full').fill(amounts[n][0]);
    await lines.nth(n).getByTestId('count-loose').fill(amounts[n][1]);
  }
  await page.addStyleTag({ content: '[data-testid="help-open"] { display: none !important; }' });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  const top = await lines.first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.screenshot({ path: 'public/screens/count-by-voice.png', fullPage: true, clip: { x: 0, y: top - 64, width: 868, height: 620 } });
  await page.close();
});

test("see what's missing: variance against the plates sold", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 836, height: 1200 } });
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  const first = { id: 'aaaaaaaa-0000-4000-8000-0000000000a1', counted_at: day(8), created_at: day(8), note: '', lines: KITCHEN.map((i) => line(i, 3, 0)), sales: [] };
  const second = {
    id: 'aaaaaaaa-0000-4000-8000-0000000000a2',
    counted_at: day(1),
    created_at: day(1),
    note: '',
    lines: [line(KITCHEN[0], 1, 4), line(KITCHEN[1], 2, 4), line(KITCHEN[2], 2, 1), line(KITCHEN[3], 1, 0), line(KITCHEN[4], 2, 60), line(KITCHEN[5], 0, 20), line(KITCHEN[6], 2, 1), line(KITCHEN[7], 2, 6)],
    sales: [
      { dishId: DISHES[0].id, name: 'Chicken rice bowl', sold: 140 },
      { dishId: DISHES[1].id, name: 'Salmon Caesar', sold: 45 },
    ],
  };
  await kitchen(page, [second, first]);
  const summary = page.getByTestId('variance-summary');
  await expect(summary).toBeVisible();
  const y = await summary.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.screenshot({ path: 'public/screens/see-whats-missing.png', fullPage: true, clip: { x: 0, y: y - 40, width: 836, height: 330 } });
  await page.close();
});
