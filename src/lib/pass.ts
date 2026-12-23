/**
 * The Pass in Searwise: every venue on one screen, each with a glance at its kitchen, and a line
 * (and a door) for its bar in Shakewise, the sister app on the same account. Like the pass in a
 * kitchen, where everything is checked before it goes out. Shakewise has its own Pass with the
 * doors the other way round. Pure functions only; the screen is src/components/ThePass.tsx.
 */
import { context, isSub, type Dish } from './dishes';
import type { Ingredient } from './ingredients';
import { countValue, type FoodCount } from './inventory';
import { checkMenu } from './menu-check';

export interface KitchenData {
  ingredients: Ingredient[];
  dishes: Dish[];
  /** Newest count first. */
  counts: FoodCount[];
}

export type KitchenGlance =
  /** Menu food cost: weighted by plates sold when entered, else the average of priced dishes. */
  | { kind: 'menu'; pct: number; weighted: boolean; priced: number; over: number; dishes: number }
  /** No priced dish yet, but a count: what's on the shelf. */
  | { kind: 'shelf'; value: number; at: string }
  /** Ingredients or unpriced dishes only. */
  | { kind: 'started'; ingredients: number; dishes: number }
  | { kind: 'empty' };

export interface KitchenCard {
  glance: KitchenGlance;
  /** The newest count, shown under a menu glance too. */
  lastCount: { at: string; value: number } | null;
  subs: number;
}

export function kitchenCard(data: KitchenData | undefined): KitchenCard {
  const k = data ?? { ingredients: [], dishes: [], counts: [] };
  const latest = k.counts[0];
  const lastCount = latest ? { at: latest.countedAt, value: countValue(latest.lines, latest.prep).total } : null;
  const dishes = k.dishes.filter((d) => !isSub(d));
  const subs = k.dishes.length - dishes.length;
  const check = checkMenu(k.dishes, context(k.ingredients, k.dishes));
  let glance: KitchenGlance;
  if (check.menuPct !== null && check.complete > 0) {
    glance = { kind: 'menu', pct: check.menuPct, weighted: check.weighted, priced: check.complete, over: check.over, dishes: dishes.length };
  } else if (lastCount) {
    glance = { kind: 'shelf', value: lastCount.value, at: lastCount.at };
  } else if (k.ingredients.length || k.dishes.length) {
    glance = { kind: 'started', ingredients: k.ingredients.length, dishes: dishes.length };
  } else {
    glance = { kind: 'empty' };
  }
  return { glance, lastCount, subs };
}

/** A venue's bar in Shakewise: counts only (its beverage cost lives on Shakewise's own Pass). */
export interface BarData {
  items: number;
  cocktails: number;
  batches: number;
  lastCountAt: string | null;
}

/** Groups Shakewise rows by venue into each venue's bar. */
export function barsByVenue(
  items: { venue_id?: unknown }[],
  cocktails: { venue_id?: unknown; batch?: unknown }[],
  counts: { venue_id?: unknown; counted_at?: unknown }[],
): Map<string, BarData> {
  const out = new Map<string, BarData>();
  const get = (id: unknown) => {
    const key = String(id ?? '');
    if (!out.has(key)) out.set(key, { items: 0, cocktails: 0, batches: 0, lastCountAt: null });
    return out.get(key)!;
  };
  for (const r of items) get(r.venue_id).items++;
  for (const r of cocktails) get(r.venue_id)[r.batch ? 'batches' : 'cocktails']++;
  for (const r of counts) {
    const bar = get(r.venue_id);
    const at = typeof r.counted_at === 'string' ? r.counted_at : null;
    if (at && (!bar.lastCountAt || Date.parse(at) > Date.parse(bar.lastCountAt))) bar.lastCountAt = at;
  }
  return out;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "24 items priced · 6 cocktails · 2 batches", or null when the venue has no bar in Shakewise. */
export function barSummary(b: BarData | undefined): string | null {
  if (!b || (b.items === 0 && b.cocktails === 0 && b.batches === 0 && !b.lastCountAt)) return null;
  const parts: string[] = [];
  if (b.items) parts.push(`${plural(b.items, 'item')} priced`);
  if (b.cocktails) parts.push(plural(b.cocktails, 'cocktail'));
  if (b.batches) parts.push(plural(b.batches, 'batch', 'batches'));
  return parts.length ? parts.join(' · ') : 'Counted, nothing priced yet';
}

/** "today", "yesterday", "3 days ago", or a date. */
export function whenText(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  const day = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  const days = day(now) - day(then);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
