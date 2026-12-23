/**
 * Inventory for kitchens: what's on the shelf, what it's worth, what to order, what was used
 * between counts, and how much of that the plates sold explain. Ported from Shakewise's
 * inventory.ts; rewritten for food: counted as full packs plus a loose amount ("2 cases + 12 lb"),
 * and expected use follows dishes through sub-recipes and yield.
 * Pure functions (no React, no database), so every number is unit-tested on its own.
 *
 * Everything is in packs (the unit you buy: a 40 lb case, a 36-count box) unless it says amount,
 * which is packs × pack size in the pack's own unit (lb, each, fl oz).
 */
import { convert, UNIT_LABELS, type Unit } from './costing';
import type { Dish } from './dishes';
import { AREA_LABELS, AREAS, CATEGORIES, CATEGORY_LABELS, type Ingredient, type IngredientCategory, type StorageArea } from './ingredients';
import { parseAmount } from './parse';

/** One ingredient on a count, with its pack and price as they were that day. */
export interface CountLine {
  ingredientId: string;
  name: string;
  category: IngredientCategory;
  area: StorageArea | null;
  packSize: number;
  packUnit: Unit;
  /** Price of one pack on the day of the count. */
  price: number;
  /** Unopened packs. */
  full: number;
  /** The open pack, in the pack's unit: 12 (lb) of a 40 lb case. */
  loose: number;
  /** Packs received since the previous count (deliveries). */
  received: number;
}

/** Plates of one dish sold between the previous count and this one. */
export interface SaleLine {
  dishId: string;
  name: string;
  sold: number;
}

/**
 * A sub-recipe on a count (a sauce, stock, dressing, dough), counted like a pack: whole batches
 * plus tenths of the open one. What was in one batch, and what it cost, is kept as it was that
 * day, so an old count doesn't change when the recipe does.
 */
export interface PrepCountLine {
  dishId: string;
  name: string;
  /** "32 fl oz": what one batch makes. */
  makes: string;
  /** What one batch cost to make that day; 0 when a line couldn't be costed. */
  cost: number;
  full: number;
  /** Tenths of the open batch (0-0.9). */
  partial: number;
  /** The ingredients in one batch, in packs (through any sub-recipes inside it). */
  parts: { ingredientId: string; packs: number }[];
}

export interface FoodCount {
  id: string;
  countedAt: string;
  /** When it was saved: deliveries after this fill in the next count's Received. */
  savedAt?: string;
  /** Who saved it (a venue's team all see its counts; Staff change only their own). */
  userId?: string;
  note: string;
  lines: CountLine[];
  sales: SaleLine[];
  /** Prep counted (missing on counts saved before prep could be counted). */
  prep?: PrepCountLine[];
}

/** Six places: enough for a gram of a 50 lb sack, without float noise like 2.0500000000000003. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const nonNegative = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

function exactOnHand(line: Pick<CountLine, 'full' | 'loose' | 'packSize'>): number {
  if (!(line.packSize > 0)) return nonNegative(line.full);
  return nonNegative(line.full) + nonNegative(line.loose) / line.packSize;
}

/** Packs on hand: 2 cases + 12 lb of a 40 lb case = 2.3. */
export function onHand(line: Pick<CountLine, 'full' | 'loose' | 'packSize'>): number {
  return round6(exactOnHand(line));
}

/** Worth on the shelf, from the exact amount (a third of a case is a third, not 0.333333). */
export function lineValue(line: CountLine): number {
  return exactOnHand(line) * line.price;
}

/** "92 lb", "115 each", "2.5 gal": packs as an amount in the pack's unit. */
export function formatAmount(packs: number, packSize: number, unit: Unit): string {
  const amount = Math.round(packs * packSize * 100) / 100;
  return `${amount} ${UNIT_LABELS[unit]}`;
}

/** Batches on hand: 2 full + 0.5 = 2.5. */
export function prepOnHand(p: Pick<PrepCountLine, 'full' | 'partial'>): number {
  return round6(nonNegative(p.full) + Math.min(nonNegative(p.partial), 0.9));
}

