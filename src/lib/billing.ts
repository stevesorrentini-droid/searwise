/**
 * Searwise Pro billing rules, shared by the browser and the server. Pure functions only (Stripe
 * types only), so they're unit-tested.
 *
 * Searwise and Shakewise share one login, one Stripe account and one subscriptions table. Each
 * subscription row says which app it's for (`product`, set in Stripe's metadata at checkout and
 * copied by the Stripe webhook that Shakewise runs):
 *   searwise   Searwise Pro, $49/month per venue
 *   shakewise  Shakewise Pro, $29/month per venue (rows from before Searwise have no product)
 *   bundle     both apps, $69/month per venue
 * Pro is per venue. Searwise Pro is a live searwise or bundle subscription for the open venue, or
 * an unexpired Pro code (codes cover both apps). During the beta everything is free.
 */
import type Stripe from 'stripe';

export type Product = 'searwise' | 'shakewise' | 'bundle';

export const PRICES: Record<Product, { label: string; monthly: number; name: string }> = {
  searwise: { label: '$49/month per venue', monthly: 49, name: 'Searwise Pro' },
  shakewise: { label: '$29/month per venue', monthly: 29, name: 'Shakewise Pro' },
  bundle: { label: '$69/month per venue', monthly: 69, name: 'Searwise + Shakewise Pro' },
};

/** Days of Pro free before the first charge. A card is taken at the start; cancel anytime before. */
export const PRO_TRIAL_DAYS = 30;

/** The free beta ends, and billing starts, at midnight Eastern on December 14, 2026 (as for Shakewise; moved up from January 1). */
export const BETA_ENDS_AT = '2026-12-14T05:00:00Z';
export const BETA_ENDS_SHORT = 'Dec 14';

export const TRIAL_NOTE = `Card needed to start. You won't be charged for ${PRO_TRIAL_DAYS} days, and you can cancel anytime before then.`;

/** What Searwise Pro adds. Costing, yield tests, sub-recipes, the menu check-up and the food matrix stay free. */
export const PRO_FEATURES = ['Invoice scanning', 'Inventory: counts, order lists, variance, uploads and downloads'];

/** What's free, for the pricing cards and table, in the words the Terms use (keep the two in step). */
export const FREE_FEATURES = [
  'Plate and recipe costing, with sub-recipes and yield tests',
  'Price the menu to your target food cost %',
  'Menu check-up (with a PDF or Excel download), the allergen food matrix and recipe cards',
  'Prep lists, prep labels and temperature logs (free account)',
];

/** What Pro adds, for the pricing cards and table (the same things PRO_FEATURES names, spelled out). */
export const PRO_PLAN_FEATURES = [
  'Invoice scanning: each line read into your ingredient prices, with price-rise alerts',
  'Inventory counts by voice or by hand, with pars and order lists by vendor',
  'POS sales reports and variance: what was used against what the plates sold',
  'Food cost % by month, the waste log and past months from your own sheet',
  'Counts downloaded as Excel or PDF, and uploaded from Excel, Google Sheets or a photo',
];

/** The monthly number alone, for price tags ("$49"). */
export const PRO_PRICE = `$${PRICES.searwise.monthly}`;

// ---------- Is billing on? ----------

/** Turn payments on with NEXT_PUBLIC_BILLING_ENABLED=true, or at NEXT_PUBLIC_BILLING_STARTS (an ISO time). */
export function billingStartsAt(value = process.env.NEXT_PUBLIC_BILLING_STARTS): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

export function billingLive(now = Date.now(), env = { enabled: process.env.NEXT_PUBLIC_BILLING_ENABLED, starts: process.env.NEXT_PUBLIC_BILLING_STARTS }): boolean {
  if (env.enabled === 'true') return true;
  const at = billingStartsAt(env.starts);
  return at !== null && now >= at;
}

/** Try the paid flow in your own browser before it's on for everyone: ?billing=preview (and ?billing=off). */
export const BILLING_PREVIEW_KEY = 'searwise.billing-preview';

