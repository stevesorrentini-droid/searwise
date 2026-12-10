'use client';

import { useState } from 'react';
import PlateCalculator from '@/components/PlateCalculator';
import YieldCalculator from '@/components/YieldCalculator';

const TABS = [
  { id: 'plate', label: 'Plate cost' },
  { id: 'yield', label: 'Yield test' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function Calculator() {
  const [tab, setTab] = useState<TabId>('plate');
  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Calculators" className="flex gap-2 border-b border-line">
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
              '-mb-px min-h-11 border-b-2 px-4 text-sm font-medium ' +
              (tab === t.id ? 'border-copper text-cream' : 'border-transparent text-muted hover:text-cream')
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'plate' ? <PlateCalculator /> : <YieldCalculator />}
      </div>
    </div>
  );
}
