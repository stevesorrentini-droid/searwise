import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs } from './helpers';

/**
 * The food matrix: allergens suggested from a plate's ingredients, checked by the chef, and
 * printed or downloaded for the front of house. Against fake tables.
 */

const SALMON = { id: 'aaaaaaaa-0000-4000-8000-000000000101', name: 'Salmon, whole', category: 'seafood', price: 85, pack_size: 10, pack_unit: 'lb', yield_pct: 0.62, par: null };
const BUTTER = { id: 'aaaaaaaa-0000-4000-8000-000000000102', name: 'Butter, unsalted', category: 'dairy', price: 111.6, pack_size: 36, pack_unit: 'lb', yield_pct: 1, par: null };
const PANKO = { id: 'aaaaaaaa-0000-4000-8000-000000000103', name: 'Panko breadcrumbs', category: 'dry_goods', price: 30, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: null };

const dishLine = (id: string, name: string, ingredientId: string | null = null, recipeId: string | null = null) => ({
  id, name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '2', unit: 'oz', ingredientId, recipeId,
});
const BEURRE = {
  id: 'aaaaaaaa-0000-4000-8000-000000000201', name: 'Beurre blanc', kind: 'sub', lines: [dishLine('b1', 'Butter', BUTTER.id), dishLine('b2', 'Lemon juice')],
  menu_price: null, target_pct: null, makes_qty: 16, makes_unit: 'floz', sold: null, matrix: {},
};
const SEARED = {
  id: 'aaaaaaaa-0000-4000-8000-000000000202', name: 'Seared salmon', kind: 'dish',
  lines: [dishLine('s1', 'Salmon', SALMON.id), dishLine('s2', 'Beurre blanc', null, BEURRE.id), dishLine('s3', 'Asparagus')],
  menu_price: 28, target_pct: 30, makes_qty: null, makes_unit: null, sold: null, matrix: {},
};
const CRAB_CAKE = {
  id: 'aaaaaaaa-0000-4000-8000-000000000203', name: 'Crab cake', kind: 'dish',
  lines: [dishLine('c1', 'Lump crab'), dishLine('c2', 'Panko', PANKO.id), dishLine('c3', 'Old Bay aioli')],
  menu_price: 18, target_pct: 30, makes_qty: null, makes_unit: null, sold: null,
  matrix: { allergens: { shellfish: 'contains', wheat: 'contains', gluten: 'contains', eggs: 'removable' }, checked: true, checkedAt: '2026-12-09T20:00:00Z', description: 'Lump crab, panko, Old Bay aioli', note: 'Ask for it without aioli for egg.', seen: ['shellfish', 'wheat', 'gluten', 'eggs'] },
};

async function setup(page: Page) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...SALMON }, { ...BUTTER }, { ...PANKO }]);
  const dishesSent = await mockTable(page, 'food_dishes', [structuredClone(BEURRE), structuredClone(SEARED), structuredClone(CRAB_CAKE)]);
  await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  await openApp(page);
  return dishesSent;
}

const row = (page: Page, name: string) => page.getByTestId('matrix-row').filter({ hasText: name });

