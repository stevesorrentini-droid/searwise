'use client';

import { useEffect, useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { download, toPdf } from '@/lib/export-files';
import { getSupabase } from '@/lib/supabase';
import {
  CHECK_KINDS,
  coolingBatches,
  coolingStatus,
  deleteTemp,
  inRange,
  kindLabel,
  limitText,
  listTemps,
  logTemp,
  parseTemp,
  readingProblem,
  tempReport,
  tempText,
  usualItems,
  type CheckKind,
  type CoolingBatch,
  type TempReading,
} from '@/lib/temp-logs';
import { useAuth } from './AuthProvider';
import { useCanEdit, useVenue } from './VenueProvider';
import { inputClass } from './ui';

const BY_KEY = 'searwise:label-by';
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayName = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
const dayKey = (iso: string) => new Date(iso).toDateString();

function readInitials(): string {
  try {
    return window.localStorage.getItem(BY_KEY) ?? '';
  } catch {
    return '';
  }
}
function keepInitials(v: string) {
  try {
    window.localStorage.setItem(BY_KEY, v.trim());
  } catch {
    // Fine without it.
  }
}

/**
 * Temps: the kitchen's temperature and cooling log for the health inspector. Log a cooler, freezer,
 * hot or cold holding or a delivery in a few taps; anything out of range asks what was done about
 * it. Cooling batches show what they must reach next and by when. Kept with the venue; PDF for the
 * inspector.
 */
export default function TempLog() {
  const { session, enabled, openSignIn } = useAuth();
  const { venue } = useVenue();
  const canEdit = useCanEdit();
  const venueId = session ? (venue?.id ?? null) : null;
  const userId = session?.user.id ?? null;

  const [data, setData] = useState<{ venueId: string; readings: TempReading[] } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(0);
  const [initials, setInitials] = useState('');
  const [initialsLoaded, setInitialsLoaded] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId) return;
    let cancelled = false;
    listTemps(db, venueId, 30)
      .then((readings) => {
        if (cancelled) return;
        setData({ venueId, readings });
        setNow(Date.now());
        setLoadError('');
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : 'Could not load the temperature log.'));
    return () => {
      cancelled = true;
    };
  }, [venueId, reload]);

  // Cooling deadlines count down; a minute is close enough.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const readings = useMemo(() => (data && data.venueId === venueId ? data.readings : null), [data, venueId]);
  const batches = useMemo(() => (readings ? coolingBatches(readings, new Date(now)) : []), [readings, now]);
  const batchById = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);

  if (!session) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-5" data-testid="temps-signed-out">
        <h2 className="font-serif text-2xl text-cream">Temps</h2>
        <p className="text-sm text-muted">
          Log coolers, freezers, hot and cold holding, deliveries and cooling on your phone, with what was done when something was out of
          range. Download it for the health inspector. Logs are kept with your venue, so sign in first.
        </p>
        {enabled && (
          <button type="button" onClick={() => openSignIn('temps')} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink">
            Sign in to log temps
          </button>
        )}
      </section>
    );
  }
  if (!venueId) return <p className="text-sm text-muted">Pick a venue to log temps.</p>;
  if (loadError)
    return (
      <p className="text-sm text-bad" role="alert" data-testid="temps-error">
        {loadError}{' '}
        <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>
          Try again
        </button>
      </p>
    );
  if (!readings) return <p className="text-sm text-muted">Loading the temperature log…</p>;

  if (!initialsLoaded) {
    setInitialsLoaded(true);
    setInitials(readInitials());
  }

  async function save(r: Omit<TempReading, 'userId'>) {
    const db = getSupabase();
    if (!db || !venueId || !userId) throw new Error('Accounts are not available right now.');
    await logTemp(db, venueId, userId, r);
    keepInitials(r.initials);
    setData((d) => (d && d.venueId === venueId ? { ...d, readings: [{ ...r, userId }, ...d.readings] } : d));
    setNow(Date.now());
    track('temp_logged', { kind: r.kind, ok: r.kind === 'cooling' ? true : inRange(r.kind, r.tempF) });
  }

  async function remove(id: string) {
    const db = getSupabase();
    if (!db) return;
    await deleteTemp(db, id);
    setData((d) => (d ? { ...d, readings: d.readings.filter((x) => x.id !== id) } : d));
  }

  async function downloadPdf(days: number) {
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const inPeriod = readings!.filter((r) => Date.parse(r.loggedAt) >= since);
    const report = tempReport(inPeriod, { venue: venue?.name ?? '', days });
    download(await toPdf(report), `${report.fileName}.pdf`);
    track('temp_log_downloaded', { days, readings: inPeriod.length });
  }

  const recent = readings.filter((r) => Date.parse(r.loggedAt) >= now - 7 * 24 * 60 * 60 * 1000);
  const days = [...new Set(recent.map((r) => dayKey(r.loggedAt)))];

  return (
    <div className="flex flex-col gap-6" data-testid="temps">
      <div>
        <h2 className="font-serif text-3xl text-cream">Temps</h2>
        <p className="text-sm text-muted">Temperature and cooling log, kept with {venue?.name ?? 'your venue'}. Out of range asks what was done.</p>
      </div>

      <label className="flex max-w-[10rem] flex-col gap-1 text-xs text-muted">
        Your initials
        <input className={inputClass} value={initials} maxLength={12} onChange={(e) => setInitials(e.target.value)} placeholder="SS" data-testid="temp-initials" />
      </label>

      <CheckForm readings={readings} initials={initials} onSave={save} />
      <Cooling batches={batches} now={now} initials={initials} onSave={save} />

      <section className="flex flex-col gap-3" data-testid="temp-history">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs uppercase tracking-wider text-copper">Last 7 days</h3>
          <div className="flex gap-2">
            <button type="button" onClick={() => void downloadPdf(7)} className="min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper" data-testid="temp-pdf-7">
              PDF, 7 days
            </button>
            <button type="button" onClick={() => void downloadPdf(30)} className="min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper" data-testid="temp-pdf-30">
              PDF, 30 days
            </button>
          </div>
        </div>
        {recent.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted" data-testid="temp-empty">
            Nothing logged yet this week.
          </p>
        ) : (
          days.map((d) => (
            <div key={d} className="flex flex-col gap-1">
              <h4 className="text-sm font-medium text-cream">{dayName(recent.find((r) => dayKey(r.loggedAt) === d)!.loggedAt)}</h4>
              <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
                {recent
                  .filter((r) => dayKey(r.loggedAt) === d)
                  .map((r) => {
                    const problem = readingProblem(r, batchById);
                    return (
                      <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2 text-sm" data-testid="temp-row" data-problem={problem ? 'true' : 'false'}>
                        <span className="min-w-0">
                          <span className="text-muted">{time(r.loggedAt)}</span> <span className="text-cream">{r.item}</span>{' '}
                          <span className="text-xs text-muted">
                            {kindLabel(r.kind)}
                            {r.initials ? ` · ${r.initials}` : ''}
                          </span>
                          {problem && (
                            <span className="block text-xs text-bad" data-testid="temp-row-problem">
                              {problem}
                              {r.action ? `. Done: ${r.action}` : ''}
                            </span>
                          )}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className={'font-medium tabular-nums ' + (problem ? 'text-bad' : 'text-cream')} data-testid="temp-row-temp">
                            {tempText(r.tempF)}
                          </span>
                          {(canEdit || r.userId === userId) && (
                            <button type="button" onClick={() => void remove(r.id)} className="min-h-8 min-w-8 text-muted hover:text-bad" aria-label={`Remove ${r.item} at ${time(r.loggedAt)}`} data-testid="temp-remove">
                              ×
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

function CheckForm({ readings, initials, onSave }: { readings: TempReading[]; initials: string; onSave: (r: Omit<TempReading, 'userId'>) => Promise<void> }) {
  const [kind, setKind] = useState<CheckKind>('cooler');
  const [item, setItem] = useState('');
  const [temp, setTemp] = useState('');
  const [action, setAction] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const usual = usualItems(readings, kind);
  const t = parseTemp(temp);
  const out = t !== null && !inRange(kind, t);
  const example = CHECK_KINDS.find((c) => c.key === kind)!.example;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved('');
    if (!item.trim()) return setError(`Say what you checked, like "${example}".`);
    if (t === null) return setError('Enter the temperature in °F, like 38.');
    if (out && !action.trim()) return setError(`That's out of range. Say what was done about it.`);
    setError('');
    setSaving(true);
    try {
      await onSave({ id: crypto.randomUUID(), kind, item: item.trim(), tempF: t, coolingId: null, action: out ? action : '', initials, loggedAt: new Date().toISOString() });
      setSaved(`Logged ${item.trim()} at ${tempText(t)}.`);
      setTemp('');
      setAction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="temp-check">
      <h3 className="text-xs uppercase tracking-wider text-copper">Log a check</h3>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="What you're checking">
        {CHECK_KINDS.map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={() => {
              setKind(k.key);
              setItem('');
            }}
            aria-pressed={kind === k.key}
            className={'min-h-10 rounded-md border px-3 text-sm ' + (kind === k.key ? 'border-copper bg-copper/15 text-cream' : 'border-line text-muted hover:text-cream')}
            data-testid="temp-kind"
            data-kind={k.key}
          >
            {k.label}
          </button>
        ))}
      </div>
      {usual.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Usual">
          {usual.map((u) => (
            <button key={u} type="button" onClick={() => setItem(u)} className={'min-h-9 rounded-full border px-3 text-xs ' + (item === u ? 'border-copper text-cream' : 'border-line text-muted')} data-testid="temp-usual">
              {u}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
          {kind === 'receiving' ? 'Item and vendor' : 'Unit or item'}
          <input className={inputClass} value={item} maxLength={80} placeholder={example} onChange={(e) => setItem(e.target.value)} data-testid="temp-item" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          °F
          <input className={inputClass + ' text-center'} inputMode="decimal" value={temp} placeholder="38" onChange={(e) => setTemp(e.target.value.replace(/[^\d.\-]/g, '').slice(0, 6))} data-testid="temp-value" />
        </label>
      </div>
      <p className={'text-xs ' + (out ? 'text-bad' : 'text-muted')} data-testid="temp-limit">
        {out ? `Out of range: should be ${limitText(kind)}.` : `Safe: ${limitText(kind)}.`}
      </p>
      {out && (
        <label className="flex flex-col gap-1 text-xs text-bad">
          What was done about it
          <input className={inputClass} value={action} maxLength={200} placeholder="Moved food to the reach-in, called for repair" onChange={(e) => setAction(e.target.value)} data-testid="temp-action" />
        </label>
      )}
      <button type="submit" disabled={saving} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="temp-save">
        {saving ? 'Saving…' : 'Log it'}
      </button>
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="temp-error">
          {error}
        </p>
      )}
      {saved && (
        <p className="text-sm text-good" role="status" data-testid="temp-saved">
          {saved}
        </p>
      )}
    </form>
  );
}

function Cooling({ batches, now, initials, onSave }: { batches: CoolingBatch[]; now: number; initials: string; onSave: (r: Omit<TempReading, 'userId'>) => Promise<void> }) {
  const [item, setItem] = useState('');
  const [temp, setTemp] = useState('');
  const [error, setError] = useState('');
  const open = batches.filter((b) => b.status === 'cooling' || (b.status === 'missed' && now - Date.parse(b.readings[b.readings.length - 1].loggedAt) < 12 * 60 * 60 * 1000));

  async function start(e: React.FormEvent) {
    e.preventDefault();
    const t = parseTemp(temp);
    if (!item.trim()) return setError('Say what is cooling, like "Veal stock".');
    if (t === null) return setError('Enter the starting temperature in °F, like 165.');
    setError('');
    const id = crypto.randomUUID();
    try {
      await onSave({ id, kind: 'cooling', item: item.trim(), tempF: t, coolingId: id, action: '', initials, loggedAt: new Date().toISOString() });
      setItem('');
      setTemp('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="temp-cooling">
      <div>
        <h3 className="text-xs uppercase tracking-wider text-copper">Cooling</h3>
        <p className="text-xs text-muted">From 135°F: to 70°F within 2 hours, then to 41°F within 6 hours in all.</p>
      </div>
      {open.map((b) => (
        <CoolingBatchRow key={b.id} batch={b} now={now} initials={initials} onSave={onSave} />
      ))}
      <form onSubmit={(e) => void start(e)} className="grid grid-cols-[1fr_6rem] items-end gap-2">
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
          Start cooling
          <input className={inputClass} value={item} maxLength={80} placeholder="Veal stock" onChange={(e) => setItem(e.target.value)} data-testid="cool-item" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          °F now
          <input className={inputClass + ' text-center'} inputMode="decimal" value={temp} placeholder="165" onChange={(e) => setTemp(e.target.value.replace(/[^\d.\-]/g, '').slice(0, 6))} data-testid="cool-temp" />
        </label>
        <button type="submit" className="col-span-2 min-h-11 justify-self-start rounded-md border border-copper/60 px-4 text-sm text-copper hover:bg-copper/10" data-testid="cool-start">
          Start the clock
        </button>
      </form>
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="cool-error">
          {error}
        </p>
      )}
    </section>
  );
}

function CoolingBatchRow({ batch, now, initials, onSave }: { batch: CoolingBatch; now: number; initials: string; onSave: (r: Omit<TempReading, 'userId'>) => Promise<void> }) {
  const [temp, setTemp] = useState('');
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const t = parseTemp(temp);
  // What this reading would make of the batch: if it would miss, say what was done.
  const wouldMiss =
    t !== null && coolingStatus([...batch.readings, { ...batch.readings[0], id: 'next', tempF: t, loggedAt: new Date(now).toISOString() }], new Date(now)).status === 'missed';
  const left = batch.next ? Math.round((Date.parse(batch.next.by) - now) / 60000) : 0;
  const last = batch.readings[batch.readings.length - 1];

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (t === null) return setError('Enter the temperature in °F.');
    if ((wouldMiss || batch.status === 'missed') && !action.trim()) return setError("It's missed the cooling time. Say what was done (reheated to 165°F, thrown out).");
    setError('');
    try {
      await onSave({ id: crypto.randomUUID(), kind: 'cooling', item: batch.item, tempF: t, coolingId: batch.id, action, initials, loggedAt: new Date().toISOString() });
      setTemp('');
      setAction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    }
  }

  return (
    <form onSubmit={(e) => void add(e)} className="flex flex-col gap-2 rounded-lg border border-line p-3" data-testid="cool-batch" data-status={batch.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-cream">{batch.item}</span>
        <span className="text-xs text-muted">
          Started {time(batch.startedAt)} · last {tempText(last.tempF)} at {time(last.loggedAt)}
        </span>
      </div>
      <p className={'text-sm ' + (batch.status === 'missed' ? 'text-bad' : 'text-cream')} data-testid="cool-next">
        {batch.status === 'missed'
          ? `${batch.missed}. Reheat to 165°F and start again, or throw it out.`
          : `To ${batch.next!.to}°F by ${time(batch.next!.by)} (${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${Math.max(0, left)} min`} left)`}
      </p>
      <div className="grid grid-cols-[6rem_auto] items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted">
          °F now
          <input className={inputClass + ' text-center'} inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value.replace(/[^\d.\-]/g, '').slice(0, 6))} data-testid="cool-check-temp" />
        </label>
        <button type="submit" className="min-h-11 justify-self-start rounded-md border border-line px-3 text-sm text-cream hover:border-copper" data-testid="cool-check">
          Log check
        </button>
      </div>
      {(wouldMiss || batch.status === 'missed') && (
        <label className="flex flex-col gap-1 text-xs text-bad">
          What was done about it
          <input className={inputClass} value={action} maxLength={200} placeholder="Reheated to 165°F, iced down" onChange={(e) => setAction(e.target.value)} data-testid="cool-action" />
        </label>
      )}
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="cool-check-error">
          {error}
        </p>
      )}
    </form>
  );
}
