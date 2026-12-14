import { INVOICE_TYPES, MAX_INVOICE_BYTES, type InvoiceMediaType } from '@/lib/invoice';
import { cleanPastDate, inBatches, mergeReads, splitIntoParts } from '@/lib/read-parts';
import { cleanReportDishes, cleanSalesRead, DAILY_SALES_LIMIT, dishesForPrompt, SALES_LOG_PREFIX } from '@/lib/sales-report';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import { getAnthropic, readSalesWithAI, type SalesInput } from '@/lib/server/invoice-ai';
import { hasSearwisePro, PRO_ONLY, teamVenue } from '@/lib/server/pro';
import { takeUpload } from '@/lib/server/uploads';

// Long reports are read in parts side by side; a PDF in one go.
export const maxDuration = 300;

const PARALLEL_PARTS = 6;
/** Spreadsheet text read at most (a long product mix runs to a few thousand rows). */
const MAX_REPORT_TEXT = 1_500_000;

/**
 * Reads a POS sales report (product mix) and matches its items to the kitchen's dishes, for
 * Inventory variance and food cost %. Nothing is saved here: plates sold are filled in after you
 * check every match. Searwise Pro (ported from Shakewise's /api/sales/read).
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Reading sales reports isn't set up yet. Type the plates sold in for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    form = null;
  }
  if (!(await hasSearwisePro(db, user.id, await teamVenue(db, user.id, form?.get('venue'))))) return errorResponse(402, PRO_ONLY.inventory);
  let dishes;
  try {
    dishes = cleanReportDishes(JSON.parse(String(form?.get('dishes') ?? '[]')));
  } catch {
    dishes = cleanReportDishes([]);
  }
  if (dishes.length === 0) return errorResponse(400, 'Save your dishes first, so the report has something to match.');

  const file = form?.get('file');
  const text = form?.get('text');
  // A PDF or photo over 4 MB was put in Storage by the browser first (lib/uploads.ts).
  const upload = form?.get('upload');
  let input: SalesInput;
  let bytes: number;
  if (file instanceof File) {
    if (!(INVOICE_TYPES as readonly string[]).includes(file.type)) return errorResponse(415, 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo.');
    if (file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Export the report as Excel or CSV instead.');
    input = { kind: 'file', base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mediaType: file.type as InvoiceMediaType };
    bytes = file.size;
  } else if (typeof upload === 'string' && upload) {
    const taken = await takeUpload(req, user.id, upload);
    if ('error' in taken) return errorResponse(taken.status, taken.error);
    input = { kind: 'file', base64: taken.base64, mediaType: taken.mediaType };
    bytes = taken.bytes;
  } else if (typeof text === 'string' && text.trim()) {
    if (text.length > MAX_REPORT_TEXT) return errorResponse(413, 'That report is too big. Export just the food, or a shorter date range.');
    input = { kind: 'text', text };
    bytes = text.length;
  } else {
    return errorResponse(400, 'Choose your sales report: Excel, CSV, PDF or a photo.');
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('food_invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${SALES_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_SALES_LIMIT) return errorResponse(429, `That's ${DAILY_SALES_LIMIT} sales reports today, the daily limit. Try again tomorrow.`);

  const list = dishesForPrompt(dishes);
  try {
    let raw: unknown;
    let reads: unknown[];
    if (input.kind === 'file') {
      raw = await readSalesWithAI(ai, input, list, 16000);
      reads = [raw];
    } else {
      const { parts } = splitIntoParts(input.text);
      if (parts.length === 0) return errorResponse(422, 'That report looks empty.');
      const results = await inBatches(
        parts.map((part) => () => readSalesWithAI(ai, { kind: 'text', text: part }, list).catch((err: unknown) => ({ failed: err }))),
        PARALLEL_PARTS,
      );
      reads = results.filter((r) => !(r && typeof r === 'object' && 'failed' in r));
      if (reads.length === 0) throw (results[0] as { failed: unknown }).failed;
      raw = mergeReads(reads);
    }
    const lines = cleanSalesRead(raw, dishes);
    const { from, to } = reportDates(reads);
    await db.from('food_invoice_scans').insert({
      user_id: user.id,
      media_type: `${SALES_LOG_PREFIX}${input.kind === 'file' ? input.mediaType : 'sheet'}`.slice(0, 60),
      bytes,
      line_count: lines.length,
    });
    // The dates it covers, so the report can go on the count that closes that period.
    return Response.json({ lines, from, to });
  } catch (err) {
    console.error('Sales report read failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    if (err instanceof Error && err.message.startsWith('The invoice was too long')) {
      return errorResponse(502, 'That PDF is too long to read at once. Export the report as Excel or CSV instead.');
    }
    return errorResponse(502, "Couldn't read that report. Try the Excel or CSV export, or type the plates sold in.");
  }
}

/** The report's dates: from the first read (or part) that has them, kept only if real and in order. */
function reportDates(reads: unknown[]): { from: string; to: string } {
  for (const r of reads) {
    const x = r && typeof r === 'object' ? (r as { from?: unknown; to?: unknown }) : {};
    const from = cleanPastDate(x.from);
    const to = cleanPastDate(x.to) || from;
    if (from && to >= from) return { from, to };
    if (to && !from) return { from: to, to };
  }
  return { from: '', to: '' };
}
