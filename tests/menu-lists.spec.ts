import { test, expect } from '@playwright/test';
import { mockTable, openApp, signInAs } from './helpers';

/** Menu check-up lists: Full menu, Signature dishes, Starters, Mains, Sides, Desserts. */

const typedLine = (id: string, price: string, qty: string) => ({
  id,
  name: id,
  price,
  packSize: '1',
  packUnit: 'lb',
  yieldPct: '100',
  qty,
  unit: 'oz',
});

const dishRow = (id: string, name: string, lines: unknown[], menuPrice: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  kind: 'dish',
  lines,
  menu_price: menuPrice,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
  ...extra,
});

// Steak: 8 oz at $20/lb = $10 on $40, 25.0%. Halibut: 6 oz at $30/lb = $11.25 on $36, 31.3%.
// Burrata: 4.5 oz at $16/lb = $4.50 on $16, 28.1%.
const STEAK = dishRow('aaaaaaaa-0000-4000-8000-000000000011', 'Steak frites', [typedLine('Strip', '20', '8')], 40, { course: 'main', signature: true });
const HALIBUT = dishRow('aaaaaaaa-0000-4000-8000-000000000012', 'Halibut', [typedLine('Halibut', '30', '6')], 36, { course: 'main', signature: false });
const BURRATA = dishRow('aaaaaaaa-0000-4000-8000-000000000013', 'Burrata', [typedLine('Burrata', '16', '4.5')], 16);

test.describe('Menu lists', () => {
  test('each list shows its own dishes, and setting a course or a signature saves and moves the dish', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    const sent = await mockTable(page, 'food_dishes', [structuredClone(STEAK), structuredClone(HALIBUT), structuredClone(BURRATA)]);
    await openApp(page);
    await page.getByRole('tab', { name: 'Menu check-up' }).click();

    // Tab counts: all three on the full menu; burrata has no course yet.
    await expect(page.getByTestId('menu-list-full')).toHaveText('Full menu 3');
    await expect(page.getByTestId('menu-list-signature')).toHaveText('Signature dishes 1');
    await expect(page.getByTestId('menu-list-starter')).toHaveText('Starters 0');
    await expect(page.getByTestId('menu-list-main')).toHaveText('Mains 2');
    await expect(page.getByTestId('menu-name')).toHaveText(['Halibut', 'Burrata', 'Steak frites']);

    // Mains: just the two, and the totals are for mains only. Average of 31.3% and 25.0% = 28.1%.
    await page.getByTestId('menu-list-main').click();
    await expect(page.getByTestId('menu-name')).toHaveText(['Halibut', 'Steak frites']);
    await expect(page.getByTestId('menu-count')).toHaveText('2');
    await expect(page.getByTestId('menu-pct')).toHaveText('28.1%');

    // Starters is empty and says how to fill it.
    await page.getByTestId('menu-list-starter').click();
    await expect(page.getByTestId('menu-list-empty')).toContainText('Set a dish\'s course to Starter');

    // Back on the full menu, make burrata a starter and a signature.
    await page.getByTestId('menu-list-full').click();
    const burrata = page.getByTestId('menu-row').filter({ hasText: 'Burrata' });
    await burrata.getByTestId('menu-course').selectOption('starter');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ method: 'POST', body: { name: 'Burrata', course: 'starter', signature: false, menu_price: 16 } });
    await burrata.getByTestId('menu-signature').click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toMatchObject({ body: { name: 'Burrata', course: 'starter', signature: true } });

    await expect(page.getByTestId('menu-list-starter')).toHaveText('Starters 1');
    await expect(page.getByTestId('menu-list-signature')).toHaveText('Signature dishes 2');
    await page.getByTestId('menu-list-signature').click();
    await expect(page.getByTestId('menu-name')).toHaveText(['Burrata', 'Steak frites']);

    // Taking steak off the signature list leaves it on Mains.
    await page.getByTestId('menu-row').filter({ hasText: 'Steak frites' }).getByTestId('menu-signature').click();
    await expect.poll(() => sent.length).toBe(3);
    expect(sent[2]).toMatchObject({ body: { name: 'Steak frites', course: 'main', signature: false } });
    await expect(page.getByTestId('menu-name')).toHaveText(['Burrata']);
    await expect(page.getByTestId('menu-list-main')).toHaveText('Mains 2');
  });

  test('re-saving a plate keeps the course and signature set on the menu check-up', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    const sent = await mockTable(page, 'food_dishes', [structuredClone(STEAK)]);
    await openApp(page);
    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await page.getByTestId('dish-select').selectOption({ label: 'Steak frites' });
    await page.getByTestId('menu-price').fill('42');
    await page.getByTestId('save-dish').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ body: { name: 'Steak frites', menu_price: 42, course: 'main', signature: true } });
  });
});
