'use client';

import { useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney, formatPct } from '@/lib/costing';
import type { Dish } from '@/lib/dishes';
import {
  bucketLabel,
  bucketRange,
  costBucketsWithSheets,
  costPct,
  dayOfIso,
  purchasesIn,
  rangeBucket,
  usedShares,
  wasteIn,
  type Bucket,
  type CategoryPick,
  type DayRange,
  type Grain,
} from '@/lib/food-cost';
import { monthCost, monthPct, monthSalesTotal, type MonthTotals } from '@/lib/month-totals';
import { CATEGORIES, CATEGORY_LABELS, type Ingredient } from '@/lib/ingredients';
import type { FoodCount } from '@/lib/inventory';

type Pick = Grain | 'dates';

const GRAINS: { id: Pick; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
  { id: 'dates', label: 'Pick dates' },
];

const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * Food cost from your counts (ported from Shakewise's month card and Compare): by month, quarter or
 * year, for the whole kitchen or one category, and where the money went. A period runs count to
 * count and falls where the count that closes it does.
 */
export default function FoodCostView({
  counts,
  dishes,
  ingredients,
  uploads = [],
  waste = [],
  sheets = [],
  canEdit = false,
  onEditSheet,
  onRemoveSheet,
}: {
  counts: FoodCount[];
  dishes: Dish[];
  ingredients: Ingredient[];
  /** Invoices, by the date on them: what was bought. */
  uploads?: { kind: string; docDate: string; total: number }[];
  /** Waste, by the day it happened. */
  waste?: { loggedAt: string; amount: number; unitCost: number }[];
  /** Months entered from the kitchen's own sheet (Add a past month). */
  sheets?: MonthTotals[];
  /** A manager: may edit or remove a sheet month. */
  canEdit?: boolean;
  onEditSheet?: (t: MonthTotals) => void;
  onRemoveSheet?: (month: string) => Promise<void>;
}) {
  const [grain, setGrain] = useState<Pick>('month');
  const [category, setCategory] = useState<CategoryPick>('all');
  // "Pick dates": any stretch of days, from the first of this month to today until changed.
  const [range, setRange] = useState<DayRange>(() => {
    const today = dayOfIso(new Date().toISOString());
    return { from: `${today.slice(0, 7)}-01`, to: today };
  });
  const custom = useMemo(() => (grain === 'dates' ? rangeBucket(counts, dishes, ingredients, range) : null), [counts, dishes, ingredients, grain, range]);
  const buckets: Bucket[] = useMemo(
    () => (grain === 'dates' ? (custom ? [custom] : []) : costBucketsWithSheets(counts, dishes, ingredients, grain, sheets)),
    [counts, dishes, ingredients, grain, custom, sheets],
  );
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (counts.length < 2 && sheets.length === 0) return null;
  const open = buckets.find((b) => b.key === openKey) ?? buckets[0];
  const shares = open ? usedShares(open) : [];
  const openRange = open ? (open.key === 'dates' ? range : bucketRange(open.key)) : null;
  const purchases = openRange ? purchasesIn(uploads, openRange) : null;
  const wasted = openRange ? wasteIn(waste, openRange) : null;
  const nameOf = (b: Bucket) => (b.key === 'dates' ? b.label : bucketLabel(b.key, grain === 'month'));

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5" data-testid="food-cost">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl text-cream">{sheets.length ? 'Food cost by month' : 'Food cost from your counts'}</h3>
          <p className="text-sm text-muted">
            What went out of the kitchen (start + received − end, at cost) over what the plates sold brought in
            {sheets.length ? ', from your counts and the months entered from your own sheet' : ''}.
          </p>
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
                  if (g.id === 'dates') track('inventory_dates_picked', { custom: true });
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

      {grain === 'dates' && (
        <div className="flex flex-wrap items-end gap-2" data-testid="food-cost-dates">
          <label className="flex flex-col gap-1 text-xs text-muted">
            From
            <input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => e.target.value && setRange({ from: e.target.value, to: range.to < e.target.value ? e.target.value : range.to })}
              className="min-h-9 rounded-md border border-line bg-raised px-3 text-sm text-cream"
              data-testid="food-cost-from"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            To
            <input
              type="date"
              value={range.to}
              min={range.from}
              onChange={(e) => e.target.value && setRange({ from: range.from > e.target.value ? e.target.value : range.from, to: e.target.value })}
              className="min-h-9 rounded-md border border-line bg-raised px-3 text-sm text-cream"
              data-testid="food-cost-to"
            />
          </label>
          {custom && (
            <p className="pb-2 text-xs text-muted" data-testid="food-cost-range-counts">
              {custom.counts === 0
                ? 'No counts in these dates. Stock shown is from your last count before them.'
                : `${custom.counts} ${custom.counts === 1 ? 'count' : 'counts'}, ${custom.periods} ${custom.periods === 1 ? 'period' : 'periods'} ending in these dates.`}
            </p>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <th className="py-2 font-normal">{grain === 'dates' ? 'Dates' : GRAINS.find((g) => g.id === grain)!.label}</th>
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
                      {nameOf(b)}
                    </button>
                    {(b.sheetMonths ?? 0) > 0 && (
                      <span className="ml-2 rounded-full border border-copper/60 px-2 py-0.5 text-[11px] text-copper" data-testid="food-cost-from-sheet">
                        {b.sheetMonths === b.periods ? 'From your sheet' : `${b.sheetMonths} from your sheet`}
                      </span>
                    )}
                    {(b.sheetMonths ?? 0) > 0 && category !== 'all' && (
                      <span className="block text-xs text-muted">A sheet gives one cost for all food, so its months show under All food only.</span>
                    )}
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

      {open?.sheet && (
        <SheetMonth
          totals={open.sheet}
          name={nameOf(open)}
          counts={counts.filter((c) => c.countedAt.slice(0, 7) === open.sheet!.month || dayOfIso(c.countedAt).slice(0, 7) === open.sheet!.month).length}
          canChange={canEdit}
          onEdit={() => onEditSheet?.(open.sheet!)}
          onRemove={async () => {
            await onRemoveSheet?.(open.sheet!.month);
            setOpenKey(null);
          }}
        />
      )}
      {open && !open.sheet && (
        <div className="flex flex-col gap-2 border-t border-line pt-3" data-testid="food-cost-detail">
          <p className="text-sm text-cream">
            {nameOf(open)}
            {open.opening && open.closing && (
              <span className="text-muted">
                {' '}
                · on hand {formatMoney(open.opening.value)} ({dayText(open.opening.at)}) → {formatMoney(open.closing.value)} ({dayText(open.closing.at)})
              </span>
            )}
          </p>
          {purchases && wasted && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-muted">Purchases</dt>
                <dd className="tabular-nums text-cream" data-testid="food-cost-purchases">
                  {formatMoney(purchases.total)}
                </dd>
                <dd className="text-xs text-muted">
                  {purchases.invoices} {purchases.invoices === 1 ? 'invoice' : 'invoices'} dated in it
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Waste</dt>
                <dd className="tabular-nums text-cream" data-testid="food-cost-waste">
                  {formatMoney(wasted.total)}
                </dd>
                <dd className="text-xs text-muted">{wasted.entries} logged</dd>
              </div>
            </dl>
          )}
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
          <p className="text-xs text-muted" data-testid="food-cost-by-date">
            Everything here goes by the date it happened (the count date, the date on the invoice, the day waste was logged), however late it was entered.
          </p>
        </div>
      )}
    </section>
  );
}

/** A month entered from the kitchen's own sheet: its food cost and the numbers behind it. */
function SheetMonth({
  name,
  totals: t,
  counts,
  canChange,
  onEdit,
  onRemove,
}: {
  name: string;
  totals: MonthTotals;
  counts: number;
  canChange: boolean;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState<'idle' | 'busy' | 'failed'>('idle');
  const pct = monthPct(t);
  const stat = (label: string, value: string, testId: string, hint?: string) => (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular-nums text-cream" data-testid={testId}>
        {value}
      </dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
  const salesParts = (
    [
      ['Food', t.sales.food],
      ['Catering', t.sales.catering],
      ['Other', t.sales.other],
    ] as [string, number][]
  ).filter(([, v]) => v > 0);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3" data-testid="month-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-cream" data-testid="month-name">
          {name} food cost
          <span className="ml-2 rounded-full border border-copper/60 px-2 py-0.5 text-[11px] text-copper" data-testid="month-from-sheet">
            From your sheet
          </span>
        </p>
        {/* Two decimals, as month-end sheets write it, so it reads the same as theirs. */}
        <p className="font-serif text-3xl tabular-nums text-cream" data-testid="month-pct">
          {pct === null ? '—' : `${(pct * 100).toFixed(2)}%`}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        {stat('Used, at cost', formatMoney(monthCost(t)), 'month-used')}
        {stat('Food sales', formatMoney(monthSalesTotal(t)), 'month-sales', salesParts.length > 1 ? salesParts.map(([k, v]) => `${k} ${formatMoney(v)}`).join(' · ') : undefined)}
        {stat('Purchases', formatMoney(t.purchases), 'month-purchases')}
        {stat('Opening stock', formatMoney(t.opening), 'month-opening')}
        {stat('Closing stock', formatMoney(t.closing), 'month-closing')}
        {stat('Left without being sold', formatMoney(t.otherOut), 'month-other-out', t.otherNote || undefined)}
      </dl>
      <p className="text-xs text-muted" data-testid="month-counts">
        Entered from {t.source ? `“${t.source}”` : 'your numbers'}: opening stock + purchases − closing stock − what left without being sold,
        over food sales.
        {counts > 0 ? ` ${counts} ${counts === 1 ? 'count is' : 'counts are'} in ${name} too; this month's % uses your sheet.` : ''}
      </p>
      {canChange && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" onClick={onEdit} className="min-h-11 text-copper hover:underline" data-testid="month-sheet-edit">
            Edit numbers
          </button>
          {confirming ? (
            <>
              <span className="text-muted">Remove {name}&apos;s numbers? This can&apos;t be undone.</span>
              <button
                type="button"
                disabled={removing === 'busy'}
                onClick={() => {
                  setRemoving('busy');
                  onRemove().then(
                    () => setRemoving('idle'),
                    () => setRemoving('failed'),
                  );
                }}
                className="min-h-11 text-bad hover:underline disabled:opacity-50"
                data-testid="month-sheet-remove-confirm"
              >
                Remove
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="min-h-11 text-muted hover:text-cream">
                Keep
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="min-h-11 text-muted hover:text-cream" data-testid="month-sheet-remove">
              Remove
            </button>
          )}
          {removing === 'failed' && (
            <span className="text-bad" role="alert">
              It couldn&apos;t be removed. Try again.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
