import { test, expect } from '@playwright/test';
import { mockEmailSignIn, mockTable, openApp, SALMON_ROW, signInAs, TEST_VENUE } from './helpers';

test.describe('Sign in', () => {
  test('email link and code sign in, and the venue shared with Shakewise opens', async ({ page }) => {
    const requested = await mockEmailSignIn(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    await mockTable(page, 'food_dishes', []);
    await openApp(page);

    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('not-an-email');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.getByTestId('sign-in-message')).toHaveText('Enter a valid email address.');

    await page.getByTestId('sign-in-email').fill('chef@example.com');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.getByTestId('sign-in-message')).toContainText('Check chef@example.com');
    expect(requested).toEqual(['chef@example.com']);
    await expect(page.getByTestId('sign-in-spam-hint')).toContainText('mark it Not spam');

    await page.getByTestId('sign-in-code').fill('000000');
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('sign-in-code-error')).toContainText('wrong or has expired');

    await page.getByTestId('sign-in-code').fill('123456');
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('signed-in-email')).toHaveText('chef@example.com');
    await expect(page.getByTestId('venue-select')).toHaveValue(TEST_VENUE.id);
  });

  test('signing out takes the saved price list off the screen', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', [{ ...SALMON_ROW }]);
    await mockTable(page, 'food_dishes', []);
    await page.route('https://searwise-test.supabase.co/auth/v1/logout**', (r) => r.fulfill({ status: 204 }));
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredient-name')).toHaveText(['Salmon, whole']);

    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('sign-in-open')).toBeVisible();
    await expect(page.getByTestId('ingredient-row')).toHaveCount(0);
  });
});

test.describe('Ingredient price list', () => {
  test('a guest can build a price list that lasts while the tab is open', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredients-empty')).toBeVisible();
    await expect(page.getByTestId('guest-note')).toContainText('stay until you close this tab');

    await page.getByTestId('new-name').fill('Atlantic salmon, whole');
    await page.getByTestId('new-category').selectOption('seafood');
    await page.getByTestId('new-price').fill('$85.00');
    await page.getByTestId('new-pack').fill('10');
    await page.getByTestId('new-yield').fill('62');
    await page.getByTestId('new-save').click();

    await expect(page.getByTestId('ingredients-message')).toHaveText('Added Atlantic salmon, whole.');
    await expect(page.getByTestId('ingredient-usable-cost')).toHaveText('$13.71 / usable lb');

    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredient-name')).toHaveText(['Atlantic salmon, whole']);
  });

  test('the same ingredient twice is refused, and a missing price is explained', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    for (const name of ['Garlic', ' garlic ']) {
      await page.getByTestId('new-name').fill(name);
      await page.getByTestId('new-price').fill('12');
      await page.getByTestId('new-pack').fill('5');
      await page.getByTestId('new-save').click();
    }
    await expect(page.getByTestId('new-error')).toHaveText('Garlic is already on your list. Edit it instead.');
    await expect(page.getByTestId('ingredient-row')).toHaveCount(1);

    await page.getByTestId('new-name').fill('Shallots');
    await page.getByTestId('new-price').fill('');
    await page.getByTestId('new-save').click();
    await expect(page.getByTestId('new-error')).toHaveText('Enter what you pay for one pack.');
  });

  test('signed in, adds, edits and removes ingredients in the open venue', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    const sent = await mockTable(page, 'food_ingredients', [{ ...SALMON_ROW }]);
    await mockTable(page, 'food_dishes', []);
    await openApp(page);
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('ingredient-name')).toHaveText(['Salmon, whole']);
    await expect(page.getByTestId('guest-note')).toHaveCount(0);

    await page.getByTestId('new-name').fill('Yellow onions');
    await page.getByTestId('new-price').fill('28');
    await page.getByTestId('new-pack').fill('50');
    await page.getByTestId('new-yield').fill('90');
    await page.getByTestId('new-save').click();
    await expect(page.getByTestId('ingredient-name')).toHaveText(['Salmon, whole', 'Yellow onions']);
    expect(sent[0]).toMatchObject({ method: 'POST', body: { name: 'Yellow onions', venue_id: TEST_VENUE.id, price: 28, pack_size: 50, yield_pct: 0.9 } });

    await page.getByRole('button', { name: 'Edit Salmon, whole' }).click();
    await page.getByTestId('new-price').fill('102');
    await page.getByTestId('new-save').click();
    await expect(page.getByTestId('ingredients-message')).toHaveText('Updated Salmon, whole.');
    expect(sent[1]).toMatchObject({ method: 'PATCH', body: { price: 102 } });

    await page.getByRole('button', { name: 'Remove Yellow onions' }).click();
    await expect(page.getByTestId('ingredient-name')).toHaveText(['Salmon, whole']);
    expect(sent[2].method).toBe('DELETE');
  });
});

