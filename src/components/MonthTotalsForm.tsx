'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney } from '@/lib/costing';
import { bucketLabel } from '@/lib/food-cost';
import { emptySales, monthCost, monthPct, monthSalesTotal, readMonthSheet, sheetChecks, type MonthTotals, type SheetRead } from '@/lib/month-totals';
import { parseCsv, readXlsx, toCsv } from '@/lib/table-files';

const monthLabel = (month: string) => bucketLabel(month, true);

/** An Excel or CSV file as CSV lines (every sheet), for readMonthSheet. Null when it's neither. */
async function sheetText(file: File): Promise<string | null> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    const sheets = readXlsx(new Uint8Array(await file.arrayBuffer()));
    return sheets.map((sh) => toCsv(sh.rows)).join('\n');
  }
  if (/\.(csv|tsv|txt)$/.test(name) || file.type === 'text/csv') return toCsv(parseCsv(await file.text()));
  return null;
}

type Field = 'opening' | 'purchases' | 'closing' | 'otherOut' | 'food' | 'catering' | 'other';
type Boxes = Record<Field, string>;

const FIELDS: { key: Field; label: string; hint?: string }[] = [
  { key: 'opening', label: 'Opening stock', hint: 'Last month’s ending inventory' },
  { key: 'purchases', label: 'Purchases' },
  { key: 'closing', label: 'Closing stock', hint: 'This month’s ending inventory' },
  { key: 'otherOut', label: 'Left without being sold', hint: 'Staff meals, comps, spoilage (optional)' },
];
const SALES: { key: Field; label: string; hint?: string }[] = [
  { key: 'food', label: 'Food sales' },
  { key: 'catering', label: 'Catering and events' },
  { key: 'other', label: 'Other food sales', hint: 'To-go, delivery (optional)' },
];

const asBox = (n: number) => (n ? String(Math.round(n * 100) / 100) : '');
const num = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

function boxesOf(t: Pick<MonthTotals, 'opening' | 'purchases' | 'closing' | 'otherOut' | 'sales'>): Boxes {
  return {
    opening: asBox(t.opening),
    purchases: asBox(t.purchases),
    closing: asBox(t.closing),
    otherOut: asBox(t.otherOut),
    food: asBox(t.sales.food),
    catering: asBox(t.sales.catering),
    other: asBox(t.sales.other),
  };
}

