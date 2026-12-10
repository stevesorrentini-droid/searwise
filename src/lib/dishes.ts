import type { SupabaseClient } from '@supabase/supabase-js';
import { costPerUsableUnit, type Unit } from './costing';
import { toPurchasedItem, type Ingredient } from './ingredients';
import { parseAmount } from './parse';

/**
 * Saved dishes. A line can be linked to an ingredient on the price list: then its price, pack and
 * yield come from the price list, so a new invoice price reprices every dish that uses it. The
 * line keeps its own copy of those fields as typed, used when it isn't linked (or the ingredient
 * was deleted). Matches the food_dishes table.
 */
export interface DishLine {
  id: string;
  name: string;
  price: string;
  packSize: string;
  packUnit: Unit;
  yieldPct: string;
  qty: string;
  unit: Unit;
  /** The price-list ingredient this line follows, if any. */
  ingredientId?: string | null;
}

export interface Dish {
  id: string;
  name: string;
  lines: DishLine[];
  menuPrice: string;
  targetPct: string;
}

export const MAX_LINES = 80;

export type LineCost = { cost: number | null; error: string | null; empty: boolean; linked: Ingredient | null };

/** What one line costs. A linked line uses the price list; otherwise its own typed fields. */
export function lineCost(line: DishLine, ingredients: Map<string, Ingredient>): LineCost {
  const linked = line.ingredientId ? ingredients.get(line.ingredientId) ?? null : null;
  const qty = parseAmount(line.qty);
  const label = line.name || linked?.name || 'This ingredient';
  try {
    if (linked) {
      if (qty === null) return { cost: null, error: null, empty: true, linked };
      return { cost: qty * costPerUsableUnit(toPurchasedItem(linked), line.unit), error: null, empty: false, linked };
    }
    const price = parseAmount(line.price);
    const packSize = parseAmount(line.packSize);
    const yieldPct = parseAmount(line.yieldPct);
    if (price === null || packSize === null || qty === null) return { cost: null, error: null, empty: true, linked: null };
    const item = { price, packSize, packUnit: line.packUnit, yieldPct: (yieldPct ?? 100) / 100 };
    return { cost: qty * costPerUsableUnit(item, line.unit), error: null, empty: false, linked: null };
  } catch (e) {
    return { cost: null, error: `${label}: ${e instanceof Error ? e.message : 'can’t be costed.'}`, empty: false, linked };
  }
}

/** Plate cost: the sum of the filled-in lines, or null while any line has a problem or none is filled in. */
export function dishCost(lines: DishLine[], ingredients: Map<string, Ingredient>): { total: number | null; lines: LineCost[] } {
  const costs = lines.map((l) => lineCost(l, ingredients));
  const filled = costs.filter((c) => !c.empty);
  const total = filled.length > 0 && !filled.some((c) => c.error) ? filled.reduce((t, c) => t + (c.cost ?? 0), 0) : null;
  return { total, lines: costs };
}

/** A line that follows a price-list ingredient, with the ingredient's fields copied in. */
export function linkLine(line: DishLine, i: Ingredient): DishLine {
  return {
    ...line,
    ingredientId: i.id,
    name: i.name,
    price: String(i.price),
    packSize: String(i.pack_size),
    packUnit: i.pack_unit,
    yieldPct: String(Math.round(i.yield_pct * 1000) / 10),
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

// ---------- Database ----------

const COLUMNS = 'id, name, lines, menu_price, target_pct';

function fromRow(row: Record<string, unknown>): Dish {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    lines: Array.isArray(row.lines) ? (row.lines as DishLine[]) : [],
    menuPrice: row.menu_price == null ? '' : String(row.menu_price),
    targetPct: row.target_pct == null ? '30' : String(Number(row.target_pct)),
  };
}

export function toRow(dish: Dish, venueId: string) {
  const menuPrice = parseAmount(dish.menuPrice);
  const target = parseAmount(dish.targetPct);
  return {
    id: dish.id,
    venue_id: venueId,
    kind: 'dish',
    name: dish.name.trim().slice(0, 120),
    lines: dish.lines.slice(0, MAX_LINES),
    menu_price: menuPrice != null && menuPrice >= 0 ? Math.round(menuPrice * 100) / 100 : null,
    target_pct: target != null && target > 0 && target < 100 ? target : null,
  };
}

export async function listDishes(db: SupabaseClient, venueId: string): Promise<Dish[]> {
  const { data, error } = await db
    .from('food_dishes')
    .select(COLUMNS)
    .eq('venue_id', venueId)
    .eq('kind', 'dish')
    .order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

/** Saves a dish (new or changed). The id is made in the browser, so saving twice can't duplicate it. */
export async function saveDish(db: SupabaseClient, venueId: string, dish: Dish): Promise<void> {
  const { error } = await db.from('food_dishes').upsert(toRow(dish, venueId), { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

export async function deleteDish(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_dishes').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Moves dishes made before signing in into the venue. An id already there is skipped. */
export async function moveGuestDishes(db: SupabaseClient, venueId: string, dishes: Dish[]): Promise<number> {
  if (dishes.length === 0) return 0;
  const { data, error } = await db
    .from('food_dishes')
    .upsert(
      dishes.map((d) => toRow(d, venueId)),
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}
