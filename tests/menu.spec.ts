import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

/** Fills one typed line of the open plate or sub-recipe. */
async function fillLine(page: Page, n: number, line: { name: string; price: string; pack: string; packUnit: string; qty: string; unit: string }) {
  // Scoped to the line's card: a line using a sub-recipe has no price or pack fields.
  const card = page.getByTestId('ingredient').nth(n);
  await card.getByTestId('ing-name').fill(line.name);
  await card.getByTestId('ing-price').fill(line.price);
  await card.getByTestId('ing-pack').fill(line.pack);
  await card.getByTestId('ing-pack-unit').selectOption(line.packUnit);
  await card.getByTestId('ing-qty').fill(line.qty);
  await card.getByTestId('ing-unit').selectOption(line.unit);
}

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

const dishRow = (id: string, name: string, lines: unknown[], menuPrice: number) => ({
  id,
  name,
  kind: 'dish',
  lines,
  menu_price: menuPrice,
  target_pct: 30,
  makes_qty: null,
  makes_unit: null,
  sold: null,
});

test.describe('Sub-recipes', () => {
  test('a sauce costs per fl oz, plates use it, and a butter price change flows to the menu', async ({ page }) => {
    await openApp(page);

    await page.getByTestId('new-sub').click();
    await page.getByTestId('dish').fill('Beurre blanc');
    await fillLine(page, 0, { name: 'Butter', price: '4.80', pack: '1', packUnit: 'lb', qty: '16', unit: 'oz' });
    await page.getByTestId('add-ingredient').click();
    await fillLine(page, 1, { name: 'Cream', price: '6', pack: '32', packUnit: 'floz', qty: '16', unit: 'floz' });
    // $4.80 + $3.00.
    await expect(page.getByTestId('batch-cost')).toHaveText('$7.80');
    await expect(page.getByTestId('per-unit')).toHaveText('—');

    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-error')).toHaveText('Enter how much one batch makes, so dishes can use it by the ounce or cup.');

    await page.getByTestId('makes-qty').fill('32');
    // $7.80 / 32 fl oz = $0.24375.
    await expect(page.getByTestId('per-unit')).toHaveText('$0.24');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Beurre blanc in this tab.');

    await page.getByTestId('clear').click();
    await page.getByTestId('dish').fill('Halibut');
    await page.getByTestId('ing-link').selectOption({ label: 'Beurre blanc' });
    await expect(page.getByTestId('ing-sub')).toHaveText('Your sub-recipe, makes 32 fl oz');
    await expect(page.getByTestId('ing-unit')).toHaveValue('floz');
    await page.getByTestId('ing-qty').fill('2');
    await expect(page.getByTestId('ing-cost')).toHaveText('$0.49');
    await page.getByTestId('add-ingredient').click();
    await fillLine(page, 1, { name: 'Halibut', price: '30', pack: '1', packUnit: 'lb', qty: '6', unit: 'oz' });
    // $11.25 + $0.4875.
    await expect(page.getByTestId('plate-cost')).toHaveText('$11.74');
    await page.getByTestId('menu-price').fill('36');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Halibut in this tab.');

    await page.getByRole('tab', { name: 'Menu check-up' }).click();
    await expect(page.getByTestId('menu-name')).toHaveText(['Halibut']);
    await expect(page.getByTestId('menu-row-pct')).toHaveText('32.6%');
    await expect(page.getByTestId('menu-fix')).toHaveText('Price it at $39.25 to hit 30.0%.');

    // Butter goes to $6.40: the sauce is $9.40 a batch and the plate $11.84, 32.9% of $36.
    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await page.getByTestId('dish-select').selectOption({ label: 'Beurre blanc (sub-recipe)' });
    await page.getByTestId('ing-price').first().fill('6.40');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Beurre blanc');
    await page.getByRole('tab', { name: 'Menu check-up' }).click();
    await expect(page.getByTestId('menu-row-pct')).toHaveText('32.9%');

    // The sauce can't be deleted while the halibut uses it.
    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await page.getByTestId('delete-dish').click();
    await expect(page.getByTestId('save-error')).toHaveText('Beurre blanc is used in Halibut. Take it out of those first.');
  });

  test('signed in, a sub-recipe saves with its batch size and no menu price', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    const sent = await mockTable(page, 'food_dishes', []);
    await openApp(page);

    await page.getByTestId('new-sub').click();
    await page.getByTestId('dish').fill('Chicken stock');
    await fillLine(page, 0, { name: 'Chicken bones', price: '24', pack: '20', packUnit: 'lb', qty: '10', unit: 'lb' });
    await page.getByTestId('makes-qty').fill('2');
    await page.getByTestId('makes-unit').selectOption('gal');
    // $12 of bones for 2 gal = $6.00 a gallon.
    await expect(page.getByTestId('per-unit')).toHaveText('$6.00');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toHaveText('Saved Chicken stock.');
    expect(sent[0]).toMatchObject({
      method: 'POST',
      body: { name: 'Chicken stock', kind: 'sub', venue_id: TEST_VENUE.id, makes_qty: 2, makes_unit: 'gal', menu_price: null, target_pct: null, sold: null },
    });
  });
});

