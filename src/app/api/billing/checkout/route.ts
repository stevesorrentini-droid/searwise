import { checkoutParams, priceIdFor, venueBilling, type SubRow } from '@/lib/billing';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { venueAccess } from '@/lib/server/pro';
import { getStripe, isMissingCustomer, NOT_SET_UP, siteOrigin } from '@/lib/server/stripe';

/** Starts a Stripe Checkout for Searwise Pro or the bundle, for one venue, and returns its URL. */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  if (!stripe || !db) return errorResponse(503, NOT_SET_UP);
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const body = (await req.json().catch(() => null)) as { product?: unknown; venueId?: unknown } | null;
  const product = body?.product === 'bundle' ? 'bundle' : body?.product === 'searwise' ? 'searwise' : null;
  if (!product) return errorResponse(400, 'Pick Searwise Pro or the bundle.');
  const priceId = priceIdFor(product);
  if (!priceId) return errorResponse(503, NOT_SET_UP);
  const access = await venueAccess(db, user.id, body?.venueId);
  if (!access) return errorResponse(400, 'Pick a venue first, then try again.');
  // The owner pays for a venue; the people they invited use its plan.
  if (access.role !== 'owner') return errorResponse(403, "Only this venue's owner can upgrade it. Ask them to.");
  const venueId = access.id;

  // Every subscription this person has had, for either app: Pro is per venue, the trial is once
  // per person, and one Stripe customer pays for all of it.
  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', user.id);
  if (error) return errorResponse(502, "Couldn't check your plan. Try again in a minute.");
  const rows = (data ?? []) as (SubRow & { stripe_customer_id: string })[];
  const billing = venueBilling(rows, venueId);
  if (billing.searwise) return errorResponse(409, 'This venue already has Searwise Pro.');
  if (billing.shakewiseOnly) return errorResponse(409, 'This venue has Shakewise Pro: add Searwise to it instead, so you pay once.');

  const params = (existingCustomerId: string | null | undefined) =>
    checkoutParams({
      product,
      priceId,
      userId: user.id,
      venueId,
      email: user.email,
      existingCustomerId,
      hadSubscription: billing.hadAny,
      origin: siteOrigin(req),
    });
  try {
    const saved = rows.find((r) => r.stripe_customer_id)?.stripe_customer_id;
    let session;
    try {
      session = await stripe.checkout.sessions.create(params(saved));
    } catch (err) {
      // The saved customer is from another Stripe mode or was deleted: start with a fresh one.
      if (!saved || !isMissingCustomer(err)) throw err;
      console.warn('Saved Stripe customer not found; starting checkout with a new one');
      session = await stripe.checkout.sessions.create(params(null));
    }
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return Response.json({ url: session.url });
  } catch (err) {
    console.error('Checkout failed', err);
    return errorResponse(502, "Couldn't open the payment page. Try again in a minute.");
  }
}
