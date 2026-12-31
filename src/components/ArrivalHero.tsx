'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { DISMISSED_KEY } from '@/lib/arrival';
import { PRO_PRICE } from '@/lib/billing';
import { costPerUsableUnit, formatMoney, formatPct, isValidTarget, suggestedPrice, type Unit } from '@/lib/costing';
import { openTab } from '@/lib/nav';
import { parseAmount } from '@/lib/parse';
import { accountsConfigured } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import { OPEN_DEMO_VOICE_EVENT } from './InventoryDemo';
import SignInForm from './SignInForm';

function leave() {
  document.documentElement.setAttribute('data-arrival', 'seen');
  try {
    sessionStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Storage blocked: it shows again on the next visit, which is fine.
  }
}

const PACK_UNITS: { unit: Unit; label: string }[] = [
  { unit: 'lb', label: 'lb' },
  { unit: 'kg', label: 'kg' },
];

/**
 * The 10-second answer the posts promise: the main ingredient's price, pack and yield, the portion on
 * the plate and what the rest of the plate costs in; what the plate costs and the price to charge out.
 */
export function quickPlate(price: string, packSize: string, packUnit: Unit, yieldPct: string, portionOz: string, rest: string, target: string) {
  const p = parseAmount(price);
  const size = parseAmount(packSize);
  const y = parseAmount(yieldPct);
  const oz = parseAmount(portionOz);
  const r = rest.trim() === '' ? 0 : parseAmount(rest);
  const t = parseAmount(target);
  if (p === null || size === null || y === null || oz === null || r === null || t === null) return null;
  if (p <= 0 || size <= 0 || oz <= 0 || r < 0 || y <= 0 || y > 100) return null;
  const fraction = t / 100;
  if (!isValidTarget(fraction)) return null;
  const perOz = costPerUsableUnit({ price: p, packSize: size, packUnit, yieldPct: y / 100 }, 'oz');
  const portion = perOz * oz;
  const plate = portion + r;
  return { perOz, portion, rest: r, plate, charge: suggestedPrice(plate, fraction), target: fraction };
}

const box = 'rounded-lg border border-line bg-raised py-3 text-lg text-cream';
const field = `w-full px-3 ${box}`;

/**
 * The first screen for visitors from Instagram. The posts say "your plate cost in 10 seconds, no
 * login", so the screen does exactly that: the protein in, the plate cost and the price to charge out,
 * then a free account to keep the kitchen's prices. The full calculator and the voice count are one
 * tap away. Hidden by CSS unless <html data-arrival="instagram"> (set before the first paint).
 */
