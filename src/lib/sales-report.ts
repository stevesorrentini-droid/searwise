/**
 * POS sales upload (ported from Shakewise): a kitchen's product-mix report (Toast, Square, any POS)
 * read by the AI into "how many of each dish sold", matched to the dishes Searwise knows, for
 * Inventory's variance and food cost %. Pure functions only; the AI call is in
 * src/lib/server/invoice-ai.ts.
 */

/** A dish the report can be matched to. */
export interface ReportDish {
  id: string;
  name: string;
  /** The menu price, for the prompt ("$24.00"), or ''. */
  detail: string;
  /** The menu price as a number (kept for Invoices & sales; not sent to the reader). */
  price?: number | null;
}

export interface SalesReportLine {
  id: string;
  /** As printed on the report. */
  name: string;
  /** Plates sold (never dollars). */
  sold: number;
  /** The matched dish's id, or null when it isn't one of yours (or the AI wasn't sure). */
  match: string | null;
  note: string;
}

/** Dishes sent with a report, at most. */
export const MAX_REPORT_DISHES = 600;
/** Sales reads per account per day. */
export const DAILY_SALES_LIMIT = 10;
export const SALES_LOG_PREFIX = 'sales:';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Only dishes with an id in the right shape, a name, and no repeats. */
export function cleanReportDishes(raw: unknown): ReportDish[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReportDish[] = [];
  for (const d of raw.slice(0, MAX_REPORT_DISHES)) {
    const r = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
    const id = text(r.id, 64);
    const name = text(r.name, 120);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, detail: text(r.detail, 40) });
  }
  return out;
}

/**
 * Never trusts the AI's shape: a match must be one of the dishes it was given, sold must be a whole
 * number of 1 or more (no dollars, no returns), and lines with no name are dropped.
 */
export function cleanSalesRead(raw: unknown, dishes: Pick<ReportDish, 'id'>[]): SalesReportLine[] {
  const ids = new Set(dishes.map((d) => d.id));
  const r = raw && typeof raw === 'object' ? (raw as { lines?: unknown }) : {};
  const lines = Array.isArray(r.lines) ? r.lines : [];
  const out: SalesReportLine[] = [];
  lines.slice(0, 2000).forEach((l, i) => {
    const line = l && typeof l === 'object' ? (l as Record<string, unknown>) : {};
    const name = text(line.name, 120);
    const sold = typeof line.sold === 'number' ? line.sold : Number(line.sold);
    if (!name || !Number.isFinite(sold) || sold < 1 || sold > 1_000_000) return;
    const match = typeof line.match === 'string' && ids.has(line.match) ? line.match : null;
    out.push({ id: `s${i}`, name, sold: Math.round(sold), match, note: text(line.note, 160) });
  });
  return out;
}

/** What goes into "Plates sold": the matched lines, added up per dish. */
export function soldByDish(lines: Pick<SalesReportLine, 'match' | 'sold'>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    if (!l.match || !(l.sold > 0)) continue;
    out[l.match] = (out[l.match] ?? 0) + Math.round(l.sold);
  }
  return out;
}

/** "abc | Seared salmon | $28.00", one per line, for the AI. */
/** What's sent with a report: id, name and price text only. */
export function dishesForRequest(dishes: ReportDish[]): ReportDish[] {
  return dishes.map(({ id, name, detail }) => ({ id, name, detail }));
}

export function dishesForPrompt(dishes: ReportDish[]): string {
  return dishes.map((d) => [d.id, d.name, d.detail].filter(Boolean).join(' | ')).join('\n');
}

/** A report's date as yyyy-mm-dd, or ''. */
export function reportDay(v: unknown): string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}
