import { test, expect, type Page, type Route } from '@playwright/test';
import { API, mockTable, mockVenues, openApp, signInAs, TEST_USER_ID, TEST_VENUE } from './helpers';

/**
 * Team access in Searwise: the same team as Shakewise (a venue's team covers its kitchen and its
 * bar). An owner or a Manager shares an invite link; whoever opens it joins as a Manager or Staff.
 * Staff see the kitchen and count, but the screens hide what they can't change (the database
 * refuses it too: supabase/008_team_access.sql).
 */

const BOSS = '00000000-0000-4000-8000-0000000000b0';
const OWN = { ...TEST_VENUE, name: 'My kitchen' };
const SHARED = { ...TEST_VENUE, id: '50000000-0000-4000-8000-000000000005', name: 'Main Kitchen', user_id: BOSS };
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

const SALMON = {
  id: 'aaaaaaaa-0000-4000-8000-000000000101',
  venue_id: SHARED.id,
  name: 'Salmon',
  category: 'seafood',
  price: 10.5,
  pack_size: 1,
  pack_unit: 'lb',
  yield_pct: 1,
  par: null,
  area: null,
};

const rpc = (name: string) => `${API}/rest/v1/rpc/${name}**`;

/** Signed in with your own kitchen; `shared` adds Main Kitchen (someone else's) with your role in it. */
async function setup(page: Page, opts: { shared?: 'manager' | 'staff'; open?: 'own' | 'shared' | 'pass' } = {}) {
  await signInAs(page, 'me@example.com');
  const venues = [{ ...OWN }, ...(opts.shared ? [{ ...SHARED }] : [])];
  const members: { venue_id: string; role: 'manager' | 'staff' }[] = opts.shared ? [{ venue_id: SHARED.id, role: opts.shared }] : [];
  await mockVenues(page, venues, members);
  await mockTable(page, 'food_ingredients', [{ ...SALMON }]);
  await mockTable(page, 'food_dishes', []);
  await mockTable(page, 'food_counts', []);
  await mockTable(page, 'food_deliveries', []);
  await mockTable(page, 'food_notes', []);
  for (const bar of ['price_items', 'cocktails', 'inventory_counts']) await page.route(`${API}/rest/v1/${bar}**`, (r) => r.fulfill({ json: [] }));
  if (opts.open === 'shared') {
    await page.addInitScript((id) => {
      window.localStorage.setItem('searwise:venue', id);
      window.sessionStorage.setItem('searwise:venue-picked', '1');
    }, SHARED.id);
  }
  return { venues, members };
}

