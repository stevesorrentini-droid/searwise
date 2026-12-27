'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { latestCount } from '@/lib/inventory-db';
import type { FoodCount } from '@/lib/inventory';
import { openTab } from '@/lib/nav';
import { getSupabase } from '@/lib/supabase';
import { listTemps, type TempReading } from '@/lib/temp-logs';
import { todayItems, type TodayTone } from '@/lib/today';
import { listUploads, UPLOADS_CHANGED_EVENT, type UploadRecord } from '@/lib/upload-history';
import { useAuth } from './AuthProvider';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';

const HIDE_KEY = 'searwise:today-hidden';
const TONE_DOT: Record<TodayTone, string> = { urgent: 'bg-bad', todo: 'bg-copper', info: 'bg-muted' };

type Loaded = { venueId: string; count: FoodCount | null; temps: TempReading[] | null; uploads: UploadRecord[] };

/**
 * Today, above the tabs: what needs doing this shift, from what's already in Searwise, each line
 * one tap from where it's done. Signed in with a venue; refreshes when you come back to the tab.
 */
export default function TodayCard() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const { dishes, ingredients } = useKitchen();
  const venueId = session ? (venue?.id ?? null) : null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [now, setNow] = useState(0);
  const [reload, setReload] = useState(0);
  const [hidden, setHidden] = useState<boolean | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId) return;
    let cancelled = false;
    // Each piece on its own: a failure leaves that piece out rather than the card.
    Promise.all([
      latestCount(db, venueId).catch(() => null),
      listTemps(db, venueId, 8).catch(() => null),
      listUploads(db, venueId).catch(() => [] as UploadRecord[]),
    ]).then(([count, temps, uploads]) => {
      if (cancelled) return;
      setLoaded({ venueId, count, temps, uploads });
      setNow(Date.now());
      try {
        setHidden(window.localStorage.getItem(HIDE_KEY) === '1');
      } catch {
        setHidden(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [venueId, reload]);

  // Back on the tab, or every few minutes: fresh data and fresh deadlines.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && setReload((n) => n + 1);
    const changed = () => setReload((n) => n + 1);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener(UPLOADS_CHANGED_EVENT, changed);
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    const data = window.setInterval(refresh, 5 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener(UPLOADS_CHANGED_EVENT, changed);
      window.clearInterval(tick);
      window.clearInterval(data);
    };
  }, []);

  if (!venueId || !loaded || loaded.venueId !== venueId || hidden === null) return null;

  const items = todayItems({
    now: new Date(now),
    dishes,
    ingredients,
    lastCount: loaded.count,
    lastPrep: loaded.count ? (loaded.count.prep ?? []) : null,
    temps: loaded.temps,
    uploads: loaded.uploads,
  });
  const urgent = items.filter((i) => i.tone === 'urgent').length;
  const day = new Date(now).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  function toggle() {
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(HIDE_KEY, next ? '1' : '0');
    } catch {
      // Fine without it.
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" aria-label="Today" data-testid="today">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-serif text-2xl text-cream">Today</span>
          <span className="text-sm text-muted">{day}</span>
          <span className="text-sm text-muted" data-testid="today-summary">
            {items.length === 0 ? '· all set' : `· ${items.length} to look at${urgent ? `, ${urgent} now` : ''}`}
          </span>
        </h2>
        <button type="button" onClick={toggle} className="min-h-10 shrink-0 px-2 text-sm text-muted underline hover:text-cream" aria-expanded={!hidden} data-testid="today-toggle">
          {hidden ? 'Show' : 'Hide'}
        </button>
      </div>
      {!hidden &&
        (items.length === 0 ? (
          <p className="text-sm text-cream" data-testid="today-clear">
            Nothing waiting: temps are in, prep is at par, and nothing is below par.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => {
                    track('today_opened', { item: i.id.split('-')[0], tab: i.tab });
                    openTab(i.tab);
                    document.querySelector('[role="tablist"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="flex w-full items-start gap-3 py-2.5 text-left hover:bg-raised/50"
                  data-testid="today-item"
                  data-tone={i.tone}
                  data-tab={i.tab}
                >
                  <span className={'mt-1.5 h-2 w-2 shrink-0 rounded-full ' + TONE_DOT[i.tone]} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={'block text-sm ' + (i.tone === 'urgent' ? 'font-medium text-bad' : 'text-cream')}>{i.title}</span>
                    <span className="block text-xs text-muted">{i.detail}</span>
                  </span>
                  <span className="shrink-0 text-muted" aria-hidden>
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