export default function ArrivalHero() {
  const { session } = useAuth();
  // The example plate on the posts and the calculator: $85 for 10 lb of salmon, 62% yield, 6 oz on the plate.
  const [price, setPrice] = useState('85');
  const [packSize, setPackSize] = useState('10');
  const [packUnit, setPackUnit] = useState<Unit>('lb');
  const [yieldPct, setYieldPct] = useState('62');
  const [portion, setPortion] = useState('6');
  const [rest, setRest] = useState('2.30');
  const [target, setTarget] = useState('30');
  const [saving, setSaving] = useState(false);
  const edited = useRef(false);

  useEffect(() => {
    if (document.documentElement.getAttribute('data-arrival') === 'instagram') track('arrival_hero_shown', { from: 'instagram' });
  }, []);

  // Signed in (back from the emailed code or a link): the opening screen has done its job.
  useEffect(() => {
    if (session) leave();
  }, [session]);

  function edit<T>(set: (v: T) => void) {
    return (value: T) => {
      set(value);
      if (!edited.current) {
        edited.current = true;
        track('arrival_costed', { from: 'instagram' });
      }
    };
  }

  const result = quickPlate(price, packSize, packUnit, yieldPct, portion, rest, target);

  return (
    <section className="arrival-hero min-h-[78svh] flex-col items-stretch justify-center gap-6 sm:max-w-xl" data-testid="arrival-hero">
      <span className="text-xs uppercase tracking-[0.3em] text-copper">Searwise · free food cost calculator for restaurants and chefs</span>
      {/* Not an h1: the page's one h1 is the same line in the regular header (this screen replaces it). */}
      <p className="font-serif text-5xl leading-[1.05] text-cream sm:text-6xl">What does your plate really cost?</p>

      <p className="-mb-3 text-sm text-muted">Start with the protein: what you pay for it, then the rest of the plate.</p>
      <div className="grid grid-cols-2 gap-3" data-testid="arrival-calc">
        <label className="flex flex-col gap-1 text-sm text-muted">
          You pay ($)
          <input inputMode="decimal" value={price} onChange={(e) => edit(setPrice)(e.target.value)} className={field} data-testid="arrival-price" />
        </label>
        <div className="flex flex-col gap-1 text-sm text-muted">
          <span id="arrival-pack-label">For</span>
          <div className="flex gap-2" role="group" aria-labelledby="arrival-pack-label">
            <input
              inputMode="decimal"
              value={packSize}
              onChange={(e) => edit(setPackSize)(e.target.value)}
              className={`min-w-0 flex-1 px-3 ${box}`}
              aria-label="Pack size"
              data-testid="arrival-pack"
            />
            <select
              value={packUnit}
              onChange={(e) => edit((v: string) => setPackUnit(v as Unit))(e.target.value)}
              className={`w-[4.25rem] shrink-0 px-2 ${box}`}
              aria-label="Pack unit"
              data-testid="arrival-unit"
            >
              {PACK_UNITS.map((u) => (
                <option key={u.unit} value={u.unit}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Yield (%)
          <input inputMode="decimal" value={yieldPct} onChange={(e) => edit(setYieldPct)(e.target.value)} className={field} data-testid="arrival-yield" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          On the plate (oz)
          <input inputMode="decimal" value={portion} onChange={(e) => edit(setPortion)(e.target.value)} className={field} data-testid="arrival-portion" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Rest of the plate ($)
          <input inputMode="decimal" value={rest} onChange={(e) => edit(setRest)(e.target.value)} className={field} data-testid="arrival-rest" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Target food cost (%)
          <input inputMode="decimal" value={target} onChange={(e) => edit(setTarget)(e.target.value)} className={field} data-testid="arrival-target" />
        </label>
      </div>

      <div className="rounded-2xl border border-copper/70 bg-panel p-5" aria-live="polite" data-testid="arrival-result">
        {result ? (
          <>
            <p className="text-sm text-muted">
              The portion costs <b className="text-cream" data-testid="arrival-portion-cost">{formatMoney(result.portion)}</b> ({formatMoney(result.perOz)} an ounce
              after yield){result.rest > 0 ? (
                <>
                  , so the plate costs <b className="text-cream" data-testid="arrival-cost">{formatMoney(result.plate)}</b>
                </>
              ) : (
                <span className="sr-only" data-testid="arrival-cost">
                  {formatMoney(result.plate)}
                </span>
              )}
              .
            </p>
            <p className="mt-2 text-xs uppercase tracking-[0.2em] text-copper">Charge at least</p>
            <p className="text-5xl font-semibold text-cream" data-testid="arrival-charge">
              {formatMoney(result.charge)}
            </p>
            <p className="mt-1 text-sm text-muted">to stay at {formatPct(result.target)} food cost.</p>
          </>
        ) : (
          <p className="text-sm text-muted">Enter what you pay and the pack size, a yield between 1 and 100%, the portion, and a target between 1 and 99%.</p>
        )}
      </div>

      {accountsConfigured && (
        <div className="flex flex-col gap-3" data-testid="arrival-save">
          {!saving ? (
            <button
              type="button"
              onClick={() => {
                setSaving(true);
                track('sign_in_opened', { from: 'arrival' });
              }}
              className="min-h-12 rounded-full bg-copper px-8 text-lg font-medium text-ink"
              data-testid="arrival-save-open"
            >
              Save your kitchen&apos;s prices, free →
            </button>
          ) : (
            <SignInForm
              from="arrival"
              testIdPrefix="arrival"
              autoFocus
              intro={<>A free account keeps your ingredients and dishes on every shift and every phone. No password: we email you a code.</>}
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_skip', { from: 'instagram' });
            window.scrollTo({ top: 0 });
          }}
          className="min-h-11 rounded-full border border-copper px-5 font-medium text-copper hover:bg-copper/10"
          data-testid="arrival-skip"
        >
          Cost a whole dish, with sub-recipes
        </button>
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_try', { from: 'instagram' });
            openTab('inventory');
            setTimeout(() => window.dispatchEvent(new Event(OPEN_DEMO_VOICE_EVENT)), 50);
          }}
          className="min-h-11 rounded-full border border-copper px-5 font-medium text-copper hover:bg-copper/10"
          data-testid="arrival-try"
        >
          Count your walk-in by voice
        </button>
        <a
          href="#pricing"
          onClick={() => {
            leave();
            track('hero_cta_clicked', { cta: 'see_pro', place: 'instagram' });
          }}
          className="inline-flex min-h-11 items-center rounded-full border border-line px-5 font-medium text-cream hover:border-copper"
          data-testid="arrival-see-pro"
        >
          See Pro, {PRO_PRICE}/month
        </a>
      </div>
    </section>
  );
}
