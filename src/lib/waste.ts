/**
 * The Waste log (ported from Shakewise): food that left the kitchen without being sold. Spoiled or
 * past its date, dropped or burnt, a prep mistake, staff meals, a comp or a plate sent back. Amounts
 * are packs like counts (a case is 1, 5 lb from a 40 lb case is 0.125). Waste logged between two
 * counts is taken out of that count's unaccounted gap. The table is food_waste_log
 * (supabase/012_food_waste_log.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { UNIT_LABELS } from './costing';
import type { Ingredient } from './ingredients';
import { formatAmount } from './inventory';

export type WasteReason = 'spoiled' | 'dropped' | 'prep' | 'staff' | 'comp' | 'other';

export const WASTE_REASONS: { key: WasteReason; label: string }[] = [
  { key: 'spoiled', label: 'Spoiled or expired' },
  { key: 'dropped', label: 'Dropped or burnt' },
  { key: 'prep', label: 'Prep mistake' },
  { key: 'staff', label: 'Staff meal' },
  { key: 'comp', label: 'Comped or sent back' },
  { key: 'other', label: 'Other' },
];

export const wasteReasonLabel = (r: WasteReason) => WASTE_REASONS.find((x) => x.key === r)?.label ?? 'Other';

export interface WasteEntry {
  id: string;
  ingredientId: string;
  /** The ingredient's name now. */
  name: string;
  /** Packs (a case is 1; part of one is a fraction). */
  amount: number;
  /** Its cost per pack when logged. */
  unitCost: number;
  reason: WasteReason;
  note: string;
  /** When it happened. */
  loggedAt: string;
  createdAt: string;
  userId: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** What an entry cost: packs × its cost per pack when logged. */
export const wasteValue = (w: Pick<WasteEntry, 'amount' | 'unitCost'>) => round2(w.amount * w.unitCost);

/** How an amount can be typed: in the ingredient's own unit (lb, qt, each), or whole packs. */
export type WasteUnit = 'unit' | 'pack';

/** The words for each, e.g. { unit: 'lb', pack: 'cases of 40 lb' }. */
export function wasteUnitWords(i: Pick<Ingredient, 'pack_size' | 'pack_unit'>): { unit: string; pack: string } {
  const u = UNIT_LABELS[i.pack_unit];
  return { unit: u, pack: `packs of ${i.pack_size} ${u}` };
}

/** What's typed, as packs. Null unless it's a number above 0. */
export function wastePacks(typed: number | null, unit: WasteUnit, i: Pick<Ingredient, 'pack_size'>): number | null {
  if (typed === null || !(typed > 0) || !(i.pack_size > 0)) return null;
  return round6(unit === 'pack' ? typed : typed / i.pack_size);
}

/** "5 lb", "1 case + 4 lb": an entry's amount. */
export function wasteAmountText(amount: number, i: Pick<Ingredient, 'pack_size' | 'pack_unit'> | undefined): string {
  return i ? formatAmount(amount, i.pack_size, i.pack_unit) : `${round2(amount)} packs`;
}

/** Waste per ingredient (packs) logged after one count up to and including the next. */
export function wasteBetween(entries: Pick<WasteEntry, 'ingredientId' | 'amount' | 'loggedAt'>[], fromIso: string, toIso: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of entriesBetween(entries, fromIso, toIso)) out.set(w.ingredientId, round6((out.get(w.ingredientId) ?? 0) + w.amount));
  return out;
}

/** The entries in a count's period. */
export function entriesBetween<T extends Pick<WasteEntry, 'loggedAt'>>(entries: T[], fromIso: string, toIso: string): T[] {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  return entries.filter((w) => {
    const at = new Date(w.loggedAt).getTime();
    return at > from && at <= to;
  });
}

/** $ per reason, biggest first. */
export function wasteByReason(entries: WasteEntry[]): { reason: WasteReason; value: number; count: number }[] {
  const map = new Map<WasteReason, { value: number; count: number }>();
  for (const w of entries) {
    const r = map.get(w.reason) ?? { value: 0, count: 0 };
    map.set(w.reason, { value: round2(r.value + wasteValue(w)), count: r.count + 1 });
  }
  return [...map.entries()].map(([reason, r]) => ({ reason, ...r })).sort((a, b) => b.value - a.value);
}

/** When it happened, from the day picked: now for today, else midday that day (so a count taken that evening comes after it). */
export function loggedAtFor(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  const today = now.getFullYear() === y && now.getMonth() === m - 1 && now.getDate() === d;
  return today ? now.toISOString() : new Date(y, m - 1, d, 12).toISOString();
}

function friendly(message: string): string {
  if (/relation .* does not exist|could not find the table|schema cache/i.test(message)) return 'The waste log is being switched on. Try again in a few minutes.';
  if (/row-level security|permission denied/i.test(message)) return "You can't do that in this venue.";
  return message;
}

// ---------- Database ----------

export async function listWaste(db: SupabaseClient, venueId: string, ingredients: Pick<Ingredient, 'id' | 'name'>[]): Promise<WasteEntry[]> {
  const { data, error } = await db
    .from('food_waste_log')
    .select('id, ingredient_id, amount, unit_cost, reason, note, logged_at, created_at, user_id')
    .eq('venue_id', venueId)
    .order('logged_at', { ascending: false })
    .limit(5000);
  if (error) throw new Error(friendly(error.message));
  const names = new Map(ingredients.map((i) => [i.id, i.name]));
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    ingredientId: String(r.ingredient_id),
    name: names.get(String(r.ingredient_id)) ?? 'An ingredient no longer on your list',
    amount: Number(r.amount) || 0,
    unitCost: Number(r.unit_cost) || 0,
    reason: (WASTE_REASONS.some((x) => x.key === r.reason) ? r.reason : 'other') as WasteReason,
    note: String(r.note ?? ''),
    loggedAt: String(r.logged_at),
    createdAt: String(r.created_at),
    userId: r.user_id ? String(r.user_id) : null,
  }));
}

export async function logWaste(
  db: SupabaseClient,
  venueId: string,
  entry: { ingredientId: string; amount: number; unitCost: number; reason: WasteReason; note: string; loggedAt: string },
): Promise<void> {
  const { error } = await db.from('food_waste_log').insert({
    venue_id: venueId,
    ingredient_id: entry.ingredientId,
    amount: round6(entry.amount),
    unit_cost: Math.max(0, entry.unitCost),
    reason: entry.reason,
    note: entry.note.trim().slice(0, 200),
    logged_at: entry.loggedAt,
  });
  if (error) throw new Error(friendly(error.message));
}

export async function deleteWaste(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_waste_log').delete().eq('id', id);
  if (error) throw new Error(friendly(error.message));
}
