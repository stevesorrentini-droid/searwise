import { bundleSwitchParams, priceIdFor, venueBilling, type SubRow } from '@/lib/billing';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { venueAccess } from '@/lib/server/pro';
import { getStripe, NOT_SET_UP } from '@/lib/server/stripe';

/**
 * Puts both apps on one plan: a venue's Shakewise Pro (adding Searwise) or Searwise Pro (adding
 * Shakewise) moves to the bundle price on the same subscription, prorated, so nobody pays for two
 * subscriptions. Shakewise's webhook records the change.
 */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  const bundlePrice = priceIdFor('bundle');
  if (!stripe || !db || !bundlePrice) return errorResponse(503, NOT_SET_UP);
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const body = (await req.json().catch(() => null)) as { venueId?: unknown } | null;
  const access = await venueAccess(db, user.id, body?.venueId);
  if (!access) return errorResponse(400, 'Pick a venue first, then try again.');
  // The owner pays for a venue; the people they invited use its plan.
  if (access.role !== 'owner') return errorResponse(403, "Only this venue's owner can upgrade it. Ask them to.");
  const venueId = access.id;

  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', user.id).eq('venue_id', venueId);
  if (error) return errorResponse(502, "Couldn't check your plan. Try again in a minute.");
  const billing = venueBilling((data ?? []) as SubRow[], venueId);
  const subId = (billing.shakewiseOnly ?? billing.searwiseOnly)?.stripe_subscription_id;
  if (!subId) {
    return billing.searwise
      ? errorResponse(409, 'This venue already has both apps.')
      : errorResponse(404, "This venue doesn't have a plan to add to. Start Searwise Pro instead.");
  }

  try {
    const sub = await stripe.subscriptions.retrieve(subId);
    // Only the person who owns the subscription can change it.
    if (sub.metadata?.user_id && sub.metadata.user_id !== user.id) return errorResponse(403, "That subscription isn't yours.");
    const item = sub.items.data[0];
    if (!item) throw new Error('Subscription has no items');
    await stripe.subscriptions.update(subId, bundleSwitchParams(item.id, bundlePrice));
    // Record it now too, so Pro shows at once; the webhook writes the same thing a moment later.
    await db.from('subscriptions').update({ product: 'bundle', price_id: bundlePrice }).eq('stripe_subscription_id', subId);
    return Response.json({ ok: true });
  } catch (err) {
    console.error('Bundle switch failed', err);
    return errorResponse(502, "Couldn't change your plan. Try again in a minute, or use Manage billing.");
  }
}
