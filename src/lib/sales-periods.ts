/**
 * Sales go on the count that closes their period: a report for Nov 15 to Nov 30 belongs on the
 * Nov 30 count (the one after Nov 15). These find that count from the dates on a report, so a
 * report from any past period can be put where it belongs. Ported from Shakewise. Pure functions.
 */
import type { FoodCount, SaleLine } from './inventory';

export interface SalesPeriod {
  /** The count that closes the period; its sales are the period's. */
  countId: string;
  /** The count before it, where the period starts. */
  from: string;
  to: string;
  /** Dishes already entered on it. */
  dishes: number;
}

/** Every period (count to count), newest first. `counts` in any order. */
export function salesPeriods(counts: FoodCount[]): SalesPeriod[] {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const out: SalesPeriod[] = [];
  for (let i = 1; i < byDate.length; i++) {
    out.push({ countId: byDate[i].id, from: byDate[i - 1].countedAt, to: byDate[i].countedAt, dishes: byDate[i].sales.filter((s) => s.sold > 0).length });
  }
  return out.reverse();
}

/** Whole days from a count (its local day) to a yyyy-mm-dd date. */
function daysApart(countIso: string, day: string): number {
  const c = new Date(countIso);
  const countDay = Date.UTC(c.getFullYear(), c.getMonth(), c.getDate());
  const [y, m, d] = day.split('-').map(Number);
  return Math.abs(Date.UTC(y, m - 1, d) - countDay) / 86_400_000;
}

/** How far a report's dates sit from a period (0 = lines up, a day either way allowed for). */
function distance(p: SalesPeriod, from: string, to: string): number {
  return Math.max(0, daysApart(p.from, from) - 1) + Math.max(0, daysApart(p.to, to) - 1);
}

/**
 * The period a report with these dates belongs to: the closest, if it's within a few days
 * (counts are often taken the morning after close). Null with no dates, or nothing close.
 */
export function periodForReport(periods: SalesPeriod[], from: string, to: string, slackDays = 3): SalesPeriod | null {
  if (!from || !to) return null;
  let best: SalesPeriod | null = null;
  let bestDistance = Infinity;
  for (const p of periods) {
    const d = distance(p, from, to);
    if (d < bestDistance) {
      best = p;
      bestDistance = d;
    }
  }
  return best && bestDistance <= slackDays ? best : null;
}

/** "Nov 15 to Nov 30" */
export function periodLabel(p: Pick<SalesPeriod, 'from' | 'to'>): string {
  const short = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${short(p.from)} to ${short(p.to)}`;
}

/** "Nov 15 to Nov 30" from a report's yyyy-mm-dd dates. */
export function reportLabel(from: string, to: string): string {
  const short = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  return from === to ? short(from) : `${short(from)} to ${short(to)}`;
}

/** Plates sold, as a count's sales: named, whole numbers, nothing at zero. */
export function salesFromSold(sold: Record<string, number>, dishes: { id: string; name: string }[]): SaleLine[] {
  const names = new Map(dishes.map((d) => [d.id, d.name]));
  return Object.entries(sold)
    .filter(([id, n]) => names.has(id) && n > 0)
    .map(([id, n]) => ({ dishId: id, name: names.get(id) as string, sold: Math.floor(n) }));
}
