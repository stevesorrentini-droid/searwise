import { parseSheetsLink, sheetsCsvUrl } from '@/lib/inventory-import';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { hasSearwisePro, PRO_ONLY, teamVenue } from '@/lib/server/pro';

export const maxDuration = 30;

const MAX_CSV_BYTES = 5 * 1024 * 1024;

const NOT_SHARED =
  "Google wouldn't share that sheet. In Google Sheets, click Share, set General access to \"Anyone with the link\" (Viewer), then paste the link again.";

/**
 * Fetches a Google Sheet's tab as CSV text, for a link shared as "Anyone with the link". Only
 * docs.google.com sheet links are fetched (the URL is rebuilt from the sheet id, never taken as
 * given), and only for signed-in users, so this can't be used to fetch anything else.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, "Google Sheets links aren't set up yet. Download the sheet as .xlsx and upload that.");
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const body = (await req.json().catch(() => null)) as { link?: unknown; venueId?: unknown } | null;
  if (!(await hasSearwisePro(db, user.id, await teamVenue(db, user.id, body?.venueId)))) return errorResponse(402, PRO_ONLY.inventory);
  const sheet = typeof body?.link === 'string' ? parseSheetsLink(body.link) : null;
  if (!sheet) return errorResponse(400, 'Paste the link from your browser’s address bar while the sheet is open (it starts with https://docs.google.com/spreadsheets/).');

  let res: Response;
  try {
    res = await fetch(sheetsCsvUrl(sheet), { redirect: 'follow', headers: { Accept: 'text/csv' }, signal: AbortSignal.timeout(20_000) });
  } catch {
    return errorResponse(502, "Couldn't reach Google Sheets. Try again, or download the sheet as .xlsx and upload that.");
  }
  if (res.status === 404) return errorResponse(404, 'That sheet was not found. Check the link, or that it was not deleted.');
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.includes('text/csv')) return errorResponse(403, NOT_SHARED);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_CSV_BYTES) return errorResponse(413, 'That sheet is too big. Copy the inventory into its own tab, then link that tab.');
  const text = await res.text();
  if (text.length > MAX_CSV_BYTES) return errorResponse(413, 'That sheet is too big. Copy the inventory into its own tab, then link that tab.');
  return Response.json({ csv: text, tab: sheet.gid });
}
