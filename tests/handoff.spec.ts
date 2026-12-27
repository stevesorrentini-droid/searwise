import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// Shift handoff: the last shift's note first, until Got it; and writing one for the next shift.

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function open(page: Page, rows: Record<string, unknown>[]) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', []);
  await mockTable(page, 'food_dishes', []);
  const sent = await mockTable(page, 'shift_handoffs', rows);
  await openApp(page);
  return sent;
}

test.describe('Shift handoff', () => {
  test("the last shift's handoff shows first, copies as a message, and Got it puts it away for good", async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, [
      { id: 'h1', venue_id: TEST_VENUE.id, app: 'searwise', eighty_six: 'Short rib, oysters', running_low: 'Heavy cream', left_to_do: 'Pull chicken for brunch', note: 'Walk-in door sticks.', initials: 'JR', created_at: ago(600), user_id: 'someone-else' },
    ]);
    const card = page.getByTestId('handoff');
    await expect(card.getByRole('heading')).toHaveText('From last shift');
    await expect(card.getByTestId('handoff-from')).toContainText('JR');
    await expect(card.getByTestId('handoff-86').locator('li')).toHaveText(['Short rib', 'oysters']);
    await expect(card.getByTestId('handoff-low').locator('li')).toHaveText(['Heavy cream']);
    await expect(card.getByTestId('handoff-todo').locator('li')).toHaveText(['Pull chicken for brunch']);
    await expect(card.getByTestId('handoff-note')).toHaveText('Walk-in door sticks.');

    await card.getByTestId('handoff-copy').click();
    await expect(card.getByTestId('handoff-copy')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("86'd:\n- Short rib\n- oysters");

    await card.getByTestId('handoff-got-it').click();
    await expect(card.getByTestId('handoff-status')).toContainText('Last handoff');
    await openApp(page);
    await expect(page.getByTestId('handoff-status')).toContainText('by JR');
  });

  test('write a handoff: needs something in it, saves with initials, and says the next shift sees it', async ({ page }) => {
    const sent = await open(page, []);
    const card = page.getByTestId('handoff');
    await expect(card.getByTestId('handoff-status')).toHaveText('End of shift? Leave the next one a handoff.');
    await card.getByTestId('handoff-write').click();
    await card.getByTestId('handoff-save').click();
    await expect(card.getByTestId('handoff-error')).toContainText("Add what was 86'd");

    await card.getByTestId('handoff-eightySix').fill('Halibut');
    await card.getByTestId('handoff-runningLow').fill('Shallots, thyme');
    await card.getByTestId('handoff-initials').fill('SS');
    await card.getByTestId('handoff-save').click();
    await expect(card.getByTestId('handoff-status')).toHaveText('Saved. The next shift sees it first.');
    const post = sent.find((s) => s.method === 'POST');
    expect(post?.body).toMatchObject({ venue_id: TEST_VENUE.id, app: 'searwise', eighty_six: 'Halibut', running_low: 'Shallots, thyme', left_to_do: '', note: '', initials: 'SS' });
  });

  test('as a guest there is no handoff', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('handoff')).toHaveCount(0);
  });
});
