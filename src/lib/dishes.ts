import type { SupabaseClient } from '@supabase/supabase-js';
import { CostingError, convert, costPerUsableUnit, isValidTarget, type Unit } from './costing';
import { cleanMatrix, type DishMatrix } from './allergens';
import { toPurchasedItem, type Ingredient } from './ingredients';
import { parseAmount } from './parse';

/**
 * Saved dishes and sub-recipes.
 *
 * A dish is a plate on the menu. A sub-recipe is a sauce, stock, dressing or spice blend made in a
 * batch ("makes 16 fl oz") and used inside dishes by the ounce, cup or each.
 *
 * A line can follow an ingredient on the price list, or a sub-recipe. Either way, a price change
 * flows through: butter goes up, the beurre blanc costs more, and every plate using it reprices.
 * A line keeps its own copy of price, pack and yield as typed, used when it follows nothing (or
 * what it followed was deleted). Matches the food_dishes table.
 */
export type DishKind = 'dish' | 'sub';

/** Which part of the menu a dish is on. Empty means the full menu only. */
export type Course = 'starter' | 'main' | 'side' | 'dessert';
export const COURSES: { key: Course; label: string }[] = [
  { key: 'starter', label: 'Starter' },
  { key: 'main', label: 'Main' },
  { key: 'side', label: 'Side' },
  { key: 'dessert', label: 'Dessert' },
];

export function cleanCourse(v: unknown): Course | null {
  return v === 'starter' || v === 'main' || v === 'side' || v === 'dessert' ? v : null;
}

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
  /** The sub-recipe this line uses, if any. */
  recipeId?: string | null;
}

export interface Dish {
  id: string;
  name: string;
  /** Missing on dishes saved before sub-recipes existed: those are dishes. */
  kind?: DishKind;
  lines: DishLine[];
  menuPrice: string;
  targetPct: string;
  /** Sub-recipes: what one batch makes. */
  makesQty?: string;
  makesUnit?: Unit;
  /** Sub-recipes: how many batches to keep on hand ("2.5"); blank for none. The Mise prep list makes up the gap. */
  prepPar?: string;
  /** Menu check-up: plates sold in the period being checked. */
  sold?: string;
  /** Food matrix: allergens and the front-of-house description (dishes only). */
  matrix?: DishMatrix;
  /** Menu lists: the dish's course, and whether it's a signature (dishes only). */
  course?: Course | null;
  signature?: boolean;
}

export const MAX_LINES = 80;

/** Everything a line can follow: the price list and the saved dishes and sub-recipes. */
export interface CostContext {
  ingredients: Map<string, Ingredient>;
  dishes: Map<string, Dish>;
}

export function context(ingredients: Ingredient[] | Map<string, Ingredient>, dishes: Dish[] = []): CostContext {
  return {
    ingredients: ingredients instanceof Map ? ingredients : new Map(ingredients.map((i) => [i.id, i])),
    dishes: new Map(dishes.map((d) => [d.id, d])),
  };
}

export type LineCost = {
  cost: number | null;
  error: string | null;
  empty: boolean;
  linked: Ingredient | null;
  sub: Dish | null;
};

/**
 * Cost of one unit (per fl oz, per cup, each) of a sub-recipe. `path` is the chain of recipes being
 * costed, so a sauce that ends up using itself is refused instead of looping forever.
 */
export function subRecipeUnitCost(sub: Dish, unit: Unit, ctx: CostContext, path: string[] = []): number {
  const name = sub.name || 'This sub-recipe';
  if (path.includes(sub.id)) {
    const names = [...path, sub.id].map((id) => ctx.dishes.get(id)?.name || 'this recipe');
    throw new CostingError(`${name} ends up using itself (${names.join(' → ')}).`);
  }
  const makes = parseAmount(sub.makesQty ?? '');
  if (makes === null || makes <= 0) throw new CostingError(`${name}: set how much one batch makes.`);
  const { total, lines } = dishCost(sub.lines, ctx, [...path, sub.id]);
  if (total === null) {
    // A loop is explained where it was found, so pass that message up rather than a vaguer one.
    const loop = lines.find((l) => l.error?.includes('ends up using itself'))?.error;
    throw new CostingError(loop ?? `${name} has a line that can't be costed. Open it to fix it.`);
  }
  return total / convert(makes, sub.makesUnit ?? 'floz', unit);
}

/** What one line costs: from the price list, from a sub-recipe, or from its own typed fields. */
export function lineCost(line: DishLine, ctx: CostContext, path: string[] = []): LineCost {
  const qty = parseAmount(line.qty);
  if (line.recipeId) {
    const sub = ctx.dishes.get(line.recipeId) ?? null;
    if (!sub) {
      return {
        cost: null,
        error: `${line.name || 'This sub-recipe'} was deleted. Pick it again or remove this line.`,
        empty: false,
        linked: null,
        sub: null,
      };
    }
    if (qty === null) return { cost: null, error: null, empty: true, linked: null, sub };
    try {
      return { cost: qty * subRecipeUnitCost(sub, line.unit, ctx, path), error: null, empty: false, linked: null, sub };
    } catch (e) {
      return { cost: null, error: e instanceof Error ? e.message : 'Can’t be costed.', empty: false, linked: null, sub };
    }
  }

  const linked = line.ingredientId ? ctx.ingredients.get(line.ingredientId) ?? null : null;
  const label = line.name || linked?.name || 'This ingredient';
  try {
    if (linked) {
      if (qty === null) return { cost: null, error: null, empty: true, linked, sub: null };
      return { cost: qty * costPerUsableUnit(toPurchasedItem(linked), line.unit), error: null, empty: false, linked, sub: null };
    }
    const price = parseAmount(line.price);
    const packSize = parseAmount(line.packSize);
    const yieldPct = parseAmount(line.yieldPct);
    if (price === null || packSize === null || qty === null) return { cost: null, error: null, empty: true, linked: null, sub: null };
    const item = { price, packSize, packUnit: line.packUnit, yieldPct: (yieldPct ?? 100) / 100 };
    return { cost: qty * costPerUsableUnit(item, line.unit), error: null, empty: false, linked: null, sub: null };
  } catch (e) {
    return { cost: null, error: `${label}: ${e instanceof Error ? e.message : 'can’t be costed.'}`, empty: false, linked, sub: null };
  }
}

