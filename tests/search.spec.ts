import { test, expect } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// Search everything, above the tabs: pick a dish, an ingredient or a tool and it opens where it lives.

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const CREAM = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Heavy cream', category: 'dairy', price: 30, pack_size: 1, pack_unit: 'gal', yield_pct: 1, par: null, area: null };
const ROAST = {
  id: 'aaaaaaaa-0000-4000-8000-0000000000f1',
  venue_id: TEST_VENUE.id,
  name: 'Roast chicken',
  kind: 'dish',
  lines: [{ id: 'r1', name: 'Chicken', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '7', unit: 'oz', ingredientId: CHICKEN.id }],
  menu_price: 24,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
};

test.describe('Search', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', [CHICKEN, CREAM]);
    await mockTable(page, 'food_dishes', [ROAST]);
    await openApp(page);
  });

  test('a dish opens on Plate cost', async ({ page }) => {
    await page.getByTestId('search-input').fill('roast');
    await expect(page.getByTestId('search-hit')).toHaveCount(1);
    await page.getByTestId('search-hit').click();
    await expect(page.getByRole('tab', { name: 'Plate cost' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('dish')).toHaveValue('Roast chicken');
    await expect(page.getByTestId('search-results')).toHaveCount(0);
  });

  test('an ingredient opens on Ingredients, lit up; Enter takes the first', async ({ page }) => {
    await page.getByTestId('search-input').fill('heavy');
    await page.getByTestId('search-input').press('Enter');
    await expect(page.getByRole('tab', { name: 'Ingredients' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(`[data-ingredient-id="${CREAM.id}"]`)).toHaveAttribute('data-found', 'true');
    await expect(page.locator(`[data-ingredient-id="${CREAM.id}"]`)).toBeInViewport();
  });

  test('a tool by what it is for; arrows move; nothing found says so', async ({ page }) => {
    const input = page.getByTestId('search-input');
    await input.fill('cooler');
    await expect(page.getByTestId('search-hit').first()).toContainText('Temps');
    await input.press('Enter');
    await expect(page.getByRole('tab', { name: 'Temps' })).toHaveAttribute('aria-selected', 'true');

    await input.fill('chick');
    await input.press('ArrowDown');
    await expect(page.getByTestId('search-hit').nth(1)).toHaveAttribute('data-kind', 'dish');
    await input.press('Enter');
    await expect(page.getByTestId('dish')).toHaveValue('Roast chicken');

    await input.fill('zzz');
    await expect(page.getByTestId('search-empty')).toContainText('Nothing called');
  });
});
