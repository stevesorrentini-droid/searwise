import { MAX_AI_TEXT } from '@/lib/inventory-import';
import { MAX_INVOICE_BYTES } from '@/lib/invoice';
import { takeUpload } from '@/lib/server/uploads';
import { inBatches, splitIntoParts } from '@/lib/read-parts';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { getAnthropic } from '@/lib/server/invoice-ai';
import { readInventoryWithAI, type InventorySource } from '@/lib/server/inventory-ai';
import { hasSearwisePro, PRO_ONLY, teamVenue } from '@/lib/server/pro';

// A few hundred rows can take a couple of minutes to read.
export const maxDuration = 300;

/** AI reads per account per day, shared with invoice scans (the same log table). */
const DAILY_READ_LIMIT = 30;
/** Parts of a long sheet read at once. */
const PARALLEL_PARTS = 6;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Reads an old inventory with AI: a PDF or photo, or a spreadsheet's CSV text that Searwise
 * couldn't map on its own. Returns the raw rows for review; nothing is saved here.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Reading PDFs isn't set up yet. Use an Excel or CSV file for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return errorResponse(400, 'Choose a file to read.');
  }
  if (!(await hasSearwisePro(db, user.id, await teamVenue(db, user.id, form.get('venue'))))) return errorResponse(402, PRO_ONLY.inventory);
  const file = form.get('file');
  const text = form.get('text');
  // A PDF or photo over 4 MB was put in Storage by the browser first (lib/uploads.ts).
  const upload = form.get('upload');
  let source: InventorySource;
  let mediaType: string;
  let bytes: number;
  if (typeof text === 'string' && text.trim()) {
    if (text.length > MAX_AI_TEXT) return errorResponse(413, 'That sheet is too big to read at once. Split it into a few smaller files.');
    const name = form.get('name');
    source = { kind: 'text', text, fileName: typeof name === 'string' ? name : 'inventory' };
    mediaType = 'inventory:text/csv';
    bytes = text.length;
  } else if (file instanceof File) {
    if (!(FILE_TYPES as readonly string[]).includes(file.type)) return errorResponse(415, 'Use a PDF, a photo (JPG or PNG), an Excel file or a CSV.');
    if (file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Try a smaller PDF, or one page at a time.');
    source = { kind: 'file', base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mediaType: file.type as (typeof FILE_TYPES)[number] };
    mediaType = `inventory:${file.type}`;
    bytes = file.size;
  } else if (typeof upload === 'string' && upload) {
    const taken = await takeUpload(req, user.id, upload);
    if ('error' in taken) return errorResponse(taken.status, taken.error);
    source = { kind: 'file', base64: taken.base64, mediaType: taken.mediaType };
    mediaType = `inventory:${taken.mediaType}`;
    bytes = taken.bytes;
  } else {
    return errorResponse(400, 'Choose a file to read.');
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db
    .from('food_invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    // Voice counts have their own daily limit.
    .not('media_type', 'like', 'voice:%')
    .gte('created_at', since);
  if (countError) {
    console.error('Read count failed', countError);
    return errorResponse(503, "Reading PDFs isn't set up yet. Use an Excel or CSV file for now.");
  }
  if ((count ?? 0) >= DAILY_READ_LIMIT) {
    return errorResponse(429, `That's ${DAILY_READ_LIMIT} AI reads today (invoices and inventories together), the daily limit. Try again tomorrow, or use an Excel or CSV file.`);
  }

  try {
    let raw: unknown;
    if (source.kind === 'text') {
      // A long sheet is read in parts side by side (each part keeps its headings), then put back together.
      const textSource = source;
      const { parts } = splitIntoParts(textSource.text);
      if (parts.length <= 1) raw = await readInventoryWithAI(ai, textSource);
      else {
        const results = await inBatches(
          parts.map((text) => () => readInventoryWithAI(ai, { ...textSource, text }).catch((err: unknown) => ({ failed: err }))),
          PARALLEL_PARTS,
        );
        const read = results.filter((r) => !(r && typeof r === 'object' && 'failed' in r)) as { inventory_date?: unknown; rows?: unknown[] }[];
        if (read.length === 0) throw (results[0] as { failed: unknown }).failed;
        raw = { inventory_date: read.find((r) => r.inventory_date)?.inventory_date ?? '', rows: read.flatMap((r) => (Array.isArray(r.rows) ? r.rows : [])) };
      }
    } else raw = await readInventoryWithAI(ai, source);
    const rows = raw && typeof raw === 'object' && Array.isArray((raw as { rows?: unknown }).rows) ? (raw as { rows: unknown[] }).rows : [];
    await db.from('food_invoice_scans').insert({ user_id: user.id, media_type: mediaType, bytes, line_count: rows.length });
    return Response.json(raw);
  } catch (err) {
    console.error('Inventory read failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    if (err instanceof Error && err.message.startsWith('The inventory was too long')) {
      return errorResponse(502, 'That inventory is too long to read at once. Try one page or one area at a time.');
    }
    return errorResponse(502, "Couldn't read that inventory. Try the original PDF or a clearer photo, or export it to Excel or CSV.");
  }
}
