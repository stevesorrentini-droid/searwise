'use client';

import { useMemo, useState } from 'react';
import { formatMoney, UNIT_LABELS } from '@/lib/costing';
import { dishCost, linkLine, newId, type Dish, type DishLine } from '@/lib/dishes';
import { useAuth } from './AuthProvider';
import { useKitchen } from './KitchenProvider';
import { ErrorText, Field, PricePanel, UnitSelect, inputClass } from './ui';

/** Example plate. Prices are for illustration only. */
const EXAMPLE_LINES: DishLine[] = [
  { id: 'r1', name: 'Salmon (whole fish)', price: '85', packSize: '10', packUnit: 'lb', yieldPct: '62', qty: '6', unit: 'oz' },
  { id: 'r2', name: 'Asparagus', price: '3.50', packSize: '1', packUnit: 'lb', yieldPct: '55', qty: '4', unit: 'oz' },
  { id: 'r3', name: 'Jasmine rice', price: '25', packSize: '25', packUnit: 'lb', yieldPct: '100', qty: '3', unit: 'oz' },
  { id: 'r4', name: 'Butter', price: '4.80', packSize: '1', packUnit: 'lb', yieldPct: '100', qty: '1', unit: 'oz' },
  { id: 'r5', name: 'Lemon', price: '18', packSize: '40', packUnit: 'each', yieldPct: '100', qty: '0.5', unit: 'each' },
];

const EXAMPLE: Dish = { id: 'example', name: 'Seared salmon', lines: EXAMPLE_LINES, menuPrice: '28', targetPct: '30' };

const blankLine = (): DishLine => ({
  id: newId(),
  name: '',
  price: '',
  packSize: '',
  packUnit: 'lb',
  yieldPct: '100',
  qty: '',
  unit: 'oz',
});