/** The sum of the filled-in lines, or null while any line has a problem or none is filled in. */
export function dishCost(
  lines: DishLine[],
  ctx: CostContext,
  path: string[] = [],
): { total: number | null; lines: LineCost[] } {
  const costs = lines.map((l) => lineCost(l, ctx, path));
  const filled = costs.filter((c) => !c.empty);
  const total = filled.length > 0 && !filled.some((c) => c.error) ? filled.reduce((t, c) => t + (c.cost ?? 0), 0) : null;
  return { total, lines: costs };
}

/** A line that follows a price-list ingredient, with the ingredient's fields copied in. */
export function linkLine(line: DishLine, i: Ingredient): DishLine {
  return {
    ...line,
    ingredientId: i.id,
    recipeId: null,
    name: i.name,
    price: String(i.price),
    packSize: String(i.pack_size),
    packUnit: i.pack_unit,
    yieldPct: String(Math.round(i.yield_pct * 1000) / 10),
  };
}

/** A line that uses a sub-recipe, measured in the unit the batch is made in. */
export function linkSubRecipe(line: DishLine, sub: Dish): DishLine {
  return { ...line, recipeId: sub.id, ingredientId: null, name: sub.name, unit: sub.makesUnit ?? line.unit };
}

export function isSub(d: Dish): boolean {
  return d.kind === 'sub';
}

/** The dish's target as a fraction: its own if valid, else 30%. */
export function targetOf(d: Dish): { target: number; isDefault: boolean } {
  const t = parseAmount(d.targetPct);
  return t !== null && isValidTarget(t / 100) ? { target: t / 100, isDefault: false } : { target: 0.3, isDefault: true };
}

export function newId(): string {
  return crypto.randomUUID();
}

// ---------- Database ----------

const COLUMNS = 'id, name, kind, lines, menu_price, target_pct, makes_qty, makes_unit, prep_par, sold, matrix, course, signature';

function fromRow(row: Record<string, unknown>): Dish {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    kind: row.kind === 'sub' ? 'sub' : 'dish',
    lines: Array.isArray(row.lines) ? (row.lines as DishLine[]) : [],
    menuPrice: row.menu_price == null ? '' : String(row.menu_price),
    targetPct: row.target_pct == null ? '30' : String(Number(row.target_pct)),
    makesQty: row.makes_qty == null ? '' : String(row.makes_qty),
    makesUnit: (row.makes_unit as Unit) ?? 'floz',
    ...(row.kind === 'sub' && row.prep_par != null && Number(row.prep_par) > 0 ? { prepPar: String(Number(row.prep_par)) } : {}),
    sold: row.sold == null ? '' : String(row.sold),
    matrix: cleanMatrix(row.matrix),
    ...(row.kind !== 'sub' && cleanCourse(row.course) ? { course: cleanCourse(row.course) } : {}),
    ...(row.kind !== 'sub' && row.signature === true ? { signature: true } : {}),
  };
}

export function toRow(dish: Dish, venueId: string) {
  const sub = dish.kind === 'sub';
  const menuPrice = parseAmount(dish.menuPrice);
  const target = parseAmount(dish.targetPct);
  const makes = parseAmount(dish.makesQty ?? '');
  const sold = parseAmount(dish.sold ?? '');
  const prepPar = parseAmount(dish.prepPar ?? '');
  return {
    id: dish.id,
    venue_id: venueId,
    kind: sub ? 'sub' : 'dish',
    name: dish.name.trim().slice(0, 120),
    lines: dish.lines.slice(0, MAX_LINES),
    menu_price: !sub && menuPrice != null && menuPrice >= 0 ? Math.round(menuPrice * 100) / 100 : null,
    target_pct: !sub && target != null && target > 0 && target < 100 ? target : null,
    makes_qty: sub && makes != null && makes > 0 ? makes : null,
    makes_unit: sub ? dish.makesUnit ?? 'floz' : null,
    prep_par: sub && prepPar != null && prepPar > 0 && prepPar <= 1000 ? Math.round(prepPar * 100) / 100 : null,
    sold: !sub && sold != null && sold >= 0 ? sold : null,
    matrix: sub ? {} : cleanMatrix(dish.matrix),
    course: sub ? null : cleanCourse(dish.course),
    signature: !sub && dish.signature === true,
  };
}

/** Every venue's dishes and sub-recipes at once (your rows only), for The Pass. */
export async function listDishesByVenue(db: SupabaseClient): Promise<Map<string, Dish[]>> {
  const { data, error } = await db.from('food_dishes').select(`${COLUMNS}, venue_id`);
  if (error) throw new Error(error.message);
  const out = new Map<string, Dish[]>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const id = String(row.venue_id ?? '');
    out.set(id, [...(out.get(id) ?? []), fromRow(row)]);
  }
  return out;
}

export async function listDishes(db: SupabaseClient, venueId: string): Promise<Dish[]> {
  const { data, error } = await db.from('food_dishes').select(COLUMNS).eq('venue_id', venueId).order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

/** Saves a dish or sub-recipe (new or changed). The id is made in the browser, so saving twice can't duplicate it. */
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
