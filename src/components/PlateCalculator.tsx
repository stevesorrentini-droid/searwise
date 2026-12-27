'use client';

import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { formatMoney, UNIT_LABELS, type Unit } from '@/lib/costing';
import { dishCost, isSub, linkLine, linkSubRecipe, newId, subRecipeUnitCost, type Dish, type DishKind, type DishLine } from '@/lib/dishes';
import { onOpenDish } from '@/lib/nav';
import { parseAmount } from '@/lib/parse';
import { useAuth } from './AuthProvider';
import PlateAllergens from './PlateAllergens';
import RecipeCardButtons from './RecipeCardButtons';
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

const EXAMPLE: Dish = { id: 'example', name: 'Seared salmon', kind: 'dish', lines: EXAMPLE_LINES, menuPrice: '28', targetPct: '30' };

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

/** A line's picker value: "i:<id>" for an ingredient, "r:<id>" for a sub-recipe, "" for typed in. */
function pickValue(line: DishLine): string {
  if (line.recipeId) return `r:${line.recipeId}`;
  if (line.ingredientId) return `i:${line.ingredientId}`;
  return '';
}

export default function PlateCalculator() {
  const { ingredients, dishes, costContext, saveDish, deleteDish, mode, canEdit } = useKitchen();
  const { enabled, openSignIn } = useAuth();
  const [dish, setDish] = useState<Dish>(EXAMPLE);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');

  const sub = isSub(dish);
  const isExample = dish.id === 'example';
  const isSaved = dishes.some((d) => d.id === dish.id);
  const changed = savedAs !== JSON.stringify(dish);
  const noun = sub ? 'sub-recipe' : 'dish';

  const edit = (patch: Partial<Dish>) => {
    setDish((d) => ({ ...d, ...patch }));
    if (saveState === 'saved') setSaveState('idle');
  };
  const update = (id: string, patch: Partial<DishLine>) =>
    edit({ lines: dish.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const remove = (id: string) => edit({ lines: dish.lines.filter((l) => l.id !== id) });
  const add = () => edit({ lines: [...dish.lines, blankLine()] });

  function startBlank(kind: DishKind) {
    setDish({ id: newId(), name: '', kind, lines: [blankLine()], menuPrice: '', targetPct: '30', makesQty: '', makesUnit: 'floz' });
    setSavedAs(null);
    setSaveState('idle');
    setSaveError('');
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
    setSaveError('');
  }

  // Search opens a saved dish here.
  const onSearchOpen = useEffectEvent((id: string) => openDish(id));
  useEffect(() => onOpenDish((id) => onSearchOpen(id)), []);

  function pick(line: DishLine, value: string) {
    if (value.startsWith('i:')) {
      const ing = costContext.ingredients.get(value.slice(2));
      if (ing) update(line.id, linkLine(line, ing));
    } else if (value.startsWith('r:')) {
      const r = costContext.dishes.get(value.slice(2));
      if (r) update(line.id, linkSubRecipe(line, r));
    } else {
      update(line.id, { ingredientId: null, recipeId: null });
    }
  }

  async function save() {
    setSaveError('');
    if (!dish.name.trim()) {
      setSaveState('error');
      setSaveError(`Give the ${noun} a name to save it.`);
      return;
    }
    if (sub && !((parseAmount(dish.makesQty ?? '') ?? 0) > 0)) {
      setSaveState('error');
      setSaveError('Enter how much one batch makes, so dishes can use it by the ounce or cup.');
      return;
    }
    // The example gets its own id the first time it's saved, so it becomes yours.
    // Plates sold are edited on the menu check-up, so keep whatever is saved there now.
    // The same for allergens, checked on the food matrix, and the course and signature set there too.
    const latest = dishes.find((d) => d.id === dish.id);
    const toSave = isExample
      ? { ...dish, id: newId(), lines: dish.lines.map((l) => ({ ...l, id: newId() })) }
      : {
          ...dish,
          sold: latest?.sold ?? dish.sold,
          matrix: latest?.matrix ?? dish.matrix,
          course: latest ? latest.course : dish.course,
          signature: latest ? latest.signature : dish.signature,
        };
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
    const usedBy = dishes.filter((d) => d.lines.some((l) => l.recipeId === dish.id)).map((d) => d.name || 'a dish');
    if (usedBy.length) {
      setSaveState('error');
      setSaveError(`${dish.name} is used in ${usedBy.join(', ')}. Take it out of those first.`);
      return;
    }
    await deleteDish(dish.id);
    setDish(EXAMPLE);
    setSavedAs(null);
    setSaveState('idle');
  }

  // The dish being edited starts the path, so a sauce can't end up using itself.
  const { total, lines: costs } = useMemo(() => dishCost(dish.lines, costContext, [dish.id]), [dish.lines, costContext, dish.id]);
  const subRecipes = dishes.filter((d) => isSub(d) && d.id !== dish.id).sort((a, b) => a.name.localeCompare(b.name));
  const makes = parseAmount(dish.makesQty ?? '');
  const makesUnit: Unit = dish.makesUnit ?? 'floz';
  // Cost per unit of this batch, worked out the same way dishes that use it will see it.
  const perUnit = useMemo(() => {
    if (!sub || total === null || !makes || makes <= 0) return null;
    try {
      return subRecipeUnitCost({ ...dish, lines: dish.lines }, makesUnit, costContext);
    } catch {
      return null;
    }
  }, [sub, total, makes, dish, makesUnit, costContext]);

  const sortedDishes = [...dishes].sort((a, b) => Number(isSub(a)) - Number(isSub(b)) || a.name.localeCompare(b.name));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="mb-1.5 text-muted">This is a</legend>
            <div className="flex overflow-hidden rounded-md border border-line" role="radiogroup">
              {(['dish', 'sub'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(dish.kind ?? 'dish') === k}
                  onClick={() => edit(k === 'sub' ? { kind: 'sub', makesUnit: dish.makesUnit ?? 'floz' } : { kind: 'dish' })}
                  className={'min-h-11 px-3 ' + ((dish.kind ?? 'dish') === k ? 'bg-copper text-ink' : 'text-muted hover:text-cream')}
                  data-testid={`kind-${k}`}
                >
                  {k === 'dish' ? 'Menu dish' : 'Sub-recipe'}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="sm:w-72">
            <Field label={sub ? 'Sub-recipe' : 'Dish'}>
              <input
                className={inputClass}
                value={dish.name}
                placeholder={sub ? 'e.g. Beurre blanc' : 'e.g. Braised short rib'}
                onChange={(e) => edit({ name: e.target.value })}
                data-testid="dish"
              />
            </Field>
          </div>
          {dishes.length > 0 && (
            <div className="sm:w-64">
              <Field label="Open a saved dish or sub-recipe">
                <select className={inputClass} value={isSaved ? dish.id : ''} onChange={(e) => openDish(e.target.value)} data-testid="dish-select">
                  <option value="" disabled>
                    {isSaved ? '' : 'Choose…'}
                  </option>
                  {sortedDishes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {(d.name || 'Untitled') + (isSub(d) ? ' (sub-recipe)' : '')}
                    </option>
                  ))}
                  <option value="example">Example: Seared salmon</option>
                </select>
              </Field>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Staff cost plates to try them out; saving dishes is for the owner and Managers. */}
          {canEdit && (
            <button
              type="button"
              onClick={() => void save()}
              disabled={saveState === 'saving'}
              className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
              data-testid="save-dish"
            >
              {saveState === 'saving' ? 'Saving…' : isSaved ? 'Save changes' : sub ? 'Save sub-recipe' : 'Save dish'}
            </button>
          )}
          <button
            type="button"
            onClick={() => startBlank('dish')}
            className="min-h-11 rounded-md border border-line px-4 text-sm text-muted hover:border-copper hover:text-cream"
            data-testid="clear"
          >
            Start a blank plate
          </button>
          <button
            type="button"
            onClick={() => startBlank('sub')}
            className="min-h-11 rounded-md border border-line px-4 text-sm text-muted hover:border-copper hover:text-cream"
            data-testid="new-sub"
          >
            New sub-recipe
          </button>
          {isSaved && canEdit && (
            <button type="button" onClick={() => void removeDish()} className="min-h-11 px-2 text-sm text-muted underline" data-testid="delete-dish">
              Delete {noun}
            </button>
          )}
        </div>
      </div>

      {sub && (
        <p className="text-sm text-muted">
          A sub-recipe is a sauce, stock, dressing or blend made in a batch. Save it, then pick it in any dish, and the dish reprices
          when anything in the batch changes price.
        </p>
      )}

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
          const usesSub = r.sub;
          const followsSomething = Boolean(linked || usesSub || line.recipeId);
          return (
            <li key={line.id} className="rounded-xl border border-line bg-panel p-4" data-testid="ingredient">
              {(ingredients.length > 0 || subRecipes.length > 0) && (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <select
                    className={inputClass + ' w-auto max-w-full'}
                    aria-label="From your price list or sub-recipes"
                    value={pickValue(line)}
                    onChange={(e) => pick(line, e.target.value)}
                    data-testid="ing-link"
                  >
                    <option value="">Type it in, or pick from your list…</option>
                    {ingredients.length > 0 && (
                      <optgroup label="Price list">
                        {ingredients.map((ing) => (
                          <option key={ing.id} value={`i:${ing.id}`}>
                            {ing.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {subRecipes.length > 0 && (
                      <optgroup label="Your sub-recipes">
                        {subRecipes.map((s) => (
                          <option key={s.id} value={`r:${s.id}`}>
                            {s.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {linked && (
                    <span className="text-xs text-copper" data-testid="ing-linked">
                      Follows your price list: {formatMoney(linked.price)} for {linked.pack_size} {UNIT_LABELS[linked.pack_unit]}
                    </span>
                  )}
                  {usesSub && (
                    <span className="text-xs text-copper" data-testid="ing-sub">
                      Your sub-recipe, makes {usesSub.makesQty} {UNIT_LABELS[usesSub.makesUnit ?? 'floz']}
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
                {usesSub || line.recipeId ? (
                  <div className="col-span-2 sm:col-span-4 lg:col-span-5 self-center text-sm text-muted">
                    Costed from the sub-recipe&apos;s ingredients.
                  </div>
                ) : (
                  <>
                    <div className="lg:col-span-2">
                      <Field label="You pay ($)">
                        <input className={inputClass} inputMode="decimal" value={line.price} disabled={followsSomething} onChange={(e) => update(line.id, { price: e.target.value })} data-testid="ing-price" />
                      </Field>
                    </div>
                    <div className="lg:col-span-1">
                      <Field label="For">
                        <input className={inputClass} inputMode="decimal" value={line.packSize} disabled={followsSomething} onChange={(e) => update(line.id, { packSize: e.target.value })} data-testid="ing-pack" />
                      </Field>
                    </div>
                    <div className="lg:col-span-1">
                      <Field label="Unit">
                        <UnitSelect label="Pack unit" value={line.packUnit} onChange={(u) => update(line.id, { packUnit: u })} testId="ing-pack-unit" disabled={followsSomething} />
                      </Field>
                    </div>
                    <div className="lg:col-span-1">
                      <Field label="Yield %">
                        <input className={inputClass} inputMode="decimal" value={line.yieldPct} disabled={followsSomething} onChange={(e) => update(line.id, { yieldPct: e.target.value })} data-testid="ing-yield" />
                      </Field>
                    </div>
                  </>
                )}
                <div className="lg:col-span-1">
                  <Field label={sub ? 'In batch' : 'On plate'}>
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

      {sub ? (
        <section aria-label="Batch cost" className="flex flex-col gap-4 rounded-xl border border-line bg-panel/60 p-5">
          <div className="grid grid-cols-2 gap-4 sm:max-w-md">
            <Field label="One batch makes">
              <input className={inputClass} inputMode="decimal" value={dish.makesQty ?? ''} onChange={(e) => edit({ makesQty: e.target.value })} data-testid="makes-qty" />
            </Field>
            <Field label="Unit">
              <UnitSelect label="Batch unit" value={makesUnit} onChange={(u) => edit({ makesUnit: u })} testId="makes-unit" />
            </Field>
            <Field label="Prep par (batches)" hint="Keep this many on hand. The Mise prep list says what to make.">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Optional"
                value={dish.prepPar ?? ''}
                onChange={(e) => edit({ prepPar: e.target.value.replace(/[^\d.,]/g, '').slice(0, 7) })}
                data-testid="prep-par"
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-panel px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-muted">Batch cost</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid="batch-cost">
                {total === null ? '—' : formatMoney(total)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-panel px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-muted">Cost per {UNIT_LABELS[makesUnit]}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid="per-unit">
                {perUnit === null ? '—' : formatMoney(perUnit)}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <PricePanel
          cost={total}
          dish={dish.name}
          target={dish.targetPct}
          onTarget={(v) => edit({ targetPct: v })}
          menuPrice={dish.menuPrice}
          onMenuPrice={(v) => edit({ menuPrice: v })}
        />
      )}

      {!sub && isSaved && <PlateAllergens key={dish.id} dishId={dish.id} />}
      {isSaved && <RecipeCardButtons key={`card-${dish.id}`} dish={dishes.find((d) => d.id === dish.id) ?? dish} dishes={dishes} />}
    </div>
  );
}
