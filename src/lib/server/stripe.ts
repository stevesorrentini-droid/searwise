import Stripe from 'stripe';

/**
 * Server-only Stripe. Searwise uses the same Stripe account as Shakewise, and Shakewise's webhook
 * records every subscription (with which app it's for), so Searwise needs no webhook of its own.
 *
 * Secret (Vercel: mark Sensitive; never NEXT_PUBLIC_):
 *   STRIPE_SECRET_KEY          the same key Shakewise uses (sk_test_... until charging for real)
 * Not secret:
 *   STRIPE_SEARWISE_PRICE_ID   price_... Searwise Pro, $49/month
 *   STRIPE_BUNDLE_PRICE_ID     price_... Searwise + Shakewise Pro, $69/month
 */
let stripe: Stripe | null = null;
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  stripe ??= new Stripe(key);
  return stripe;
}

/** Where Stripe sends people back to. NEXT_PUBLIC_SITE_URL wins when set. */
export function siteOrigin(req: Request): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ?? new URL(req.url).origin;
}

export const NOT_SET_UP = "Payments aren't set up yet. Searwise Pro is free during the beta.";

/**
 * Stripe says the saved customer doesn't exist: it was made in a different Stripe mode or sandbox
 * (early test data), or deleted. Checkout then starts with a fresh customer instead of failing.
 */
export function isMissingCustomer(err: unknown): boolean {
  const e = err as { code?: unknown; param?: unknown; raw?: { code?: unknown; param?: unknown } } | null;
  const code = e?.code ?? e?.raw?.code;
  const param = e?.param ?? e?.raw?.param;
  return code === 'resource_missing' && param === 'customer';
}