test.describe('Menu check-up', () => {
  test('is empty until a dish is saved', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Menu check-up' }).click();
    await expect(page.getByTestId('menu-empty')).toBeVisible();
  });

  test('plates sold save to the dish and sort the menu into Stars and Dogs', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    // Halibut: 6 oz at $30/lb = $11.25 on a $36 plate, 31.3%. Steak: 8 oz at $20/lb = $10 on $40, 25.0%.
    const sent = await mockTable(page, 'food_dishes', [
      dishRow('aaaaaaaa-0000-4000-8000-000000000001', 'Steak frites', [typedLine('Strip', '20', '8')], 40),
      dishRow('aaaaaaaa-0000-4000-8000-000000000002', 'Halibut', [typedLine('Halibut', '30', '6')], 36),
    ]);
    await openApp(page);
    await page.getByRole('tab', { name: 'Menu check-up' }).click();

    await expect(page.getByTestId('menu-name')).toHaveText(['Halibut', 'Steak frites']);
    await expect(page.getByTestId('menu-row-pct')).toHaveText(['31.3%', '25.0%']);
    await expect(page.getByTestId('menu-over')).toHaveText('1');
    await expect(page.getByTestId('menu-pct')).toHaveText('28.1%');
    await expect(page.getByTestId('menu-group')).toHaveCount(0);

    await page.getByTestId('menu-sold').nth(0).fill('10');
    await page.getByTestId('menu-sold').nth(0).press('Enter');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ method: 'POST', body: { name: 'Halibut', sold: 10, menu_price: 36 } });

    await page.getByTestId('menu-sold').nth(1).fill('90');
    await page.getByTestId('menu-sold').nth(1).press('Enter');
    await expect.poll(() => sent.length).toBe(2);

    // Steak sells 90 of 100 at a $30 margin: a Star. Halibut sells 10 at $24.75: a Dog.
    await expect(page.getByTestId('menu-group')).toHaveText([/^Dog\./, /^Star\./]);
    // Weighted by sales: ($112.50 + $900) / ($360 + $3,600) = 25.6%.
    await expect(page.getByTestId('menu-pct')).toHaveText('25.6%');
  });

  test('plates sold that are not a number are explained, not saved', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    const sent = await mockTable(page, 'food_dishes', [dishRow('aaaaaaaa-0000-4000-8000-000000000003', 'Halibut', [typedLine('Halibut', '30', '6')], 36)]);
    await openApp(page);
    await page.getByRole('tab', { name: 'Menu check-up' }).click();
    await page.getByTestId('menu-sold').fill('lots');
    await page.getByTestId('menu-sold').press('Enter');
    await expect(page.getByText('Enter plates sold as a number, or leave it blank.')).toBeVisible();
    expect(sent).toHaveLength(0);
  });
});
