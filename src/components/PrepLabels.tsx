'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { isSub } from '@/lib/dishes';
import { useKitchen } from './KitchenProvider';
import { inputClass } from './ui';

type Row = { id: number; name: string; copies: string; days: string };

const BY_KEY = 'searwise:label-by';
const todayText = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Prep labels for the walk-in: what it is, made, use by and who made it, with the use-by day's color.
 * Prints on Avery 5160 address labels (30 a sheet). Names come from the sub-recipes, or type anything.
 */
export default function PrepLabels() {
  const { dishes } = useKitchen();
  const names = [...dishes].sort((a, b) => Number(isSub(b)) - Number(isSub(a)) || a.name.localeCompare(b.name)).map((d) => d.name.trim()).filter(Boolean);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([{ id: 1, name: '', copies: '2', days: '3' }]);
  const [made, setMade] = useState('');
  const [by, setBy] = useState('');
  const [startAt, setStartAt] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function toggle() {
    if (!open && !made) setMade(todayText());
    if (!open && !by) {
      try {
        setBy(window.localStorage.getItem(BY_KEY) ?? '');
      } catch {
        // Storage can be off; the initials are just typed each time then.
      }
    }
    setOpen((o) => !o);
  }

  const edit = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function print() {
    setError('');
    const [y, m, d] = made.split('-').map(Number);
    const madeOn = y && m && d ? new Date(y, m - 1, d) : new Date();
    setBusy(true);
    try {
      const lib = await import('@/lib/prep-labels');
      const { download } = await import('@/lib/export-files');
      const labels = lib.prepLabels(
        rows.map((r) => ({ name: r.name, copies: Number(r.copies) || 0, useWithinDays: Number(r.days) || 0 })),
        { made: madeOn, by },
      );
      if (labels.length === 0) {
        setError('Add what you prepped and how many labels.');
        return;
      }
      try {
        window.localStorage.setItem(BY_KEY, by.trim());
      } catch {
        // Fine without it.
      }
      download(new Blob([lib.labelsPdfBytes(labels, Number(startAt) || 1)], { type: 'application/pdf' }), `${lib.labelsFileName(madeOn)}.pdf`);
      track('prep_labels_printed', { labels: labels.length, items: rows.filter((r) => r.name.trim()).length });
    } catch (e) {
      console.error('Prep labels failed', e);
      setError("The labels couldn't be made. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const small = inputClass + ' text-center';
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="prep-labels">
      <button type="button" onClick={toggle} className="flex min-h-10 items-center justify-between text-left" aria-expanded={open} data-testid="prep-labels-toggle">
        <span>
          <span className="block text-xs uppercase tracking-wider text-copper">Prep labels</span>
          <span className="block text-sm text-muted">Made, use by and initials, colored by day. Prints on Avery 5160 labels.</span>
        </span>
        <span className="text-copper" aria-hidden>
          {open ? '−' : '+'}
        </span>
      </button>
      {open && (
        <>
          <datalist id="prep-label-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Made on
              <input type="date" className={inputClass} value={made} onChange={(e) => setMade(e.target.value)} data-testid="label-made" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Made by
              <input className={inputClass} value={by} maxLength={12} placeholder="Initials" onChange={(e) => setBy(e.target.value)} data-testid="label-by" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Start at label #
              <input className={small} inputMode="numeric" value={startAt} onChange={(e) => setStartAt(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-label="Start at label number (1 to 30)" data-testid="label-start" />
            </label>
          </div>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={r.id} className="grid grid-cols-[1fr_4.5rem_4.5rem_auto] items-end gap-2" data-testid="label-row">
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
                  {i === 0 ? 'What' : <span className="sr-only">What</span>}
                  <input className={inputClass} list="prep-label-names" value={r.name} placeholder="Marinara" onChange={(e) => edit(r.id, { name: e.target.value })} data-testid="label-name" />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {i === 0 ? 'Labels' : <span className="sr-only">Labels</span>}
                  <input className={small} inputMode="numeric" value={r.copies} onChange={(e) => edit(r.id, { copies: e.target.value.replace(/[^\d]/g, '').slice(0, 2) })} data-testid="label-copies" />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {i === 0 ? 'Days' : <span className="sr-only">Days</span>}
                  <input className={small} inputMode="numeric" value={r.days} onChange={(e) => edit(r.id, { days: e.target.value.replace(/[^\d]/g, '').slice(0, 2) })} aria-label="Use within days" data-testid="label-days" />
                </label>
                <button
                  type="button"
                  onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.id !== r.id) : rs))}
                  disabled={rows.length === 1}
                  className="min-h-11 min-w-11 rounded-md border border-line text-muted disabled:opacity-40"
                  aria-label={`Remove ${r.name || 'this item'}`}
                  data-testid="label-remove"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRows((rs) => [...rs, { id: Math.max(...rs.map((x) => x.id)) + 1, name: '', copies: '2', days: '3' }])}
              className="min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper"
              data-testid="label-add"
            >
              + Add item
            </button>
            <button type="button" onClick={() => void print()} disabled={busy} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="label-print">
              {busy ? 'Making labels…' : 'Print labels (PDF)'}
            </button>
          </div>
          {error && (
            <p className="text-sm text-bad" role="alert" data-testid="label-error">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
