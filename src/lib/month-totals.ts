/**
 * A past month's totals from a kitchen's own sheet (supabase food_month_totals; the kitchen side of
 * Shakewise's month_totals): opening and closing food stock, purchases, what left without being sold
 * (staff meals, comps, transfers to the bar, spoilage), and food sales. Its food cost is
 * opening + purchases − closing − other out; over food sales, the food cost %. It shows as that
 * month's food cost on Inventory, marked as from the sheet, and goes in the month, quarter and year
 * comparison.
 *
 * readMonthSheet reads the kind of sheet a chef or manager already keeps ("October Ending Inventory:
 * $26,660.05", "Food Sales: $48,210.00", a label in one cell and the amount in the next, or both in
 * one) with no AI: the numbers are the user's, and each one is shown for checking before it's saved.
 * Bar lines on a combined sheet (liquor, wine, beer) are left out: food cost is over food sales.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface MonthSales {
  /** Food sales (the menu). */
  food: number;
  /** Catering, banquets and events. */
  catering: number;
  /** Other food sales the sheet lists separately (to-go, delivery, a second outlet). */
  other: number;
}

export interface MonthTotals {
  /** yyyy-mm */
  month: string;
  opening: number;
  purchases: number;
  closing: number;
  /** Food that left without being sold (staff meals, comps, transfers to the bar, spoilage), at cost. */
  otherOut: number;
  otherNote: string;
  sales: MonthSales;
  /** The file it came from, or '' when typed in. */
  source: string;
}

export const emptySales = (): MonthSales => ({ food: 0, catering: 0, other: 0 });

const cents = (n: number) => Math.round(n * 100) / 100;

/** Opening + purchases − closing − other out: what the month's food cost. */
export function monthCost(t: Pick<MonthTotals, 'opening' | 'purchases' | 'closing' | 'otherOut'>): number {
  return cents(t.opening + t.purchases - t.closing - t.otherOut);
}

export function monthSalesTotal(t: Pick<MonthTotals, 'sales'>): number {
  return cents(t.sales.food + t.sales.catering + t.sales.other);
}

/** Food cost %, or null with no sales or no cost to go on. */
export function monthPct(t: Pick<MonthTotals, 'opening' | 'purchases' | 'closing' | 'otherOut' | 'sales'>): number | null {
  const sales = monthSalesTotal(t);
  const cost = monthCost(t);
  return sales > 0.005 && cost > 0.005 ? cost / sales : null;
}

// ---- Reading a sheet ----------------------------------------------------------------------------

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = new RegExp(`\\b(${MONTHS.join('|')}|${MONTHS.map((m) => m.slice(0, 3)).join('|')})\\b`, 'i');

function monthIndexIn(text: string): number | null {
  const m = text.match(MONTH_RE);
  if (!m) return null;
  return MONTHS.findIndex((name) => name.startsWith(m[1].toLowerCase().slice(0, 3)));
}

/** One CSV line to its cells. */
function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim()).filter(Boolean);
}

/** The last amount in a row ("$26,660.05", "26660.05", "(28.00)", "26.88%"), and the label before it. */
function splitRow(row: string): { label: string; amount: number; isPct: boolean } | null {
  const re = /(\(?-?\$?\s*\d[\d,]*(?:\.\d+)?\)?)\s*(%?)/g;
  let last: RegExpExecArray | null = null;
  for (let m = re.exec(row); m; m = re.exec(row)) {
    // A 4-digit year in a label ("November 2026") isn't the amount unless nothing else is.
    last = m;
  }
  if (!last) return null;
  const raw = last[1];
  const negative = raw.includes('(') || raw.includes('-');
  const amount = Number(raw.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(amount)) return null;
  const label = (row.slice(0, last.index) + row.slice(last.index + last[0].length)).replace(/[:=\-–—]+\s*$/, '').trim();
  if (!label) return null;
  return { label, amount: negative ? -amount : amount, isPct: last[2] === '%' };
}

export interface SheetRead {
  /** yyyy-mm, when a month is named. */
  month: string | null;
  totals: Omit<MonthTotals, 'month' | 'source'>;
  /** What the sheet itself says, for checking the sums: its total sales, total cost and cost %. */
  stated: { salesTotal: number | null; cost: number | null; pct: number | null };
  /** How many numbers were recognised. */
  found: number;
  /** Bar lines left out (liquor, wine, beer sales or stock on a combined sheet). */
  skipped: string[];
}

/** A bar line on a combined sheet: not food. */
const BAR = /liquor|spirit|wine|beer|draft|draught|\bbar\b|beverage|\bbev\b|cocktail|drink|alcohol|non-?alc/;

/**
 * The month's totals from a sheet's text (CSV lines, or plain lines). `today` (yyyy-mm-dd)
 * fills in the year when the sheet names only the month: the most recent one not after today.
 */
