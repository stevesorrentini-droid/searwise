'use client';

import { useEffect, useState } from 'react';
import IngredientsView from '@/components/IngredientsView';
import InventoryView from '@/components/InventoryView';
import MenuCheck from '@/components/MenuCheck';
import PlateCalculator from '@/components/PlateCalculator';
import YieldCalculator from '@/components/YieldCalculator';
import { useKitchen } from '@/components/KitchenProvider';
import UnsavedBanner from './UnsavedBanner';
import { onOpenTab } from '@/lib/nav';
import FoodMatrix from '@/components/FoodMatrix';
import MiseView from '@/components/MiseView';
import TempLog from '@/components/TempLog';
import TodayCard from '@/components/TodayCard';
import SearchBox from '@/components/SearchBox';
import HandoffCard from '@/components/HandoffCard';
import { useVenue } from '@/components/VenueProvider';

const TABS = [
  { id: 'plate', label: 'Plate cost' },
  { id: 'mise', label: 'Mise' },
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'menu', label: 'Menu check-up' },
  { id: 'matrix', label: 'Food matrix' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'yield', label: 'Yield test' },
  { id: 'temps', label: 'Temps' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const LAST_TAB_KEY = 'searwise:last-tab';

export default function Calculator() {
  const [tab, setTab] = useState<TabId>('plate');
  const { notice, dismissNotice, canEdit } = useKitchen();
  const venueName = useVenue().venue?.name;
  // Tests wait for data-hydrated="true" before typing, so keystrokes aren't lost on slow browsers (from Shakewise).
  const [hydrated, setHydrated] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the page interactive once React has hydrated
  useEffect(() => setHydrated(true), []);
  // A button on one tab that opens another ("Upload inventory", "Open the food matrix").
  useEffect(() => onOpenTab((t) => setTab(t)), []);
  // Opens where you left off (on the home screen especially, it should feel like the app you closed).
  useEffect(() => {
    try {
      const last = window.localStorage.getItem(LAST_TAB_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved tab is only readable after hydration
      if (last && TABS.some((t) => t.id === last)) setTab(last as TabId);
    } catch {
      // Storage off: start on Plate cost.
    }
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(LAST_TAB_KEY, tab);
    } catch {
      // Fine without it.
    }
  }, [tab, hydrated]);

  return (
    <div className="flex flex-col gap-6" data-hydrated={hydrated ? 'true' : 'false'}>
      {/* Staff: everything to look at and inventory to count; changes are for the owner and Managers. */}
      {!canEdit && (
        <p className="text-sm text-muted" data-testid="staff-note">
          You&apos;re Staff at {venueName}: you can see ingredients, prices and dishes, and count inventory. The owner or a Manager changes
          them.
        </p>
      )}
      {notice && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-good/40 bg-good/10 px-4 py-3 text-sm text-good" role="status" data-testid="moved-notice">
          {notice}
          <button type="button" className="underline" onClick={dismissNotice}>
            OK
          </button>
        </p>
      )}
      <UnsavedBanner />
      <HandoffCard />
      <TodayCard />
      <SearchBox />
      {/* Phones and tablets: every tab in view at once (two rows), no sideways swiping. Laptops: one row. */}
      <div role="tablist" aria-label="Calculators" className="grid grid-cols-4 gap-1.5 lg:flex lg:gap-2 lg:border-b lg:border-line">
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
              'min-h-11 rounded-md border px-1 text-center text-xs font-medium leading-tight sm:text-sm lg:-mb-px lg:shrink-0 lg:rounded-none lg:border-0 lg:border-b-2 lg:px-4 ' +
              (tab === t.id
                ? 'border-copper bg-copper/15 text-cream lg:border-copper lg:bg-transparent'
                : 'border-line text-muted hover:text-cream lg:border-transparent')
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
          ) : t.id === 'temps' ? (
            <TempLog />
          ) : (
            <YieldCalculator />
          )}
        </div>
      ))}
    </div>
  );
}
