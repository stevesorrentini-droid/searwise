/**
 * What an invoice changed: ingredients whose price per unit went up, and the dishes those rises
 * push up in food cost % (or over target). Worked out before saving from the before and after
 * price lists, so it doesn't depend on what came back from the database.
 */
import { UNIT_LABELS } from './costing';
import { context, type Dish } from './dishes';
import type { Ingredient } from './ingredients';
import { checkMenu } from './menu-check';

/** Rises smaller than this are noise (rounding, a few cents). */
export const RISE_THRESHOLD = 0.03;

export interface PriceRise {
  name: string;
  before: number;
  after: number;
  /** Per this unit, the ingredient's pack unit. */
  unit: string;
  change: number;
}

export interface DishImpact {
  name: string;
  beforePct: number;
  afterPct: number;
  /** Pushed over its target by this invoice (it was on target before). */
  nowOver: boolean;
  /** Lowest price that hits the target now. */
  suggested: number;
}

export interface PriceAlertReport {
  rises: PriceRise[];
  dishes: DishImpact[];
}

/** The price list with the saved changes applied: updates by id, new ones added. */
export function applyUpdates(list: Ingredient[], saved: Ingredient[]): Ingredient[] {
  const byId = new Map(saved.map((s) => [s.id, s]));
  const updated = list.map((i) => byId.get(i.id) ?? i);
  const added = saved.filter((s) => !list.some((i) => i.id === s.id));
  return [...updated, ...added];
}

export function priceRiseReport(before: Ingredient[], after: Ingredient[], dishes: Dish[]): PriceAlertReport {
  const rises: PriceRise[] = [];
  for (const a of after) {
    const b = before.find((i) => i.id === a.id);
    if (!b || b.pack_size <= 0 || a.pack_size <= 0) continue;
    // Compare in the old pack unit, so "$85 for 10 lb" vs "$28 for 3 lb" reads as $8.50 -> $9.33 per lb.
    const beforePer = b.price / b.pack_size;
    const afterPer = a.pack_unit === b.pack_unit ? a.price / a.pack_size : null;
    if (afterPer === null || !(beforePer > 0)) continue;
    const change = afterPer / beforePer - 1;
    if (change >= RISE_THRESHOLD) rises.push({ name: a.name, before: beforePer, after: afterPer, unit: UNIT_LABELS[b.pack_unit], change });
  }
  rises.sort((x, y) => y.change - x.change);

  const was = checkMenu(dishes, context(before, dishes));
  const now = checkMenu(dishes, context(after, dishes));
  const impacts: DishImpact[] = [];
  for (const row of now.rows) {
    const old = was.rows.find((r) => r.dish.id === row.dish.id);
    if (!old || old.pct === null || row.pct === null || row.suggested === null) continue;
    // A tenth of a point or more is worth showing; anything smaller rounds away on screen.
    if (row.pct - old.pct < 0.001) continue;
    impacts.push({
      name: row.dish.name,
      beforePct: old.pct,
      afterPct: row.pct,
      nowOver: old.status === 'On target' && row.status === 'Over target',
      suggested: row.suggested,
    });
  }
  // Newly over target first, then the biggest jumps.
  impacts.sort((x, y) => Number(y.nowOver) - Number(x.nowOver) || y.afterPct - y.beforePct - (x.afterPct - x.beforePct));
  return { rises, dishes: impacts };
}
