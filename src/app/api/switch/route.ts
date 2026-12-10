import { handoffUrl, SISTER, UUID } from '@/lib/app-switch';
import { errorResponse, getAdminDb } from '@/lib/server/auth';

/**
 * Switch to Shakewise signed in: makes a one-time sign-in pass for whoever sent this request and
 * returns the Shakewise address to open with it. Nothing is emailed, and the pass works once.
 * The destination is fixed (SISTER); the request only chooses which of your venues to open there.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, `Switching to ${SISTER.name} signed in isn't set up yet.`);

  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return errorResponse(401, 'Sign in first, then try again.');
  const { data: who, error: whoError } = await db.auth.getUser(token).catch(() => ({ data: { user: null }, error: true }));
  const email = who.user?.email;
  if (whoError || !email) return errorResponse(401, 'Sign in first, then try again.');

  let venueId: string | null = null;
  try {
    const body = (await req.json()) as { venueId?: unknown };
    venueId = typeof body.venueId === 'string' && UUID.test(body.venueId) ? body.venueId : null;
  } catch {
    venueId = null;
  }

  const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
  const hashed = data?.properties?.hashed_token;
  if (error || !hashed) {
    console.error('App switch: could not make a sign-in pass', error);
    return errorResponse(502, `Couldn't switch you to ${SISTER.name} signed in. Sign in there with your email instead.`);
  }
  return Response.json({ url: handoffUrl(SISTER.url, hashed, venueId) }, { headers: { 'Cache-Control': 'no-store' } });
}
