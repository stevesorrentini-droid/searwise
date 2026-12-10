'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import {
  ALLERGEN_LABELS,
  ALLERGENS,
  confirmMatrix,
  matrixOf,
  newSuggestions,
  suggestAllergens,
  suggestedMarks,
  type DishMatrix,
} from '@/lib/allergens';
import { isSub } from '@/lib/dishes';
import { openTab } from '@/lib/nav';
import AllergenEditor from './AllergenEditor';
import { useKitchen } from './KitchenProvider';
import { ErrorText } from './ui';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * Under a saved plate: the allergens Searwise found in it, for the chef to confirm. Confirmed
 * allergens go on the food matrix that the front of house prints.
 */
export default function PlateAllergens({ dishId }: { dishId: string }) {
  const { dishes, costContext, saveDish } = useKitchen();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DishMatrix | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const saved = dishes.find((d) => d.id === dishId);
  if (!saved || isSub(saved)) return null;

  const suggestions = suggestAllergens(saved, costContext);
  const m = matrixOf(saved);
  const fresh = newSuggestions(saved, costContext);
  const open = !m.checked || editing;
  const value = draft ?? (m.checked ? { ...m, allergens: { ...m.allergens, ...suggestedMarks(fresh) } } : { ...m, allergens: suggestedMarks(suggestions) });

  async function confirm() {
    setSaving(true);
    setError('');
    try {
      await saveDish({ ...saved!, matrix: confirmMatrix(value, suggestions) });
      track('matrix_checked', { allergens: Object.keys(value.allergens).length, from: 'plate' });
      setEditing(false);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Allergens for the food matrix" className="flex flex-col gap-4 rounded-xl border border-copper/40 bg-panel p-5" data-testid="plate-allergens">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-2xl text-cream">Allergens</h2>
        <button type="button" className="min-h-11 text-sm text-copper underline" onClick={() => openTab('matrix')} data-testid="open-matrix">
          Open the food matrix
        </button>
      </div>

      {!open ? (
        <>
          <p className="text-sm text-cream" data-testid="plate-allergens-summary">
            {ALLERGENS.filter((a) => m.allergens[a]).length === 0
              ? 'None of the major allergens.'
              : ALLERGENS.filter((a) => m.allergens[a])
                  .map((a) => `${m.allergens[a] === 'contains' ? '●' : '○'} ${ALLERGEN_LABELS[a]}`)
                  .join('   ')}
          </p>
          <p className="text-xs text-muted">Checked{m.checkedAt ? ` ${day(m.checkedAt)}` : ''}. On the food matrix for the front of house.</p>
          {fresh.length > 0 && (
            <p className="text-sm text-copper" data-testid="plate-allergens-new">
              New since you checked: {fresh.map((s) => `${ALLERGEN_LABELS[s.allergen]} (${s.from.join(', ')})`).join('; ')}. Check it again.
            </p>
          )}
          <button type="button" onClick={() => setEditing(true)} className="min-h-11 self-start rounded-md border border-line px-4 text-sm text-cream hover:border-copper" data-testid="plate-allergens-edit">
            {fresh.length > 0 ? 'Check again' : 'Edit allergens'}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted" data-testid="plate-allergens-found">
            {suggestions.length
              ? `From the ingredient names, ${saved.name || 'this dish'} looks like it has ${suggestions.map((s) => ALLERGEN_LABELS[s.allergen]).join(', ')}. `
              : 'No allergens found in the ingredient names. '}
            Names can&apos;t show what&apos;s in a store-bought sauce or what shares a fryer, so check each one before the front of house sees it.
          </p>
          <AllergenEditor value={value} suggestions={suggestions} onChange={setDraft} />
          {error && <ErrorText testId="plate-allergens-error">{error}</ErrorText>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void confirm()} disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="plate-allergens-confirm">
              {saving ? 'Saving…' : 'Confirm for the food matrix'}
            </button>
            {m.checked && (
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setDraft(null);
                }}
                className="min-h-11 rounded-md border border-line px-4 text-sm text-muted"
              >
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