/** Last month, as yyyy-mm: the one usually being closed out. */
function lastMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Add a past month from the kitchen's own numbers: upload the month-end sheet (Excel or CSV) and
 * check what was read, or type the totals in. Saves one month (replacing it if it's already there).
 */
export default function MonthTotalsForm({
  today,
  existing,
  start,
  onSave,
  onClose,
}: {
  /** yyyy-mm-dd */
  today: string;
  /** Months already entered, to say when saving replaces one. */
  existing: MonthTotals[];
  /** Editing a month already saved. */
  start?: MonthTotals;
  onSave: (t: MonthTotals) => Promise<void>;
  onClose: () => void;
}) {
  const [month, setMonth] = useState(start?.month ?? lastMonth(today));
  const [boxes, setBoxes] = useState<Boxes>(() => (start ? boxesOf(start) : boxesOf({ opening: 0, purchases: 0, closing: 0, otherOut: 0, sales: emptySales() })));
  const [otherNote, setOtherNote] = useState(start?.otherNote ?? '');
  const [source, setSource] = useState(start?.source ?? '');
  const [stated, setStated] = useState<SheetRead['stated'] | null>(null);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function readFile(file: File) {
    setReadNote(null);
    setReading(true);
    let text: string | null;
    try {
      text = await sheetText(file);
    } catch {
      text = '';
    } finally {
      setReading(false);
    }
    if (text === null) {
      setReadNote({ kind: 'error', text: 'Upload the month’s sheet as Excel (.xlsx) or CSV, or type the numbers in below.' });
      return;
    }
    if (!text.trim()) {
      setReadNote({ kind: 'error', text: 'That file couldn’t be read. Type the numbers in below.' });
      return;
    }
    const read = readMonthSheet(text, today);
    if (read.found === 0) {
      setReadNote({ kind: 'error', text: 'No month totals found in that sheet. Type the numbers in below.' });
      track('month_totals_read', { found: 0 });
      return;
    }
    if (read.month) setMonth(read.month);
    setBoxes(boxesOf(read.totals));
    setOtherNote(read.totals.otherNote);
    setStated(read.stated);
    setSource(file.name.slice(0, 200));
    const left = read.skipped.length ? ` Bar lines left out: ${read.skipped.slice(0, 4).join(', ')}${read.skipped.length > 4 ? '…' : ''}.` : '';
    setReadNote({ kind: 'ok', text: `Read ${read.found} numbers${read.month ? ` for ${monthLabel(read.month)}` : ''}. Check them, then save.${left}` });
    track('month_totals_read', { found: read.found });
  }

  const values = Object.fromEntries(Object.entries(boxes).map(([k, v]) => [k, v.trim() === '' ? 0 : num(v)])) as Record<Field, number>;
  const bad = (Object.keys(values) as Field[]).filter((k) => Number.isNaN(values[k]));
  const totals: MonthTotals = {
    month,
    opening: values.opening || 0,
    purchases: values.purchases || 0,
    closing: values.closing || 0,
    otherOut: values.otherOut || 0,
    otherNote,
    sales: { food: values.food || 0, catering: values.catering || 0, other: values.other || 0 },
    source,
  };
  const cost = monthCost(totals);
  const sales = monthSalesTotal(totals);
  const pct = monthPct(totals);
  const checks = stated ? sheetChecks(totals, stated) : [];
  const replacing = existing.some((t) => t.month === month) && start?.month !== month;
  const futureMonth = month > today.slice(0, 7);

  async function save() {
    setError(null);
    if (!/^\d{4}-\d{2}$/.test(month)) return setError('Pick the month.');
    if (futureMonth) return setError('That month hasn’t happened yet. Pick a past month.');
    if (bad.length) return setError('Some boxes aren’t numbers. Use digits only, like 7516.30.');
    if (sales <= 0) return setError('Add the month’s food sales to see its %.');
    if (totals.opening + totals.purchases + totals.closing <= 0) return setError('Add the opening stock, purchases and closing stock.');
    if (cost < 0) return setError('Opening stock plus purchases is less than closing stock. Check the numbers.');
    setSaving(true);
    try {
      await onSave(totals);
      track('month_totals_saved', { from_file: Boolean(source), replaced: replacing || Boolean(start) });
    } catch {
      setError('That month couldn’t be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  const box = (f: { key: Field; label: string; hint?: string }) => (
    <label key={f.key} className="flex flex-col gap-1 text-xs text-muted">
      {f.label}
      <span className="flex items-center rounded-md border border-line bg-raised px-2 focus-within:border-copper">
        <span className="text-muted">$</span>
        <input
          inputMode="decimal"
          value={boxes[f.key]}
          onChange={(e) => setBoxes({ ...boxes, [f.key]: e.target.value })}
          className={'w-full bg-transparent px-1 py-1.5 text-sm tabular-nums text-cream focus:outline-none' + (bad.includes(f.key) ? ' text-bad' : '')}
          placeholder="0.00"
          data-testid={`month-totals-${f.key}`}
        />
      </span>
      {f.hint && <span className="text-[11px] text-muted">{f.hint}</span>}
    </label>
  );

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-copper bg-panel p-4" data-testid="month-totals-form">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-serif text-2xl text-cream">{start ? `Edit ${monthLabel(start.month)}` : 'Add a past month'}</p>
          <p className="text-sm text-muted">
            For a month you closed out on your own sheet: its food stock, purchases and food sales. It shows as that month’s
            food cost, and in the month, quarter and year comparison.
          </p>
        </div>
        <button type="button" onClick={onClose} className="min-h-11 text-sm text-muted hover:text-cream" data-testid="month-totals-close">
          Cancel
        </button>
      </div>

      <label className="flex flex-col gap-1 text-sm text-cream">
        Upload the month’s sheet (Excel or CSV)
        <input
          type="file"
          accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void readFile(f);
          }}
          className="text-sm text-muted file:mr-3 file:rounded-md file:border file:border-copper file:bg-transparent file:px-3 file:py-1.5 file:text-copper"
          data-testid="month-totals-file"
        />
        <span className="text-xs text-muted">
          Lines like “November Food Purchases: $14,516.30” or a label and amount side by side. Bar lines on a combined sheet are left
          out. Or type the numbers in.
        </span>
      </label>
      {reading && <p className="text-sm text-muted">Reading the sheet…</p>}
      {readNote && (
        <p className={'text-sm ' + (readNote.kind === 'ok' ? 'text-good' : 'text-bad')} role={readNote.kind === 'error' ? 'alert' : undefined} data-testid="month-totals-read">
          {readNote.text}
        </p>
      )}

      <label className="flex w-fit flex-col gap-1 text-xs text-muted">
        Month
        <input
          type="month"
          value={month}
          max={today.slice(0, 7)}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="rounded-md border border-line bg-raised px-3 py-1.5 text-sm text-cream focus:border-copper focus:outline-none"
          data-testid="month-totals-month"
        />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-cream">Stock and purchases, at cost</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{FIELDS.map(box)}</div>
        {values.otherOut > 0 && (
          <label className="flex flex-col gap-1 text-xs text-muted">
            What left without being sold
            <input
              value={otherNote}
              maxLength={300}
              onChange={(e) => setOtherNote(e.target.value)}
              className="rounded-md border border-line bg-raised px-3 py-1.5 text-sm text-cream focus:border-copper focus:outline-none"
              placeholder="Staff meals and a case of lemons to the bar"
              data-testid="month-totals-other-note"
            />
          </label>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-cream">Food sales</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{SALES.map(box)}</div>
      </fieldset>

      <div className="flex flex-wrap items-baseline justify-between gap-3 rounded-lg border border-line bg-raised px-4 py-3" data-testid="month-totals-preview">
        <p className="text-sm text-muted">
          Cost <span className="tabular-nums text-cream" data-testid="month-totals-cost">{formatMoney(cost)}</span> on{' '}
          <span className="tabular-nums text-cream" data-testid="month-totals-sales">{formatMoney(sales)}</span> of food sales
        </p>
        <p className="font-serif text-3xl tabular-nums text-cream" data-testid="month-totals-pct">
          {pct === null ? '—' : `${(pct * 100).toFixed(2)}%`}
        </p>
      </div>
      <p className="-mt-2 text-xs text-muted">Cost = opening stock + purchases − closing stock − what left without being sold.</p>
      {checks.map((c) => (
        <p key={c} className="text-sm text-bad" data-testid="month-totals-check">
          {c}
        </p>
      ))}

      {replacing && (
        <p className="text-sm text-bad" data-testid="month-totals-replacing">
          {monthLabel(month)} is already entered. Saving replaces it.
        </p>
      )}
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="month-totals-error">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-50"
          data-testid="month-totals-save"
        >
          {saving ? 'Saving…' : `Save ${/^\d{4}-\d{2}$/.test(month) ? monthLabel(month) : 'month'}`}
        </button>
      </div>
    </div>
  );
}
