import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs } from './helpers';

/** While a file uploads and is read, a steak sears in the pan. With reduce motion on, it holds still. */

async function slowInvoice(page: Page) {
  let release = () => {};
  const done = new Promise<void>((r) => (release = r));
  await signInAs(page, 'chef@example.com');
  for (const t of ['food_ingredients', 'food_dishes', 'food_counts', 'food_deliveries', 'food_upload_history'] as const) await mockTable(page, t, []);
  await page.route('**/api/invoices/read', async (route) => {
    await done;
    await route.fulfill({ json: { vendor: 'Sysco', invoiceDate: '', lines: [] } });
  });
  await openApp(page);
  await page.getByRole('tab', { name: 'Ingredients' }).click();
  await page.getByTestId('invoice-open').click();
  await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  return () => release();
}

test.describe('The sear while it reads', () => {
  test('scanning an invoice: the steak sears and flips, with what is happening, until the read is done', async ({ page }) => {
    const release = await slowInvoice(page);
    const reading = page.getByTestId('invoice-reading');
    await expect(reading.getByTestId('sear-loader')).toBeVisible();
    await expect(reading).toContainText('Reading your invoice…');
    expect(await reading.locator('.sear-steak').evaluate((el) => getComputedStyle(el).animationName)).toBe('sear-flip');
    await reading.screenshot({ path: test.info().outputPath('sear.png') });
    release();
    await expect(page.getByTestId('sear-loader')).toHaveCount(0);
  });

  test('with reduce motion on, the pan holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const release = await slowInvoice(page);
    const steak = page.getByTestId('invoice-reading').locator('.sear-steak');
    await expect(steak).toBeVisible();
    expect(await steak.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    release();
  });
});
