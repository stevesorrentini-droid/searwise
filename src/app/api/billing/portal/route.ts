import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { getStripe, isMissingCustomer, NOT_SET_UP, siteOrigin } from '@/lib/server/stripe';

/** Opens Stripe's billing page: card, invoices, cancel. One customer pays for both apps and every venue. */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  if (!stripe || !db) return errorResponse(503, NOT_SET_UP);
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const { data } = await db.from('subscriptions').select('stripe_customer_id').eq('user_id', user.id).limit(1);
  const customer = (data?.[0] as { stripe_customer_id?: string } | undefined)?.stripe_customer_id;
  if (!customer) return errorResponse(404, "There's no billing account for this email yet.");
  try {
    const portal = await stripe.billingPortal.sessions.create({ customer, return_url: siteOrigin(req) });
    return Response.json({ url: portal.url });
  } catch (err) {
    if (isMissingCustomer(err)) return errorResponse(404, "Couldn't find your billing account in Stripe. Email us and we'll sort it out.");
    console.error('Billing portal failed', err);
    return errorResponse(502, "Couldn't open billing. Try again in a minute.");
  }
}
