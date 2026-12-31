import type { Page, Route } from '@playwright/test';

/**
 * Test helpers, ported from Shakewise. The test server runs against a stand-in Supabase project
 * (playwright.config.ts), and these fakes answer its calls in the browser with page.route, so
 * signed-in flows are tested without a real inbox or database.
 */
export const REF = 'searwise-test';
export const API = `https://${REF}.supabase.co`;

/** Waits until React has hydrated (typing before that can be lost). */
export async function openApp(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
}

export const TEST_USER_ID = '00000000-0000-4000-8000-000000000001';

export const TEST_VENUE = {
  id: '99999999-9999-4999-8999-999999999999',
  // The owner: the signed-in test account, unless a team test says otherwise.
  user_id: TEST_USER_ID,
  name: 'Test Kitchen',
  created_at: '2026-01-01T00:00:00Z',
};

export function fakeSession(email: string) {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: TEST_USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email,
      app_metadata: { provider: 'email' },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
}

/** Puts a signed-in session into the browser (no real inbox), with one venue. */
export async function signInAs(page: Page, email: string) {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${REF}-auth-token`, JSON.stringify(fakeSession(email))],
  );
  await mockVenues(page, [{ ...TEST_VENUE }]);
}

/** Fakes the email-code sign-in: the link request succeeds, and code 123456 signs in. */
export async function mockEmailSignIn(page: Page, email: string) {
  const requests: string[] = [];
  await page.route(`${API}/auth/v1/otp**`, (r) => {
    requests.push(r.request().postDataJSON().email);
    return r.fulfill({ json: {} });
  });
  await page.route(`${API}/auth/v1/verify**`, (r) => {
    const body = r.request().postDataJSON() as { token: string };
    if (body.token !== '123456') {
      return r.fulfill({ status: 403, json: { code: 'otp_expired', msg: 'Token has expired or is invalid' } });
    }
    return r.fulfill({ json: fakeSession(email) });
  });
  await page.route(`${API}/auth/v1/logout**`, (r) => r.fulfill({ status: 204 }));
  await mockVenues(page, [{ ...TEST_VENUE }]);
  return requests;
}

/**
 * A fake venues table. `members` is the signed-in person's memberships in other people's venues
 * (none by default).
 */
export async function mockVenues(page: Page, venues: (typeof TEST_VENUE)[], members: { venue_id: string; role: 'manager' | 'staff' }[] = []) {
  await page.route(`${API}/rest/v1/venue_members**`, (route: Route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: members.map((m) => ({ ...m, user_id: TEST_USER_ID })) }) : route.fulfill({ status: 204 }),
  );
  await page.route(`${API}/rest/v1/venues**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: venues });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { name: string };
      const venue = { ...TEST_VENUE, user_id: TEST_USER_ID, id: `00000000-0000-4000-8000-${String(venues.length + 1).padStart(12, '0')}`, name: body.name };
      venues.push(venue);
      return route.fulfill({ status: 201, json: venue });
    }
    return route.fulfill({ status: 204 });
  });
}

export type Sent = { method: string; url: string; body: unknown };

/**
 * A tiny fake of one table: GET returns `rows`; insert, upsert, update and delete change them.
 * Every write is recorded in the returned list, so a test can check what was sent.
 */
export async function mockTable(
  page: Page,
  table: 'food_ingredients' | 'food_dishes' | 'food_counts' | 'food_deliveries' | 'food_notes' | 'inventory_counts' | 'food_upload_history' | 'food_waste_log' | 'food_temp_logs' | 'shift_handoffs' | 'food_month_totals',
  rows: Record<string, unknown>[],
) {
  const sent: Sent[] = [];
  let next = 1;
  await page.route(`${API}/rest/v1/${table}**`, async (route: Route) => {
    const req = route.request();
    const url = req.url();
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const id = new URL(url).searchParams.get('id')?.replace('eq.', '');
    if (req.method() === 'GET') {
      // One venue's rows when the request asks for one (rows without a venue always match); all of yours for The Pass.
      const venue = new URL(url).searchParams.get('venue_id')?.replace('eq.', '');
      return route.fulfill({ json: venue ? rows.filter((r) => r.venue_id === undefined || r.venue_id === venue) : rows });
    }
    const body = req.postDataJSON();
    sent.push({ method: req.method(), url, body });
    if (req.method() === 'POST') {
      const list = (Array.isArray(body) ? body : [body]) as Record<string, unknown>[];
      const added: Record<string, unknown>[] = [];
      for (const r of list) {
        const existing = rows.find((x) => r.id && x.id === r.id);
        if (existing) {
          // ignoreDuplicates skips it; a plain upsert updates it.
          if (!(req.headers()['prefer'] ?? '').includes('ignore-duplicates')) Object.assign(existing, r);
          continue;
        }
        const row = { id: r.id ?? `00000000-0000-4000-9000-${String(next++).padStart(12, '0')}`, par: null, yield_pct: 1, ...r };
        rows.push(row);
        added.push(row);
      }
      return route.fulfill({ status: 201, json: single ? added[0] ?? list[0] : added });
    }
    if (req.method() === 'PATCH') {
      const row = rows.find((r) => r.id === id);
      if (!row) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' } });
      Object.assign(row, body);
      return route.fulfill({ json: single ? row : [row] });
    }
    if (req.method() === 'DELETE') {
      // id=eq.x, or id=in.(x,y) for several at once.
      const ids = id?.startsWith('in.(') ? id.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')) : [id];
      for (const one of ids) {
        const at = rows.findIndex((r) => r.id === one);
        if (at >= 0) rows.splice(at, 1);
      }
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
  return sent;
}

export const SALMON_ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Salmon, whole',
  category: 'seafood',
  price: 85,
  pack_size: 10,
  pack_unit: 'lb',
  yield_pct: 0.62,
  par: 2,
};