test.describe('Food matrix', () => {
  test('after a plate is saved, its allergens are suggested and the chef confirms them', async ({ page }) => {
    const sent = await setup(page);
    await page.getByTestId('dish-select').selectOption({ label: 'Seared salmon' });
    const panel = page.getByTestId('plate-allergens');
    // Salmon is fish; the butter inside the beurre blanc is milk.
    await expect(panel.getByTestId('plate-allergens-found')).toContainText('looks like it has Milk, Fish.');
    await expect(panel.getByTestId('allergen-milk')).toHaveAttribute('data-mark', 'contains');
    await expect(panel.getByTestId('allergen-milk')).toContainText('Contains');
    await expect(panel.getByTestId('allergen-sesame')).toHaveAttribute('data-mark', 'none');
    // The beurre blanc can be served on the side: tap milk once more.
    await panel.getByTestId('allergen-milk').click();
    await expect(panel.getByTestId('allergen-milk')).toHaveAttribute('data-mark', 'removable');
    await panel.getByTestId('matrix-description').fill('Pan-seared salmon, asparagus, lemon beurre blanc');
    await panel.getByTestId('plate-allergens-confirm').click();

    await expect(panel.getByTestId('plate-allergens-summary')).toHaveText('○ Milk   ● Fish');
    const body = sent.at(-1)!.body as { id: string; matrix: Record<string, unknown>; lines: unknown[] };
    expect(sent.at(-1)!.method).toBe('POST');
    expect(body.id).toBe(SEARED.id);
    expect(body.lines).toHaveLength(3);
    expect(body.matrix).toMatchObject({ allergens: { milk: 'removable', fish: 'contains' }, checked: true, description: 'Pan-seared salmon, asparagus, lemon beurre blanc', seen: ['milk', 'fish'] });

    // Its own tab, from the plate.
    await panel.getByTestId('open-matrix').click();
    await expect(page.getByRole('tab', { name: 'Food matrix' })).toHaveAttribute('aria-selected', 'true');
    await expect(row(page, 'Seared salmon').getByTestId('matrix-status')).toHaveText('Checked');
  });

  test('the matrix: checked dishes show marks, unchecked ones are suggested and left off the printout', async ({ page }) => {
    await setup(page);
    await page.getByRole('tab', { name: 'Food matrix' }).click();
    // Dishes only (the beurre blanc is a sub-recipe), A to Z.
    await expect(page.getByTestId('matrix-dish')).toHaveText(['Crab cake', 'Seared salmon']);
    await expect(page.getByTestId('matrix-to-check')).toHaveText('1');
    await expect(row(page, 'Crab cake').getByTestId('cell-shellfish')).toHaveText('●');
    await expect(row(page, 'Crab cake').getByTestId('cell-eggs')).toHaveText('○');
    await expect(row(page, 'Crab cake').getByTestId('cell-milk')).toHaveText('');
    await expect(row(page, 'Seared salmon').getByTestId('cell-fish')).toHaveText('●?');
    await expect(row(page, 'Seared salmon').getByTestId('matrix-status')).toHaveText('Not checked');
    await expect(page.getByTestId('matrix-left-off')).toHaveText('Only checked dishes print. Not checked yet, so left off: Seared salmon.');
    const printout = page.getByTestId('matrix-printout');
    await expect(printout.locator('tbody tr')).toHaveCount(1);
    await expect(printout.locator('tbody tr').first()).toContainText('Crab cake');
    await expect(printout.locator('tbody tr').first()).toContainText('Ask for it without aioli for egg.');

    // Check it here: add sesame (the asparagus gets sesame seeds), confirm.
    await page.getByTestId('matrix-dish').filter({ hasText: 'Seared salmon' }).click();
    const editor = page.getByTestId('matrix-editor');
    await editor.getByTestId('allergen-sesame').click();
    await editor.getByTestId('matrix-confirm').click();
    await expect(editor).toHaveCount(0);
    await expect(row(page, 'Seared salmon').getByTestId('cell-sesame')).toHaveText('●');
    await expect(page.getByTestId('matrix-to-check')).toHaveText('0');
    await expect(page.getByTestId('matrix-left-off')).toHaveCount(0);
    await expect(printout.locator('tbody tr')).toHaveCount(2);
  });

  test('Print shows only the white printout; the PDF downloads', async ({ page }) => {
    await setup(page);
    await page.getByRole('tab', { name: 'Food matrix' }).click();
    await page.evaluate(() => {
      (window as unknown as { printed: string[] }).printed = [];
      window.print = () => (window as unknown as { printed: string[] }).printed.push(document.documentElement.className);
    });
    await page.getByTestId('matrix-print').click();
    expect(await page.evaluate(() => (window as unknown as { printed: string[] }).printed)).toEqual([expect.stringContaining('print-matrix')]);
    // As the printer sees it: the printout on white paper, the app hidden.
    await page.emulateMedia({ media: 'print' });
    const style = (id: string) => page.getByTestId(id).evaluate((el) => `${getComputedStyle(el).display} ${getComputedStyle(el).visibility}`);
    expect(await style('matrix-printout')).toBe('block visible');
    expect(await page.getByTestId('matrix-printout').locator('tbody tr').first().evaluate((el) => getComputedStyle(el).visibility)).toBe('visible');
    expect(await page.locator('main').evaluate((el) => getComputedStyle(el.closest('body > *') ?? el).display)).toBe('none');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    await page.emulateMedia({ media: 'screen' });
    expect(await style('matrix-printout')).toBe('none visible');

    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('matrix-pdf').click()]);
    expect(file.suggestedFilename()).toMatch(/^Searwise food matrix - Test Kitchen - \d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = readFileSync(await file.path()).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('Crab cake');
    expect(pdf).not.toContain('Seared salmon');
  });

  test('a new ingredient after checking asks for a check again', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', [{ ...PANKO }]);
    const changed = structuredClone(CRAB_CAKE);
    changed.lines.push(dishLine('c4', 'Sesame seeds'));
    await mockTable(page, 'food_dishes', [changed]);
    await mockTable(page, 'food_counts', []);
    await mockTable(page, 'food_deliveries', []);
    await openApp(page);
    await page.getByRole('tab', { name: 'Food matrix' }).click();
    await expect(row(page, 'Crab cake').getByTestId('matrix-status')).toHaveText('Check again');
    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await page.getByTestId('dish-select').selectOption({ label: 'Crab cake' });
    await expect(page.getByTestId('plate-allergens-new')).toHaveText('New since you checked: Sesame (Sesame seeds). Check it again.');
  });

  test('with no dishes yet, it points to Plate cost', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Food matrix' }).click();
    await expect(page.getByTestId('matrix-empty')).toContainText('Save a dish on Plate cost and it shows up here.');
  });
});