export default function PlateCalculator() {
  const { ingredients, ingredientMap, dishes, saveDish, deleteDish, mode } = useKitchen();
  const { enabled, openSignIn } = useAuth();
  const [dish, setDish] = useState<Dish>(EXAMPLE);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');

  const isExample = dish.id === 'example';
  const isSaved = dishes.some((d) => d.id === dish.id);
  const changed = savedAs !== JSON.stringify(dish);

  const edit = (patch: Partial<Dish>) => {
    setDish((d) => ({ ...d, ...patch }));
    if (saveState === 'saved') setSaveState('idle');
  };
  const update = (id: string, patch: Partial<DishLine>) =>
    edit({ lines: dish.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const remove = (id: string) => edit({ lines: dish.lines.filter((l) => l.id !== id) });
  const add = () => edit({ lines: [...dish.lines, blankLine()] });

  function startBlank() {
    setDish({ id: newId(), name: '', lines: [blankLine()], menuPrice: '', targetPct: dish.targetPct || '30' });
    setSavedAs(null);
    setSaveState('idle');
  }

  function openDish(id: string) {
    if (id === 'example') {
      setDish(EXAMPLE);
      setSavedAs(null);
    } else {
      const found = dishes.find((d) => d.id === id);
      if (!found) return;
      setDish(found);
      setSavedAs(JSON.stringify(found));
    }
    setSaveState('idle');
  }

  async function save() {
    setSaveError('');
    if (!dish.name.trim()) {
      setSaveState('error');
      setSaveError('Give the dish a name to save it.');
      return;
    }
    // The example gets its own id the first time it's saved, so it becomes yours.
    const toSave = isExample ? { ...dish, id: newId(), lines: dish.lines.map((l) => ({ ...l, id: newId() })) } : dish;
    setSaveState('saving');
    try {
      await saveDish(toSave);
      setDish(toSave);
      setSavedAs(JSON.stringify(toSave));
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      setSaveError(e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  }

  async function removeDish() {
    if (!isSaved) return;
    await deleteDish(dish.id);
    setDish(EXAMPLE);
    setSavedAs(null);
    setSaveState('idle');
  }

  const { total, lines: costs } = useMemo(() => dishCost(dish.lines, ingredientMap), [dish.lines, ingredientMap]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-80">
            <Field label="Dish">
              <input className={inputClass} value={dish.name} onChange={(e) => edit({ name: e.target.value })} data-testid="dish" />
            </Field>
          </div>
          {dishes.length > 0 && (
            <div className="sm:w-64">
              <Field label="Open a saved dish">
                <select className={inputClass} value={isSaved ? dish.id : ''} onChange={(e) => openDish(e.target.value)} data-testid="dish-select">
                  <option value="" disabled>
                    {isSaved ? '' : 'Choose…'}
                  </option>
                  {[...dishes]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name || 'Untitled dish'}
                      </option>
                    ))}
                  <option value="example">Example: Seared salmon</option>
                </select>
              </Field>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saveState === 'saving'}
            className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="save-dish"
          >
            {saveState === 'saving' ? 'Saving…' : isSaved ? 'Save changes' : 'Save dish'}
          </button>
          <button
            type="button"
            onClick={startBlank}
            className="min-h-11 rounded-md border border-line px-4 text-sm text-muted hover:border-copper hover:text-cream"
            data-testid="clear"
          >
            Start a blank plate
          </button>
          {isSaved && (
            <button type="button" onClick={() => void removeDish()} className="min-h-11 px-2 text-sm text-muted underline" data-testid="delete-dish">
              Delete dish
            </button>
          )}
        </div>
      </div>

      {saveState === 'saved' && !changed && (
        <p className="text-sm text-good" role="status" data-testid="save-status">
          Saved {dish.name}
          {mode === 'guest' ? ' in this tab.' : '.'}
          {mode === 'guest' && enabled && (
            <>
              {' '}
              <button type="button" className="underline" onClick={() => openSignIn('save_dish')}>
                Sign in to keep it
              </button>
              .
            </>
          )}
        </p>
      )}
      {isSaved && changed && saveState !== 'saving' && (
        <p className="text-sm text-muted" data-testid="save-status">
          Unsaved changes.
        </p>
      )}
      {saveState === 'error' && <ErrorText testId="save-error">{saveError}</ErrorText>}

      <ul className="flex flex-col gap-3" aria-label="Ingredients">
        {dish.lines.map((line, i) => {
          const r = costs[i];
          const linked = r.linked;
          return (
            <li key={line.id} className="rounded-xl border border-line bg-panel p-4" data-testid="ingredient">
              {ingredients.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <select
                    className={inputClass + ' w-auto max-w-full'}
                    aria-label="From your price list"
                    value={linked?.id ?? ''}
                    onChange={(e) => {
                      const ing = ingredientMap.get(e.target.value);
                      if (ing) update(line.id, linkLine(line, ing));
                      else update(line.id, { ingredientId: null });
                    }}
                    data-testid="ing-link"
                  >
                    <option value="">Type it in, or pick from your price list…</option>
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name}
                      </option>
                    ))}
                  </select>
                  {linked && (
                    <span className="text-xs text-copper" data-testid="ing-linked">
                      Follows your price list: {formatMoney(linked.price)} for {linked.pack_size} {UNIT_LABELS[linked.pack_unit]}
                    </span>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-12 lg:items-end">
                <div className="col-span-2 sm:col-span-4 lg:col-span-3">
                  <Field label="Ingredient">
                    <input
                      className={inputClass}
                      value={line.name}
                      placeholder="e.g. Short rib"
                      onChange={(e) => update(line.id, { name: e.target.value })}
                      data-testid="ing-name"
                    />
                  </Field>
                </div>
                <div className="lg:col-span-2">
                  <Field label="You pay ($)">
                    <input className={inputClass} inputMode="decimal" value={line.price} disabled={Boolean(linked)} onChange={(e) => update(line.id, { price: e.target.value })} data-testid="ing-price" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="For">
                    <input className={inputClass} inputMode="decimal" value={line.packSize} disabled={Boolean(linked)} onChange={(e) => update(line.id, { packSize: e.target.value })} data-testid="ing-pack" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Unit">
                    <UnitSelect label="Pack unit" value={line.packUnit} onChange={(u) => update(line.id, { packUnit: u })} testId="ing-pack-unit" disabled={Boolean(linked)} />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Yield %">
                    <input className={inputClass} inputMode="decimal" value={line.yieldPct} disabled={Boolean(linked)} onChange={(e) => update(line.id, { yieldPct: e.target.value })} data-testid="ing-yield" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="On plate">
                    <input className={inputClass} inputMode="decimal" value={line.qty} onChange={(e) => update(line.id, { qty: e.target.value })} data-testid="ing-qty" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Unit">
                    <UnitSelect label="Portion unit" value={line.unit} onChange={(u) => update(line.id, { unit: u })} testId="ing-unit" />
                  </Field>
                </div>
                <div className="col-span-2 flex items-center justify-between gap-2 lg:col-span-2 lg:flex-col lg:items-end">
                  <span className="text-lg font-semibold tabular-nums text-cream" data-testid="ing-cost">
                    {r.cost !== null ? formatMoney(r.cost) : '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(line.id)}
                    className="min-h-11 text-xs text-muted underline hover:text-cream"
                    aria-label={`Remove ${line.name || 'ingredient'}`}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {r.error && (
                <div className="mt-2">
                  <ErrorText testId="ing-error">{r.error}</ErrorText>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={add}
        className="min-h-11 self-start rounded-md border border-copper/60 px-4 text-sm text-copper hover:bg-copper/10"
        data-testid="add-ingredient"
      >
        + Add ingredient
      </button>

      <PricePanel
        cost={total}
        dish={dish.name}
        target={dish.targetPct}
        onTarget={(v) => edit({ targetPct: v })}
        menuPrice={dish.menuPrice}
        onMenuPrice={(v) => edit({ menuPrice: v })}
      />
    </div>
  );
}
