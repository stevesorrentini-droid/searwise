'use client';

import { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/costing';
import { checkMenu, type MenuRow } from '@/lib/menu-check';
import { parseAmount } from '@/lib/parse';
import { useKitchen } from './KitchenProvider';
import { ErrorText, Stat, inputClass } from './ui';

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Plates sold for one dish. Saves when the field loses focus, so typing never fights a save. */
function SoldInput({ row }: { row: MenuRow }) {
  const { saveDish } = useKitchen();
  const saved = row.dish.sold ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const value = draft ?? saved;

  async function commit() {
    if (draft === null || draft.trim() === saved.trim()) {
      setDraft(null);
      return;
    }
    const n = parseAmount(draft);
    if (draft.trim() !== '' && (n === null || n < 0 || n > 1000000)) {
      setError('Enter plates sold as a number, or leave it blank.');
      return;
    }
    setError('');
    try {
      await saveDish({ ...row.dish, sold: draft.trim() });
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        className={inputClass + ' w-24'}
        inputMode="numeric"
        aria-label={`Plates sold of ${row.dish.name}`}
        placeholder="—"
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        data-testid="menu-sold"
      />
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

export default function MenuCheck() {
  const { dishes, costContext } = useKitchen();
  const check = useMemo(() => checkMenu(dishes, costContext), [dishes, costContext]);

  if (check.rows.length === 0) {
    return (
      <p className="rounded-xl border border-line bg-panel p-5 text-sm text-muted" data-testid="menu-empty">
        Save a dish on Plate cost and it shows up here, with its food cost % and the price that hits your target.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Dishes" value={String(check.rows.length)} testId="menu-count" />
        <Stat label="Over target" value={String(check.over)} testId="menu-over" />
        <Stat
          label={check.weighted ? 'Menu food cost (by sales)' : 'Menu food cost (average)'}
          value={check.menuPct === null ? '—' : pct(check.menuPct)}
          testId="menu-pct"
        />
        <Stat label="Repricing adds, per plate" value={check.over ? formatMoney(check.repriceGain) : '—'} testId="menu-gain" />
      </div>

      <p className="text-sm text-muted">
        Worst food cost % first. Enter plates sold from your POS for the same period to see which dishes are Stars, Plowhorses,
        Puzzles and Dogs.
      </p>

      <ul className="flex flex-col gap-3" aria-label="Menu dishes">
        {check.rows.map((r) => {
          const over = r.status === 'Over target';
          return (
            <li key={r.dish.id} className="rounded-xl border border-line bg-panel p-4" data-testid="menu-row">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-cream" data-testid="menu-name">
                    {r.dish.name || 'Untitled dish'}
                  </div>
                  <div className="mt-1 text-sm text-muted">
                    Cost {r.cost === null ? '—' : formatMoney(r.cost)} · Price {r.price === null ? '—' : formatMoney(r.price)} · Target{' '}
                    {pct(r.target)}
                    {r.targetIsDefault ? ' (default)' : ''}
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <div className="text-right">
                    <div className={'text-xl font-semibold tabular-nums ' + (over ? 'text-bad' : r.pct === null ? 'text-muted' : 'text-good')} data-testid="menu-row-pct">
                      {r.pct === null ? '—' : pct(r.pct)}
                    </div>
                    {r.status && (
                      <div className={'text-xs ' + (over ? 'text-bad' : 'text-good')} data-testid="menu-status">
                        {r.status}
                      </div>
                    )}
                  </div>
                  <SoldInput row={r} />
                </div>
              </div>

              {r.costProblem && (
                <div className="mt-2">
                  <ErrorText testId="menu-problem">{r.costProblem}</ErrorText>
                </div>
              )}
              {r.cost !== null && r.price === null && (
                <p className="mt-2 text-sm text-muted" data-testid="menu-no-price">
                  No menu price yet. At target it would be {formatMoney(r.suggested!)}.
                </p>
              )}
              {over && (
                <p className="mt-2 text-sm text-cream" data-testid="menu-fix">
                  Price it at {formatMoney(r.suggested!)} to hit {pct(r.target)}.
                </p>
              )}
              {r.group && (
                <p className="mt-2 text-sm" data-testid="menu-group">
                  <span className="font-medium text-copper">{r.group}.</span> <span className="text-muted">{r.advice}</span>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
