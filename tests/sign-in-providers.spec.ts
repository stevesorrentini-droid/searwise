import { test, expect, type Page, type Route } from '@playwright/test';
import { API, mockVenues, openApp, TEST_USER_ID, TEST_VENUE } from './helpers';

/** "Continue with Google": on with the setting (or ?signin=google), gone where Google refuses, and back signed in. */

async function mockGoogle(page: Page, authorize: string[]) {
  await page.route(`${API}/auth/v1/**`, (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/authorize')) {
      authorize.push(`${url.searchParams.get('provider')} → ${url.searchParams.get('redirect_to')}`);
      // Google said yes: back to the site with the session in the address, as Supabase does.
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: TEST_USER_ID, exp, role: 'authenticated' })}.c2lnbmF0dXJl`;
      const back = `${url.searchParams.get('redirect_to')}#access_token=${token}&expires_at=${exp}&expires_in=3600&provider_token=google-token&refresh_token=oauth-refresh&token_type=bearer`;
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    }
    if (url.pathname.endsWith('/user')) {
      return route.fulfill({
        json: { id: TEST_USER_ID, aud: 'authenticated', role: 'authenticated', email: 'chef@gmail.com', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: new Date().toISOString() },
      });
    }
    return route.fulfill({ status: 400, json: { error: 'unexpected call in test' } });
  });
  await mockVenues(page, [{ ...TEST_VENUE }]);
}

test.describe('Continue with Google', () => {
  test('off unless turned on: just the email', async ({ page }) => {
    await mockGoogle(page, []);
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-email')).toBeVisible();
    await expect(page.getByTestId('sign-in-providers')).toHaveCount(0);
  });

  test('one tap to Google and back, signed in, with nothing left in the address', async ({ page }) => {
    const authorize: string[] = [];
    await mockGoogle(page, authorize);
    await openApp(page, '/?signin=google');
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-google')).toHaveText('Continue with Google');
    await page.getByTestId('sign-in-google').click();
    await expect(page.getByTestId('signed-in-email')).toContainText('chef@gmail.com');
    expect(authorize[0]).toMatch(/^google → http:\/\/[^/]+\/$/);
    expect(page.url()).not.toContain('token');
  });
});

test.describe('Continue with Google inside Instagram', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)',
  });

  test('Google is left out (it refuses in app browsers) and says how to get to it', async ({ page }) => {
    await mockGoogle(page, []);
    await openApp(page, '/?signin=google');
    // Instagram's browser opens on the plate cost answer; its sign-in is the one they meet.
    await page.getByTestId('arrival-save-open').click();
    await expect(page.getByTestId('arrival-google')).toHaveCount(0);
    await expect(page.getByTestId('arrival-google-in-app')).toContainText("Google sign-in doesn't work inside Instagram's browser.");
    // Past that screen, the sign-in at the top leaves Google out too.
    await page.getByTestId('arrival-skip').click();
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-google')).toHaveCount(0);
  });
});
