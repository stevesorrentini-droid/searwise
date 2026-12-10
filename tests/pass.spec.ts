import { test, expect, type Page } from '@playwright/test';
import { API, mockTable, mockVenues, signInAs, TEST_VENUE } from './helpers';

/**
 * The Pass in Searwise: signed in with more than one venue, every venue's kitchen at a glance, a
 * door to its bar in Shakewise, and picking one opens its kitchen. Supabase and Shakewise are faked.
 */

const KITCHEN = { ...TEST_VENUE, id: '11111111-1111-4111-8111-111111111111', name: 'Main Kitchen' };
const ROOF = { ...TEST_VENUE, id: '22222222-2222-4222-8222-222222222222', name: 'Rooftop' };

const ing = (id: string, name: string, price: number, pack: number) => ({
  id, venue_id: KITCHEN.id, name, category: 'other', price, pack_size: pack, pack_unit: 'lb', yield_pct: 1, par: null, area: null,
});
const SALMON = ing('aaaaaaaa-0000-4000-8000-000000000101', 'Salmon', 10.5, 1);
const RICE = ing('aaaaaaaa-0000-4000-8000-000000000102', 'Rice', 25, 25);
const linked = (i: typeof SALMON, qty: string) => ({ id: `${i.id}-${qty}`, name: i.name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty, unit: 'oz', ingredientId: i.id });
// 6 oz salmon ($3.94) + 4 oz rice ($0.25) = $4.19 a plate.
const dish = (id: string, name: string, price: number) => ({
  id, venue_id: KITCHEN.id, name, kind: 'dish', lines: [linked(SALMON, '6'), linked(RICE, '4')], menu_price: price, target_pct: 30, makes_qty: null, makes_unit: null, sold: null,
});

async function setup(page: Page, opts: { barsFail?: boolean; venues?: (typeof TEST_VENUE)[] } = {}) {
  await signInAs(page, 'chef@example.com');
  const venues = opts.venues ?? [{ ...KITCHEN }, { ...ROOF }];
  await mockVenues(page, venues);
  await mockTable(page, 'food_ingredients', [{ ...SALMON }, { ...RICE }]);
  await mockTable(page, 'food_dishes', [dish('aaaaaaaa-0000-4000-8000-000000000201', 'Seared salmon', 28), dish('aaaaaaaa-0000-4000-8000-000000000202', 'Salmon bowl', 12)]);
  // Last Sunday: 1 bag + 5 lb of rice = 1.2 × $25 = $30.00 on hand.
  await mockTable(page, 'food_counts', [
    {
      id: 'aaaaaaaa-0000-4000-8000-000000000301',
      venue_id: KITCHEN.id,
      counted_at: '2026-11-30T22:00:00Z',
      created_at: '2026-11-30T22:05:00Z',
      note: '',
      sales: [],
      lines: [{ ingredientId: RICE.id, name: 'Rice', category: 'other', area: null, packSize: 25, packUnit: 'lb', price: 25, full: 1, loose: 5, received: 0 }],
    },
  ]);
  await mockTable(page, 'food_deliveries', []);
  // Rooftop has a bar in Shakewise: two bottles and a cocktail. Main Kitchen has none.
  const bar: Record<string, Record<string, unknown>[]> = {
    price_items: [{ venue_id: ROOF.id }, { venue_id: ROOF.id }],
    cocktails: [{ venue_id: ROOF.id, batch: null }],
    inventory_counts: [],
  };
  for (const [name, rows] of Object.entries(bar)) {
    await page.route(`${API}/rest/v1/${name}**`, (r) => (opts.barsFail ? r.fulfill({ status: 500, json: { message: 'boom' } }) : r.fulfill({ json: rows })));
  }
  return { venues };
}

const card = (page: Page, name: string) => page.getByTestId('venue-card').filter({ has: page.getByTestId('venue-card-name').filter({ hasText: name }) });

test.describe('The Pass', () => {
  test('signed in with two venues: every kitchen at a glance, and the bar where there is one', async ({ page }) => {
    await setup(page);
    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toContainText('Which kitchen are we in?');
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Main Kitchen', 'Rooftop']);

    // $4.19 on $28 is 15.0%; on $12 it's 34.9%, over 30%. The average is 24.9%.
    await expect(card(page, 'Main Kitchen').getByTestId('glance-value')).toHaveText('24.9%');
    await expect(card(page, 'Main Kitchen').getByTestId('glance-sub')).toHaveText('2 dishes · 1 over target');
    await expect(card(page, 'Main Kitchen').getByTestId('glance-count')).toHaveText('Counted Nov 30 · $30.00 on hand');
    await expect(card(page, 'Main Kitchen').getByTestId('venue-card-bar')).toHaveCount(0);

    await expect(card(page, 'Rooftop').getByTestId('glance-empty')).toBeVisible();
    await expect(card(page, 'Rooftop').getByTestId('bar-summary')).toHaveText('2 items priced · 1 cocktail');
    await expect(page.getByTestId('pass-bar-invite')).toHaveCount(1);
  });

  test('picking a venue opens its kitchen with only its own data; it stays picked in this tab; All venues goes back', async ({ page }) => {
    await setup(page);
    await page.goto('/');
    await card(page, 'Main Kitchen').getByTestId('venue-card-open').click();
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByTestId('venue-select')).toHaveValue(KITCHEN.id);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredient-row')).toHaveCount(2);

    await page.reload();
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByTestId('the-pass')).toHaveCount(0);

    await page.getByTestId('open-the-pass').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    await card(page, 'Rooftop').getByTestId('venue-card-open').click();
    await expect(page.getByTestId('venue-select')).toHaveValue(ROOF.id);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredient-row')).toHaveCount(0);
  });

  test("the bar door opens Shakewise signed in, on that venue, without opening the kitchen", async ({ page }) => {
    await setup(page);
    const asked: unknown[] = [];
    await page.route('**/api/switch', (r) => {
      asked.push(r.request().postDataJSON());
      return r.fulfill({ json: { url: `https://www.shakewise.app/#handoff=${'ab'.repeat(28)}&venue=${ROOF.id}` } });
    });
    await page.route('https://www.shakewise.app/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Shakewise</h1>' }));
    await page.goto('/');
    await card(page, 'Rooftop').getByTestId('venue-card-bar-open').click();
    await page.waitForURL(/www\.shakewise\.app/);
    expect(asked).toEqual([{ venueId: ROOF.id }]);
  });

  test("if the bar can't be loaded, The Pass carries on without it", async ({ page }) => {
    await setup(page, { barsFail: true });
    await page.goto('/');
    await expect(card(page, 'Main Kitchen').getByTestId('glance-value')).toHaveText('24.9%');
    await expect(page.getByTestId('venue-card-bar')).toHaveCount(0);
    await expect(page.getByTestId('the-pass-error')).toHaveCount(0);
  });

  test('a venue added on The Pass opens straight away, empty', async ({ page }) => {
    await setup(page);
    await page.goto('/');
    await page.getByTestId('pass-add-venue').click();
    await page.getByTestId('pass-add-venue-name').fill('Patio');
    await page.getByTestId('pass-add-venue-save').click();
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByTestId('venue-select').locator('option:checked')).toHaveText('Patio');
  });

  test('with one venue there is nothing to pick: straight to the kitchen', async ({ page }) => {
    await setup(page, { venues: [{ ...KITCHEN }] });
    await page.goto('/');
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('open-the-pass')).toHaveCount(0);
  });
});