export function prepValue(p: PrepCountLine): number {
  return prepOnHand(p) * p.cost;
}

/** The ingredients sitting in a count's prep, per ingredient, in packs. */
export function inPrep(prep: PrepCountLine[] = []): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of prep) {
    const have = prepOnHand(p);
    if (have === 0) continue;
    for (const part of p.parts) out.set(part.ingredientId, (out.get(part.ingredientId) ?? 0) + have * part.packs);
  }
  // Four places of a pack (a twentieth of an ounce of a 40 lb case): a third of a case three times is one case, not 0.999999.
  for (const [id, packs] of out) out.set(id, Math.round(packs * 1e4) / 1e4);
  return out;
}

export interface CountValue {
  /** Ingredients plus prep. */
  total: number;
  byCategory: { category: IngredientCategory; label: string; value: number; items: number }[];
  /** What the prep on hand is worth (0 when none was counted). */
  prep: number;
}

/** What the shelves are worth, in total and by category (categories with nothing counted are left out), plus prep. */
export function countValue(lines: CountLine[], prep: PrepCountLine[] = []): CountValue {
  const byCategory = CATEGORIES.map((category) => {
    const these = lines.filter((l) => l.category === category);
    return { category, label: CATEGORY_LABELS[category], value: these.reduce((s, l) => s + lineValue(l), 0), items: these.length };
  }).filter((c) => c.items > 0);
  const inPrepValue = prep.reduce((s, p) => s + prepValue(p), 0);
  return { total: byCategory.reduce((s, c) => s + c.value, 0) + inPrepValue, byCategory, prep: inPrepValue };
}

/** A blank count line for an ingredient on the price list. */
export function lineFor(ingredient: Ingredient, received = 0): CountLine {
  return {
    ingredientId: ingredient.id,
    name: ingredient.name,
    category: ingredient.category,
    area: ingredient.area ?? null,
    packSize: ingredient.pack_size,
    packUnit: ingredient.pack_unit,
    price: ingredient.price,
    full: 0,
    loose: 0,
    received: round6(nonNegative(received)),
  };
}

