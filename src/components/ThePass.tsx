'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { openSister, SISTER } from '@/lib/app-switch';
import { formatMoney, formatPct } from '@/lib/costing';
import { listDishesByVenue } from '@/lib/dishes';
import { listIngredientsByVenue } from '@/lib/ingredients';
import { listCountsByVenue } from '@/lib/inventory-db';
import { barsByVenue, barSummary, kitchenCard, whenText, type BarData, type KitchenCard, type KitchenData } from '@/lib/pass';
import { getSupabase } from '@/lib/supabase';
import { ROLE_LABELS } from '@/lib/team';
import { MAX_VENUE_NAME, type Venue } from '@/lib/venues';
import { useAuth } from './AuthProvider';
import { ErrorText, inputClass } from './ui';
import { useVenue } from './VenueProvider';
import VenueTeam from './VenueTeam';

/** Every venue's ingredients, dishes and counts, in three requests (every venue you're in). */
async function loadKitchens(): Promise<Map<string, KitchenData>> {
  const db = getSupabase();
  if (!db) throw new Error('Accounts are not available right now.');
  const [ingredients, dishes, counts] = await Promise.all([listIngredientsByVenue(db), listDishesByVenue(db), listCountsByVenue(db)]);
  const ids = new Set([...ingredients.keys(), ...dishes.keys(), ...counts.keys()]);
  return new Map(
    [...ids].map((id) => [id, { ingredients: ingredients.get(id) ?? [], dishes: dishes.get(id) ?? [], counts: counts.get(id) ?? [] }]),
  );
}

/**
 * Each venue's bar in Shakewise (same account, same venues). Loaded on its own, so it never holds
 * up the kitchen glances; any trouble here just leaves the bar lines out.
 */
async function loadBars(): Promise<Map<string, BarData>> {
  const db = getSupabase();
  if (!db) return new Map();
  try {
    const [items, cocktails, counts] = await Promise.all([
      db.from('price_items').select('venue_id'),
      db.from('cocktails').select('venue_id, batch'),
      db.from('inventory_counts').select('venue_id, counted_at').order('counted_at', { ascending: false }).limit(300),
    ]);
    if (items.error || cocktails.error || counts.error) return new Map();
    return barsByVenue(items.data ?? [], cocktails.data ?? [], counts.data ?? []);
  } catch {
    return new Map();
  }
}

/**
 * The Pass: every venue with a glance at its kitchen and a door to its bar in Shakewise. Pick one
 * to open its kitchen. Shown after signing in with more than one venue, and from "All venues".
 */
