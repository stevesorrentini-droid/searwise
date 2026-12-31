import type { SupabaseClient } from '@supabase/supabase-js';
import type { CountLine, FoodCount, PrepCountLine, SaleLine } from './inventory';
import { cleanPrep } from './prep';

/**
 * Saved counts and deliveries (supabase/004_food_inventory.sql). Signed in only: a count belongs
 * to a venue, like the price list it's taken from.
 */

const COUNT_COLUMNS = 'id, user_id, counted_at, note, lines, sales, prep, created_at';

function countFromRow(row: Record<string, unknown>): FoodCount {
  return {
    id: String(row.id),
    countedAt: String(row.counted_at),
    savedAt: row.created_at == null ? undefined : String(row.created_at),
    userId: row.user_id == null ? undefined : String(row.user_id),
    note: String(row.note ?? ''),
    lines: Array.isArray(row.lines) ? (row.lines as CountLine[]) : [],
    sales: Array.isArray(row.sales) ? (row.sales as SaleLine[]) : [],
    prep: cleanPrep(row.prep),
  };
}

/** The venue's counts, newest first. */
export async function listCounts(db: SupabaseClient, venueId: string): Promise<FoodCount[]> {
  const { data, error } = await db.from('food_counts').select(COUNT_COLUMNS).eq('venue_id', venueId).order('counted_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map(countFromRow);
}

/** The venue's newest count, or null with none yet (for Today). */
export async function latestCount(db: SupabaseClient, venueId: string): Promise<FoodCount | null> {
  const { data, error } = await db.from('food_counts').select(COUNT_COLUMNS).eq('venue_id', venueId).order('counted_at', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ? countFromRow(data[0]) : null;
}

/** The newest count's prep, for the Mise prep list; null with no count yet. */
export async function latestPrep(db: SupabaseClient, venueId: string): Promise<{ countedAt: string; prep: PrepCountLine[] } | null> {
  const { data, error } = await db.from('food_counts').select('counted_at, prep').eq('venue_id', venueId).order('counted_at', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const row = data?.[0];
  return row ? { countedAt: String(row.counted_at), prep: cleanPrep(row.prep) } : null;
}

/** Every venue's counts at once, newest first (every venue you're in), for The Pass. */
export async function listCountsByVenue(db: SupabaseClient): Promise<Map<string, FoodCount[]>> {
  const { data, error } = await db.from('food_counts').select(`${COUNT_COLUMNS}, venue_id`).order('counted_at', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  const out = new Map<string, FoodCount[]>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const id = String(row.venue_id ?? '');
    out.set(id, [...(out.get(id) ?? []), countFromRow(row)]);
  }
  return out;
}

export async function insertCount(db: SupabaseClient, venueId: string, count: Omit<FoodCount, 'id' | 'savedAt'>): Promise<FoodCount> {
  const { data, error } = await db
    .from('food_counts')
    .insert({
      venue_id: venueId,
      counted_at: count.countedAt,
      note: count.note.slice(0, 500),
      lines: count.lines,
      sales: count.sales,
      // Only prep with something on hand is kept: a sub-recipe that isn't there counts as none either way.
      prep: (count.prep ?? []).filter((p) => p.full > 0 || p.partial > 0),
    })
    .select(COUNT_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return countFromRow(data);
}

/** Puts plates sold on a saved count (a sales report for its period, or fixing them by hand). */
export async function updateCountSales(db: SupabaseClient, id: string, sales: SaleLine[]): Promise<FoodCount> {
  const { data, error } = await db.from('food_counts').update({ sales }).eq('id', id).select(COUNT_COLUMNS).single();
  if (error) throw new Error(error.message);
  return countFromRow(data);
}

/** A saved count's lines changed (Received updated from invoices dated in its period). */
export async function updateCountLines(db: SupabaseClient, id: string, lines: CountLine[]): Promise<FoodCount> {
  const { data, error } = await db.from('food_counts').update({ lines }).eq('id', id).select(COUNT_COLUMNS).single();
  if (error) throw new Error(error.message);
  return countFromRow(data);
}

export async function deleteCount(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_counts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export interface Delivery {
  ingredientId: string;
  packs: number;
  receivedAt: string;
  /** Who it came from, as read off the invoice ('' when it didn't say). */
  vendor?: string;
}

/**
 * Deliveries from the last 400 days, by the invoices' dates, so a count entered late (or for a day
 * long past) still fills Received from the invoices dated before it.
 */
export async function listDeliveries(db: SupabaseClient, venueId: string): Promise<Delivery[]> {
  const since = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from('food_deliveries')
    .select('ingredient_id, packs, received_at, vendor')
    .eq('venue_id', venueId)
    .gte('received_at', since)
    .order('received_at', { ascending: false })
    .limit(10000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ ingredientId: String(r.ingredient_id), packs: Number(r.packs), receivedAt: String(r.received_at), vendor: r.vendor ? String(r.vendor) : '' }));
}

/**
 * When an invoice's food counts as received: midday on the date printed on it (so a count taken that
 * evening includes it), or now when it has no date. yyyy-mm-dd in.
 */
export function receivedAtFor(invoiceDay: string, now: Date = new Date()): string {
  const [y, m, d] = (invoiceDay || '').split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  const at = new Date(y, m - 1, d, 12);
  if (Number.isNaN(at.getTime())) return now.toISOString();
  return at > now ? now.toISOString() : at.toISOString();
}

/** Logs what came in on a scanned invoice, so the next count's Received fills itself. */
export async function recordDeliveries(
  db: SupabaseClient,
  venueId: string,
  rows: { ingredientId: string; packs: number }[],
  vendor: string,
  /** The invoice's date as a moment (receivedAtFor), and its id on Invoices & sales, so a date fixed there moves them too. */
  opts: { receivedAt?: string; uploadId?: string } = {},
): Promise<number> {
  const clean = rows.filter((r) => r.packs > 0 && r.packs <= 100000);
  if (clean.length === 0) return 0;
  const { error } = await db
    .from('food_deliveries')
    .insert(
      clean.map((r) => ({
        venue_id: venueId,
        ingredient_id: r.ingredientId,
        packs: Math.round(r.packs * 10000) / 10000,
        vendor: vendor.slice(0, 120),
        ...(opts.receivedAt ? { received_at: opts.receivedAt } : {}),
        ...(opts.uploadId ? { upload_id: opts.uploadId } : {}),
      })),
    );
  if (error) throw new Error(error.message);
  return clean.length;
}