test.describe('Dishes follow the price list', () => {
  test('a line picked from the price list reprices when the price changes', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', [{ ...SALMON_ROW }]);
    await mockTable(page, 'food_dishes', []);
    await openApp(page);

    await page.getByTestId('clear').click();
    await page.getByTestId('ing-link').selectOption({ label: 'Salmon, whole' });
    await expect(page.getByTestId('ing-linked')).toContainText('Follows your price list: $85.00 for 10 lb');
    await expect(page.getByTestId('ing-price')).toBeDisabled();
    await page.getByTestId('ing-qty').fill('6');
    await expect(page.getByTestId('plate-cost')).toHaveText('$5.14');

    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await page.getByRole('button', { name: 'Edit Salmon, whole' }).click();
    await page.getByTestId('new-price').fill('102');
    await page.getByTestId('new-save').click();
    await expect(page.getByTestId('ingredients-message')).toHaveText('Updated Salmon, whole.');

    await page.getByRole('tab', { name: 'Plate cost' }).click();
    // $102 / 10 lb / 62% yield = $16.45 per usable lb; 6 oz = $6.17.
    await expect(page.getByTestId('plate-cost')).toHaveText('$6.17');
  });

  test('saves a dish to the venue and opens it again', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    const sent = await mockTable(page, 'food_dishes', []);
    await openApp(page);

    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toHaveText('Saved Seared salmon.');
    expect(sent[0]).toMatchObject({ method: 'POST', body: { name: 'Seared salmon', venue_id: TEST_VENUE.id, menu_price: 28, target_pct: 30 } });
    expect((sent[0].body as { lines: unknown[] }).lines).toHaveLength(5);

    await page.getByTestId('ing-qty').first().fill('8');
    await expect(page.getByTestId('save-status')).toHaveText('Unsaved changes.');

    await page.getByTestId('dish-select').selectOption({ label: 'Example: Seared salmon' });
    await page.getByTestId('dish-select').selectOption({ label: 'Seared salmon' });
    await expect(page.getByTestId('ing-qty').first()).toHaveValue('6');
    await expect(page.getByTestId('plate-cost')).toHaveText('$7.44');
  });

  test('a dish needs a name to be saved', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('dish').fill('');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-error')).toHaveText('Give the dish a name to save it.');
  });
});

test.describe('Guest work moves into the account', () => {
  test('ingredients and dishes made before signing in are saved to the venue, still linked', async ({ page }) => {
    await mockEmailSignIn(page, 'chef@example.com');
    const ingredientsSent = await mockTable(page, 'food_ingredients', []);
    const dishesSent = await mockTable(page, 'food_dishes', []);
    await openApp(page);

    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await page.getByTestId('new-name').fill('Short rib, bone-in');
    await page.getByTestId('new-category').selectOption('protein');
    await page.getByTestId('new-price').fill('120');
    await page.getByTestId('new-pack').fill('20');
    await page.getByTestId('new-yield').fill('50');
    await page.getByTestId('new-save').click();

    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await page.getByTestId('clear').click();
    await page.getByTestId('dish').fill('Braised short rib');
    await page.getByTestId('ing-link').selectOption({ label: 'Short rib, bone-in' });
    await page.getByTestId('ing-qty').fill('10');
    // $6/lb at 50% yield = $12 per usable lb; 10 oz = $7.50.
    await expect(page.getByTestId('plate-cost')).toHaveText('$7.50');
    await page.getByTestId('save-dish').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved Braised short rib in this tab.');

    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('chef@example.com');
    await page.getByTestId('sign-in-submit').click();
    await page.getByTestId('sign-in-code').fill('123456');
    await page.getByTestId('sign-in-code-submit').click();

    await expect(page.getByTestId('moved-notice')).toHaveText(/Saved 1 ingredient and 1 dish from before you signed in to Test Kitchen\./);
    const movedIngredient = (ingredientsSent[0].body as { id: string; venue_id: string }[])[0];
    const movedDish = (dishesSent[0].body as { lines: { ingredientId: string }[]; venue_id: string }[])[0];
    expect(movedIngredient.venue_id).toBe(TEST_VENUE.id);
    expect(movedDish.venue_id).toBe(TEST_VENUE.id);
    // The dish still points at the same ingredient id, so it keeps following its price.
    expect(movedDish.lines[0].ingredientId).toBe(movedIngredient.id);
  });
});
