'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { track } from '@/lib/analytics';
import {
  ALLERGEN_HINTS,
  ALLERGEN_LABELS,
  ALLERGENS,
  confirmMatrix,
  matrixOf,
  matrixStatus,
  newSuggestions,
  suggestAllergens,
  suggestedMarks,
  type DishMatrix,
} from '@/lib/allergens';
import { isSub, type Dish } from '@/lib/dishes';
import { MATRIX_FOOTER, marksText, markSymbol, matrixFileName, matrixTable } from '@/lib/matrix-export';
import { openTab } from '@/lib/nav';
import AllergenEditor from './AllergenEditor';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';
import { ErrorText, Stat } from './ui';

const STATUS_TEXT = {
  checked: 'Checked',
  recheck: 'Check again',
  unchecked: 'Not checked',
} as const;
const STATUS_STYLE = {
  checked: 'text-good',
  recheck: 'text-copper',
  unchecked: 'text-bad',
} as const;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One dish open for checking, with Searwise's suggestions filled in until the chef has checked it. */
function DishCheck({ dish, onDone }: { dish: Dish; onDone: () => void }) {
  const { costContext, saveDish } = useKitchen();
  const suggestions = suggestAllergens(dish, costContext);
  const m = matrixOf(dish);
  const fresh = newSuggestions(dish, costContext);
  const [value, setValue] = useState<DishMatrix>(() =>
    m.checked ? { ...m, allergens: { ...m.allergens, ...suggestedMarks(fresh) } } : { ...m, allergens: suggestedMarks(suggestions) },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setSaving(true);
    setError('');
    try {
      await saveDish({ ...dish, matrix: confirmMatrix(value, suggestions) });
      track('matrix_checked', {
        allergens: Object.keys(value.allergens).length,
        from: 'matrix',
      });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label={`Allergens of ${dish.name}`}
      className="flex flex-col gap-4 rounded-xl border border-copper/50 bg-panel p-5"
      data-testid="matrix-editor"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-serif text-2xl text-cream">{dish.name || 'Untitled dish'}</h3>
        <button type="button" className="min-h-11 text-sm text-muted underline" onClick={onDone} disabled={saving}>
          Close
        </button>
      </div>
      <p className="text-sm text-muted">
        {suggestions.length
          ? `Found in the ingredient names: ${suggestions.map((s) => `${ALLERGEN_LABELS[s.allergen]} (${s.from.join(', ')})`).join('; ')}.`
          : 'No allergens found in the ingredient names.'}{' '}
        Check each one: names can&apos;t show what&apos;s in a bought-in sauce or what shares a fryer.
      </p>
      <AllergenEditor value={value} suggestions={suggestions} onChange={setValue} />
      {error && <ErrorText testId="matrix-error">{error}</ErrorText>}
      <button
        type="button"
        onClick={() => void confirm()}
        disabled={saving}
        className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
        data-testid="matrix-confirm"
      >
        {saving ? 'Saving…' : 'Confirm for the food matrix'}
      </button>
    </section>
  );
}

/**
 * The food matrix: every dish on the menu against the major allergens, checked by the kitchen and
 * printed (or downloaded as a PDF) for the front of house. Only checked dishes are printed.
 */
export default function FoodMatrix() {
  const { dishes, costContext } = useKitchen();
  const venueName = useVenue().venue?.name ?? '';
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The printout goes straight under <body>, so printing can hide the whole app around it.
  const [printRoot, setPrintRoot] = useState<HTMLElement | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- document.body exists only after mounting
  useEffect(() => setPrintRoot(document.body), []);

  const menu = dishes.filter((d) => !isSub(d)).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const table = matrixTable(dishes);
  const open = menu.find((d) => d.id === openId) ?? null;
  const statuses = new Map(menu.map((d) => [d.id, matrixStatus(d, costContext)]));
  const toCheck = menu.filter((d) => statuses.get(d.id) !== 'checked').length;

  if (menu.length === 0) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-5" data-testid="matrix-empty">
        <h2 className="font-serif text-2xl text-cream">Food matrix</h2>
        <p className="text-sm text-muted">
          Save a dish on Plate cost and it shows up here. Searwise suggests its allergens from the ingredients, you check them, and the matrix prints
          for the front of house.
        </p>
        <button type="button" onClick={() => openTab('plate')} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink">
          Build a plate
        </button>
      </section>
    );
  }

  function print() {
    document.documentElement.classList.add('print-matrix');
    const done = () => {
      document.documentElement.classList.remove('print-matrix');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    track('matrix_exported', { format: 'print', dishes: table.rows.length });
    window.print();
  }

  async function pdf() {
    setBusy(true);
    setError('');
    try {
      const { matrixPdf } = await import('@/lib/matrix-pdf');
      download(await matrixPdf(table, venueName), `${matrixFileName(venueName)}.pdf`);
      track('matrix_exported', { format: 'pdf', dishes: table.rows.length });
    } catch {
      setError("Couldn't make the PDF. Try Print instead.");
    } finally {
      setBusy(false);
    }
  }

  const printedOn = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-xl border border-copper/40 bg-copper/5 p-5" data-testid="matrix-head">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-serif text-2xl text-cream">Food matrix</h2>
            <p className="text-sm text-muted">The major allergens in every dish, checked by the kitchen, to print for the front of house.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={print}
              disabled={table.rows.length === 0}
              className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-50"
              data-testid="matrix-print"
            >
              Print
            </button>
            <button
              type="button"
              onClick={() => void pdf()}
              disabled={table.rows.length === 0 || busy}
              className="min-h-11 rounded-md border border-copper/60 px-4 text-sm text-cream hover:bg-copper/10 disabled:opacity-50"
              data-testid="matrix-pdf"
            >
              {busy ? 'Making PDF…' : 'Download PDF'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Dishes" value={String(menu.length)} testId="matrix-count" />
          <Stat label="Checked" value={String(menu.length - toCheck)} testId="matrix-checked" />
          <Stat label="To check" value={String(toCheck)} testId="matrix-to-check" />
        </div>
        {table.unchecked.length > 0 && (
          <p className="text-sm text-copper" data-testid="matrix-left-off">
            Only checked dishes print. Not checked yet, so left off: {table.unchecked.join(', ')}.
          </p>
        )}
        {error && <ErrorText testId="matrix-export-error">{error}</ErrorText>}
      </section>

      {open && <DishCheck key={open.id} dish={open} onDone={() => setOpenId(null)} />}

      <div className="overflow-x-auto rounded-xl border border-line" data-testid="matrix-grid">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="bg-panel text-left">
              <th scope="col" className="sticky left-0 z-10 bg-panel px-3 py-2 font-medium text-muted">
                Dish
              </th>
              {ALLERGENS.map((a) => (
                <th key={a} scope="col" className="px-1 py-2 text-center text-xs font-medium text-muted" title={ALLERGEN_HINTS[a]}>
                  {ALLERGEN_LABELS[a]}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-xs font-medium text-muted">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {menu.map((d) => {
              const status = statuses.get(d.id)!;
              const m = matrixOf(d);
              const suggested = m.checked ? null : suggestedMarks(suggestAllergens(d, costContext));
              const marks = suggested ?? m.allergens;
              return (
                <tr key={d.id} className="border-t border-line" data-testid="matrix-row">
                  <th scope="row" className="sticky left-0 z-10 bg-ink px-3 py-2 text-left font-normal">
                    <button
                      type="button"
                      onClick={() => setOpenId(d.id)}
                      className="min-h-11 text-left text-cream underline-offset-4 hover:underline"
                      data-testid="matrix-dish"
                    >
                      {d.name || 'Untitled dish'}
                    </button>
                    {m.description && <div className="max-w-64 text-xs text-muted">{m.description}</div>}
                  </th>
                  {ALLERGENS.map((a) => (
                    <td
                      key={a}
                      className={
                        'px-1 py-2 text-center text-lg ' + (suggested ? 'text-muted/70' : marks[a] === 'contains' ? 'text-bad' : 'text-copper')
                      }
                      data-testid={`cell-${a}`}
                      aria-label={`${ALLERGEN_LABELS[a]}: ${marks[a] ? (marks[a] === 'contains' ? 'contains' : 'can be left off') : 'no'}${suggested ? ' (suggested, not checked)' : ''}`}
                    >
                      {markSymbol(marks[a])}
                      {suggested && marks[a] ? '?' : ''}
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setOpenId(d.id)}
                      className={'min-h-11 text-left text-sm underline ' + STATUS_STYLE[status]}
                      data-testid="matrix-status"
                    >
                      {STATUS_TEXT[status]}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        ● contains · ○ can be left off on request · ●? suggested from the ingredient names, not checked yet. Tap a dish to check it.
      </p>

      {/* What prints: white paper, checked dishes only. Hidden on screen. */}
      {printRoot &&
        createPortal(
          <div className="matrix-print hidden" aria-hidden="true" data-testid="matrix-printout">
            <h1>Food matrix{venueName ? ` · ${venueName}` : ''}</h1>
            <p className="matrix-print-key">Printed {printedOn} · ● contains · ○ can be left off on request · blank: not in it</p>
            <table>
              <thead>
                <tr>
                  <th>Dish</th>
                  {ALLERGENS.map((a) => (
                    <th key={a}>{ALLERGEN_LABELS[a]}</th>
                  ))}
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.id} title={marksText(r.marks)}>
                    <td>
                      <strong>{r.name}</strong>
                      {r.description && <div>{r.description}</div>}
                    </td>
                    {ALLERGENS.map((a) => (
                      <td key={a} className="mark">
                        {markSymbol(r.marks[a])}
                      </td>
                    ))}
                    <td>{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="matrix-print-foot">{MATRIX_FOOTER}</p>
          </div>,
          printRoot,
        )}
    </div>
  );
}
