import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

// Temps: the temperature and cooling log for the health inspector, kept with the venue.

async function openTemps(page: Page, rows: Record<string, unknown>[]) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', []);
  await mockTable(page, 'food_dishes', []);
  const sent = await mockTable(page, 'food_temp_logs', rows);
  await openApp(page);
  await page.getByRole('tab', { name: 'Temps' }).click();
  return sent;
}

test.describe('Temps', () => {
  test('signed out, it explains and asks to sign in', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Temps' }).click();
    await expect(page.getByTestId('temps-signed-out')).toContainText('so sign in first');
  });

  test('log a cooler; out of range asks what was done; the usual unit is one tap; PDF for the inspector', async ({ page }) => {
    const rows: Record<string, unknown>[] = [];
    await openTemps(page, rows);
    await expect(page.getByTestId('temp-empty')).toBeVisible();
    await page.getByTestId('temp-initials').fill('SS');

    await page.getByTestId('temp-item').fill('Walk-in cooler');
    await page.getByTestId('temp-value').fill('38');
    await expect(page.getByTestId('temp-limit')).toHaveText('Safe: 41°F or below.');
    await page.getByTestId('temp-save').click();
    await expect(page.getByTestId('temp-saved')).toHaveText('Logged Walk-in cooler at 38°F.');
    await expect.poll(() => rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ venue_id: TEST_VENUE.id, kind: 'cooler', item: 'Walk-in cooler', temp_f: 38, cooling_id: null, action: '', initials: 'SS' });

    // The unit is now one tap away. 45°F is out of range: it won't save without what was done.
    await page.getByTestId('temp-usual').filter({ hasText: 'Walk-in cooler' }).click();
    await page.getByTestId('temp-value').fill('45');
    await expect(page.getByTestId('temp-limit')).toHaveText('Out of range: should be 41°F or below.');
    await page.getByTestId('temp-save').click();
    await expect(page.getByTestId('temp-error')).toHaveText("That's out of range. Say what was done about it.");
    await page.getByTestId('temp-action').fill('Moved food to reach-in, called repair');
    await page.getByTestId('temp-save').click();
    await expect.poll(() => rows.length).toBe(2);

    await expect(page.getByTestId('temp-row')).toHaveCount(2);
    const bad = page.locator('[data-testid="temp-row"][data-problem="true"]');
    await expect(bad.getByTestId('temp-row-problem')).toHaveText('Should be 41°F or below. Done: Moved food to reach-in, called repair');

    // A freezer at -2°F is fine.
    await page.locator('[data-testid="temp-kind"][data-kind="freezer"]').click();
    await page.getByTestId('temp-item').fill('Walk-in freezer');
    await page.getByTestId('temp-value').fill('-2');
    await expect(page.getByTestId('temp-limit')).toHaveText('Safe: 0°F or below.');
    await page.getByTestId('temp-save').click();
    await expect.poll(() => rows.length).toBe(3);

    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('temp-pdf-7').click()]);
    expect(file.suggestedFilename()).toMatch(/^temperature-log-\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = readFileSync(await file.path()).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('Walk-in cooler');
    expect(pdf).toContain('Moved food to reach-in, called repair');
  });

  test('cooling: start the clock, check it down to 70°F, then a batch that missed asks what was done', async ({ page }) => {
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const rows: Record<string, unknown>[] = [
      { id: 'dddddddd-0000-4000-8000-000000000001', venue_id: TEST_VENUE.id, kind: 'cooling', item: 'Chili', temp_f: 160, cooling_id: 'dddddddd-0000-4000-8000-000000000001', action: '', initials: 'JR', logged_at: threeHoursAgo, user_id: null },
    ];
    await openTemps(page, rows);

    // Chili started 3 hours ago and was never checked: missed stage one.
    const chili = page.getByTestId('cool-batch').filter({ hasText: 'Chili' });
    await expect(chili).toHaveAttribute('data-status', 'missed');
    await expect(chili.getByTestId('cool-next')).toContainText('Not at 70°F within 2 hours');
    await chili.getByTestId('cool-check-temp').fill('90');
    await chili.getByTestId('cool-check').click();
    await expect(chili.getByTestId('cool-check-error')).toContainText("It's missed the cooling time");
    await chili.getByTestId('cool-action').fill('Thrown out');
    await chili.getByTestId('cool-check').click();
    await expect.poll(() => rows.length).toBe(2);
    expect(rows[1]).toMatchObject({ kind: 'cooling', item: 'Chili', temp_f: 90, cooling_id: rows[0].id, action: 'Thrown out' });

    await page.getByTestId('cool-item').fill('Veal stock');
    await page.getByTestId('cool-temp').fill('165');
    await page.getByTestId('cool-start').click();
    const stock = page.getByTestId('cool-batch').filter({ hasText: 'Veal stock' });
    await expect(stock).toHaveAttribute('data-status', 'cooling');
    await expect(stock.getByTestId('cool-next')).toContainText(/^To 70°F by .* \(1 h 59 min left\)|^To 70°F by .* \(2 h 0 min left\)/);
    await stock.getByTestId('cool-check-temp').fill('68');
    await stock.getByTestId('cool-check').click();
    await expect(stock.getByTestId('cool-next')).toContainText('To 41°F by');
    expect(rows.filter((r) => r.item === 'Veal stock')).toHaveLength(2);
  });
});
