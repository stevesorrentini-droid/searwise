import { test, expect } from '@playwright/test';
import { API, fakeSession, mockVenues, signInAs, TEST_VENUE } from './helpers';

/** Moving between Searwise and Shakewise signed in, with Supabase and Shakewise faked. */

const PASS = 'a3f9c2'.repeat(9) + 'ab';
const SECOND_VENUE = { ...TEST_VENUE, id: '88888888-8888-4888-8888-888888888888', name: 'Rooftop' };

test.describe('Arriving from Shakewise', () => {
  test('a one-time pass signs you in on the same venue, and leaves the address clean', async ({ page }) => {
    const verified: unknown[] = [];
    await page.route(`${API}/auth/v1/verify**`, (r) => {
      verified.push(r.request().postDataJSON());
      return r.fulfill({ json: fakeSession('chef@example.com') });
    });
    await mockVenues(page, [{ ...TEST_VENUE }, { ...SECOND_VENUE }]);
    await page.goto(`/#handoff=${PASS}&venue=${SECOND_VENUE.id}`);

    await expect(page.getByTestId('signed-in-email')).toHaveText('chef@example.com');
    await expect(page.getByTestId('venue-select')).toHaveValue(SECOND_VENUE.id);
    expect(verified[0]).toMatchObject({ token_hash: PASS, type: 'magiclink' });
    expect(page.url()).not.toContain('handoff');
  });

  test('a pass that was already used says so, and you can sign in by email', async ({ page }) => {
    await page.route(`${API}/auth/v1/verify**`, (r) =>
      r.fulfill({ status: 403, json: { code: 'otp_expired', msg: 'Email link is invalid or has expired' } }),
    );
    await page.goto(`/#handoff=${PASS}`);
    await expect(page.getByText("Switching apps didn't sign you in here")).toBeVisible();
    await expect(page.getByTestId('signed-in-email')).toHaveCount(0);
    expect(page.url()).not.toContain('handoff');
  });
});

test.describe('Going to Shakewise', () => {
  test('signed in, the switch asks for a pass and opens Shakewise with it', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    const asked: { auth: string; body: unknown }[] = [];
    await page.route('**/api/switch', (r) => {
      asked.push({ auth: r.request().headers()['authorization'], body: r.request().postDataJSON() });
      return r.fulfill({ json: { url: `https://www.shakewise.app/#handoff=${PASS}&venue=${TEST_VENUE.id}` } });
    });
    await page.route('https://www.shakewise.app/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Shakewise</h1>' }));
    await page.goto('/');
    await expect(page.getByTestId('venue-select')).toHaveValue(TEST_VENUE.id);

    await page.getByTestId('app-switch').click();
    await page.waitForURL(/www\.shakewise\.app/);
    expect(page.url()).toBe(`https://www.shakewise.app/#handoff=${PASS}&venue=${TEST_VENUE.id}`);
    expect(asked[0]).toEqual({ auth: 'Bearer test-access-token', body: { venueId: TEST_VENUE.id } });
  });

  test('if the pass fails, or points anywhere else, Shakewise opens plain (sign in there)', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await page.route('**/api/switch', (r) => r.fulfill({ json: { url: 'https://evil.example/#handoff=x' } }));
    await page.route('https://www.shakewise.app/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Shakewise</h1>' }));
    await page.goto('/');
    await page.getByTestId('app-switch').click();
    await page.waitForURL(/www\.shakewise\.app/);
    expect(page.url()).toBe('https://www.shakewise.app/');
  });

  test('signed out, it is a plain link', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('app-switch')).toHaveAttribute('href', 'https://www.shakewise.app');
  });

  test('the switch API refuses anyone not signed in', async ({ request }) => {
    const none = await request.post('/api/switch', { data: { venueId: TEST_VENUE.id } });
    expect(none.status()).toBe(401);
    const bogus = await request.post('/api/switch', { headers: { Authorization: 'Bearer not-a-session' }, data: {} });
    expect(bogus.status()).toBe(401);
  });
});
