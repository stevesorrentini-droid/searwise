import { test, expect } from '@playwright/test';
import {
  BUNDLE_EXTRA,
  billingLive,
  bundleSwitchParams,
  buyLabel,
  checkoutParams,
  codeGivesPro,
  givesSearwise,
  planEndsAt,
  planFor,
  priceIdFor,
  productOf,
  trialEndsAt,
  venueBilling,
  type SubRow,
} from '../../src/lib/billing';

const V1 = 'aaaaaaaa-1111-0000-0000-000000000001';
const V2 = 'bbbbbbbb-1111-0000-0000-000000000002';
const row = (o: Partial<SubRow>): SubRow => ({ status: 'active', venue_id: V1, product: null, ...o });

test.describe('Which app a subscription is for', () => {
  test('rows from before Searwise are Shakewise', () => {
    expect(productOf({ product: null })).toBe('shakewise');
    expect(productOf({ product: undefined })).toBe('shakewise');
    expect(productOf({ product: 'searwise' })).toBe('searwise');
    expect(productOf({ product: 'bundle' })).toBe('bundle');
    expect(productOf({ product: 'something else' })).toBe('shakewise');
  });

  test('Searwise Pro comes from a live searwise or bundle subscription', () => {
    expect(givesSearwise({ product: 'searwise', status: 'active' })).toBe(true);
    expect(givesSearwise({ product: 'bundle', status: 'trialing' })).toBe(true);
    expect(givesSearwise({ product: 'bundle', status: 'past_due' })).toBe(true);
    expect(givesSearwise({ product: null, status: 'active' })).toBe(false);
    expect(givesSearwise({ product: 'shakewise', status: 'active' })).toBe(false);
    expect(givesSearwise({ product: 'searwise', status: 'canceled' })).toBe(false);
    expect(givesSearwise({ product: 'searwise', status: 'incomplete' })).toBe(false);
  });
});

test.describe('A venue’s billing', () => {
  test('nothing yet', () => {
    expect(venueBilling([], V1)).toEqual({ searwise: null, shakewiseOnly: null, searwiseOnly: null, hadAny: false });
  });

  test('a Shakewise Pro venue can add Searwise', () => {
    const b = venueBilling([row({})], V1);
    expect(b.searwise).toBeNull();
    expect(b.shakewiseOnly?.venue_id).toBe(V1);
    expect(b.hadAny).toBe(true);
  });

  test('Pro is per venue', () => {
    const rows = [row({ product: 'searwise', venue_id: V2 })];
    expect(venueBilling(rows, V1).searwise).toBeNull();
    expect(venueBilling(rows, V2).searwise?.venue_id).toBe(V2);
    // A cancelled subscription anywhere still uses up the free trial.
    expect(venueBilling([row({ status: 'canceled' })], V2).hadAny).toBe(true);
  });

  test('the bundle counts for Searwise and is not Shakewise-only', () => {
    const b = venueBilling([row({ product: 'bundle' })], V1);
    expect(b.searwise?.product).toBe('bundle');
    expect(b.shakewiseOnly).toBeNull();
    expect(b.searwiseOnly).toBeNull();
  });

  test('a Searwise-only venue can add Shakewise', () => {
    const b = venueBilling([row({ product: 'searwise' })], V1);
    expect(b.searwise?.product).toBe('searwise');
    expect(b.searwiseOnly?.product).toBe('searwise');
  });
});

