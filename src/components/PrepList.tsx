'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { latestPrep } from '@/lib/inventory-db';
import type { PrepCountLine } from '@/lib/inventory';
import { formatBatches, prepList, prepTodo } from '@/lib/prep';
import { getSupabase } from '@/lib/supabase';
import { useKitchen } from './KitchenProvider';

const dateText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * What to prep: each sub-recipe with a par, less what the last count found, in half batches.
 * One tap puts it on the Mise to-dos, to check off through the shift.
 */
export default function PrepList({ venueId, onAdd, todos }: { venueId: string | null; onAdd: (texts: string[]) => Promise<void>; todos: string[] }) {
  const { dishes } = useKitchen();
  const [last, setLast] = useState<{ venueId: string; count: { countedAt: string; prep: PrepCountLine[] } | null } | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId) return;
    let cancelled = false;
    latestPrep(db, venueId)
      .then((count) => !cancelled && setLast({ venueId, count }))
      .catch(() => !cancelled && setLast({ venueId, count: null }));
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  const count = last && last.venueId === venueId ? last.count : null;
  const anyPar = dishes.some((d) => d.kind === 'sub' && Number(d.prepPar) > 0);
  if (!anyPar) return null;
  const list = prepList(dishes, count?.prep ?? null);
  const fresh = list.map(prepTodo).filter((t) => !todos.includes(t));

  async function add() {
    setAdding(true);
    try {
      await onAdd(fresh);
      track('prep_list_added', { items: fresh.length });
    } finally {
      setAdding(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-copper/40 bg-panel p-4" data-testid="prep-list">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs uppercase tracking-wider text-copper">Prep list</h3>
        <p className="text-xs text-muted" data-testid="prep-list-from">
          {count ? `Par less what was counted ${dateText(count.countedAt)}` : 'From your pars. Count prep on the Inventory tab to take off what is on hand.'}
        </p>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-cream" data-testid="prep-list-done">
          Everything is at par.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-1 text-sm">
            {list.map((p) => (
              <li key={p.dishId} className="flex items-baseline justify-between gap-3" data-testid="prep-list-line">
                <span className="text-cream">{p.name}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  <span className="font-medium text-cream" data-testid="prep-list-make">
                    Make {formatBatches(p.make)}
                  </span>
                  {p.have !== null && ` · have ${Math.round(p.have * 10) / 10}`} · par {p.par}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => void add()}
            disabled={adding || fresh.length === 0}
            className="min-h-11 self-start rounded-md border border-copper/60 px-4 text-sm text-copper hover:bg-copper/10 disabled:opacity-50"
            data-testid="prep-list-add"
          >
            {fresh.length === 0 ? 'On your to-dos' : adding ? 'Adding…' : 'Add to to-dos'}
          </button>
        </>
      )}
    </section>
  );
}