export function readMonthSheet(text: string, today: string): SheetRead {
  const rows = text
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('## Sheet'))
    .map((l) => csvCells(l).join(' '))
    .filter(Boolean);
  const parsed = rows.map(splitRow).filter((r): r is NonNullable<ReturnType<typeof splitRow>> => r !== null);

  // The month the sheet is about: the one named most often (a sheet for November names October once, for its opening stock).
  const tally = new Map<number, number>();
  for (const r of rows) {
    const i = monthIndexIn(r);
    if (i !== null) tally.set(i, (tally.get(i) ?? 0) + 1);
  }
  let monthIndex: number | null = null;
  for (const [i, n] of tally) if (monthIndex === null || n > (tally.get(monthIndex) ?? 0) || (n === tally.get(monthIndex) && i > monthIndex)) monthIndex = i;
  const yearInText = text.match(/\b(20\d{2})\b/);
  let month: string | null = null;
  if (monthIndex !== null) {
    const [ty, tm] = today.split('-').map(Number);
    const year = yearInText ? Number(yearInText[1]) : monthIndex + 1 > tm ? ty - 1 : ty;
    month = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  }

  const totals: SheetRead['totals'] = { opening: 0, purchases: 0, closing: 0, otherOut: 0, otherNote: '', sales: emptySales() };
  const stated: SheetRead['stated'] = { salesTotal: null, cost: null, pct: null };
  const notes: string[] = [];
  const skipped: string[] = [];
  let found = 0;
  for (const { label, amount, isPct } of parsed) {
    const l = label.toLowerCase();
    const named = monthIndexIn(l);
    const otherMonth = named !== null && monthIndex !== null && named !== monthIndex;
    // "Food & Beverage" is a combined line; "Bar sales" or "Wine inventory" is the bar's.
    const barLine = BAR.test(l) && !/food/.test(l);
    if (barLine) {
      skipped.push(label);
      continue;
    }
    if ((isPct || /percent|%|\bpct\b/.test(l)) && /cost/.test(l)) {
      stated.pct = amount > 1 ? amount / 100 : amount;
    } else if (/sales|revenue/.test(l)) {
      if (/total|all/.test(l)) stated.salesTotal = amount;
      else if (/cater|banquet|event|private/.test(l)) totals.sales.catering += amount;
      else if (/food|menu|kitchen|dining|lunch|dinner|brunch|breakfast|net/.test(l)) totals.sales.food += amount;
      else totals.sales.other += amount;
    } else if (/inventory|stock|on hand/.test(l)) {
      if (/opening|beginning|begin|start/.test(l) || (/ending|closing|end\b/.test(l) && otherMonth)) totals.opening = amount;
      else totals.closing = amount;
    } else if (/purchas|deliver|invoice/.test(l)) {
      totals.purchases += amount;
    } else if (/cost of goods|cogs|total .*cost|food cost|^cost$/.test(l)) {
      stated.cost = amount;
    } else if (/transfer|comp|waste|credit|staff|employee|family meal|spoil|expired|tossed|out\b/.test(l)) {
      totals.otherOut += Math.abs(amount);
      notes.push(label.replace(/\s*[:=]\s*$/, ''));
    } else continue;
    found += 1;
  }
  // Only a total for sales, no breakdown: it's all food.
  if (monthSalesTotal(totals) === 0 && stated.salesTotal) totals.sales.food = stated.salesTotal;
  totals.otherNote = notes.join('; ').slice(0, 300);
  return { month, totals, stated, found, skipped };
}

/** Where the sheet's own sums disagree with the numbers read from it, in words. */
export function sheetChecks(t: Omit<MonthTotals, 'month' | 'source'>, stated: SheetRead['stated']): string[] {
  const out: string[] = [];
  const cost = monthCost(t);
  const sales = monthSalesTotal(t);
  const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (stated.salesTotal !== null && Math.abs(stated.salesTotal - sales) > 0.5)
    out.push(`The sheet's total sales are ${money(stated.salesTotal)}, but its categories add up to ${money(sales)}.`);
  if (stated.cost !== null && Math.abs(stated.cost - cost) > 0.05)
    out.push(`The sheet's total cost is ${money(stated.cost)}; opening + purchases − closing − other out is ${money(cost)}.`);
  const pct = monthPct(t);
  if (stated.pct !== null && pct !== null && Math.abs(stated.pct - pct) > 0.0006)
    out.push(`The sheet says ${(stated.pct * 100).toFixed(2)}%; these numbers make ${(pct * 100).toFixed(2)}%.`);
  return out;
}

// ---- Saving --------------------------------------------------------------------------------------

interface Row {
  month: string;
  opening_stock: number | string;
  purchases: number | string;
  closing_stock: number | string;
  other_out: number | string;
  other_out_note: string;
  sales_food: number | string;
  sales_catering: number | string;
  sales_other: number | string;
  source: string;
}

const COLUMNS = 'month, opening_stock, purchases, closing_stock, other_out, other_out_note, sales_food, sales_catering, sales_other, source';

function fromRow(r: Row): MonthTotals {
  return {
    month: r.month,
    opening: Number(r.opening_stock),
    purchases: Number(r.purchases),
    closing: Number(r.closing_stock),
    otherOut: Number(r.other_out),
    otherNote: r.other_out_note ?? '',
    sales: { food: Number(r.sales_food), catering: Number(r.sales_catering), other: Number(r.sales_other) },
    source: r.source ?? '',
  };
}

export async function listMonthTotals(db: SupabaseClient, venueId: string): Promise<MonthTotals[]> {
  const { data, error } = await db.from('food_month_totals').select(COLUMNS).eq('venue_id', venueId).order('month', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(fromRow);
}

/** Adds the month, or replaces what was there for it. */
export async function saveMonthTotals(db: SupabaseClient, venueId: string, t: MonthTotals): Promise<void> {
  const { error } = await db.from('food_month_totals').upsert(
    {
      venue_id: venueId,
      month: t.month,
      opening_stock: cents(t.opening),
      purchases: cents(t.purchases),
      closing_stock: cents(t.closing),
      other_out: cents(t.otherOut),
      other_out_note: t.otherNote.slice(0, 300),
      sales_food: cents(t.sales.food),
      sales_catering: cents(t.sales.catering),
      sales_other: cents(t.sales.other),
      source: t.source.slice(0, 200),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'venue_id,month' },
  );
  if (error) throw new Error(error.message);
}

export async function deleteMonthTotals(db: SupabaseClient, venueId: string, month: string): Promise<void> {
  const { error } = await db.from('food_month_totals').delete().eq('venue_id', venueId).eq('month', month);
  if (error) throw new Error(error.message);
}
