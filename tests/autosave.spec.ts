import { test, expect, type Page, type Route } from '@playwright/test';
import { API, mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

/**
 * Autosave: a kitchen count in progress saves to the account as it's typed (food_count_drafts), so a
 * closed tab, a dead phone or a switch to another device loses nothing. It's never a real count
 * until Save count.
 */

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const RICE = { id: 'aaaaaaaa-0000-4000-8000-0000000000e2', name: 'Jasmine rice', category: 'dry_goods', price: 24.5, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 2, area: 'dry' };

type DraftRow = { user_id: string; venue_id: string; draft: Record<string, unknown> };

/** A fake food_count_drafts table: one row per person per venue. `down` makes it unreachable. */
async function mockDrafts(page: Page, start: DraftRow | null = null, opts: { down?: boolean } = {}) {
  const state = { row: start, saves: 0, deletes: 0 };
  await page.route(`${API}/rest/v1/food_count_drafts**`, async (route: Route) => {
    if (opts.down) return route.abort('internetdisconnected');
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: state.row ? { draft: state.row.draft } : null, status: state.row ? 200 : 406 });
    if (req.method() === 'POST') {
      state.row = req.postDataJSON() as DraftRow;
      state.saves += 1;
      return route.fulfill({ status: 201, json: [] });
    }
    if (req.method() === 'DELETE') {
      state.row = null;
      state.deletes += 1;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
  return state;
}

async function setup(page: Page) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [{ ...CHICKEN }, { ...RICE }]);
  await mockTable(page, 'food_dishes', []);
  const counts = await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  return counts;
}

const line = (page: Page, name: string) => page.getByTestId('count-line').filter({ hasText: name });

test.describe('Autosave', () => {
  test('a count saves to the account as you go, waits to be picked up, and clears once saved', async ({ page }) => {
    const counts = await setup(page);
    const drafts = await mockDrafts(page);
    await openApp(page);
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await page.getByTestId('count-start').click();
    await expect(page.getByTestId('count-autosave')).toHaveText('Saves to your account as you go.');

    await line(page, 'Chicken breast').getByTestId('count-full').fill('2');
    // Leaving the box saves straight away.
    await line(page, 'Chicken breast').getByTestId('count-loose').click();
    await expect(page.getByTestId('count-autosave')).toContainText('Saved to your account at');
    expect(drafts.row?.venue_id).toBe(TEST_VENUE.id);
    expect((drafts.row?.draft.lines as { ingredientId: string; full: number }[]).find((l) => l.ingredientId === CHICKEN.id)?.full).toBe(2);

    // Finish later: it waits on the Inventory page, and after a reload.
    await page.getByTestId('count-later').click();
    await expect(page.getByTestId('count-waiting')).toContainText('1 of 2 items counted');
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('count-waiting')).toBeVisible();
    await page.getByTestId('count-resume').click();
    await expect(line(page, 'Chicken breast').getByTestId('count-full')).toHaveValue('2');

    await line(page, 'Jasmine rice').getByTestId('count-full').fill('1');
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-sheet')).toHaveCount(0);
    expect(counts.filter((s) => s.method === 'POST')).toHaveLength(1);
    // Saved as a real count: the draft is gone, here and in the account.
    await expect.poll(() => drafts.row).toBeNull();
    await expect(page.getByTestId('count-waiting')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('searwise:count-draft')))).toEqual([]);
  });

  test('a count started on another phone is offered here', async ({ page }) => {
    await setup(page);
    await mockDrafts(page, {
      user_id: 'x',
      venue_id: TEST_VENUE.id,
      draft: {
        date: '2026-12-14',
        note: 'Sunday close',
        hasPrevious: false,
        sales: [],
        changedAt: Date.now(),
        lines: [{ ingredientId: RICE.id, name: 'Jasmine rice', category: 'dry_goods', area: 'dry', packSize: 25, packUnit: 'lb', price: 24.5, full: 3, loose: 5, received: 0 }],
      },
    });
    await openApp(page);
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('count-waiting')).toContainText('1 of 1 items counted');
    await page.getByTestId('count-resume').click();
    // Today's list: rice as counted on the other phone, chicken (added since) still to count.
    await expect(line(page, 'Jasmine rice').getByTestId('count-full')).toHaveValue('3');
    await expect(line(page, 'Chicken breast').getByTestId('count-full')).toHaveValue('');
    await expect(page.getByTestId('count-note')).toHaveValue('Sunday close');
  });

  test('offline, the count stays on this phone and says so; Discard throws it away', async ({ page }) => {
    await setup(page);
    await mockDrafts(page, null, { down: true });
    await openApp(page);
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await page.getByTestId('count-start').click();
    await line(page, 'Jasmine rice').getByTestId('count-full').fill('1');
    await line(page, 'Jasmine rice').getByTestId('count-loose').click();
    await expect(page.getByTestId('count-autosave')).toContainText("kept on this phone for now");
    await page.getByTestId('count-later').click();
    await page.getByTestId('count-discard').click();
    await expect(page.getByTestId('count-waiting')).toHaveCount(0);
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('count-start')).toBeVisible();
    await expect(page.getByTestId('count-waiting')).toHaveCount(0);
  });
});
