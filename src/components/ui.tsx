'use client';

import { useRef, useState, type ReactNode } from 'react';
import CostBar from './CostBar';
import {
  ALL_UNITS,
  CostingError,
  UNIT_LABELS,
  formatMoney,
  formatPct,
  isValidTarget,
  priceCheck,
  type PriceCheck,
  type Unit,
} from '@/lib/costing';
import { parseAmount } from '@/lib/parse';

/** Runs a costing step and turns a CostingError into a message for the screen. */
export function tryCost<T>(run: () => T): { value: T | null; error: string | null } {
  try {
    return { value: run(), error: null };
  } catch (e) {
    if (e instanceof CostingError) return { value: null, error: e.message };
    throw e;
  }
}

export const inputClass =
  'w-full rounded-md border border-line bg-raised px-3 py-2 text-cream tabular-nums ' +
  'placeholder:text-muted/60 focus:border-copper focus:outline-none disabled:opacity-60';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted/80">{hint}</span>}
    </label>
  );
}

export function UnitSelect({
  value,
  onChange,
  units = ALL_UNITS,
  label,
  testId,
  disabled = false,
}: {
  value: Unit;
  onChange: (u: Unit) => void;
  units?: Unit[];
  label: string;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      className={inputClass + ' disabled:opacity-60'}
      value={value}
      onChange={(e) => onChange(e.target.value as Unit)}
    >
      {units.map((u) => (
        <option key={u} value={u}>
          {UNIT_LABELS[u]}
        </option>
      ))}
    </select>
  );
}

export function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <div className="text-xs uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

export function ErrorText({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p role="alert" className="text-sm text-bad" data-testid={testId}>
      {children}
    </p>
  );
}

function StatusBadge({ status }: { status: PriceCheck['status'] }) {
  if (!status) return <span className="text-sm text-muted" data-testid="status">Enter a menu price</span>;
  const good = status === 'On target';
  return (
    <span
      data-testid="status"
      className={
        'inline-flex rounded-full border px-3 py-1 text-sm font-medium ' +
        (good ? 'border-good/40 bg-good/15 text-good' : 'border-bad/40 bg-bad/15 text-bad')
      }
    >
      {status}
    </span>
  );
}

function summary(check: PriceCheck, price: number | null, targetPct: number, dish: string): string {
  const suggested = formatMoney(check.suggested);
  if (price === null || check.pct === null) {
    return `Charge at least ${suggested} for ${dish} to stay at ${targetPct}% food cost or under.`;
  }
  const margin = formatMoney(price - check.cost);
  if (check.status === 'On target') {
    return `At ${formatMoney(price)}, ${dish} runs ${formatPct(check.pct)} food cost, on target. You keep ${margin} per plate before labor.`;
  }
  return `At ${formatMoney(price)}, ${dish} runs ${formatPct(check.pct)}, over your ${targetPct}% target. Raising it to ${suggested} adds ${formatMoney(check.suggested - price)} per plate.`;
}

/** Target %, menu price, food cost %, on or over target, suggested price, and a plain summary. */
export function PricePanel({
  cost,
  dish,
  target,
  onTarget,
  menuPrice,
  onMenuPrice,
}: {
  cost: number | null;
  dish: string;
  target: string;
  onTarget: (v: string) => void;
  menuPrice: string;
  onMenuPrice: (v: string) => void;
}) {
  const targetPct = parseAmount(target);
  const price = parseAmount(menuPrice);
  const targetOk = targetPct !== null && isValidTarget(targetPct / 100);
  const priceOk = price === null || price > 0;
  const check =
    cost !== null && targetOk && priceOk
      ? tryCost(() => priceCheck(cost, targetPct! / 100, price ?? undefined)).value
      : null;
  const panel = useRef<HTMLElement>(null);

  return (
    <section ref={panel} aria-label="Price check" className="flex scroll-mt-4 flex-col gap-4 rounded-xl border border-line bg-panel/60 p-5">
      <CostBar
        panel={panel}
        items={[
          { label: 'Plate cost', value: cost === null ? '—' : formatMoney(cost), testId: 'cost-bar-cost' },
          {
            label: 'Food cost',
            value: check?.pct != null ? formatPct(check.pct) : 'No price',
            testId: 'cost-bar-pct',
            tone: check?.status ? (check.status === 'On target' ? 'good' : 'bad') : undefined,
          },
          { label: 'Suggested', value: check ? formatMoney(check.suggested) : '—', testId: 'cost-bar-suggested' },
        ]}
      />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Target food cost %" hint="Most kitchens aim for 28–35%.">
          <input
            className={inputClass}
            inputMode="decimal"
            value={target}
            onChange={(e) => onTarget(e.target.value)}
            data-testid="target"
          />
        </Field>
        <Field label="Menu price ($)">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Optional"
            value={menuPrice}
            onChange={(e) => onMenuPrice(e.target.value)}
            data-testid="menu-price"
          />
        </Field>
      </div>
      {!targetOk && <ErrorText testId="target-error">Target must be between 1% and 99%.</ErrorText>}
      {!priceOk && <ErrorText testId="price-error">Menu price must be more than zero.</ErrorText>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Plate cost" value={cost === null ? '—' : formatMoney(cost)} testId="plate-cost" />
        <Stat label="Food cost %" value={check?.pct != null ? formatPct(check.pct) : '—'} testId="food-cost-pct" />
        <Stat label="Suggested price" value={check ? formatMoney(check.suggested) : '—'} testId="suggested" />
      </div>
      {check && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <StatusBadge status={check.status} />
          <p className="text-sm text-muted" data-testid="summary">
            {summary(check, price, targetPct!, dish || 'this dish')}
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * A number field that keeps what you type ("2." or "") while passing the parsed value up, so a
 * half-typed decimal isn't wiped out. Blank or not a number passes 0.
 */
export function DecimalInput({
  value,
  onValue,
  label,
  testId,
  className = inputClass,
  placeholder,
  enterNext,
}: {
  value: number;
  onValue: (n: number) => void;
  label: string;
  testId: string;
  className?: string;
  placeholder?: string;
  /** Enter goes to this column's box on the next line (with enterToNext on the sheet). */
  enterNext?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className={className}
      inputMode="decimal"
      enterKeyHint={enterNext ? 'next' : undefined}
      data-enter-next={enterNext}
      aria-label={label}
      placeholder={placeholder}
      value={draft ?? (value === 0 ? '' : String(value))}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseAmount(e.target.value);
        onValue(n !== null && n >= 0 ? n : 0);
      }}
      onBlur={() => setDraft(null)}
      data-testid={testId}
    />
  );
}