/** The count sheet, area by area in walking order; ingredients with no area set come last. */
export function byArea(lines: CountLine[]): { area: StorageArea | null; label: string; lines: CountLine[] }[] {
  const groups: { area: StorageArea | null; label: string; lines: CountLine[] }[] = AREAS.map((area) => ({
    area,
    label: AREA_LABELS[area],
    lines: lines.filter((l) => l.area === area),
  }));
  groups.push({ area: null, label: 'Not placed yet', lines: lines.filter((l) => !l.area || !AREAS.includes(l.area)) });
  return groups
    .filter((g) => g.lines.length > 0)
    .map((g) => ({ ...g, lines: [...g.lines].sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** Packs delivered per ingredient after a moment (the previous count's save), from scanned invoices. */
export function receivedSince(deliveries: { ingredientId: string; packs: number; receivedAt: string }[], since: string | null): Map<string, number> {
  const out = new Map<string, number>();
  if (!since) return out;
  const from = Date.parse(since);
  for (const d of deliveries) {
    if (!(Date.parse(d.receivedAt) > from)) continue;
    out.set(d.ingredientId, round6((out.get(d.ingredientId) ?? 0) + nonNegative(d.packs)));
  }
  return out;
}

/**
 * What came in for a count, by the invoices' dates: after the count before it (`fromIso`; nothing
 * when there's none, since the first count is where stock starts) up to and including this count's
 * moment (`toIso`).
 */
export function receivedBetween(
  deliveries: { ingredientId: string; packs: number; receivedAt: string }[],
  fromIso: string | null,
  toIso: string,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!fromIso) return out;
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  for (const d of deliveries) {
    const at = Date.parse(d.receivedAt);
    if (!(at > from) || !(at <= to)) continue;
    out.set(d.ingredientId, round6((out.get(d.ingredientId) ?? 0) + nonNegative(d.packs)));
  }
  return out;
}

/**
 * A count's date changed: Received follows the invoices for the new dates. A line still holding what
 * the invoices said for the old dates takes the new amount; one typed by hand is kept.
 */
export function refillReceived<L extends { ingredientId: string; received: number }>(lines: L[], before: Map<string, number>, after: Map<string, number>): L[] {
  return lines.map((l) => {
    const was = round6(before.get(l.ingredientId) ?? 0);
    if (round6(l.received) !== was) return l;
    const now = round6(after.get(l.ingredientId) ?? 0);
    return now === l.received ? l : { ...l, received: now };
  });
}

export interface OrderLine {
  ingredientId: string;
  name: string;
  category: IngredientCategory;
  onHand: number;
  par: number;
  /** Whole packs to order to get back to par. */
  order: number;
  packSize: number;
  packUnit: Unit;
  /** order × price per pack. */
  cost: number;
}

/** Everything below par, and how many whole packs to order (rounded up). */
export function orderList(lines: CountLine[], parById: Map<string, number | null | undefined>): OrderLine[] {
  const out: OrderLine[] = [];
  for (const line of lines) {
    const par = parById.get(line.ingredientId);
    if (par === null || par === undefined || par <= 0) continue;
    const have = onHand(line);
    // A hair of tolerance so 1.9 + 0.1 counts as 2, not "order 1".
    const order = Math.ceil(par - have - 1e-9);
    if (order > 0) {
      out.push({
        ingredientId: line.ingredientId,
        name: line.name,
        category: line.category,
        onHand: have,
        par,
        order,
        packSize: line.packSize,
        packUnit: line.packUnit,
        cost: order * line.price,
      });
    }
  }
  return out.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
}

export interface Usage {
  ingredientId: string;
  name: string;
  packSize: number;
  packUnit: Unit;
  price: number;
  start: number;
  received: number;
  end: number;
  /** start + received − end, in packs. */
  used: number;
  /** Of start and end, how much was in prep (sauces, stocks) rather than on the shelf. */
  startInPrep: number;
  endInPrep: number;
}

/**
 * What each ingredient actually went down by between two counts: start + received − end.
 * What's in counted prep is still on hand: a pot of marinara made since the last count
 * hasn't "used" its tomatoes yet.
 * Only ingredients on both counts with the same pack are compared; one added since, or whose
 * pack changed (a 40 lb case became a 10 lb one), has no like-for-like starting point.
 */
export function usageBetween(previous: FoodCount, current: FoodCount): Usage[] {
  const before = new Map(previous.lines.map((l) => [l.ingredientId, l]));
  const preppedBefore = inPrep(previous.prep);
  const preppedNow = inPrep(current.prep);
  return current.lines
    .filter((l) => {
      const b = before.get(l.ingredientId);
      return b !== undefined && b.packSize === l.packSize && b.packUnit === l.packUnit;
    })
    .map((l) => {
      const startInPrep = preppedBefore.get(l.ingredientId) ?? 0;
      const endInPrep = preppedNow.get(l.ingredientId) ?? 0;
      const start = round6(onHand(before.get(l.ingredientId)!) + startInPrep);
      const end = round6(onHand(l) + endInPrep);
      const received = round6(nonNegative(l.received));
      return {
        ingredientId: l.ingredientId,
        name: l.name,
        packSize: l.packSize,
        packUnit: l.packUnit,
        price: l.price,
        start,
        received,
        end,
        used: round6(start + received - end),
        startInPrep,
        endInPrep,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What the plates sold should have used, per ingredient, in packs. Each dish line linked to an
 * ingredient uses its portion divided by the yield (6 oz on the plate at 62% yield is 9.68 oz
 * bought); a line using a sub-recipe uses its share of the batch, and so on down. Lines typed in
 * by hand aren't on the price list, so they can't be counted and are left out.
 */
export function expectedUsage(sales: SaleLine[], dishes: Dish[], ingredients: Ingredient[]): Map<string, number> {
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  const dishById = new Map(dishes.map((d) => [d.id, d]));
  const packs = new Map<string, number>();

  const follow = (dish: Dish, times: number, path: string[]) => {
    for (const line of dish.lines) {
      const qty = parseAmount(line.qty);
      if (qty === null || qty <= 0) continue;
      try {
        if (line.recipeId) {
          const sub = dishById.get(line.recipeId);
          // A deleted sub-recipe, or one that ends up using itself, can't be followed.
          if (!sub || path.includes(sub.id)) continue;
          const makes = parseAmount(sub.makesQty ?? '');
          if (makes === null || makes <= 0) continue;
          follow(sub, (times * convert(qty, line.unit, sub.makesUnit ?? 'floz')) / makes, [...path, sub.id]);
        } else if (line.ingredientId) {
          const ing = ingById.get(line.ingredientId);
          if (!ing || !(ing.pack_size > 0) || !(ing.yield_pct > 0)) continue;
          const bought = convert(qty, line.unit, ing.pack_unit) / ing.yield_pct;
          packs.set(ing.id, (packs.get(ing.id) ?? 0) + (times * bought) / ing.pack_size);
        }
      } catch {
        // Weight used by volume with no conversion: the plate costing already shows the problem.
      }
    }
  };

  for (const sale of sales) {
    const dish = dishById.get(sale.dishId);
    const sold = nonNegative(sale.sold);
    if (dish && sold > 0) follow(dish, sold, [dish.id]);
  }
  for (const [id, n] of packs) packs.set(id, round6(n));
  return packs;
}

export interface VarianceLine {
  ingredientId: string;
  name: string;
  packSize: number;
  packUnit: Unit;
  used: number;
  expected: number;
  /** Logged on the Waste log in this period (spoiled, dropped, staff meals…), in packs. */
  wasted: number;
  /** used − expected − wasted, in packs. Positive: more went out than plates sold and the waste log explain (heavy portions, unlogged waste, theft). */
  gap: number;
  /** gap × price per pack. */
  gapValue: number;
  /** gap ÷ expected, when anything was expected. */
  gapPct: number | null;
}

/** Where the money went: actual use vs what sales and logged waste explain, biggest dollar gap first. */
export function variance(usage: Usage[], expected: Map<string, number>, wasted: Map<string, number> = new Map()): VarianceLine[] {
  return usage
    .map((u) => {
      const exp = expected.get(u.ingredientId) ?? 0;
      const waste = wasted.get(u.ingredientId) ?? 0;
      const gap = round6(u.used - exp - waste);
      return {
        ingredientId: u.ingredientId,
        name: u.name,
        packSize: u.packSize,
        packUnit: u.packUnit,
        used: u.used,
        expected: exp,
        wasted: waste,
        gap,
        gapValue: gap * u.price,
        gapPct: exp > 0 ? gap / exp : null,
      };
    })
    .sort((a, b) => b.gapValue - a.gapValue || a.name.localeCompare(b.name));
}

export interface VarianceSummary {
  usedValue: number;
  expectedValue: number;
  /** Logged waste, at the count's prices. */
  wastedValue: number;
  gapValue: number;
}

export function summarizeVariance(usage: Usage[], expected: Map<string, number>, wasted: Map<string, number> = new Map()): VarianceSummary {
  const usedValue = usage.reduce((s, u) => s + u.used * u.price, 0);
  const expectedValue = usage.reduce((s, u) => s + (expected.get(u.ingredientId) ?? 0) * u.price, 0);
  const wastedValue = usage.reduce((s, u) => s + (wasted.get(u.ingredientId) ?? 0) * u.price, 0);
  return { usedValue, expectedValue, wastedValue, gapValue: usedValue - expectedValue - wastedValue };
}

/** The count just before this one (by date), or null for the first. */
export function previousCount(counts: FoodCount[], current: FoodCount): FoodCount | null {
  const at = Date.parse(current.countedAt);
  const earlier = counts.filter((c) => c.id !== current.id && Date.parse(c.countedAt) < at);
  earlier.sort((a, b) => Date.parse(b.countedAt) - Date.parse(a.countedAt));
  return earlier[0] ?? null;
}