export default function ThePass({ onOpen }: { onOpen: (id: string) => void }) {
  const { session } = useAuth();
  const { venues, venue: openVenue, add } = useVenue();
  const [kitchens, setKitchens] = useState<Map<string, KitchenData> | null>(null);
  const [bars, setBars] = useState<Map<string, BarData> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadKitchens()
      .then((k) => !cancelled && setKitchens(k))
      .catch((e: Error) => !cancelled && setError(e.message));
    void loadBars().then((b) => !cancelled && setBars(b));
    track('the_pass_viewed', { venues: venues.length });
    return () => {
      cancelled = true;
    };
    // Once per visit to The Pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function open(id: string) {
    track('venue_opened', { from: 'the_pass', venues: venues.length });
    onOpen(id);
  }

  function openBar(id: string) {
    track('app_switch_started', { signed_in: Boolean(session), from: 'the_pass' });
    void openSister(session?.access_token ?? null, id);
  }

  // One quiet invite for venues without a bar in Shakewise; never one per card.
  const invite = Boolean(bars && venues.some((v) => !barSummary(bars.get(v.id))));

  return (
    <section className="flex flex-col gap-6" data-testid="the-pass">
      <div>
        <span className="text-xs uppercase tracking-[0.3em] text-copper">The Pass</span>
        <h2 className="mt-1 font-serif text-4xl text-cream">Which kitchen are we in?</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Every venue at a glance. Pick one to open its kitchen.</p>
      </div>
      {error && <ErrorText testId="the-pass-error">Couldn&apos;t load the glances: {error}</ErrorText>}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {venues.map((v) => (
          <li key={v.id} className="min-w-0">
            <VenueCard
              venue={v}
              current={v.id === openVenue?.id}
              kitchen={kitchens ? kitchenCard(kitchens.get(v.id)) : null}
              bar={bars ? barSummary(bars.get(v.id)) : null}
              barCountedAt={bars?.get(v.id)?.lastCountAt ?? null}
              onOpen={() => open(v.id)}
              onBar={() => openBar(v.id)}
            />
          </li>
        ))}
        <li className="min-w-0">
          <AddVenue
            onAdd={async (name) => {
              const venue = await add(name);
              track('venue_added', { venues: venues.length + 1 });
              return venue;
            }}
          />
        </li>
      </ul>
      {invite && SISTER && (
        <p className="text-sm text-muted" data-testid="pass-bar-invite">
          Run a bar too? Cost pours, cocktails and batches in {SISTER.name}, with this same account.{' '}
          <button
            type="button"
            onClick={() => openBar(openVenue?.id ?? venues[0]?.id ?? '')}
            className="inline-flex min-h-7 items-center text-copper hover:underline"
            data-testid="pass-bar-invite-open"
          >
            Open {SISTER.name} ↗
          </button>
        </p>
      )}
      <p className="text-xs text-muted">
        Invite your team from a venue&apos;s Team button: they join its kitchen here and its bar in {SISTER.name}. Rename or remove venues on{' '}
        {SISTER.name}&apos;s Pass: removing one also removes its bar.
      </p>
    </section>
  );
}

function VenueCard({
  venue,
  current,
  kitchen,
  bar,
  barCountedAt,
  onOpen,
  onBar,
}: {
  venue: Venue;
  current: boolean;
  kitchen: KitchenCard | null;
  /** The bar line, or null when the venue has no bar in Shakewise (or it hasn't loaded). */
  bar: string | null;
  barCountedAt: string | null;
  onOpen: () => void;
  onBar: () => void;
}) {
  const { forget } = useVenue();
  const [team, setTeam] = useState(false);
  return (
    <div
      className={'relative flex h-full flex-col gap-4 rounded-xl border bg-panel p-5 transition-colors hover:border-copper ' + (current ? 'border-copper/70' : 'border-line')}
      data-testid="venue-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-serif text-2xl text-cream" data-testid="venue-card-name">
            {venue.name}
          </h3>
          {venue.role !== 'owner' && (
            <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-copper" data-testid="venue-card-role">
              Shared with you · {ROLE_LABELS[venue.role]}
            </p>
          )}
        </div>
        {/* Above the card's own "open" layer, so it opens the team, not the kitchen. */}
        <button
          type="button"
          onClick={() => setTeam((t) => !t)}
          className="relative z-10 -m-1 p-1 text-xs text-muted hover:text-cream"
          aria-expanded={team}
          data-testid="venue-card-team"
        >
          {team ? 'Close team' : 'Team'}
        </button>
      </div>
      {team && (
        <div className="relative z-10 rounded-lg border border-line bg-ink/40 p-3">
          <VenueTeam venue={venue} onLeft={() => forget(venue.id)} />
        </div>
      )}
      <KitchenGlanceView card={kitchen} />
      {bar && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3" data-testid="venue-card-bar">
          <p className="min-w-0 text-xs text-muted">
            <span className="uppercase tracking-[0.18em]">Bar</span> · <span data-testid="bar-summary">{bar}</span>
            {barCountedAt ? ` · counted ${whenText(barCountedAt)}` : ''}
          </p>
          {/* Above the card's own "open" layer, so it opens the bar, not the kitchen. */}
          <button
            type="button"
            onClick={onBar}
            className="relative z-10 inline-flex min-h-7 shrink-0 items-center text-sm font-medium text-copper hover:underline"
            aria-label={`Open ${venue.name}'s bar in ${SISTER.name}`}
            data-testid="venue-card-bar-open"
          >
            Bar ↗
          </button>
        </div>
      )}
      {/* The whole card opens the venue's kitchen. */}
      <button
        type="button"
        onClick={onOpen}
        className="mt-auto -mx-2 self-start px-2 py-2 text-sm font-medium text-copper after:absolute after:inset-0 after:rounded-xl after:content-['']"
        data-testid="venue-card-open"
        aria-label={`Open ${venue.name}`}
      >
        Open kitchen →
      </button>
    </div>
  );
}

