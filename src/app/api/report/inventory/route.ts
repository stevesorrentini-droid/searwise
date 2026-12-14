import { closestCount } from '@/lib/combined-report';
import { listDishes } from '@/lib/dishes';
import { listIngredients } from '@/lib/ingredients';
import { previousCount } from '@/lib/inventory';
import { listCounts } from '@/lib/inventory-db';
import { inventoryReport, inventoryTotals } from '@/lib/inventory-export';
import { getAdminDb, userDb, userFromRequest } from '@/lib/server/auth';
import { hasSearwisePro, PRO_ONLY, teamVenue } from '@/lib/server/pro';
import { corsHeaders } from '@/lib/server/sister-cors';

function reply(req: Request, status: number, body: unknown): Response {
  return Response.json(body, { status, headers: corsHeaders(req) });
}

export function OPTIONS(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

/**
 * The kitchen's count report for one venue, for Shakewise's "Bar and kitchen" download: the count
 * closest to ?near= (the bar's count date), with its headline numbers. Read only, signed in, the
 * venue's owner, and Searwise Pro (free during the beta).
 */
export async function GET(req: Request) {
  const db = getAdminDb();
  if (!db) return reply(req, 503, { error: "The kitchen report isn't available right now." });
  const user = await userFromRequest(req, db);
  if (!user) return reply(req, 401, { error: 'Sign in first, then try again.' });

  const params = new URL(req.url).searchParams;
  const venueId = await teamVenue(db, user.id, params.get('venue') ?? req.headers.get('x-shakewise-venue'));
  if (!venueId) return reply(req, 404, { error: 'No kitchen counts for this venue in Searwise.' });
  if (!(await hasSearwisePro(db, user.id, venueId))) return reply(req, 402, { error: PRO_ONLY.inventory });

  // Read as the person (their row rules), not with the secret key.
  const asUser = userDb(req);
  if (!asUser) return reply(req, 401, { error: 'Sign in first, then try again.' });
  try {
    const [counts, ingredients, dishes, venue] = await Promise.all([
      listCounts(asUser, venueId),
      listIngredients(asUser, venueId),
      listDishes(asUser, venueId),
      asUser.from('venues').select('name').eq('id', venueId).limit(1),
    ]);
    const near = params.get('near');
    const count = near && !Number.isNaN(Date.parse(near)) ? closestCount(counts, near) : (counts[0] ?? null);
    if (!count) return reply(req, 404, { error: 'No kitchen counts for this venue in Searwise.' });
    const previous = previousCount(counts, count);
    const name = String((venue.data?.[0] as { name?: string } | undefined)?.name ?? '');
    return reply(req, 200, { report: inventoryReport(count, previous, ingredients, dishes, name), totals: inventoryTotals(count, previous, ingredients, dishes) });
  } catch (err) {
    console.error('Kitchen report failed', err);
    return reply(req, 502, { error: "Couldn't load the kitchen count. Try again in a minute." });
  }
}