test.describe('Team access', () => {
  test('the owner makes a Staff link from The Pass and sees the team', async ({ page }) => {
    await setup(page, { shared: 'manager' });
    const invites: { token: string; role: string; created_at: string; expires_at: string }[] = [];
    await page.route(rpc('venue_team'), (r) =>
      r.fulfill({
        json: [
          { user_id: TEST_USER_ID, email: 'me@example.com', role: 'owner', joined_at: '2026-01-01T00:00:00Z' },
          { user_id: 'staff-1', email: 'sam@example.com', role: 'staff', joined_at: '2026-12-01T00:00:00Z' },
        ],
      }),
    );
    await page.route(`${API}/rest/v1/venue_invites**`, async (route: Route) => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({ json: invites });
      if (req.method() === 'POST') {
        const body = req.postDataJSON() as { role: string; venue_id: string };
        expect(body.venue_id).toBe(OWN.id);
        const invite = { token: TOKEN, role: body.role, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() };
        invites.unshift(invite);
        return route.fulfill({ status: 201, json: invite });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    // The shared kitchen says so, and whose role you have in it.
    const shared = page.getByTestId('venue-card').filter({ hasText: 'Main Kitchen' });
    await expect(shared.getByTestId('venue-card-role')).toHaveText('Shared with you · Manager');

    const own = page.getByTestId('venue-card').filter({ hasText: 'My kitchen' });
    await own.getByTestId('venue-card-team').click();
    const team = own.getByTestId('venue-team');
    await expect(team.getByTestId('team-member')).toHaveCount(2);
    await expect(team.getByTestId('team-member').nth(1)).toContainText('sam@example.com');
    await expect(team.getByTestId('team-member-role-select')).toHaveValue('staff');
    await expect(team.getByTestId('invite-role')).toHaveValue('staff');
    await team.getByTestId('invite-create').click();
    await expect(team.getByTestId('invite-item')).toHaveCount(1);
    await expect(team.getByTestId('invite-item')).toContainText('Staff link');
    await expect(team.getByTestId('invite-url')).toHaveValue(new RegExp(`/\\?join=${TOKEN}$`));
    // Opening the team never opened the kitchen behind it.
    await expect(page.getByTestId('the-pass')).toBeVisible();
  });

  test('signed out, a link says which venue and role, and offers the sign-in right there', async ({ page }) => {
    await page.route(rpc('invite_preview'), (r) => r.fulfill({ json: [{ venue_name: 'Main Kitchen', role: 'staff', expired: false }] }));
    await openApp(page, `/?join=${TOKEN}`);
    await expect(page.getByTestId('join-invite')).toBeVisible();
    await expect(page.getByTestId('join-venue-name')).toHaveText('Join Main Kitchen as Staff');
    await expect(page.getByTestId('join-invite')).toContainText('counts inventory');
    expect(new URL(page.url()).searchParams.has('join')).toBe(false);
    expect(await page.evaluate(() => window.localStorage.getItem('searwise:join'))).toBe(TOKEN);
    await page.getByTestId('join-not-now').click();
    await expect(page.getByTestId('join-invite')).toHaveCount(0);
  });

  test('an expired link says so', async ({ page }) => {
    await setup(page);
    await page.route(rpc('accept_venue_invite'), (r) =>
      r.fulfill({ status: 400, json: { code: 'P0001', message: 'This invite link has expired. Ask for a new one.', details: null, hint: null } }),
    );
    await openApp(page, `/?join=${TOKEN}`);
    await expect(page.getByTestId('join-error')).toContainText('This invite link has expired. Ask for a new one.');
  });

  test('signed in, the link joins Main Kitchen as Staff and opens it; Staff see the kitchen but change nothing', async ({ page }) => {
    const { venues, members } = await setup(page);
    let accepted = 0;
    await page.route(rpc('accept_venue_invite'), (r) => {
      accepted += 1;
      expect(r.request().postDataJSON()).toEqual({ t: TOKEN });
      venues.push({ ...SHARED });
      members.push({ venue_id: SHARED.id, role: 'staff' });
      return r.fulfill({ json: [{ venue_id: SHARED.id, venue_name: 'Main Kitchen', role: 'staff' }] });
    });
    await openApp(page, `/?join=${TOKEN}`);
    await expect(page.getByTestId('join-done')).toContainText('You joined Main Kitchen as Staff.');
    expect(accepted).toBe(1);
    await expect(page.getByTestId('staff-note')).toContainText("You're Staff at Main Kitchen");

    // The kitchen's ingredients are there to see, with nothing to change them.
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.locator('#panel-ingredients').getByText('Salmon').first()).toBeVisible();
    await expect(page.getByTestId('new-name')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit Salmon' })).toHaveCount(0);
    // Plates can be costed, not saved.
    await page.getByRole('tab', { name: 'Plate cost' }).click();
    await expect(page.getByTestId('save-dish')).toHaveCount(0);
  });

  test('a Manager in a shared kitchen changes it, and sees its owner’s plan', async ({ page }) => {
    await setup(page, { shared: 'manager', open: 'shared' });
    await page.route(rpc('searwise_venue_plan'), (r) => r.fulfill({ json: 'pro' }));
    await page.route(`${API}/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [] }));
    await page.route(`${API}/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('staff-note')).toHaveCount(0);
    await expect(page.getByTestId('plan-badge')).toHaveText("Pro · on Main Kitchen's plan");
    await page.getByRole('tab', { name: 'Ingredients' }).click();
    await expect(page.getByTestId('new-name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Salmon' })).toBeVisible();
  });

  test('on a shared kitchen without Pro, the badge says its owner upgrades it', async ({ page }) => {
    await setup(page, { shared: 'staff', open: 'shared' });
    await page.route(rpc('searwise_venue_plan'), (r) => r.fulfill({ json: 'free' }));
    await page.route(`${API}/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [] }));
    await page.route(`${API}/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
    await openApp(page, '/?billing=preview');
    await expect(page.getByTestId('plan-badge')).toHaveText('Free plan');
    await expect(page.getByTestId('shared-plan-note').first()).toContainText("Main Kitchen's owner can upgrade it to Pro for the whole team.");
    await expect(page.getByTestId('upgrade-searwise')).toHaveCount(0);
  });
});
