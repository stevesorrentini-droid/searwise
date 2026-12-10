'use client';

import {
  ALLERGEN_LABELS,
  ALLERGENS,
  MAX_DESCRIPTION,
  MAX_NOTE,
  nextMark,
  type Allergen,
  type AllergenMark,
  type DishMatrix,
  type Suggestion,
} from '@/lib/allergens';
import { inputClass } from './ui';

const MARK_TEXT: Record<AllergenMark, string> = { contains: 'Contains', removable: 'Can be left off' };

/** One allergen as a button that steps through: not in it -> contains -> can be left off. */
function AllergenToggle({ allergen, mark, from, onChange }: { allergen: Allergen; mark: AllergenMark | undefined; from: string[] | undefined; onChange: (m: AllergenMark | undefined) => void }) {
  const style =
    mark === 'contains'
      ? 'border-bad/70 bg-bad/15 text-cream'
      : mark === 'removable'
        ? 'border-copper/70 bg-copper/10 text-cream'
        : from
          ? 'border-dashed border-copper/60 text-muted'
          : 'border-line text-muted';
  return (
    <button
      type="button"
      onClick={() => onChange(nextMark(mark))}
      aria-label={`${ALLERGEN_LABELS[allergen]}: ${mark ? MARK_TEXT[mark] : 'not in it'}. Tap to change.`}
      className={'flex min-h-11 flex-col items-start justify-center rounded-md border px-3 py-1.5 text-left text-sm ' + style}
      data-testid={`allergen-${allergen}`}
      data-mark={mark ?? 'none'}
    >
      <span className="font-medium">
        {mark === 'contains' ? '● ' : mark === 'removable' ? '○ ' : ''}
        {ALLERGEN_LABELS[allergen]}
      </span>
      <span className="text-xs text-muted">{mark ? MARK_TEXT[mark] : from ? `Maybe: ${from.slice(0, 2).join(', ')}${from.length > 2 ? '…' : ''}` : 'Not in it'}</span>
    </button>
  );
}

/**
 * A dish's allergens, description and front-of-house note. Suggestions show with a dashed border
 * and where they come from; the chef taps each to set it.
 */
export default function AllergenEditor({ value, suggestions, onChange }: { value: DishMatrix; suggestions: Suggestion[]; onChange: (m: DishMatrix) => void }) {
  const from = new Map(suggestions.map((s) => [s.allergen, s.from]));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-label="Allergens">
        {ALLERGENS.map((a) => (
          <AllergenToggle
            key={a}
            allergen={a}
            mark={value.allergens[a]}
            from={from.get(a)}
            onChange={(m) => {
              const allergens = { ...value.allergens };
              if (m) allergens[a] = m;
              else delete allergens[a];
              onChange({ ...value, allergens });
            }}
          />
        ))}
      </div>
      <p className="text-xs text-muted">Tap an allergen to step through: contains (●), can be left off on request (○), not in it.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">How servers describe it</span>
          <textarea
            className={inputClass + ' min-h-20'}
            maxLength={MAX_DESCRIPTION}
            value={value.description}
            placeholder="e.g. Pan-seared salmon, asparagus, lemon beurre blanc"
            onChange={(e) => onChange({ ...value, description: e.target.value })}
            data-testid="matrix-description"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">Note for the front of house</span>
          <textarea
            className={inputClass + ' min-h-20'}
            maxLength={MAX_NOTE}
            value={value.note}
            placeholder="e.g. Fried in the shared fryer. Can be made without the crumb for gluten."
            onChange={(e) => onChange({ ...value, note: e.target.value })}
            data-testid="matrix-note"
          />
        </label>
      </div>
    </div>
  );
}
