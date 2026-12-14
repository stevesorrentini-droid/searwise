import { ALL_UNITS, type Unit } from '@/lib/costing';
import { errorResponse, getAdminDb, userDb, userFromRequest } from '@/lib/server/auth';
import { getAnthropic, readVoiceCountWithAI } from '@/lib/server/invoice-ai';
import { hasSearwisePro, PRO_ONLY, teamVenue } from '@/lib/server/pro';
import { cleanVoiceRead, DAILY_VOICE_LIMIT, itemsForPrompt, MAX_TRANSCRIPT, VOICE_LOG_PREFIX, type VoiceItem } from '@/lib/voice-count';

export const maxDuration = 120;

/**
 * Turns a spoken kitchen count (as text from the phone's speech-to-text) into amounts per ingredient.
 * Nothing is saved here: the count sheet is filled in after the cook reviews it. Pro.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Counting by voice isn't set up yet. Count on the sheet for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  let body: { transcript?: unknown; venue?: unknown } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }
  const venueId = await teamVenue(db, user.id, body.venue);
  if (!venueId) return errorResponse(400, "Couldn't tell which venue this count is for. Reload the page and pick your venue.");
  if (!(await hasSearwisePro(db, user.id, venueId))) return errorResponse(402, PRO_ONLY.inventory);

  const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  if (!transcript) return errorResponse(400, 'Say or type the count first.');
  if (transcript.length > MAX_TRANSCRIPT) return errorResponse(413, 'That count is too long for one go. Do the kitchen in sections.');

  // The ingredients come from the database, not the request: only the venue's own list can be matched.
  // Read as the person (their row rules), not with the secret key.
  const asUser = userDb(req);
  if (!asUser) return errorResponse(401, 'Sign in first, then try again.');
  const { data: rows, error } = await asUser.from('food_ingredients').select('id, name, category, area, pack_size, pack_unit').eq('venue_id', venueId);
  if (error) {
    console.error('Voice count: ingredients failed', error.message);
    return errorResponse(500, "Couldn't load your ingredients. Try again.");
  }
  const items: VoiceItem[] = (rows ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: r.category as VoiceItem['category'],
    area: (r.area as VoiceItem['area']) ?? null,
    packSize: Number(r.pack_size),
    packUnit: (ALL_UNITS.includes(r.pack_unit as Unit) ? r.pack_unit : 'each') as Unit,
  }));
  if (items.length === 0) return errorResponse(400, 'Add ingredients first, so the count has something to match.');

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('food_invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${VOICE_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_VOICE_LIMIT) {
    return errorResponse(429, `That's ${DAILY_VOICE_LIMIT} voice counts today, the daily limit. Count on the sheet for now.`);
  }

  try {
    const raw = await readVoiceCountWithAI(ai, transcript, itemsForPrompt(items));
    const lines = cleanVoiceRead(raw, items);
    await db.from('food_invoice_scans').insert({ user_id: user.id, media_type: `${VOICE_LOG_PREFIX}speech`, bytes: transcript.length, line_count: lines.length });
    return Response.json({ lines });
  } catch (err) {
    console.error('Voice count read failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    return errorResponse(502, "Couldn't read that count. Try again, or count on the sheet.");
  }
}
