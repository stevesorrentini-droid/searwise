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
import { monthCost, monthSalesTotal, type MonthTotals } from './month-totals';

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
  /** Months in it whose numbers came from the kitchen's own sheet (Add a past month), not counts. */
  sheetMonths?: number;
  /** A month bucket that is one sheet: its numbers. */
  sheet?: MonthTotals;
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

/** One count period (the count before → `current`) added into a bucket. */
function addPeriod(b: Bucket, before: FoodCount, current: FoodCount, dishes: Dish[], ingredients: Ingredient[]) {
  b.periods += 1;
  b.closing = { at: current.countedAt, value: countValue(current.lines, current.prep).total };
  const used = zero();
  const categoryOf = new Map(current.lines.map((l) => [l.ingredientId, l.category]));
  for (const u of usageBetween(before, current)) {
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

const emptyBucket = (key: string, label: string, opening: Bucket['opening']): Bucket => ({
  key,
  label,
  used: zero(),
  usedWithSales: zero(),
  sales: zero(),
  periods: 0,
  periodsWithoutSales: 0,
  opening,
  closing: null,
});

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
      b = emptyBucket(key, bucketLabel(key), { at: before.countedAt, value: countValue(before.lines, before.prep).total });
      buckets.set(key, b);
    }
    addPeriod(b, byDate[i - 1], current, dishes, ingredients);
  }
  return [...buckets.values()].sort((a, b) => b.key.localeCompare(a.key));
}

/** Any stretch of days, both ends included (yyyy-mm-dd). */
export interface DayRange {
  from: string;
  to: string;
}

/** yyyy-mm-dd of a moment, in the time zone of whoever is looking. */
export function dayOfIso(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const inRange = (day: string, r: DayRange) => day >= r.from && day <= r.to;

/** The days a month, quarter or year bucket covers: "2026-11" is Nov 1 – Nov 30. */
export function bucketRange(key: string): DayRange {
  const pad = (n: number) => String(n).padStart(2, '0');
  const last = (y: number, m: number) => new Date(y, m, 0).getDate();
  if (/^\d{4}$/.test(key)) return { from: `${key}-01-01`, to: `${key}-12-31` };
  const q = key.match(/^(\d{4})-Q(\d)$/);
  if (q) {
    const y = +q[1];
    const endMonth = +q[2] * 3;
    return { from: `${y}-${pad(endMonth - 2)}-01`, to: `${y}-${pad(endMonth)}-${pad(last(y, endMonth))}` };
  }
  const [y, m] = key.split('-').map(Number);
  return { from: `${key}-01`, to: `${key}-${pad(last(y, m))}` };
}

/** "Nov 1 – Dec 15, 2026" */
export function rangeLabel(r: DayRange): string {
  const fmt = (day: string, year: boolean) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  };
  if (r.from === r.to) return fmt(r.to, true);
  return `${fmt(r.from, r.from.slice(0, 4) !== r.to.slice(0, 4))} – ${fmt(r.to, true)}`;
}

/**
 * Any dates picked, by the dates things happened (count dates; the sales on the counts that close
 * each period), however late they were entered: every count period ending in the range, added up.
 * With no count in it, stock stands as the last count before it left it.
 */
export function rangeBucket(counts: FoodCount[], dishes: Dish[], ingredients: Ingredient[], range: DayRange): Bucket & { counts: number } {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const isIn = (c: FoodCount) => inRange(dayOfIso(c.countedAt), range);
  const firstIndex = byDate.findIndex(isIn);
  const before = byDate.filter((c) => dayOfIso(c.countedAt) < range.from);
  const opener = firstIndex > 0 ? byDate[firstIndex - 1] : firstIndex === 0 ? byDate[0] : before[before.length - 1];
  const b = emptyBucket('dates', rangeLabel(range), opener ? { at: opener.countedAt, value: countValue(opener.lines, opener.prep).total } : null);
  for (let i = 1; i < byDate.length; i++) if (isIn(byDate[i])) addPeriod(b, byDate[i - 1], byDate[i], dishes, ingredients);
  const inside = byDate.filter(isIn);
  if (!b.closing) {
    const last = inside[inside.length - 1] ?? before[before.length - 1];
    b.closing = last ? { at: last.countedAt, value: countValue(last.lines, last.prep).total } : null;
  }
  return { ...b, counts: inside.length };
}

