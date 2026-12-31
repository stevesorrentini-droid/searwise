'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney, UNIT_LABELS } from '@/lib/costing';
import { AREA_LABELS } from '@/lib/ingredients';
import { DEMO_ITEMS, demoValue, readDemoCount } from '@/lib/inventory-demo';
import { accountsConfigured } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';
import VoiceCount from './VoiceCount';
import { DecimalInput, Field, inputClass } from './ui';

/** Asks Inventory (signed out) to scroll to the demo's voice count: the Instagram screen's "Count your walk-in by voice". */
export const OPEN_DEMO_VOICE_EVENT = 'searwise:open-demo-voice';

type Amounts = Record<string, { full: number; loose: number }>;

const small = inputClass + ' w-full';

/**
 * Inventory for a signed-out visitor (Shakewise's demo bar, for the kitchen): count an example
 * kitchen right away, by tapping or by voice (read in the browser, no AI, no account). Save count is
 * where the email is asked for, showing what they just counted.
 */
export default function InventoryDemo() {
  const { enabled, openSignIn } = useAuth();
  const [amounts, setAmounts] = useState<Amounts>({});
  const [saving, setSaving] = useState(false);
  const voice = useRef<HTMLDivElement | null>(null);
  const gate = useRef<HTMLDivElement | null>(null);
  const started = useRef(0);

  useEffect(() => {
    started.current = Date.now();
    track('inventory_demo_shown', {});
    const toVoice = () => voice.current?.scrollIntoView({ block: 'start' });
    window.addEventListener(OPEN_DEMO_VOICE_EVENT, toVoice);
    return () => window.removeEventListener(OPEN_DEMO_VOICE_EVENT, toVoice);
  }, []);

  const of = (id: string) => amounts[id] ?? { full: 0, loose: 0 };
  const set = (id: string, patch: Partial<{ full: number; loose: number }>) => setAmounts((a) => ({ ...a, [id]: { ...of(id), ...patch } }));
  const counted = DEMO_ITEMS.filter((i) => of(i.id).full > 0 || of(i.id).loose > 0).length;
  const total = DEMO_ITEMS.reduce((s, i) => s + demoValue(i, of(i.id).full, of(i.id).loose), 0);
  const areas = [...new Set(DEMO_ITEMS.map((i) => i.area))];

  function save() {
    setSaving(true);
    track('inventory_demo_save_clicked', { counted, seconds: Math.round((Date.now() - started.current) / 1000) });
    requestAnimationFrame(() => gate.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  return (
    <section className="flex flex-col gap-5" data-testid="inventory-demo">
      <div className="flex flex-col gap-2 rounded-xl border border-copper/40 bg-copper/5 p-5">
        <p className="text-[11px] uppercase tracking-[0.2em] text-copper">Try it on an example kitchen</p>
        <h2 className="font-serif text-2xl text-cream">Count the walk-in, freezer and dry storage</h2>
        <p className="text-sm text-muted">
          This is how a count works: full cases or packs, then how much is left in the open one, area by area, by tapping or by saying it
          out loud. Signed in, you count your own ingredients, keep every count, and get an order list from your pars and what went missing
          between counts. Nothing here is saved.
        </p>
      </div>

      <div ref={voice} className="scroll-mt-4">
        <VoiceCount
          items={DEMO_ITEMS}
          venueId={null}
          readLocally={(t) => readDemoCount(t)}
          onApply={(totals) => {
            setAmounts((a) => {
              const next = { ...a };
              for (const t of totals) next[t.itemId] = { full: t.full, loose: t.loose };
              return next;
            });
          }}
        />
      </div>

      {areas.map((area) => (
        <div key={area ?? 'none'} className="flex flex-col gap-2">
          <h3 className="text-xs uppercase tracking-wider text-copper">{area ? AREA_LABELS[area] : 'Not placed yet'}</h3>
          <ul className="flex flex-col gap-2">
            {DEMO_ITEMS.filter((i) => i.area === area).map((i) => (
              <li key={i.id} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-line bg-panel p-3 sm:grid-cols-12" data-testid="demo-line" data-item={i.name}>
                <div className="col-span-2 sm:col-span-5">
                  <div className="font-medium text-cream">{i.name}</div>
                  <div className="text-xs text-muted">
                    {i.packSize} {UNIT_LABELS[i.packUnit]} pack · {formatMoney(i.price)} (example price)
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Full packs">
                    <DecimalInput className={small} value={of(i.id).full} onValue={(full) => set(i.id, { full })} label={`Full packs of ${i.name}`} testId="demo-full" />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label={`Open (${UNIT_LABELS[i.packUnit]})`}>
                    <DecimalInput className={small} value={of(i.id).loose} onValue={(loose) => set(i.id, { loose })} label={`Open pack of ${i.name}, in ${UNIT_LABELS[i.packUnit]}`} testId="demo-open" />
                  </Field>
                </div>
                <div className="col-span-2 text-right text-sm tabular-nums text-cream sm:col-span-3" data-testid="demo-line-value">
                  {formatMoney(demoValue(i, of(i.id).full, of(i.id).loose))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-lg tabular-nums text-cream">
          On hand <span data-testid="demo-total">{formatMoney(total)}</span>
        </p>
        <button type="button" onClick={save} className="min-h-11 rounded-md bg-copper px-5 text-sm font-medium text-ink" data-testid="demo-save">
          Save count
        </button>
      </div>

      {saving && (
        <div ref={gate} className="flex flex-col gap-3 rounded-xl border border-copper bg-panel p-4" data-testid="inventory-demo-gate">
          <p className="text-cream">
            That was the example kitchen{counted > 0 ? ` (${counted} counted, ${formatMoney(total)} on hand)` : ''}. Sign in to count your own
            ingredients, keep every count, and get your order list and variance.
          </p>
          {accountsConfigured ? (
            <SignInForm from="inventory" testIdPrefix="demo" autoFocus intro={<>A free account to start: we email you a code, no password.</>} />
          ) : (
            enabled && (
              <button type="button" onClick={() => openSignIn('inventory')} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink">
                Sign in to count your kitchen
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
