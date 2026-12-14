'use client';

import { useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney, formatPct } from '@/lib/costing';
import type { Dish } from '@/lib/dishes';
import { costBuckets, costPct, usedShares, bucketLabel, type CategoryPick, type Grain } from '@/lib/food-cost';
import { CATEGORIES, CATEGORY_LABELS, type Ingredient } from '@/lib/ingredients';
import type { FoodCount } from '@/lib/inventory';

const GRAINS: { id: Grain; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * Food cost from your counts (ported from Shakewise's month card and Compare): by month, quarter or
 * year, for the whole kitchen or one category, and where the money went. A period runs count to
 * count and falls where the count that closes it does.
 */
export default function FoodCostView({ counts, dishes, ingredients }: { counts: FoodCount[]; dishes: Dish[]; ingredients: Ingredient[] }) {
  const [grain, setGrain] = useState<Grain>('month');
  const [category, setCategory] = useState<CategoryPick>('all');
  const buckets = useMemo(() => costBuckets(counts, dishes, ingredients, grain), [counts, dishes, ingredients, grain]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (counts.length < 2) return null;
  const open = buckets.find((b) => b.key === openKey) ?? buckets[0];
  const shares = open ? usedShares(open) : [];

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5" data-testid="food-cost">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl text-cream">Food cost from your counts</h3>
          <p className="text-sm text-muted">What went out of the kitchen (start + received − end, at cost) over what the plates sold brought in.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Group by" className="flex gap-1">
            {GRAINS.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={grain === g.id}
                onClick={() => {
                  setGrain(g.id);
                  setOpenKey(null);
                  track('food_cost_compare_viewed', { grain: g.id, category });
                }}
                className={'min-h-9 rounded-md px-3 text-sm ' + (grain === g.id ? 'bg-copper font-medium text-ink' : 'border border-line text-muted hover:text-cream')}
                data-testid={`food-cost-grain-${g.id}`}
              >
                {g.label}
              </button>
            ))}
          </div>
          <select
            className="min-h-9 rounded-md border border-line bg-raised px-2 text-sm text-cream"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as CategoryPick);
              track('food_cost_compare_viewed', { grain, category: e.target.value });
            }}
            aria-label="Category"
            data-testid="food-cost-category"
          >
            <option value="all">All food</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <th className="py-2 font-normal">{GRAINS.find((g) => g.id === grain)!.label}</th>
              <th className="py-2 text-right font-normal">Used</th>
              <th className="py-2 text-right font-normal">Sales</th>
              <th className="py-2 text-right font-normal">Food cost</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => {
              const pct = costPct(b, category);
              return (
                <tr
                  key={b.key}
                  className={'cursor-pointer border-t border-line ' + (b.key === open?.key ? 'text-cream' : 'text-muted hover:text-cream')}
                  onClick={() => setOpenKey(b.key)}
                  data-testid="food-cost-row"
                >
                  <td className="py-2">
                    <button type="button" className="text-left" onClick={() => setOpenKey(b.key)} data-testid="food-cost-label">
                      {bucketLabel(b.key, grain === 'month')}
                    </button>
                    {b.periodsWithoutSales > 0 && (
                      <span className="block text-xs text-muted">
                        {b.periodsWithoutSales} of {b.periods} period{b.periods === 1 ? '' : 's'} without sales, left out of the %
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right tabular-nums" data-testid="food-cost-used">
                    {formatMoney(Math.max(0, b.used[category]))}
                  </td>
                  <td className="py-2 text-right tabular-nums" data-testid="food-cost-sales">
                    {b.sales[category] > 0 ? formatMoney(b.sales[category]) : '—'}
                  </td>
                  <td className="py-2 text-right tabular-nums" data-testid="food-cost-pct">
                    {pct === null ? 'Add sales' : formatPct(pct)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {open && (
        <div className="flex flex-col gap-2 border-t border-line pt-3" data-testid="food-cost-detail">
          <p className="text-sm text-cream">
            {bucketLabel(open.key, grain === 'month')}
            {open.opening && open.closing && (
              <span className="text-muted">
                {' '}
                · on hand {formatMoney(open.opening.value)} ({dayText(open.opening.at)}) → {formatMoney(open.closing.value)} ({dayText(open.closing.at)})
              </span>
            )}
          </p>
          {shares.length > 0 && (
            <ul className="flex flex-col gap-1" data-testid="food-cost-shares">
              {shares.map((s) => (
                <li key={s.category} className="flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-muted">{CATEGORY_LABELS[s.category]}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded bg-raised">
                    <span className="block h-full bg-copper" style={{ width: `${Math.round(s.share * 100)}%` }} />
                  </span>
                  <span className="w-28 shrink-0 text-right tabular-nums text-cream" data-testid="food-cost-share">
                    {formatMoney(s.value)} · {formatPct(s.share)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
