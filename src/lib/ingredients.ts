import type { SupabaseClient } from '@supabase/supabase-js';
import { ALL_UNITS, costPerUsableUnit, type PurchasedItem, type Unit } from './costing';

/**
 * The ingredient price list: what a kitchen buys, by the pack, with its yield.
 * Matches the food_ingredients table (supabase/001_food_ingredients_and_dishes.sql), which
 * enforces the same rules as validateIngredient, so a bad save fails even if this check is skipped.
 */
export type IngredientCategory = 'protein' | 'seafood' | 'produce' | 'dairy' | 'dry_goods' | 'bakery' | 'beverage' | 'other';

export const CATEGORY_LABELS: Record<IngredientCategory, string> = {
  protein: 'Meat and poultry',
  seafood: 'Seafood',
  produce: 'Produce',
  dairy: 'Dairy and eggs',
  dry_goods: 'Dry goods',
  bakery: 'Bakery',
  beverage: 'Beverage',
  other: 'Other',
};

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as IngredientCategory[];

/** Where an ingredient is kept. The count sheet goes area by area, the way a cook walks the kitchen. */
export type StorageArea = 'walk_in' | 'freezer' | 'reach_in' | 'dry' | 'bar' | 'other';

export const AREA_LABELS: Record<StorageArea, string> = {
  walk_in: 'Walk-in cooler',
  freezer: 'Freezer',
  reach_in: 'Reach-ins and line',
  dry: 'Dry storage',
  bar: 'Bar',
  other: 'Somewhere else',
};

export const AREAS = Object.keys(AREA_LABELS) as StorageArea[];

export interface Ingredient {
  id: string;
  name: string;
  category: IngredientCategory;
  /** What you pay for one pack (a case, a bag, a whole fish). */
  price: number;
  pack_size: number;
  pack_unit: Unit;
  /** Share usable after trim and cooking, as a fraction (0.62 = 62%). */
  yield_pct: number;
  /** Packs to keep on hand (inventory). */
  par: number | null;
  /** Where it's kept, for the count sheet. Missing on ingredients saved before inventory existed. */
  area?: StorageArea | null;
}

export type IngredientInput = Omit<Ingredient, 'id'> & { id?: string };

export const MAX_NAME = 120;

/** A message for the screen, or null when the ingredient can be saved. */
export function validateIngredient(input: IngredientInput): string | null {
  const name = input.name.trim();
  if (!name) return 'Give the ingredient a name.';
  if (name.length > MAX_NAME) return `Name is too long (${MAX_NAME} characters max).`;
  if (!CATEGORIES.includes(input.category)) return 'Pick a category.';
  if (!Number.isFinite(input.price) || input.price < 0) return "Price can't be negative.";
  if (input.price > 100000) return 'That price looks too high.';
  if (!Number.isFinite(input.pack_size) || input.pack_size <= 0) return 'Pack size must be more than zero.';
  if (input.pack_size > 100000) return 'That pack size looks too big.';
  if (!ALL_UNITS.includes(input.pack_unit)) return 'Pick a unit.';
  if (!Number.isFinite(input.yield_pct) || input.yield_pct <= 0 || input.yield_pct > 1) {
    return 'Yield must be more than 0% and at most 100%.';
  }
  if (input.par != null && (!Number.isFinite(input.par) || input.par < 0 || input.par > 100000)) {
    return "Par can't be negative.";
  }
  if (input.area != null && !AREAS.includes(input.area)) {
    return 'Pick where it is kept.';
  }
  return null;
}

/** Trims text and rounds the price to cents before saving. */
export function normalizeIngredient(input: IngredientInput): IngredientInput {
  return {
    ...input,
    name: input.name.trim().replace(/\s+/g, ' '),
    price: Math.round(input.price * 100) / 100,
    yield_pct: Math.round(input.yield_pct * 10000) / 10000,
  };
}

export function toPurchasedItem(i: Pick<Ingredient, 'price' | 'pack_size' | 'pack_unit' | 'yield_pct'>): PurchasedItem {
  return { price: i.price, packSize: i.pack_size, packUnit: i.pack_unit, yieldPct: i.yield_pct };
}

/** Real cost of one usable unit of an ingredient (in its own pack unit), after yield. */
export function usableCostPerPackUnit(i: Ingredient): number {
  return costPerUsableUnit(toPurchasedItem(i), i.pack_unit);
}

/** Alphabetical within each category, categories in CATEGORIES order. */
export function sortIngredients(list: Ingredient[]): Ingredient[] {
  return [...list].sort(
    (a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name),
  );
}

/** Same name, ignoring case, spaces and apostrophes ("Maker's" = "Makers"), the way Shakewise matches bottles. */
export function sameName(a: string, b: string): boolean {
  const clean = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ').trim();
  return clean(a) === clean(b);
}

// ---------- Database ----------

const COLUMNS = 'id, name, category, price, pack_size, pack_unit, yield_pct, par, area';

function fromRow(row: Record<string, unknown>): Ingredient {
  return {
    id: String(row.id),
    name: String(row.name),
    category: row.category as IngredientCategory,
    price: Number(row.price),
    pack_size: Number(row.pack_size),
    pack_unit: row.pack_unit as Unit,
    yield_pct: Number(row.yield_pct),
    par: row.par == null ? null : Number(row.par),
    area: row.area == null ? null : (row.area as StorageArea),
  };
}

/** Every venue's ingredients at once (your rows only), for The Pass. */
export async function listIngredientsByVenue(db: SupabaseClient): Promise<Map<string, Ingredient[]>> {
  const { data, error } = await db.from('food_ingredients').select(`${COLUMNS}, venue_id`);
  if (error) throw new Error(error.message);
  const out = new Map<string, Ingredient[]>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const id = String(row.venue_id ?? '');
    out.set(id, [...(out.get(id) ?? []), fromRow(row)]);
  }
  return out;
}

export async function listIngredients(db: SupabaseClient, venueId: string): Promise<Ingredient[]> {
  const { data, error } = await db.from('food_ingredients').select(COLUMNS).eq('venue_id', venueId).order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

export async function insertIngredient(db: SupabaseClient, venueId: string, input: IngredientInput): Promise<Ingredient> {
  const { id, ...fields } = normalizeIngredient(input);
  const { data, error } = await db
    .from('food_ingredients')
    .insert({ ...(id ? { id } : {}), ...fields, venue_id: venueId })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return fromRow(data);
}

export async function updateIngredient(db: SupabaseClient, input: Ingredient): Promise<Ingredient> {
  const { id, ...fields } = normalizeIngredient(input);
  const { data, error } = await db.from('food_ingredients').update(fields).eq('id', id).select(COLUMNS).single();
  if (error) {
    if (error.code === 'PGRST116') throw new Error('That ingredient was deleted, maybe on another device. Add it again.');
    throw new Error(error.message);
  }
  return fromRow(data);
}

export async function deleteIngredient(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_ingredients').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * Moves ingredients made before signing in into the venue, keeping their ids so dishes stay linked.
 * An id that's already there is skipped (a second page load can't make duplicates).
 */
export async function moveGuestIngredients(db: SupabaseClient, venueId: string, list: Ingredient[]): Promise<number> {
  if (list.length === 0) return 0;
  const rows = list.map((i) => ({ ...normalizeIngredient(i), venue_id: venueId }));
  const { data, error } = await db
    .from('food_ingredients')
    .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
    .select('id');
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}
