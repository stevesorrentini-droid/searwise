'use client';

import { useId, useState } from 'react';
import { track } from '@/lib/analytics';
import { focusIngredient, openDish, openTab } from '@/lib/nav';
import { search, type SearchHit } from '@/lib/search';
import { useKitchen } from './KitchenProvider';
import { inputClass } from './ui';

const KIND_LABEL: Record<SearchHit['kind'], string> = { dish: 'Dish', ingredient: 'Ingredient', tool: 'Go to' };

/**
 * Search everything, above the tabs: any dish, sub-recipe or ingredient, or a tool by what it's for.
 * Pick one (tap, or Enter for the first) and it opens where it lives.
 */
export default function SearchBox() {
  const { dishes, ingredients } = useKitchen();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const hits = search(query, { dishes, ingredients });

  function go(hit: SearchHit) {
    track('search_opened', { kind: hit.kind, chars: query.trim().length });
    if (hit.kind === 'dish') openDish(hit.id);
    else if (hit.kind === 'ingredient') focusIngredient(hit.id);
    else openTab(hit.tab);
    setQuery('');
    setActive(0);
    // An ingredient scrolls itself into view on its tab; otherwise bring the tabs up.
    if (hit.kind !== 'ingredient') requestAnimationFrame(() => document.querySelector('[role="tablist"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  return (
    <div className="relative" data-testid="search">
      <input
        type="search"
        className={inputClass + ' w-full'}
        placeholder="Search dishes, ingredients and tools"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && hits[active]) {
            e.preventDefault();
            go(hits[active]);
          } else if (e.key === 'Escape') setQuery('');
        }}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search dishes, ingredients and tools"
        enterKeyHint="go"
        data-testid="search-input"
      />
      {query.trim() !== '' && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-96 overflow-y-auto rounded-lg border border-line bg-raised shadow-xl" data-testid="search-results">
          {hits.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted" data-testid="search-empty">
              Nothing called &ldquo;{query.trim()}&rdquo;. Try part of a name.
            </li>
          ) : (
            hits.map((h, i) => (
              <li key={`${h.kind}-${'id' in h ? h.id : h.tab}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h)}
                  className={'flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left ' + (i === active ? 'bg-copper/15' : '')}
                  data-testid="search-hit"
                  data-kind={h.kind}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-cream">{h.label}</span>
                    <span className="block truncate text-xs text-muted">{h.detail}</span>
                  </span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wider text-copper">{KIND_LABEL[h.kind]}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
