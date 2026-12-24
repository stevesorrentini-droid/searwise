'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { isSub, type Dish } from '@/lib/dishes';
import { useVenue } from './VenueProvider';

/**
 * Recipe cards for the line: this dish or sub-recipe scaled to how many you're making, or every saved
 * dish and sub-recipe at once for the prep binder. A PDF with no costs on it.
 */
export default function RecipeCardButtons({ dish, dishes }: { dish: Dish; dishes: Dish[] }) {
  const venueName = useVenue().venue?.name ?? '';
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState<'one' | 'all' | null>(null);
  const [failed, setFailed] = useState(false);
  const sub = isSub(dish);

  async function download(which: 'one' | 'all') {
    setBusy(which);
    setFailed(false);
    try {
      const lib = await import('@/lib/recipe-card');
      const { download: save } = await import('@/lib/export-files');
      const cards =
        which === 'one'
          ? [lib.recipeCard(dish, scale)]
          : [...dishes].sort((a, b) => Number(isSub(a)) - Number(isSub(b)) || a.name.localeCompare(b.name)).map((d) => lib.recipeCard(d));
      save(new Blob([lib.recipeCardsPdfBytes(cards, venueName)], { type: 'application/pdf' }), `${lib.recipeFileName(cards)}.pdf`);
      track('recipe_card_downloaded', { which, scale: which === 'one' ? scale : 1, cards: cards.length });
    } catch (e) {
      console.error('Recipe card failed', e);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  const button = 'min-h-10 rounded-md border border-line px-3 text-sm text-cream hover:border-copper disabled:opacity-50';
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4" data-testid="recipe-card">
      <h3 className="text-xs uppercase tracking-wider text-copper">Recipe card for the line</h3>
      <p className="text-sm text-muted">Amounts scaled to what you&apos;re making, allergens and description. No costs on it.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-muted">
          Make
          <select
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
            className="min-h-10 rounded-md border border-line bg-raised px-2 text-sm text-cream"
            aria-label={sub ? 'How many batches' : 'How many plates'}
            data-testid="recipe-scale"
          >
            {(sub ? [0.5, 1, 2, 3, 4] : [1, 5, 10, 20, 50]).map((v) => (
              <option key={v} value={v}>
                {sub ? (v === 0.5 ? 'Half batch' : `${v} batch${v === 1 ? '' : 'es'}`) : `${v} plate${v === 1 ? '' : 's'}`}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={button} disabled={busy !== null} onClick={() => void download('one')} data-testid="recipe-card-one">
          {busy === 'one' ? 'Making it…' : 'Recipe card (PDF)'}
        </button>
        {dishes.length > 1 && (
          <button type="button" className={button} disabled={busy !== null} onClick={() => void download('all')} data-testid="recipe-card-all">
            {busy === 'all' ? 'Making them…' : `All ${dishes.length} recipe cards`}
          </button>
        )}
      </div>
      {failed && (
        <p className="text-sm text-bad" role="alert" data-testid="recipe-card-error">
          The recipe card couldn&apos;t be made. Try again.
        </p>
      )}
    </div>
  );
}