test.describe('Plans', () => {
  test('everything is free during the beta', () => {
    expect(planFor(false, { searwise: null })).toBe('beta');
  });
  test('after the beta: a subscription or a code', () => {
    expect(planFor(true, { searwise: null })).toBe('free');
    expect(planFor(true, { searwise: row({ product: 'searwise' }) })).toBe('pro');
    expect(planFor(true, { searwise: null }, true)).toBe('pro');
  });
  test('codes run out', () => {
    const now = Date.parse('2027-02-01T00:00:00Z');
    expect(codeGivesPro({ pro_until: '2027-02-02T00:00:00Z' }, now)).toBe(true);
    expect(codeGivesPro({ pro_until: '2027-01-31T00:00:00Z' }, now)).toBe(false);
    expect(codeGivesPro({ pro_until: null }, now)).toBe(false);
    expect(codeGivesPro(null, now)).toBe(false);
  });
  test('billing turns on by switch or by date', () => {
    const jan1 = Date.parse('2027-01-01T05:00:00Z');
    expect(billingLive(jan1, { enabled: undefined, starts: undefined })).toBe(false);
    expect(billingLive(jan1, { enabled: 'true', starts: undefined })).toBe(true);
    expect(billingLive(jan1 - 1, { enabled: undefined, starts: '2027-01-01T05:00:00Z' })).toBe(false);
    expect(billingLive(jan1, { enabled: undefined, starts: '2027-01-01T05:00:00Z' })).toBe(true);
    expect(billingLive(jan1, { enabled: undefined, starts: 'not a date' })).toBe(false);
  });
  test('when a plan ends', () => {
    expect(planEndsAt({ cancel_at: null, cancel_at_period_end: false, current_period_end: '2027-02-01' })).toBeNull();
    expect(planEndsAt({ cancel_at: null, cancel_at_period_end: true, current_period_end: '2027-02-01' })).toBe('2027-02-01');
    expect(planEndsAt({ cancel_at: '2027-01-15', cancel_at_period_end: false, current_period_end: '2027-02-01' })).toBe('2027-01-15');
    expect(trialEndsAt({ status: 'trialing', current_period_end: '2027-01-31' })).toBe('2027-01-31');
    expect(trialEndsAt({ status: 'active', current_period_end: '2027-01-31' })).toBeNull();
  });
  test('prices', () => {
    expect(BUNDLE_EXTRA).toBe(40);
    expect(buyLabel('searwise', true)).toBe('Searwise Pro: 30 days free, then $49/month per venue');
    expect(buyLabel('bundle', false)).toBe('Searwise + Shakewise Pro · $69/month per venue');
  });
});

test.describe('Stripe', () => {
  const base = {
    priceId: 'price_sw',
    userId: 'user-1',
    venueId: V1,
    email: 'chef@example.com',
    existingCustomerId: null,
    hadSubscription: false,
    origin: 'https://www.searwise.app',
  };

  test('a first checkout gets the trial and says which app it is for', () => {
    const p = checkoutParams({ ...base, product: 'searwise' });
    expect(p.mode).toBe('subscription');
    expect(p.line_items).toEqual([{ price: 'price_sw', quantity: 1 }]);
    expect(p.customer_email).toBe('chef@example.com');
    expect(p.customer).toBeUndefined();
    expect(p.subscription_data?.metadata).toEqual({ user_id: 'user-1', venue_id: V1, product: 'searwise' });
    expect(p.subscription_data?.trial_period_days).toBe(30);
    expect(p.payment_method_collection).toBe('always');
    expect(p.success_url).toBe('https://www.searwise.app/?checkout=success');
    expect((p.custom_text?.submit as { message: string } | undefined)?.message).toContain('https://www.searwise.app/terms');
  });

  test('no second trial, and the same Stripe customer', () => {
    const p = checkoutParams({ ...base, product: 'bundle', existingCustomerId: 'cus_1', hadSubscription: true });
    expect(p.customer).toBe('cus_1');
    expect(p.customer_email).toBeUndefined();
    expect(p.subscription_data?.trial_period_days).toBeUndefined();
    expect(p.subscription_data?.metadata?.product).toBe('bundle');
  });

  test('adding Searwise switches the Shakewise subscription to the bundle, prorated', () => {
    expect(bundleSwitchParams('si_1', 'price_bundle')).toEqual({
      items: [{ id: 'si_1', price: 'price_bundle' }],
      proration_behavior: 'create_prorations',
      metadata: { product: 'bundle' },
    });
  });

  test('price ids come from the environment', () => {
    const env = { searwise: 'price_sw', bundle: '' };
    expect(priceIdFor('searwise', env)).toBe('price_sw');
    expect(priceIdFor('bundle', env)).toBeNull();
  });
});