/** Invoices dated in the range (the date printed on them, else the day they were uploaded): what was bought. */
export function purchasesIn(uploads: { kind: string; docDate: string; total: number }[], range: DayRange): { total: number; invoices: number } {
  const list = uploads.filter((u) => u.kind === 'invoice' && inRange(u.docDate, range));
  return { total: Math.round(list.reduce((s, u) => s + u.total, 0) * 100) / 100, invoices: list.length };
}

/** Waste logged for days in the range, at its cost when logged. */
export function wasteIn(entries: { loggedAt: string; amount: number; unitCost: number }[], range: DayRange): { total: number; entries: number } {
  const list = entries.filter((w) => inRange(dayOfIso(w.loggedAt), range));
  return { total: Math.round(list.reduce((s, w) => s + Math.round(w.amount * w.unitCost * 100) / 100, 0) * 100) / 100, entries: list.length };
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

/**
 * A month from the kitchen's own sheet: its cost (opening + purchases − closing − other out) and its
 * food sales. The sheet doesn't split its cost by category, so it counts toward All food only.
 */
export function sheetBucket(t: MonthTotals): Bucket {
  const cost = Math.max(0, monthCost(t));
  const total = monthSalesTotal(t);
  const used = { ...zero(), all: cost };
  const [y, m] = t.month.split('-').map(Number);
  return {
    key: t.month,
    label: bucketLabel(t.month),
    used,
    usedWithSales: total > 0 ? { ...used } : zero(),
    sales: { ...zero(), all: total },
    periods: 1,
    periodsWithoutSales: total > 0 ? 0 : 1,
    opening: { at: new Date(y, m - 1, 1, 12).toISOString(), value: t.opening },
    closing: { at: new Date(y, m, 0, 12).toISOString(), value: t.closing },
    sheetMonths: 1,
    sheet: t,
  };
}

/**
 * costBuckets with the months entered from a sheet. A month with a sheet uses the sheet's numbers in
 * place of whatever counts ended in it (the sheet is the kitchen's own close for that month); the
 * rest come from counts. Quarters and years add their months up. Newest first.
 */
export function costBucketsWithSheets(counts: FoodCount[], dishes: Dish[], ingredients: Ingredient[], grain: Grain, sheets: MonthTotals[]): Bucket[] {
  if (sheets.length === 0) return costBuckets(counts, dishes, ingredients, grain);
  const months = new Map(costBuckets(counts, dishes, ingredients, 'month').map((b) => [b.key, b]));
  for (const t of sheets) months.set(t.month, sheetBucket(t));
  const ordered = [...months.values()].sort((a, b) => a.key.localeCompare(b.key));
  if (grain === 'month') return ordered.reverse();
  const byKey = new Map<string, Bucket>();
  for (const m of ordered) {
    const [y, mo] = m.key.split('-').map(Number);
    const key = grain === 'year' ? String(y) : `${y}-Q${Math.floor((mo - 1) / 3) + 1}`;
    let b = byKey.get(key);
    if (!b) {
      b = { key, label: bucketLabel(key), used: zero(), usedWithSales: zero(), sales: zero(), periods: 0, periodsWithoutSales: 0, opening: m.opening, closing: null, sheetMonths: 0 };
      byKey.set(key, b);
    }
    for (const k of Object.keys(b.used) as CategoryPick[]) {
      b.used[k] += m.used[k];
      b.usedWithSales[k] += m.usedWithSales[k];
      b.sales[k] += m.sales[k];
    }
    b.periods += m.periods;
    b.periodsWithoutSales += m.periodsWithoutSales;
    b.sheetMonths = (b.sheetMonths ?? 0) + (m.sheetMonths ?? 0);
    b.closing = m.closing ?? b.closing;
  }
  return [...byKey.values()].sort((a, b) => b.key.localeCompare(a.key));
}
