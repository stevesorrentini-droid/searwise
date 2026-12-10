import { analyzeMenu, MENU_ADVICE, suggestedPrice, targetStatus, type MenuClass, type TargetStatus } from './costing';
import { dishCost, isSub, targetOf, type CostContext, type Dish } from './dishes';
import { parseAmount } from './parse';

/**
 * Menu check-up: every dish on one screen, worst food cost % first, with the price that fixes
 * anything over target and, once plates sold are entered, its menu engineering group.
 */
export interface MenuRow {
  dish: Dish;
  cost: number | null;
  /** Why the cost is missing, in plain words. */
  costProblem: string | null;
  price: number | null;
  target: number;
  targetIsDefault: boolean;
  pct: number | null;
  status: TargetStatus | null;
  /** Lowest price that hits the target, rounded up to the next 25 cents. */
  suggested: number | null;
  sold: number | null;
  group: MenuClass | null;
  advice: string | null;
}

export interface MenuCheck {
  rows: MenuRow[];
  /** Dishes with both a cost and a menu price. */
  complete: number;
  over: number;
  /** Weighted by plates sold when any are entered; otherwise the plain average. */
  menuPct: number | null;
  weighted: boolean;
  /** What repricing every over-target dish adds, per plate of each. */
  repriceGain: number;
}

export function checkMenu(dishes: Dish[], ctx: CostContext): MenuCheck {
  const rows: MenuRow[] = dishes
    .filter((d) => !isSub(d))
    .map((dish) => {
      const { total, lines } = dishCost(dish.lines, ctx, [dish.id]);
      const problem = lines.find((l) => l.error)?.error ?? (total === null ? 'Add ingredients with prices.' : null);
      const priceRaw = parseAmount(dish.menuPrice);
      const price = priceRaw !== null && priceRaw > 0 ? priceRaw : null;
      const { target, isDefault } = targetOf(dish);
      const pct = total !== null && price !== null ? total / price : null;
      const soldRaw = parseAmount(dish.sold ?? '');
      return {
        dish,
        cost: total,
        costProblem: total === null ? problem : null,
        price,
        target,
        targetIsDefault: isDefault,
        pct,
        status: pct === null ? null : targetStatus(pct, target),
        suggested: total === null ? null : suggestedPrice(total, target),
        sold: soldRaw !== null && soldRaw >= 0 ? soldRaw : null,
        group: null,
        advice: null,
      };
    });

  const complete = rows.filter((r) => r.pct !== null);
  const withSales = complete.filter((r) => (r.sold ?? 0) > 0);
  let menuPct: number | null = null;
  let weighted = false;

  if (withSales.length > 0) {
    const result = analyzeMenu(
      complete.map((r) => ({ name: r.dish.id, cost: r.cost!, price: r.price!, sold: r.sold ?? 0 })),
    );
    for (const item of result.items) {
      const row = complete.find((r) => r.dish.id === item.name)!;
      row.group = item.class;
      row.advice = MENU_ADVICE[item.class];
    }
    menuPct = result.menuPct;
    weighted = true;
  } else if (complete.length > 0) {
    menuPct = complete.reduce((t, r) => t + r.pct!, 0) / complete.length;
  }

  const over = complete.filter((r) => r.status === 'Over target');
  const repriceGain = over.reduce((t, r) => t + (r.suggested! - r.price!), 0);

  // Worst cost % first; dishes missing a cost or a price go last, by name.
  rows.sort((a, b) => {
    if (a.pct !== null && b.pct !== null) return b.pct - a.pct;
    if (a.pct !== null) return -1;
    if (b.pct !== null) return 1;
    return a.dish.name.localeCompare(b.dish.name);
  });

  return { rows, complete: complete.length, over: over.length, menuPct, weighted, repriceGain };
}