function Big({ label, value, sub, tone = 'cream', testId }: { label: string; value: string; sub: string; tone?: 'cream' | 'good' | 'bad'; testId: string }) {
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-cream';
  return (
    <div data-testid={testId}>
      <p className="text-[11px] uppercase tracking-[0.18em] text-muted">{label}</p>
      <p className={`font-serif text-4xl ${color}`} data-testid="glance-value">
        {value}
      </p>
      <p className="mt-0.5 text-xs text-muted" data-testid="glance-sub">
        {sub}
      </p>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function KitchenGlanceView({ card }: { card: KitchenCard | null }) {
  if (!card) return <p className="h-[88px] text-sm text-muted">Loading the glance…</p>;
  const g = card.glance;
  const counted = card.lastCount ? `Counted ${whenText(card.lastCount.at)} · ${formatMoney(card.lastCount.value)} on hand` : null;
  if (g.kind === 'menu') {
    const dishes = g.priced < g.dishes ? `${g.priced} of ${g.dishes} dishes priced` : plural(g.dishes, 'dish', 'dishes');
    return (
      <div className="flex flex-col gap-2">
        <Big
          label={g.weighted ? 'Menu food cost · by plates sold' : 'Menu food cost'}
          value={formatPct(g.pct)}
          sub={`${dishes} · ${g.over ? `${g.over} over target` : 'all on target'}${card.subs ? ` · ${plural(card.subs, 'sub-recipe')}` : ''}`}
          tone={g.over ? 'bad' : 'good'}
          testId="glance-menu"
        />
        {counted && (
          <p className="text-xs text-muted" data-testid="glance-count">
            {counted}
          </p>
        )}
      </div>
    );
  }
  if (g.kind === 'shelf') {
    return <Big label="On hand" value={formatMoney(g.value)} sub={`Counted ${whenText(g.at)} · price a dish to see food cost`} testId="glance-shelf" />;
  }
  if (g.kind === 'started') {
    return (
      <Big
        label="Getting started"
        value="—"
        sub={`${plural(g.ingredients, 'ingredient')} priced · ${g.dishes ? `${plural(g.dishes, 'dish', 'dishes')}, none with a menu price yet` : 'no dishes yet'}`}
        testId="glance-started"
      />
    );
  }
  return <Big label="Nothing here yet" value="—" sub="Open it and start with what you buy." testId="glance-empty" />;
}

function AddVenue({ onAdd }: { onAdd: (name: string) => Promise<Venue> }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!adding) {
    return (
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="flex h-full min-h-40 w-full items-center justify-center rounded-xl border border-dashed border-line p-5 text-sm text-muted hover:border-copper hover:text-cream"
        data-testid="pass-add-venue"
      >
        + Add a venue
      </button>
    );
  }
  return (
    <form
      className="flex h-full flex-col gap-3 rounded-xl border border-line bg-panel p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
          await onAdd(name);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not add the venue.');
          setSaving(false);
        }
      }}
    >
      <input
        className={inputClass}
        value={name}
        maxLength={MAX_VENUE_NAME}
        placeholder="e.g. Rooftop"
        aria-label="New venue name"
        autoFocus
        onChange={(e) => setName(e.target.value)}
        data-testid="pass-add-venue-name"
      />
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="pass-add-venue-save">
          {saving ? 'Adding…' : 'Add and open'}
        </button>
        <button type="button" onClick={() => setAdding(false)} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted">
          Cancel
        </button>
      </div>
    </form>
  );
}
