import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// Today, above the tabs: what needs the kitchen this shift, each line one tap from where it's done.

const CHICKEN = { id: 'aaaaaaaa-0000-4000-8000-0000000000e1', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const daysAgo = (days: number) => ago(days * 24 * 60);

async function open(page: Page, tables: { counts?: unknown[]; temps?: unknown[]; uploads?: unknown[] }) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', [CHICKEN]);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', (tables.counts ?? []) as Record<string, unknown>[]);
  await mockTable(page, 'food_temp_logs', (tables.temps ?? []) as Record<string, unknown>[]);
  await mockTable(page, 'food_upload_history', (tables.uploads ?? []) as Record<string, unknown>[]);
  await openApp(page);
}

test.describe('Today', () => {
  test('as a guest there is no Today card', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('today')).toHaveCount(0);
  });

  test('cooling due soon comes first; tapping a line opens its tab; it can be folded away and stays folded', async ({ page }) => {
    await open(page, {
      counts: [
        {
          id: 'cccccccc-0000-4000-8000-000000000001',
          venue_id: TEST_VENUE.id,
          user_id: null,
          counted_at: daysAgo(2),
          note: '',
          lines: [{ ingredientId: CHICKEN.id, name: 'Chicken breast', category: 'protein', price: 129.6, packSize: 40, packUnit: 'lb', full: 1, loose: 0 }],
          sales: [],
          prep: [],
          created_at: daysAgo(2),
        },
      ],
      temps: [
        { id: 'dddddddd-0000-4000-8000-000000000001', venue_id: TEST_VENUE.id, kind: 'cooling', item: 'Veal stock', temp_f: 165, cooling_id: 'dddddddd-0000-4000-8000-000000000001', action: '', initials: 'SS', logged_at: ago(100), user_id: null },
        { id: 'dddddddd-0000-4000-8000-000000000002', venue_id: TEST_VENUE.id, kind: 'cooler', item: 'Walk-in cooler', temp_f: 38, cooling_id: null, action: '', initials: 'SS', logged_at: daysAgo(1), user_id: null },
      ],
    });
    const today = page.getByTestId('today');
    await expect(today.getByTestId('today-summary')).toHaveText('· 3 to look at, 1 now');
    const items = today.getByTestId('today-item');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveAttribute('data-tone', 'urgent');
    await expect(items.nth(0)).toContainText('Veal stock: to 70°F by');
    await expect(items.nth(1)).toContainText('Not temped yet today: Walk-in cooler');
    await expect(items.nth(2)).toContainText('1 item below par: Chicken breast');

    await items.nth(2).click();
    await expect(page.getByRole('tab', { name: 'Inventory' })).toHaveAttribute('aria-selected', 'true');
    await items.nth(0).click();
    await expect(page.getByRole('tab', { name: 'Temps' })).toHaveAttribute('aria-selected', 'true');

    await today.getByTestId('today-toggle').click();
    await expect(items).toHaveCount(0);
    await openApp(page);
    await expect(page.getByTestId('today-toggle')).toHaveText('Show');
    await expect(page.getByTestId('today-item')).toHaveCount(0);
  });

  test('when everything is done it says so', async ({ page }) => {
    await open(page, {
      counts: [{ id: 'cccccccc-0000-4000-8000-000000000001', venue_id: TEST_VENUE.id, user_id: null, counted_at: daysAgo(1), note: '', lines: [], sales: [], prep: [], created_at: daysAgo(1) }],
    });
    await expect(page.getByTestId('today-summary')).toHaveText('· all set');
    await expect(page.getByTestId('today-clear')).toBeVisible();
  });
});
