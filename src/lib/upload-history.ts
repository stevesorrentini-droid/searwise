/**
 * Invoices & sales (ported from Shakewise): a record of each invoice saved and each sales report
 * used, looked at by week, month, quarter or year. Dates here are calendar days (yyyy-mm-dd), so a
 * report never moves to another week because of a time zone. The table is food_upload_history
 * (supabase/010_food_upload_history.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bucketLabel } from './food-cost';

function friendlyDbError(message: string): string {
  if (/relation .* does not exist|could not find the table|schema cache/i.test(message)) return 'Invoices & sales is being switched on. Try again in a few minutes.';
  if (/row-level security|permission denied/i.test(message)) return "You can't do that in this venue.";
  return message;
}

export type UploadKind = 'invoice' | 'sales';
export type HistoryGrain = 'week' | 'month' | 'quarter' | 'year';
export const HISTORY_GRAINS: { key: HistoryGrain; label: string }[] = [
  { key: 'week', label: 'Weekly' },
  { key: 'month', label: 'Monthly' },
  { key: 'quarter', label: 'Quarterly' },
  { key: 'year', label: 'Yearly' },
];

/** One line of an invoice (quantity × price) or of a sales report (sold × menu price). */
export interface UploadLine {
  name: string;
  quantity: number;
  /** Price each: the invoice price, or the dish's menu price when the report was used. */
  price: number | null;
  /** quantity × price, or null when there's no price. */
  amount: number | null;
}

export interface UploadRecord {
  id: string;
  kind: UploadKind;
  /** yyyy-mm-dd: the day it's filed under: the invoice's printed date (else its upload day), or the last day a sales report covers. */
  docDate: string;
  /** yyyy-mm-dd: the date printed on an invoice, or null when none was read (or it wasn't kept). */
  invoiceDate: string | null;
  /** yyyy-mm-dd: a sales report's first day, or null. */
  dateFrom: string | null;
  vendor: string;
  fileName: string;
  total: number;
  quantity: number;
  lines: UploadLine[];
  /** When it was uploaded (saved). */
  createdAt: string;
  userId: string | null;
  /**
   * Where it came from: filed when it was uploaded, or read back from before the tab existed
   * (an invoice from the deliveries it logged, a sales report from the count it went on; priced now).
   */
  source: 'upload' | 'deliveries' | 'count';
}

export type NewUpload = Omit<UploadRecord, 'id' | 'createdAt' | 'userId' | 'source'>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Today as yyyy-mm-dd, in this browser's time zone. */
export function dayOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function realDay(y: number, m: number, d: number): string {
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d || y < 2000) return '';
  return dayOf(date);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * The date printed on an invoice, as yyyy-mm-dd: "2026-11-30", "11/30/2026", "11/30/26",
 * "Nov 30, 2026", "30 Nov 2026". '' when it can't be read or is in the future (a typo).
 */
export function invoiceDay(text: string, today: Date = new Date()): string {
  const t = text.trim().toLowerCase();
  let day = '';
  let m: RegExpMatchArray | null;
  if ((m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) day = realDay(+m[1], +m[2], +m[3]);
  else if ((m = t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    day = realDay(y, +m[1], +m[2]); // US order, as on US invoices
  } else if ((m = t.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/)) && MONTHS.includes(m[1])) {
    day = realDay(+m[3], MONTHS.indexOf(m[1]) + 1, +m[2]);
  } else if ((m = t.match(/(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/)) && MONTHS.includes(m[2])) {
    day = realDay(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]);
  }
  if (day && day > dayOf(today)) return '';
  return day;
}

/** What gets kept from a saved invoice: its lines with quantity × price, and the total. */
export function invoiceUpload(
  invoice: { vendor: string; invoiceDate: string },
  lines: { name: string; quantity: number | null; cost: number | null }[],
  fileName = '',
  today: Date = new Date(),
): NewUpload {
  const kept: UploadLine[] = lines.map((l) => {
    const quantity = l.quantity !== null && l.quantity > 0 ? l.quantity : 0;
    const price = l.cost !== null && l.cost >= 0 ? l.cost : null;
    // No quantity on the line: its price is kept, but it adds nothing to the total.
    return { name: l.name.slice(0, 200), quantity, price, amount: price === null || quantity === 0 ? null : round2(quantity * price) };
  });
  const printed = invoiceDay(invoice.invoiceDate, today) || null;
  return {
    kind: 'invoice',
    docDate: printed ?? dayOf(today),
    invoiceDate: printed,
    dateFrom: null,
    vendor: invoice.vendor.slice(0, 120),
    fileName: fileName.slice(0, 200),
    total: round2(kept.reduce((s, l) => s + (l.amount ?? 0), 0)),
    quantity: kept.reduce((s, l) => s + l.quantity, 0),
    lines: kept,
  };
}

/** What gets kept from a sales report: plates sold × menu price, filed under the report's last day. */
export function salesUpload(
  sold: Record<string, number>,
  drinks: { id: string; name: string; price?: number | null }[],
  dates: { from: string; to: string },
  fileName = '',
  today: Date = new Date(),
): NewUpload {
  const byKey = new Map(drinks.map((d) => [d.id, d]));
  const lines: UploadLine[] = Object.entries(sold)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => {
      const d = byKey.get(key);
      const price = d?.price ?? null;
      return { name: (d?.name ?? key).slice(0, 200), quantity: n, price, amount: price === null ? null : round2(n * price) };
    })
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0) || b.quantity - a.quantity);
  const to = dates.to || dates.from || dayOf(today);
  const from = dates.from && dates.from <= to ? dates.from : null;
  return {
    kind: 'sales',
    docDate: to,
    invoiceDate: null,
    dateFrom: from,
    vendor: '',
    fileName: fileName.slice(0, 200),
    total: round2(lines.reduce((s, l) => s + (l.amount ?? 0), 0)),
    quantity: lines.reduce((s, l) => s + l.quantity, 0),
    lines,
  };
}

