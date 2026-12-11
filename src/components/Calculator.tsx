'use client';

import { useEffect, useState } from 'react';
import IngredientsView from '@/components/IngredientsView';
import InventoryView from '@/components/InventoryView';
import MenuCheck from '@/components/MenuCheck';
import PlateCalculator from '@/components/PlateCalculator';
import YieldCalculator from '@/components/YieldCalculator';
import { useKitchen } from '@/components/KitchenProvider';
import { onOpenTab } from '@/lib/nav';
import FoodMatrix from '@/components/FoodMatrix';
import MiseView from '@/components/MiseView';

const TABS = [
  { id: 'plate', label: 'Plate cost' },
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'menu', label: 'Menu check-up' },
  { id: 'matrix', label: 'Food matrix' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'yield', label: 'Yield test' },
  { id: 'mise', label: 'Mise' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function Calculator() {
  const [tab, setTab] = useState<TabId>('plate');
  const { notice, dismissNotice } = useKitchen();
  // Tests wait for data-hydrated="true" before typing, so keystrokes aren't lost on slow browsers (from Shakewise).
  const [hydrated, setHydrated] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the page interactive once React has hydrated
  useEffect(() => setHydrated(true), []);
  // A button on one tab that opens another ("Upload inventory", "Open the food matrix").
  useEffect(() => onOpenTab((t) => setTab(t)), []);

  return (
    <div className="flex flex-col gap-6" data-hydrated={hydrated ? 'true' : 'false'}>
      {notice && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-good/40 bg-good/10 px-4 py-3 text-sm text-good" role="status" data-testid="moved-notice">
          {notice}
          <button type="button" className="underline" onClick={dismissNotice}>
            OK
          </button>
        </p>
      )}
      <div role="tablist" aria-label="Calculators" className="flex gap-2 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={
              '-mb-px min-h-11 shrink-0 border-b-2 px-4 text-sm font-medium ' +
              (tab === t.id ? 'border-copper text-cream' : 'border-transparent text-muted hover:text-cream')
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Every tab stays mounted, so switching tabs never loses a dish being built. */}
      {TABS.map((t) => (
        <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={tab !== t.id}>
          {t.id === 'plate' ? (
            <PlateCalculator />
          ) : t.id === 'ingredients' ? (
            <IngredientsView />
          ) : t.id === 'menu' ? (
            <MenuCheck />
          ) : t.id === 'matrix' ? (
            <FoodMatrix />
          ) : t.id === 'inventory' ? (
            <InventoryView />
          ) : t.id === 'mise' ? (
            <MiseView />
          ) : (
            <YieldCalculator />
          )}
        </div>
      ))}
    </div>
  );
}
