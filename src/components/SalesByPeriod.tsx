'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import type { FoodCount } from '@/lib/inventory';
import { periodForReport, periodLabel, reportLabel, salesFromSold, salesPeriods } from '@/lib/sales-periods';
import type { ReportDish } from '@/lib/sales-report';
import type { PendingSales } from '@/lib/pending-sales';
import SalesUpload from './SalesUpload';

/**
 * Sales for any period (ported from Shakewise): upload a POS report and it goes on the count that
 * closes the period its dates cover, or on a period you pick. A report for a period not counted
 * yet waits for the next count saved.
 */
export default function SalesByPeriod({
  counts,
  dishes,
  pending,
  canChange,
  onSaveToCount,
  onPending,
}: {
  counts: FoodCount[];
  dishes: ReportDish[];
  pending: PendingSales | null;
  /** Can this person change a count's sales? (Staff change only their own counts.) */
  canChange: (count: FoodCount) => boolean;
  onSaveToCount: (countId: string, sales: ReturnType<typeof salesFromSold>) => Promise<void>;
  onPending: (pending: PendingSales | null) => void;
}) {
  const periods = salesPeriods(counts);
  const [pick, setPick] = useState<string>('auto');
  const [done, setDone] = useState<string | null>(null);

  async function apply(sold: Record<string, number>, dates: { from: string; to: string }, fileName: string) {
    const sales = salesFromSold(sold, dishes);
    const target = pick === 'next' ? null : pick === 'auto' ? periodForReport(periods, dates.from, dates.to) : periods.find((p) => p.countId === pick) ?? null;
    if (target) {
      const count = counts.find((c) => c.id === target.countId);
      if (count && !canChange(count)) throw new Error('That count was saved by a teammate. Ask them or a Manager to add its sales.');
      await onSaveToCount(target.countId, sales);
      track('sales_report_saved', { dishes: sales.length, where: 'count' });
      setDone(`Saved ${sales.length} dish${sales.length === 1 ? '' : 'es'} sold on the ${periodLabel(target)} count. Food cost below is updated.`);
    } else {
      onPending({ sold, from: dates.from, to: dates.to, fileName });
      track('sales_report_saved', { dishes: sales.length, where: 'next_count' });
      const when = dates.from ? `${reportLabel(dates.from, dates.to)} isn't counted yet, so these` : 'These';
      setDone(`${when} go on your next count.`);
    }
    setPick('auto');
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-5" data-testid="sales-by-period">
      <div>
        <h3 className="font-serif text-xl text-cream">Sales</h3>
        <p className="text-sm text-muted">
          Plates sold turn usage into food cost %. Upload a report for any period: it goes on the count that closes the period its dates cover.
        </p>
      </div>
      {periods.length > 0 && (
        <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
          Put it on
          <select
            className="min-h-9 rounded-md border border-line bg-raised px-2 text-sm text-cream"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            data-testid="sales-period-pick"
          >
            <option value="auto">The period its dates cover</option>
            {periods.map((p) => (
              <option key={p.countId} value={p.countId}>
                {periodLabel(p)}
                {p.dishes ? ` (has ${p.dishes} dish${p.dishes === 1 ? '' : 'es'})` : ''}
              </option>
            ))}
            <option value="next">My next count</option>
          </select>
        </label>
      )}
      <SalesUpload dishes={dishes} onApply={apply} applyLabel={(n) => `Save ${n} dish${n === 1 ? '' : 'es'} sold`} />
      {pending && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-cream" data-testid="sales-pending">
          {Object.keys(pending.sold).length} dish{Object.keys(pending.sold).length === 1 ? '' : 'es'} sold
          {pending.from ? ` (${reportLabel(pending.from, pending.to)})` : ''} wait for your next count.
          <button type="button" className="text-xs text-muted underline" onClick={() => onPending(null)} data-testid="sales-pending-clear">
            Remove
          </button>
        </p>
      )}
      {done && (
        <p className="text-sm text-good" role="status" data-testid="sales-saved">
          {done}
        </p>
      )}
    </section>
  );
}