export function billingTurnedOn(): boolean {
  if (billingLive()) return true;
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(BILLING_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

export function applyBillingPreviewParam(search: string): void {
  const value = new URLSearchParams(search).get('billing');
  try {
    if (value === 'preview') window.localStorage.setItem(BILLING_PREVIEW_KEY, '1');
    if (value === 'off') window.localStorage.removeItem(BILLING_PREVIEW_KEY);
  } catch {
    // Storage blocked: the preview stays off.
  }
}

// ---------- Plans ----------

/** Stripe statuses that keep Pro on. past_due: a card failed and Stripe is retrying. */
const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']);

export function isProStatus(status: string | null | undefined): boolean {
  return !!status && PRO_STATUSES.has(status);
}

export interface SubRow {
  status: string;
  venue_id?: string | null;
  product?: string | null;
  stripe_subscription_id?: string;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean;
  cancel_at?: string | null;
}

/** Which app a subscription is for. No product: from before Searwise, so Shakewise. */
export function productOf(row: Pick<SubRow, 'product'>): Product {
  return row.product === 'searwise' || row.product === 'bundle' ? row.product : 'shakewise';
}

export function givesSearwise(row: Pick<SubRow, 'product' | 'status'>): boolean {
  return isProStatus(row.status) && productOf(row) !== 'shakewise';
}

export interface VenueBilling {
  /** The live subscription that gives this venue Searwise Pro, if any. */
  searwise: SubRow | null;
  /** A live Shakewise-only subscription on this venue: it can become the bundle instead of a second subscription. */
  shakewiseOnly: SubRow | null;
  /** A live Searwise-only subscription on this venue: Shakewise can be added to it the same way. */
  searwiseOnly: SubRow | null;
  /** Has this person ever had a subscription (for either app)? The free trial is once per person. */
  hadAny: boolean;
}

export function venueBilling(rows: SubRow[], venueId: string | null): VenueBilling {
  const here = rows.filter((r) => r.venue_id === venueId);
  return {
    searwise: here.find(givesSearwise) ?? null,
    shakewiseOnly: here.find((r) => isProStatus(r.status) && productOf(r) === 'shakewise') ?? null,
    searwiseOnly: here.find((r) => isProStatus(r.status) && productOf(r) === 'searwise') ?? null,
    hadAny: rows.length > 0,
  };
}

export type Plan = 'beta' | 'free' | 'pro';

export function planFor(billingOn: boolean, billing: Pick<VenueBilling, 'searwise'>, codeActive = false): Plan {
  if (!billingOn) return 'beta';
  return billing.searwise || codeActive ? 'pro' : 'free';
}

/** Does a Pro code row still give Pro? (Codes are added in Shakewise and cover both apps.) */
export function codeGivesPro(row: { pro_until?: string | null } | null | undefined, now = Date.now()): boolean {
  if (!row?.pro_until) return false;
  const until = Date.parse(row.pro_until);
  return !Number.isNaN(until) && until > now;
}

/** When a cancelled plan stops, or null if it renews. */
export function planEndsAt(sub: Pick<SubRow, 'cancel_at' | 'cancel_at_period_end' | 'current_period_end'>): string | null {
  if (sub.cancel_at) return sub.cancel_at;
  if (sub.cancel_at_period_end) return sub.current_period_end ?? null;
  return null;
}

export function trialEndsAt(sub: Pick<SubRow, 'status' | 'current_period_end'>): string | null {
  return sub.status === 'trialing' ? (sub.current_period_end ?? null) : null;
}

/** "Start 30-day free trial · then $49/month per venue" or "Searwise Pro · $49/month per venue". */
export function buyLabel(product: 'searwise' | 'bundle', trial: boolean): string {
  const p = PRICES[product];
  return trial ? `${p.name}: ${PRO_TRIAL_DAYS} days free, then ${p.label}` : `${p.name} · ${p.label}`;
}

/** What adding Searwise to a Shakewise Pro venue costs on top, per month. */
export const BUNDLE_EXTRA = PRICES.bundle.monthly - PRICES.shakewise.monthly;

// ---------- Stripe ----------

/**
 * A Stripe Checkout for Searwise Pro or the bundle. With a trial the card is still taken up front,
 * and if it's missing when the trial ends the subscription cancels rather than running unpaid.
 * The product goes in the subscription's metadata, so the webhook records which app it's for.
 */
export function checkoutParams(o: {
  product: 'searwise' | 'bundle';
  priceId: string;
  userId: string;
  venueId: string;
  email: string | null | undefined;
  existingCustomerId: string | null | undefined;
  hadSubscription: boolean;
  origin: string;
}): Stripe.Checkout.SessionCreateParams {
  const trial = !o.hadSubscription;
  return {
    mode: 'subscription',
    line_items: [{ price: o.priceId, quantity: 1 }],
    client_reference_id: o.userId,
    ...(o.existingCustomerId ? { customer: o.existingCustomerId } : o.email ? { customer_email: o.email } : {}),
    payment_method_collection: 'always',
    subscription_data: {
      metadata: { user_id: o.userId, venue_id: o.venueId, product: o.product },
      ...(trial ? { trial_period_days: PRO_TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}),
    },
    allow_promotion_codes: true,
    custom_text: { submit: { message: `By starting ${PRICES[o.product].name} you agree to the Terms at ${o.origin}/terms. Cancel anytime with Manage billing.` } },
    success_url: `${o.origin}/?checkout=success`,
    cancel_url: `${o.origin}/?checkout=cancelled`,
  };
}

/**
 * Turns a one-app subscription (Shakewise Pro, or Searwise Pro) into the bundle: the same subscription, the bundle's price,
 * prorated, so the venue never pays for Shakewise twice. On a trial, nothing is charged until it ends.
 */
export function bundleSwitchParams(itemId: string, bundlePriceId: string): Stripe.SubscriptionUpdateParams {
  return {
    items: [{ id: itemId, price: bundlePriceId }],
    proration_behavior: 'create_prorations',
    metadata: { product: 'bundle' },
  };
}

/** Which price a product is sold at, from the environment (price ids aren't secret). */
export function priceIdFor(product: 'searwise' | 'bundle', env = { searwise: process.env.STRIPE_SEARWISE_PRICE_ID, bundle: process.env.STRIPE_BUNDLE_PRICE_ID }): string | null {
  return env[product] || null;
}
