'use client';

import { useEffect, useState } from 'react';
import { formatMoney, formatPct, UNIT_LABELS, type Unit } from '@/lib/costing';
import {
  AREA_LABELS,
  AREAS,
  CATEGORIES,
  CATEGORY_LABELS,
  sameName,
  sortIngredients,
  usableCostPerPackUnit,
  validateIngredient,
  type Ingredient,
  type IngredientCategory,
  type IngredientInput,
  type StorageArea,
} from '@/lib/ingredients';
import { onFocusIngredient } from '@/lib/nav';
import { parseAmount } from '@/lib/parse';
import { useAuth } from './AuthProvider';
import InvoiceScanner from './InvoiceScanner';
import UploadInventoryCard from './UploadInventoryCard';
import { useKitchen } from './KitchenProvider';
import { ErrorText, Field, UnitSelect, inputClass } from './ui';

type Draft = {
  id?: string;
  name: string;
  category: IngredientCategory;
  price: string;
  packSize: string;
  packUnit: Unit;
  yieldPct: string;
  par: string;
  area: StorageArea | '';
};

const EMPTY: Draft = { name: '', category: 'produce', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', par: '', area: '' };

function toDraft(i: Ingredient): Draft {
  return {
    id: i.id,
    name: i.name,
    category: i.category,
    price: String(i.price),
    packSize: String(i.pack_size),
    packUnit: i.pack_unit,
    yieldPct: String(Math.round(i.yield_pct * 1000) / 10),
    par: i.par == null ? '' : String(i.par),
    area: i.area ?? '',
  };
}

function fromDraft(d: Draft): IngredientInput | string {
  const price = parseAmount(d.price);
  const packSize = parseAmount(d.packSize);
  const yieldPct = parseAmount(d.yieldPct);
  const par = parseAmount(d.par);
  if (price === null) return 'Enter what you pay for one pack.';
  if (packSize === null) return 'Enter how big one pack is.';
  return {
    ...(d.id ? { id: d.id } : {}),
    name: d.name,
    category: d.category,
    price,
    pack_size: packSize,
    pack_unit: d.packUnit,
    yield_pct: (yieldPct ?? 100) / 100,
    par,
    area: d.area || null,
  };
}

/** The ingredient price list: everything dishes are costed from. */
export default function IngredientsView() {
  // Search shows an ingredient here: scrolled to and lit up for a moment.
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => onFocusIngredient((id) => setFound(id)), []);
  useEffect(() => {
    if (!found) return;
    const row = document.querySelector(`[data-ingredient-id="${CSS.escape(found)}"]`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = window.setTimeout(() => setFound(null), 2500);
    return () => window.clearTimeout(t);
  }, [found]);

  const { mode, status, error, ingredients, saveIngredient, deleteIngredient, canEdit } = useKitchen();
  const { enabled, openSignIn } = useAuth();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const editing = Boolean(draft.id);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  async function submit() {
    setMessage('');
    const input = fromDraft(draft);
    if (typeof input === 'string') return setProblem(input);
    const invalid = validateIngredient(input);
    if (invalid) return setProblem(invalid);
    const dupe = ingredients.find((i) => i.id !== draft.id && sameName(i.name, input.name));
    if (dupe) return setProblem(`${dupe.name} is already on your list. Edit it instead.`);
    setProblem('');
    setSaving(true);
    try {
      const saved = await saveIngredient(input);
      setMessage(`${editing ? 'Updated' : 'Added'} ${saved.name}.`);
      setDraft(EMPTY);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(i: Ingredient) {
    setMessage('');
    try {
      await deleteIngredient(i.id);
      if (draft.id === i.id) setDraft(EMPTY);
      setMessage(`Removed ${i.name}.`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not remove it. Try again.');
    }
  }

  const sorted = sortIngredients(ingredients);

  return (
    <div className="flex flex-col gap-6">
      {mode === 'guest' && enabled && (
        <p className="rounded-lg border border-copper/40 bg-copper/10 px-4 py-3 text-sm text-cream" data-testid="guest-note">
          These stay until you close this tab.{' '}
          <button type="button" className="inline-block min-h-6 py-0.5 underline" onClick={() => openSignIn('ingredients')}>
            Sign in to save them
          </button>{' '}
          and use them on every device.
        </p>
      )}

      {canEdit && <InvoiceScanner />}
      <UploadInventoryCard />

      {canEdit && (
      <section aria-label={editing ? 'Edit ingredient' : 'Add an ingredient'} className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5">
        <h2 className="font-serif text-2xl text-cream">{editing ? `Edit ${draft.name || 'ingredient'}` : 'Add an ingredient'}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-9 lg:items-end">
          <div className="col-span-2 sm:col-span-2 lg:col-span-2">
            <Field label="Ingredient">
              <input className={inputClass} placeholder="e.g. Atlantic salmon, whole" value={draft.name} onChange={(e) => set({ name: e.target.value })} data-testid="new-name" />
            </Field>
          </div>
          <div className="col-span-2 sm:col-span-2 lg:col-span-1">
            <Field label="Category">
              <select className={inputClass} value={draft.category} onChange={(e) => set({ category: e.target.value as IngredientCategory })} data-testid="new-category">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="You pay ($)">
            <input className={inputClass} inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} data-testid="new-price" />
          </Field>
          <Field label="For">
            <input className={inputClass} inputMode="decimal" value={draft.packSize} onChange={(e) => set({ packSize: e.target.value })} data-testid="new-pack" />
          </Field>
          <Field label="Unit">
            <UnitSelect label="Pack unit" value={draft.packUnit} onChange={(u) => set({ packUnit: u })} testId="new-unit" />
          </Field>
          <Field label="Yield %">
            <input className={inputClass} inputMode="decimal" value={draft.yieldPct} onChange={(e) => set({ yieldPct: e.target.value })} data-testid="new-yield" />
          </Field>
          <Field label="Par (packs)">
            <input className={inputClass} inputMode="decimal" placeholder="Optional" value={draft.par} onChange={(e) => set({ par: e.target.value })} data-testid="new-par" />
          </Field>
          <Field label="Stored in">
            <select className={inputClass} value={draft.area} onChange={(e) => set({ area: e.target.value as StorageArea | '' })} data-testid="new-area">
              <option value="">Not set</option>
              {AREAS.map((a) => (
                <option key={a} value={a}>
                  {AREA_LABELS[a]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {problem && <ErrorText testId="new-error">{problem}</ErrorText>}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="min-h-11 rounded-md bg-copper px-5 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="new-save"
          >
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add to price list'}
          </button>
          {editing && (
            <button type="button" onClick={() => setDraft(EMPTY)} className="min-h-11 px-2 text-sm text-muted underline">
              Cancel
            </button>
          )}
          {message && (
            <span className="text-sm text-good" role="status" data-testid="ingredients-message">
              {message}
            </span>
          )}
        </div>
      </section>
      )}

      {status === 'loading' && <p className="text-muted">Loading your price list…</p>}
      {status === 'error' && <ErrorText>{error ?? 'Could not load your price list.'}</ErrorText>}

      {status === 'ready' && sorted.length === 0 && (
        <p className="text-muted" data-testid="ingredients-empty">
          Nothing on your price list yet. Add what you buy, then pick it on the Plate cost tab so every dish follows its price.
        </p>
      )}

      {sorted.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Price list" data-testid="ingredient-list">
          {sorted.map((i, idx) => {
            const newGroup = idx === 0 || sorted[idx - 1].category !== i.category;
            return (
              <li key={i.id} className="flex flex-col gap-2">
                {newGroup && <h3 className="mt-3 text-xs uppercase tracking-wider text-copper">{CATEGORY_LABELS[i.category]}</h3>}
                <div
                  className={'flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-panel px-4 py-3 transition-colors ' + (found === i.id ? 'border-copper ring-2 ring-copper/50' : 'border-line')}
                  data-testid="ingredient-row"
                  data-ingredient-id={i.id}
                  data-found={found === i.id ? 'true' : undefined}
                >
                  <div className="flex flex-col">
                    <span className="font-medium text-cream" data-testid="ingredient-name">
                      {i.name}
                    </span>
                    <span className="text-sm text-muted">
                      {formatMoney(i.price)} for {i.pack_size} {UNIT_LABELS[i.pack_unit]}
                      {i.yield_pct < 1 ? ` · ${formatPct(i.yield_pct)} yield` : ''}
                      {i.par != null ? ` · par ${i.par}` : ''}
                      {i.area ? ` · ${AREA_LABELS[i.area]}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-cream" data-testid="ingredient-usable-cost">
                      {formatMoney(usableCostPerPackUnit(i))} / usable {UNIT_LABELS[i.pack_unit]}
                    </span>
                    {canEdit && (
                      <>
                        <button type="button" onClick={() => setDraft(toDraft(i))} className="min-h-11 px-2 text-sm text-copper underline" aria-label={`Edit ${i.name}`}>
                          Edit
                        </button>
                        <button type="button" onClick={() => void remove(i)} className="min-h-11 px-2 text-sm text-muted underline" aria-label={`Remove ${i.name}`}>
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