// ---------- Periods ----------

/** The week (starting Monday), month, quarter or year a day falls in. */
export function historyBucket(day: string, grain: HistoryGrain): string {
  const [y, m, d] = day.split('-').map(Number);
  if (grain === 'year') return String(y);
  if (grain === 'quarter') return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  if (grain === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `W${dayOf(date)}`;
}

/** "Week of Nov 30, 2026", "Nov 2026", "Q4 2026", "2026" */
export function historyLabel(key: string): string {
  if (key.startsWith('W')) {
    const [y, m, d] = key.slice(1).split('-').map(Number);
    return `Week of ${new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }
  return bucketLabel(key);
}

export interface HistoryBucket {
  key: string;
  label: string;
  invoices: UploadRecord[];
  sales: UploadRecord[];
  /** What the invoices cost. */
  spent: number;
  /** What the sales reports' plates sold for. */
  sold: number;
}

/** The uploads grouped by period, newest period first, newest upload first inside each. */
export function groupUploads(uploads: UploadRecord[], grain: HistoryGrain): HistoryBucket[] {
  const map = new Map<string, HistoryBucket>();
  const sorted = [...uploads].sort((a, b) => b.docDate.localeCompare(a.docDate) || b.createdAt.localeCompare(a.createdAt));
  for (const u of sorted) {
    const key = historyBucket(u.docDate, grain);
    let b = map.get(key);
    if (!b) map.set(key, (b = { key, label: historyLabel(key), invoices: [], sales: [], spent: 0, sold: 0 }));
    if (u.kind === 'invoice') {
      b.invoices.push(u);
      b.spent = round2(b.spent + u.total);
    } else {
      b.sales.push(u);
      b.sold = round2(b.sold + u.total);
    }
  }
  // Week keys sort by their Monday; the others sort as text.
  return [...map.values()].sort((a, b) => b.key.replace(/^W/, '').localeCompare(a.key.replace(/^W/, '')));
}

/** "Nov 28, 2026" for a yyyy-mm-dd day. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** When it was uploaded, in this browser's time zone: "Dec 14, 2026, 2:58 PM". */
export function uploadedLabel(createdAt: string): string {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The date printed on an invoice, or why there isn't one. */
export function invoiceDateLabel(u: Pick<UploadRecord, 'invoiceDate' | 'source'>): string {
  if (u.invoiceDate) return dayLabel(u.invoiceDate);
  return u.source === 'deliveries' ? 'not kept' : 'none read';
}

/** "Nov 15 – 30, 2026" or "Nov 30, 2026" */
export function uploadDates(u: Pick<UploadRecord, 'docDate' | 'dateFrom'>): string {
  const fmt = (day: string, year: boolean) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  };
  if (!u.dateFrom || u.dateFrom === u.docDate) return fmt(u.docDate, true);
  return `${fmt(u.dateFrom, u.dateFrom.slice(0, 4) !== u.docDate.slice(0, 4))} – ${fmt(u.docDate, true)}`;
}

// ---------- Database ----------

function sourceOf(key: unknown): UploadRecord['source'] {
  if (typeof key !== 'string') return 'upload';
  if (key.startsWith('deliveries:')) return 'deliveries';
  if (key.startsWith('count:')) return 'count';
  return 'upload';
}

/** The name shown for one: the vendor, "Sales report", or what an earlier one was read from. */
export function uploadName(u: Pick<UploadRecord, 'kind' | 'vendor' | 'source'>): string {
  if (u.kind === 'invoice') return u.vendor || (u.source === 'deliveries' ? 'Delivery' : 'Invoice');
  return u.source === 'count' ? 'Plates sold on a count' : 'Sales report';
}

function fromRow(r: Record<string, unknown>): UploadRecord {
  const lines = Array.isArray(r.lines) ? (r.lines as Record<string, unknown>[]) : [];
  const num = (v: unknown) => (typeof v === 'number' ? v : v === null || v === undefined || v === '' ? null : Number(v));
  return {
    id: String(r.id),
    kind: r.kind === 'sales' ? 'sales' : 'invoice',
    docDate: String(r.doc_date),
    invoiceDate: r.invoice_date ? String(r.invoice_date) : null,
    dateFrom: r.date_from ? String(r.date_from) : null,
    vendor: String(r.vendor ?? ''),
    fileName: String(r.file_name ?? ''),
    total: Number(r.total) || 0,
    quantity: Number(r.quantity) || 0,
    lines: lines.map((l) => ({ name: String(l.name ?? ''), quantity: Number(l.quantity) || 0, price: num(l.price), amount: num(l.amount) })),
    createdAt: String(r.created_at),
    userId: r.user_id ? String(r.user_id) : null,
    source: sourceOf(r.source_key),
  };
}

export async function listUploads(db: SupabaseClient, venueId: string): Promise<UploadRecord[]> {
  const { data, error } = await db
    .from('food_upload_history')
    .select('id, kind, doc_date, invoice_date, date_from, vendor, file_name, total, quantity, lines, created_at, user_id, source_key')
    .eq('venue_id', venueId)
    .order('doc_date', { ascending: false })
    .limit(2000);
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map(fromRow);
}

/** Told across the page when something new is filed, so the Invoices & sales list loads again. */
export const UPLOADS_CHANGED_EVENT = 'searwise:uploads-changed';

/** Told across the page when an invoice's date is fixed: what it brought in moved with it. */
export const INVOICE_DATE_FIXED_EVENT = 'searwise:invoice-date-fixed';

/** Files one, and says so on the page. A failure never stops what was being saved. */
export async function fileUpload(db: SupabaseClient, venueId: string, u: NewUpload, id?: string): Promise<void> {
  try {
    await logUpload(db, venueId, u, id);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(UPLOADS_CHANGED_EVENT));
  } catch (e) {
    console.error('Filing the upload failed', e);
  }
}

/** `id`: chosen up front for an invoice, so the deliveries it brought in carry it. */
export async function logUpload(db: SupabaseClient, venueId: string, u: NewUpload, id?: string): Promise<void> {
  const { error } = await db.from('food_upload_history').insert({
    ...(id ? { id } : {}),
    venue_id: venueId,
    kind: u.kind,
    doc_date: u.docDate,
    invoice_date: u.invoiceDate,
    date_from: u.dateFrom,
    vendor: u.vendor,
    file_name: u.fileName,
    total: u.total,
    quantity: u.quantity,
    lines: u.lines,
  });
  if (error) throw new Error(friendlyDbError(error.message));
}

/**
 * Fixes the date printed on a filed invoice (yyyy-mm-dd, or null to clear it). The database refiles
 * it under that date, or its upload day when cleared, and sends back both.
 */
export async function setInvoiceDate(db: SupabaseClient, id: string, day: string | null): Promise<{ docDate: string; invoiceDate: string | null }> {
  const { data, error } = await db.from('food_upload_history').update({ invoice_date: day }).eq('id', id).select('doc_date, invoice_date');
  if (error) throw new Error(friendlyDbError(error.message));
  const row = (data ?? [])[0] as { doc_date: string; invoice_date: string | null } | undefined;
  if (!row) throw new Error('Only a manager, or whoever uploaded it, can change this date.');
  return { docDate: String(row.doc_date), invoiceDate: row.invoice_date ? String(row.invoice_date) : null };
}

export async function deleteUpload(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_upload_history').delete().eq('id', id);
  if (error) throw new Error(friendlyDbError(error.message));
}

/** A fresh id for an invoice on Invoices & sales. */
export function newUploadId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}
