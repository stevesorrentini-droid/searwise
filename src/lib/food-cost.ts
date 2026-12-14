/**
 * Food cost % from counts (ported from Shakewise's monthly.ts and compare.ts): what went out of the
 * kitchen between counts (start + received − end, at cost) over what the plates sold in those
 * periods brought in. A period runs count to count and falls in the month, quarter or year of the
 * count that closes it.
 *
 * By category: what was used is each ingredient's own category; a dish's sales are shared out by
 * what its ingredients cost (a steak frites is mostly protein, some produce). Pure functions only.
 */
import { parseAmount } from './parse';
import type { Dish } from './dishes';
import { CATEGORIES, type Ingredient, type IngredientCategory } from './ingredients';
import { countValue, expectedUsage, usageBetween, type FoodCount } from './inventory';

export type Grain = 'month' | 'quarter' | 'year';
export type CategoryPick = 'all' | IngredientCategory;

type Amounts = Record<CategoryPick, number>;
const zero = (): Amounts => Object.fromEntries([['all', 0], ...CATEGORIES.map((c) => [c, 0])]) as Amounts;

export interface Bucket {
  /** 2026-11, 2026-Q4 or 2026 */
  key: string;
  label: string;
  /** What went out of the kitchen, at cost, in every period. */
  used: Amounts;
  /** What went out in periods that have sales: the top of the %. */
  usedWithSales: Amounts;
  /** What the plates sold for, shared out by category. */
  sales: Amounts;
  periods: number;
  periodsWithoutSales: number;
  /** Stock value where it starts (the count before its first period) and at its last count. */
  opening: { at: string; value: number } | null;
  closing: { at: string; value: number } | null;
}

/** The month, quarter or year a count falls in (in the viewer's time zone). */
export function bucketOf(iso: string, grain: Grain): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  if (grain === 'year') return String(y);
  if (grain === 'quarter') return `${y}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  return `${y}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "December 2026" for a month (long), "Q4 2026", "2026" */
export function bucketLabel(key: string, long = false): string {
  if (/^\d{4}$/.test(key)) return key;
  const q = key.match(/^(\d{4})-Q(\d)$/);
  if (q) return `Q${q[2]} ${q[1]}`;
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric' });
}

/** A dish's menu price, or 0 for a sub-recipe or one with no price. */
export function dishPrice(dish: Pick<Dish, 'menuPrice' | 'kind'> | undefined): number {
  if (!dish || dish.kind === 'sub') return 0;
  const p = parseAmount(dish.menuPrice);
  return p !== null && p > 0 ? p : 0;
}

/** What one count's plates sold for, shared out by category by what their ingredients cost. */
export function salesByCategory(count: Pick<FoodCount, 'sales'>, dishes: Dish[], ingredients: Ingredient[]): Amounts {
  const dishById = new Map(dishes.map((d) => [d.id, d]));
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  const out = zero();
  for (const line of count.sales) {
    const revenue = Math.max(0, line.sold) * dishPrice(dishById.get(line.dishId));
    if (revenue <= 0) continue;
    out.all += revenue;
    const cost = zero();
    for (const [id, packs] of expectedUsage([line], dishes, ingredients)) {
      const ing = ingById.get(id);
      if (ing) cost[ing.category] += packs * ing.price;
    }
    const total = CATEGORIES.reduce((s, c) => s + cost[c], 0);
    if (total > 0) for (const c of CATEGORIES) out[c] += (revenue * cost[c]) / total;
  }
  return out;
}

/** Every month, quarter or year with a period ending in it, newest first. `counts` in any order. */
export function costBuckets(counts: FoodCount[], dishes: Dish[], ingredients: Ingredient[], grain: Grain): Bucket[] {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const buckets = new Map<string, Bucket>();
  for (let i = 1; i < byDate.length; i++) {
    const current = byDate[i];
    const key = bucketOf(current.countedAt, grain);
    let b = buckets.get(key);
    if (!b) {
      const before = byDate[i - 1];
      b = { key, label: bucketLabel(key), used: zero(), usedWithSales: zero(), sales: zero(), periods: 0, periodsWithoutSales: 0, opening: { at: before.countedAt, value: countValue(before.lines).total }, closing: null };
      buckets.set(key, b);
    }
    b.periods += 1;
    b.closing = { at: current.countedAt, value: countValue(current.lines).total };
    const used = zero();
    const categoryOf = new Map(current.lines.map((l) => [l.ingredientId, l.category]));
    for (const u of usageBetween(byDate[i - 1], current)) {
      const value = u.used * u.price;
      used.all += value;
      const c = categoryOf.get(u.ingredientId);
      if (c && c in used) used[c] += value;
    }
    const sales = salesByCategory(current, dishes, ingredients);
    for (const k of Object.keys(used) as CategoryPick[]) {
      b.used[k] += used[k];
      b.sales[k] += sales[k];
      if (sales.all > 0) b.usedWithSales[k] += used[k];
    }
    if (sales.all <= 0) b.periodsWithoutSales += 1;
  }
  return [...buckets.values()].sort((a, b) => b.key.localeCompare(a.key));
}

/** Food cost for a bucket and category, or null with no sales (or nothing used) to go on. */
export function costPct(b: Pick<Bucket, 'sales' | 'usedWithSales'>, category: CategoryPick = 'all'): number | null {
  const sales = b.sales[category];
  const used = Math.max(0, b.usedWithSales[category]);
  return sales > 0.005 && used > 0.005 ? used / sales : null;
}

/** What was used, by category, largest first, with each one's share of the whole. */
export function usedShares(b: Pick<Bucket, 'used'>): { category: IngredientCategory; value: number; share: number }[] {
  const total = CATEGORIES.reduce((s, c) => s + Math.max(0, b.used[c]), 0);
  if (total <= 0) return [];
  return CATEGORIES.map((c) => ({ category: c, value: Math.max(0, b.used[c]), share: Math.max(0, b.used[c]) / total }))
    .filter((x) => x.value > 0.005)
    .sort((a, b) => b.value - a.value);
}
