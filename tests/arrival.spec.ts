import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

/** Visitors from Instagram open on a quick plate cost answer, as the posts promise; the full app is one tap away. */
const FROM_IG = '/?utm_source=ig&utm_medium=social&utm_content=link_in_bio';

test.describe('The first screen for Instagram visitors', () => {
  test('everyone else opens on the app, as before', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Plate cost' })).toBeVisible();
  });

  test('from the link in bio: the plate cost answer right away, no flash of the app', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await openApp(page, FROM_IG);
    await expect(page.getByTestId('arrival-hero').getByText('What does your plate really cost?')).toBeVisible();
    // The post's example: $85 for 10 lb of salmon, 62% yield, 6 oz, $2.30 for the rest, 30%.
    await expect(page.getByTestId('arrival-portion-cost')).toHaveText('$5.14');
    await expect(page.getByTestId('arrival-cost')).toHaveText('$7.44');
    await expect(page.getByTestId('arrival-charge')).toHaveText('$25.00');
    await expect(page.getByTestId('arrival-try')).toHaveText('Count your walk-in by voice');
    await expect(page.getByRole('tab', { name: 'Plate cost' })).toBeHidden();
    // The regular header (and its one h1) is hidden behind this screen.
    await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
    await expect(page.getByTestId('arrival-see-pro')).toHaveAttribute('href', '#pricing');
    expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([]);
  });

  test('their own plate: the answer follows every number, and a wrong one says what to fix', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-price').fill('120');
    await page.getByTestId('arrival-pack').fill('10');
    await page.getByTestId('arrival-unit').selectOption('kg');
    await page.getByTestId('arrival-yield').fill('80');
    await page.getByTestId('arrival-portion').fill('8');
    await page.getByTestId('arrival-rest').fill('3');
    await page.getByTestId('arrival-target').fill('28');
    // $120 for 10 kg at 80% is $0.4252 an ounce; 8 oz is $3.40; with $3 the plate is $6.40; at 28%, $23.00.
    await expect(page.getByTestId('arrival-portion-cost')).toHaveText('$3.40');
    await expect(page.getByTestId('arrival-cost')).toHaveText('$6.40');
    await expect(page.getByTestId('arrival-charge')).toHaveText('$23.00');
    await page.getByTestId('arrival-yield').fill('140');
    await expect(page.getByTestId('arrival-result')).toContainText('a yield between 1 and 100%');
  });

  test("Save your kitchen's prices opens the free sign-in right there", async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-save-open').click();
    await expect(page.getByTestId('arrival-email')).toBeVisible();
    await expect(page.getByTestId('arrival-hero')).toBeVisible();
  });

  test('Count your walk-in by voice opens the example kitchen at the voice count', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-try').click();
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('inventory-demo')).toBeVisible();
    await expect(page.getByTestId('voice-count')).toBeInViewport();
  });

  test('"Cost a whole dish" goes to the full app, and the rest of the visit stays there', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-skip').click();
    await expect(page.getByRole('tab', { name: 'Plate cost' })).toBeVisible();
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await openApp(page, FROM_IG);
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Plate cost' })).toBeVisible();
  });
});

test.describe("The first screen in Instagram's own browser", () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)',
  });
  test('opens on the Instagram screen even without the tracking tag', async ({ page }) => {
    await openApp(page, '/?fbclid=abc');
    await expect(page.getByTestId('arrival-hero')).toBeVisible();
  });
});

test('the short link in bio, /ig, opens the Instagram screen with the tracking tags', async ({ page }) => {
  await page.goto('/ig');
  await expect(page).toHaveURL(/\/\?utm_source=ig&utm_medium=social&utm_content=link_in_bio$/);
  await expect(page.getByTestId('arrival-try')).toBeVisible();
});

test.describe('Inventory for a signed-out visitor', () => {
  test('counts an example kitchen by voice, read right here, then asks for an email at Save count', async ({ page }) => {
    await openApp(page);
    await page.getByRole('tab', { name: 'Inventory' }).click();
    const demo = page.getByTestId('inventory-demo');
    await demo.getByTestId('voice-transcript').fill('Chicken thighs, one case and ten pounds. Salmon, eight pounds. Rice two bags.');
    await demo.getByTestId('voice-read').click();
    await expect(demo.getByTestId('voice-review-line')).toHaveCount(3);
    await demo.getByTestId('voice-review-apply').click();
    const chicken = demo.getByTestId('demo-line').filter({ hasText: 'Chicken thighs' });
    await expect(chicken.getByTestId('demo-full')).toHaveValue('1');
    await expect(chicken.getByTestId('demo-open')).toHaveValue('10');
    // Chicken $120.00 + salmon 8/20 × $214 = $85.60 + rice 2 × $24.50 = $49.00.
    await expect(demo.getByTestId('demo-total')).toHaveText('$254.60');
    await demo.getByTestId('demo-save').click();
    const gate = page.getByTestId('inventory-demo-gate');
    await expect(gate).toContainText('That was the example kitchen (3 counted, $254.60 on hand).');
    await expect(gate.getByTestId('demo-email')).toBeVisible();
  });
});
