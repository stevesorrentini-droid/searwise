import { expect, test, type Page, type Route } from '@playwright/test';
import { API, mockTable, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/**
 * Searwise Pro. Billing is off on the test server (as it is until the beta ends), so these turn
 * the paid flow on for one browser with ?billing=preview, as Steven can on the live site.
 */
type Sub = { status: string; venue_id: string; product: string | null; stripe_subscription_id: string; current_period_end?: string; cancel_at_period_end?: boolean; cancel_at?: string | null };

async function mockBilling(page: Page, subs: Sub[], codes: { pro_until: string }[] = []) {
  await page.route(`${API}/rest/v1/subscriptions**`, (route: Route) => route.fulfill({ json: subs.map((s) => ({ user_id: TEST_USER_ID, ...s })) }));
  await page.route(`${API}/rest/v1/pro_codes**`, (route: Route) => route.fulfill({ json: codes }));
}

async function signedIn(page: Page, subs: Sub[], codes: { pro_until: string }[] = []) {
  await signInAs(page, 'chef@example.com');
  await mockTable(page, 'food_ingredients', []);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  await mockBilling(page, subs, codes);
}

const sub = (o: Partial<Sub>): Sub => ({ status: 'active', venue_id: TEST_VENUE.id, product: 'searwise', stripe_subscription_id: 'sub_1', ...o });

test.describe('Searwise Pro', () => {
  test('during the beta everything is open, and the badge says until when', async ({ page }) => {
    await signedIn(page, []);
    await openApp(page);
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free during the beta, until Dec 14');
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('pro-gate')).toHaveCount(0);
  });

  test('during the beta anyone can start paying early, with the trial', async ({ page }) => {
    await signedIn(page, []);
    const sent: unknown[] = [];
    await page.route('**/api/billing/checkout', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { url: '/?checkout=cancelled' } });
    });
    await openApp(page);
    await expect(page.getByTestId('start-pro-panel')).toHaveCount(0);
    await page.getByTestId('start-pro').click();
    const panel = page.getByTestId('start-pro-panel');
    await expect(panel).toContainText('Pro is free for everyone until Dec 14. Start your plan now to keep invoice scanning and inventory after that.');
    await expect(panel.getByTestId('upgrade-searwise')).toHaveText('Searwise Pro: 30 days free, then $49/month per venue');
    await expect(panel.getByTestId('upgrade-bundle')).toContainText('Searwise + Shakewise Pro: 30 days free, then $69/month per venue');
    await expect(panel.getByTestId('trial-note')).toBeVisible();
    await panel.getByTestId('upgrade-bundle').click();
    await expect.poll(() => sent).toEqual([{ product: 'bundle', venueId: TEST_VENUE.id }]);
    // Features stay open for everyone meanwhile.
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('pro-gate')).toHaveCount(0);
  });

  test('during the beta, a venue on Shakewise Pro can add Searwise early', async ({ page }) => {
    await signedIn(page, [sub({ product: null })]);
    await openApp(page);
    await expect(page.getByTestId('start-pro')).toHaveText('Add Searwise to your plan');
    await page.getByTestId('start-pro').click();
    await expect(page.getByTestId('start-pro-panel').getByTestId('upgrade-add')).toHaveText('Add Searwise · $69/month per venue');
  });

  test('during the beta, a paid plan shows as Pro, with Manage billing', async ({ page }) => {
    await signedIn(page, [sub({ status: 'trialing', current_period_end: '2027-01-10T12:00:00Z' })]);
    await openApp(page);
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free trial until Jan 10, 2027');
    await expect(page.getByTestId('manage-billing')).toBeVisible();
    await expect(page.getByTestId('start-pro')).toHaveCount(0);
  });

  test('on the free plan, inventory and invoice scanning show how to get Pro, with the trial', async ({ page }) => {
    await signedIn(page, []);
    const sent: unknown[] = [];
    await page.route('**/api/billing/checkout', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { url: '/?checkout=cancelled' } });
    });
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Free plan · Pro adds invoice scanning and inventory');

    await page.getByRole('tab', { name: 'Inventory' }).click();
    const gate = page.getByTestId('pro-gate');
    await expect(gate).toContainText('Inventory is part of Searwise Pro');
    await expect(gate.getByTestId('upgrade-searwise')).toHaveText('Searwise Pro: 30 days free, then $49/month per venue');
    await expect(gate.getByTestId('upgrade-bundle')).toContainText('Searwise + Shakewise Pro: 30 days free, then $69/month per venue');
    await expect(gate.getByTestId('trial-note')).toBeVisible();
    await expect(gate.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');

    await gate.getByTestId('upgrade-searwise').click();
    await expect.poll(() => sent).toEqual([{ product: 'searwise', venueId: TEST_VENUE.id }]);
    await expect(page.getByTestId('billing-message').first()).toHaveText("Checkout cancelled. You weren't charged.");

    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-pro')).toContainText('Invoice scanning is part of Searwise Pro');
  });

  test('a venue with Shakewise Pro adds Searwise to the same plan', async ({ page }) => {
    const subs = [sub({ product: null })];
    await signedIn(page, subs);
    let added = 0;
    await page.route('**/api/billing/bundle', (route) => {
      added += 1;
      subs[0].product = 'bundle';
      return route.fulfill({ json: { ok: true } });
    });
    await openApp(page, '/?billing=preview');
    await page.getByRole('tab', { name: 'Inventory' }).click();
    const gate = page.getByTestId('pro-gate');
    await expect(gate).toContainText('This venue has Shakewise Pro. Add Searwise for $40 more a month');
    await expect(gate.getByTestId('upgrade-searwise')).toHaveCount(0);
    await gate.getByTestId('upgrade-add').click();
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · with Shakewise');
    await expect(page.getByTestId('pro-gate')).toHaveCount(0);
    expect(added).toBe(1);
  });

  test('a Searwise subscription opens Pro, with Manage billing', async ({ page }) => {
    await signedIn(page, [sub({ status: 'trialing', current_period_end: '2027-01-31T12:00:00Z' })]);
    await page.route('**/api/billing/portal', (route) => route.fulfill({ json: { url: '/terms' } }));
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free trial until Jan 31, 2027');
    await page.getByRole('tab', { name: 'Inventory' }).click();
    await expect(page.getByTestId('pro-gate')).toHaveCount(0);
    await page.getByTestId('manage-billing').click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { name: 'Terms of Service' })).toBeVisible();
  });

  test('a Searwise Pro venue can add Shakewise to the same plan', async ({ page }) => {
    const subs = [sub({ product: 'searwise' })];
    await signedIn(page, subs);
    await page.route('**/api/billing/bundle', (route) => {
      subs[0].product = 'bundle';
      return route.fulfill({ json: { ok: true } });
    });
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro');
    await page.getByTestId('add-shakewise').click();
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · with Shakewise');
    await expect(page.getByTestId('add-shakewise')).toHaveCount(0);
    await expect(page.getByTestId('billing-message').first()).toHaveText('Done: Searwise and Shakewise are on one plan now.');
  });

  test('Pro is per venue: another venue’s subscription doesn’t count', async ({ page }) => {
    await signedIn(page, [sub({ venue_id: '00000000-0000-4000-8000-000000000777' })]);
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Free plan · Pro adds invoice scanning and inventory');
  });

  test('a Pro code opens Pro with no subscription', async ({ page }) => {
    await signedIn(page, [], [{ pro_until: '2099-03-01T12:00:00Z' }]);
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free until Mar 1, 2099');
    await expect(page.getByTestId('manage-billing')).toHaveCount(0);
  });

  test('after the beta, a beta pass gives Pro free until its last day, and the plans are still there to start early', async ({ page }) => {
    await signedIn(page, [], [{ pro_until: '2099-03-01T12:00:00Z' }]);
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free until Mar 1, 2099');
    await page.getByTestId('start-pro').click();
    await expect(page.getByTestId('start-pro-panel')).toContainText('Your Pro is free until Mar 1, 2099. Start your plan now to keep invoice scanning and inventory after that.');
    await expect(page.getByTestId('upgrade-searwise')).toContainText('30 days free');
    await expect(page.getByTestId('upgrade-bundle')).toBeVisible();
  });

  test('the payment routes need a sign-in', async ({ request }) => {
    for (const path of ['/api/billing/checkout', '/api/billing/bundle', '/api/billing/portal']) {
      const res = await request.post(path, { data: { product: 'searwise', venueId: TEST_VENUE.id } });
      expect([401, 503]).toContain(res.status());
    }
  });
});
