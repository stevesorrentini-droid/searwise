'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney, formatPct, UNIT_LABELS, type Unit } from '@/lib/costing';
import { CATEGORIES, CATEGORY_LABELS, type Ingredient } from '@/lib/ingredients';
import {
  findMatch,
  lineProblem,
  matchCandidate,
  MAX_INVOICE_BYTES,
  priceChange,
  pricePer,
  summaryText,
  toIngredientInput,
  unitPriceText,
  type InvoiceLine,
  type InvoiceRead,
  type LineCategory,
  type SaveSummary,
} from '@/lib/invoice';
import { receivedAtFor, recordDeliveries } from '@/lib/inventory-db';
import { parseAmount } from '@/lib/parse';
import { applyUpdates, priceRiseReport, type PriceAlertReport } from '@/lib/price-alerts';
import { SAMPLE_BEFORE, SAMPLE_DISHES, sampleRead } from '@/lib/sample-invoice';
import { getSupabase } from '@/lib/supabase';
import { MAX_UPLOAD_BYTES, TOO_BIG_UPLOAD } from '@/lib/uploads';
import { uploadBigFile } from '@/lib/upload-client';
import { dayLabel, dayOf, fileUpload, invoiceDay, invoiceUpload, newUploadId } from '@/lib/upload-history';
import { useAuth } from './AuthProvider';
import SearLoader from './SearLoader';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';
import { ErrorText, UnitSelect, inputClass } from './ui';
import { UpgradeOptions } from './Upgrade';
import { usePlan } from './PlanProvider';

/** A scan being checked, kept on this device so a reload, a closed tab or a switch of tabs loses nothing. */
type KeptReview = { vendor: string; invoiceDate: string; lines: InvoiceLine[] };
const reviewKey = (venueId: string | null) => `searwise:invoice-review:${venueId ?? 'none'}`;

function loadReview(venueId: string | null): KeptReview | null {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(reviewKey(venueId));
    const kept = raw ? (JSON.parse(raw) as KeptReview) : null;
    return kept && Array.isArray(kept.lines) && kept.lines.length > 0 ? kept : null;
  } catch {
    return null;
  }
}

function keepReview(venueId: string | null, kept: KeptReview | null) {
  try {
    if (kept) window.localStorage.setItem(reviewKey(venueId), JSON.stringify(kept));
    else window.localStorage.removeItem(reviewKey(venueId));
  } catch {
    // Storage blocked: the review still works while the page stays open.
  }
}

type Step =
  | { kind: 'closed' }
  | { kind: 'pick'; error?: string }
  | { kind: 'reading'; uploading?: boolean }
  | { kind: 'review'; vendor: string; invoiceDate: string; sample: boolean; error?: string }
  | {
      kind: 'done';
      summary: SaveSummary;
      report: PriceAlertReport;
      sample: boolean;
      /** Lines logged as deliveries, so the next inventory count's Received fills itself. */
      delivered: number;
      deliveryError: string | null;
    };

const field = inputClass.replace('w-full ', '') + ' w-full min-w-0 py-1.5 text-sm';

const CATEGORY_OPTIONS: { value: LineCategory; label: string }[] = [
  ...CATEGORIES.map((c) => ({ value: c as LineCategory, label: CATEGORY_LABELS[c] })),
  { value: 'non_food', label: 'Not food (skip)' },
];

const signed = (n: number) => `${n >= 0 ? '+' : '−'}${Math.round(Math.abs(n) * 100)}%`;

/**
 * Photos are shrunk in the browser (max 2400 px, JPEG) so they upload fast. PDFs go as they are, up
 * to 20 MB: over 4 MB they go through Storage first (attachFile).
 */
export async function prepareFile(file: File): Promise<{ blob: Blob; name: string } | { error: string }> {
  if (file.type === 'application/pdf') {
    return file.size > MAX_UPLOAD_BYTES ? { error: TOO_BIG_UPLOAD } : { blob: file, name: file.name };
  }
  if (!file.type.startsWith('image/')) return { error: 'Use a photo (JPG or PNG) or a PDF.' };
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('no blob');
    if (blob.size > MAX_UPLOAD_BYTES) return { error: 'That photo is too large. Try again a little further away.' };
    return { blob, name: 'invoice.jpg' };
  } catch {
    return { error: "That photo format can't be opened here. Try a JPG or PNG, or the PDF." };
  }
}

/**
 * Puts a prepared file on a request: with it, up to 4 MB; bigger (up to 20 MB) it goes straight to
 * the person's own Storage folder first (Vercel takes about 4.5 MB per request), and the request
 * carries where. Throws a message fit to show.
 */
export async function attachFile(form: FormData, prepared: { blob: Blob; name: string }, userId: string | null | undefined, onUploading?: () => void): Promise<void> {
  if (prepared.blob.size <= MAX_INVOICE_BYTES) {
    form.append('file', prepared.blob, prepared.name);
    return;
  }
  if (!userId) throw new Error('Sign in first, then try again.');
  onUploading?.();
  form.append('upload', await uploadBigFile(prepared.blob, userId));
}

/** A number field that keeps what you type ("3.") while passing the parsed value up. */
function NumberField({ value, onValue, label, testId }: { value: number | null; onValue: (n: number | null) => void; label: string; testId: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className={field}
      inputMode="decimal"
      aria-label={label}
      value={draft ?? (value === null ? '' : String(value))}
      onChange={(e) => {
        setDraft(e.target.value);
        onValue(parseAmount(e.target.value));
      }}
      onBlur={() => setDraft(null)}
      data-testid={testId}
    />
  );
}

/** What saving this line will do to your list, in words, with a way to change it. */
function MatchText({ line, list, onMatch }: { line: InvoiceLine; list: Ingredient[]; onMatch: (id: string | null | undefined) => void }) {
  if (line.category === 'non_food') return null;
  const match = findMatch(line, list);
  const candidate = matchCandidate(line, list);
  const button = 'ml-2 text-copper underline';
  if (match) {
    const change = priceChange(line, match);
    const now = pricePer(line, match.pack_unit);
    return (
      <p className="text-sm text-muted" data-testid="invoice-line-match">
        Updates your <span className="text-cream">{match.name}</span>: {unitPriceText(match)}
        {now !== null && ` → ${formatMoney(now)} / ${UNIT_LABELS[match.pack_unit]}`}
        {change !== null && Math.abs(change) >= 0.005 && (
          <span className={change > 0 ? 'text-bad' : 'text-good'}> ({signed(change)})</span>
        )}
        <button type="button" className={button} onClick={() => onMatch(null)} data-testid="invoice-line-unmatch">
          It&apos;s a different item
        </button>
      </p>
    );
  }
  if (candidate) {
    const change = priceChange(line, candidate.item);
    return (
      <p className="text-sm text-muted" data-testid="invoice-line-match">
        New ingredient.{' '}
        {line.matchId === null
          ? `Not your ${candidate.item.name}.`
          : `Looks like your ${candidate.item.name}${change !== null ? `, but ${signed(change)} on price` : ''}, so it won't be overwritten.`}
        <button type="button" className={button} onClick={() => onMatch(candidate.item.id)} data-testid="invoice-line-use-match">
          It&apos;s my {candidate.item.name}
        </button>
      </p>
    );
  }
  return (
    <p className="text-sm text-muted" data-testid="invoice-line-match">
      New ingredient.
    </p>
  );
}

/**
 * Scan a food distributor invoice (photo or PDF). The AI reads every line, you check each one,
 * and only then are prices saved to the ingredient list. Ported from Shakewise.
 */
export default function InvoiceScanner() {
  const { session, enabled, openSignIn } = useAuth();
  const { ingredients, dishes, saveIngredient } = useKitchen();
  const venueId = useVenue().venue?.id ?? null;
  const { plan } = usePlan();
  const [step, setStep] = useState<Step>({ kind: 'closed' });
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [resumed, setResumed] = useState(false);

  // A scan that was being checked when the page last closed opens right where it was.
  useEffect(() => {
    if (!session || !venueId) return;
    const kept = loadReview(venueId);
    if (!kept) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restored once, from this device
    setLines(kept.lines);
    setStep({ kind: 'review', vendor: kept.vendor, invoiceDate: kept.invoiceDate, sample: false });
    setResumed(true);
    // Once per venue, when signed in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(session), venueId]);

  // Every change while checking is kept on this device (never for the sample).
  useEffect(() => {
    if (!venueId) return;
    if (step.kind === 'review' && !step.sample) keepReview(venueId, { vendor: step.vendor, invoiceDate: step.invoiceDate, lines });
    else if (step.kind === 'done' || step.kind === 'closed' || step.kind === 'pick') keepReview(venueId, null);
  }, [step, lines, venueId]);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const sample = (step.kind === 'review' || step.kind === 'done') && step.sample;
  const list = sample ? SAMPLE_BEFORE : ingredients;
  const update = (id: string, patch: Partial<InvoiceLine>) => {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setLineErrors((e) => {
      if (!e[id]) return e;
      const next = { ...e };
      delete next[id];
      return next;
    });
  };

  function showRead(read: InvoiceRead, isSample: boolean) {
    setResumed(false);
    setLines(read.lines);
    setLineErrors({});
    setStep({ kind: 'review', vendor: read.vendor, invoiceDate: read.invoiceDate, sample: isSample });
  }

  function openSample() {
    track('invoice_sample_opened', {});
    showRead(sampleRead(), true);
  }

  async function read(file: File) {
    track('invoice_scan_started', { kind: file.type === 'application/pdf' ? 'pdf' : 'photo' });
    const prepared = await prepareFile(file);
    if ('error' in prepared) return setStep({ kind: 'pick', error: prepared.error });
    setStep({ kind: 'reading' });
    const form = new FormData();
    try {
      await attachFile(form, prepared, session?.user.id, () => setStep({ kind: 'reading', uploading: true }));
    } catch (e) {
      return setStep({ kind: 'pick', error: e instanceof Error ? e.message : "Couldn't upload that file. Try again." });
    }
    if (venueId) form.append('venue', venueId);
    let res: Response;
    try {
      res = await fetch('/api/invoices/read', { method: 'POST', body: form, headers: { Authorization: `Bearer ${session?.access_token ?? ''}` } });
    } catch {
      return setStep({ kind: 'pick', error: 'Lost the connection while reading. Check your signal and try again.' });
    }
    const body = (await res.json().catch(() => null)) as (InvoiceRead & { error?: string }) | null;
    if (!res.ok || !body || !Array.isArray(body.lines)) {
      return setStep({ kind: 'pick', error: body?.error ?? "Couldn't read that invoice. Try again." });
    }
    if (body.lines.length === 0) return setStep({ kind: 'pick', error: 'No products found on that invoice. Try a clearer photo or the PDF.' });
    showRead(body, false);
  }

  async function save() {
    if (step.kind !== 'review') return;
    const ticked = lines.filter((l) => l.include);
    if (ticked.length === 0) return setStep({ ...step, error: 'Tick at least one line to save.' });
    const problems: Record<string, string> = {};
    for (const l of ticked) {
      const p = lineProblem(l, list);
      if (p) problems[l.id] = p;
    }
    // Two ticked lines updating the same ingredient: the second would silently win.
    const seen = new Map<string, string>();
    for (const l of ticked) {
      const m = findMatch(l, list);
      if (!m) continue;
      if (seen.has(m.id)) problems[l.id] = `Line "${seen.get(m.id)}" also updates your ${m.name}. Untick one.`;
      else seen.set(m.id, l.name);
    }
    if (Object.keys(problems).length) {
      setLineErrors(problems);
      return setStep({ ...step, error: 'Fix the lines marked below, or untick them.' });
    }

    setSaving(true);
    const saved: Ingredient[] = [];
    // What came in, per saved ingredient, in its packs (catch weight: pounds, since its pack is 1 lb).
    const received: { ingredientId: string; packs: number }[] = [];
    const summary: SaveSummary = { added: 0, updated: 0, failed: 0 };
    const failed: Record<string, string> = {};
    for (const [n, l] of ticked.entries()) {
      const match = findMatch(l, list);
      const input = toIngredientInput(l, match);
      if (step.sample) {
        // The sample saves nothing: it only shows what saving would change.
        saved.push({ ...input, id: match?.id ?? `sample-new-${n}` } as Ingredient);
        summary[match ? 'updated' : 'added']++;
        continue;
      }
      try {
        const ing = await saveIngredient(input);
        saved.push(ing);
        if (l.quantity !== null && l.quantity > 0) received.push({ ingredientId: ing.id, packs: l.quantity });
        summary[match ? 'updated' : 'added']++;
      } catch (e) {
        summary.failed++;
        failed[l.id] = e instanceof Error ? e.message : "Couldn't save. Try again.";
      }
    }
    setSaving(false);
    const before = step.sample ? SAMPLE_BEFORE : ingredients;
    const report = priceRiseReport(before, applyUpdates(before, saved), step.sample ? SAMPLE_DISHES : dishes);
    if (!step.sample) {
      track('invoice_saved', { ...summary, rises: report.rises.length, dishes_over: report.dishes.filter((d) => d.nowOver).length });
    }
    let delivered = 0;
    let deliveryError: string | null = null;
    const db = getSupabase();
    const savedLines = ticked.filter((l) => !failed[l.id]);
    // This invoice's id on Invoices & sales, chosen up front so its deliveries carry it: fixing the
    // invoice's date there later moves what it brought in to that date too.
    const uploadId = newUploadId();
    const fileIt = !step.sample && Boolean(db && venueId) && savedLines.length > 0;
    if (!step.sample && received.length && db && venueId) {
      try {
        // Received on the invoice's date, not the day it was scanned, so it lands in the right count.
        delivered = await recordDeliveries(db, venueId, received, step.vendor, {
          receivedAt: receivedAtFor(invoiceDay(step.invoiceDate)),
          ...(fileIt ? { uploadId } : {}),
        });
        track('deliveries_logged', { lines: delivered });
      } catch {
        deliveryError = "The prices are saved, but what came in couldn't be logged for your next count. Enter it as Received when you count.";
      }
    }
    // Filed under Invoices & sales: the vendor, the date on it, its lines and what it cost.
    if (fileIt && db && venueId) {
      void fileUpload(
        db,
        venueId,
        invoiceUpload({ vendor: step.vendor, invoiceDate: step.invoiceDate }, savedLines.map((l) => ({ name: l.name, quantity: l.quantity, cost: l.price }))),
        uploadId,
      );
    }
    if (summary.failed) {
      // Keep the lines that didn't save on screen, with why, so they can be fixed and saved again.
      setLines((ls) => ls.filter((l) => failed[l.id]));
      setLineErrors(failed);
      return setStep({ ...step, error: summaryText(summary) });
    }
    setStep({ kind: 'done', summary, report, sample: step.sample, delivered, deliveryError });
  }

  const close = () => {
    setStep({ kind: 'closed' });
    setLines([]);
  };

  if (step.kind === 'closed') {
    return (
      <section aria-label="Scan an invoice" className="flex flex-col gap-3 rounded-xl border border-copper/40 bg-copper/5 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl text-cream">Scan an invoice</h2>
          <p className="text-sm text-muted">Photo or PDF from Sysco, US Foods or any vendor. You check every line before a price is saved.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setStep({ kind: 'pick' })} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink" data-testid="invoice-open">
            Scan an invoice
          </button>
          <button type="button" onClick={openSample} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted hover:border-copper hover:text-cream" data-testid="invoice-sample">
            Try a sample invoice
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Scan an invoice" className="flex flex-col gap-4 rounded-xl border border-copper/40 bg-panel p-5" data-testid="invoice-panel">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-serif text-2xl text-cream">Scan an invoice</h2>
        <button type="button" onClick={close} disabled={saving} className="min-h-11 px-2 text-sm text-muted underline" data-testid="invoice-close">
          Close
        </button>
      </div>

      {step.kind === 'pick' &&
        (!session ? (
          <div className="flex flex-col gap-3" data-testid="invoice-sign-in">
            <p className="text-sm text-cream">Sign in to scan your invoices. Reading one takes AI time, so it&apos;s tied to your account.</p>
            <div className="flex flex-wrap gap-2">
              {enabled && (
                <button type="button" onClick={() => openSignIn('invoice')} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink">
                  Sign in
                </button>
              )}
              <button type="button" onClick={openSample} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted hover:text-cream">
                Try a sample invoice
              </button>
            </div>
          </div>
        ) : plan === 'free' ? (
          <div className="flex flex-col gap-3" data-testid="invoice-pro">
            <p className="text-sm text-cream">Invoice scanning is part of Searwise Pro. The sample invoice shows what you get.</p>
            <UpgradeOptions />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">A clear, flat photo works, or the PDF your vendor emails. Up to 20 MB.</p>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="text-sm text-muted file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-copper file:px-4 file:text-ink"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void read(f);
              }}
              data-testid="invoice-file"
            />
            {step.error && <ErrorText testId="invoice-error">{step.error}</ErrorText>}
          </div>
        ))}

      {step.kind === 'reading' && (
        <SearLoader
          label={step.uploading ? 'Uploading your file…' : 'Reading your invoice…'}
          hint={step.uploading ? 'Then reading it, which usually takes 10 to 30 seconds.' : 'This usually takes 10 to 30 seconds.'}
          testId="invoice-reading"
        />
      )}

      {step.kind === 'review' && (
        <div className="flex flex-col gap-4">
          {resumed && !step.sample && (
            <p className="rounded-lg border border-line px-3 py-2 text-sm text-cream" data-testid="invoice-resumed">
              Picked up where you left off. Nothing goes on your price list until you tap Save.
            </p>
          )}
          {step.sample && (
            <p className="rounded-lg border border-copper/40 bg-copper/10 px-4 py-3 text-sm text-cream" data-testid="invoice-sample-banner">
              This is what a scan gives you, from a sample invoice for a demo kitchen. Change anything you like: nothing is saved.
            </p>
          )}
          <p className="text-sm text-muted" data-testid="invoice-review">
            {[step.vendor || 'Invoice', step.sample ? step.invoiceDate : '', `${lines.length} line${lines.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
          </p>
          {/* The date printed on it (as read, or fixed here) files it on Invoices & sales; when it was uploaded is kept too. */}
          {!step.sample && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" data-testid="invoice-dates">
              <label className="flex items-center gap-2 text-muted">
                Invoice date
                <input
                  type="date"
                  value={invoiceDay(step.invoiceDate)}
                  max={dayOf()}
                  onChange={(e) => setStep({ ...step, invoiceDate: e.target.value })}
                  className="rounded-md border border-line bg-raised px-2 py-1 text-cream"
                  data-testid="invoice-date"
                />
              </label>
              <span className="text-muted">
                Uploaded{' '}
                <span className="text-cream" data-testid="invoice-uploaded-date">
                  {dayLabel(dayOf())}
                </span>
              </span>
              {!invoiceDay(step.invoiceDate) && (
                <span className="w-full text-xs text-bad" data-testid="invoice-no-date">
                  No date was read on this invoice. Add it, or it&apos;s filed under today on Invoices &amp; sales.
                </span>
              )}
            </div>
          )}
          <ul className="flex flex-col gap-3">
            {lines.map((l) => (
              <li key={l.id} className={'flex flex-col gap-2 rounded-lg border p-3 ' + (l.include ? 'border-line' : 'border-line/50 opacity-80')} data-testid="invoice-line">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-3 size-5 accent-copper"
                    checked={l.include}
                    onChange={(e) => update(l.id, { include: e.target.checked })}
                    aria-label={`Save ${l.name}`}
                    data-testid="invoice-line-include"
                  />
                  <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-6">
                    <input className={field + ' col-span-2'} aria-label="Ingredient" value={l.name} onChange={(e) => update(l.id, { name: e.target.value })} data-testid="invoice-line-name" />
                    <select
                      className={field + ' col-span-2 sm:col-span-1'}
                      aria-label="Category"
                      value={l.category}
                      onChange={(e) => update(l.id, { category: e.target.value as LineCategory })}
                      data-testid="invoice-line-category"
                    >
                      {CATEGORY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <NumberField value={l.price} onValue={(price) => update(l.id, { price })} label={l.catch_weight ? 'Price per lb ($)' : 'Price per pack ($)'} testId="invoice-line-price" />
                    <NumberField value={l.pack_size} onValue={(pack_size) => update(l.id, { pack_size })} label="Pack size" testId="invoice-line-pack" />
                    <UnitSelect label="Pack unit" value={(l.pack_unit ?? 'lb') as Unit} onChange={(u) => update(l.id, { pack_unit: u })} testId="invoice-line-unit" />
                  </div>
                </div>
                <div className="flex flex-col gap-1 pl-8">
                  <p className="text-xs text-muted">
                    {l.pack_text ? `Printed: ${l.pack_text}` : 'No pack printed'}
                    {l.quantity !== null ? ` · received ${l.quantity}${l.catch_weight ? ' lb' : ''}` : ''}
                    {l.price !== null && l.pack_unit && l.pack_size ? ` · ${unitPriceText(l)}` : ''}
                  </p>
                  <MatchText line={l} list={list} onMatch={(matchId) => update(l.id, { matchId })} />
                  {l.note && (
                    <p className="text-xs text-copper" data-testid="invoice-line-note">
                      {l.note}
                    </p>
                  )}
                  {lineErrors[l.id] && <ErrorText testId="invoice-line-problem">{lineErrors[l.id]}</ErrorText>}
                </div>
              </li>
            ))}
          </ul>
          {step.error && <ErrorText testId="invoice-save-error">{step.error}</ErrorText>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="invoice-save">
              {saving ? 'Saving…' : step.sample ? 'See what it changes' : `Save ${lines.filter((l) => l.include).length} to my ingredients`}
            </button>
            <button type="button" onClick={() => setStep({ kind: 'pick' })} disabled={saving} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted">
              {step.sample ? 'Scan your own invoice' : 'Scan a different invoice'}
            </button>
          </div>
        </div>
      )}

      {step.kind === 'done' && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-good" role="status" data-testid="invoice-summary">
            {step.sample ? 'Sample only: nothing was saved. ' : ''}
            {summaryText(step.summary).replace('Saved', step.sample ? 'Would save' : 'Saved')}
          </p>
          {step.report.rises.length > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-wider text-copper">Prices that went up</h3>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {step.report.rises.map((r) => (
                  <li key={r.name} className="text-cream" data-testid="invoice-rise">
                    {r.name}: {formatMoney(r.before)} → {formatMoney(r.after)} / {r.unit} <span className="text-bad">({signed(r.change)})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {step.report.dishes.length > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-wider text-copper">Dishes this moves</h3>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {step.report.dishes.map((d) => (
                  <li key={d.name} className="text-cream" data-testid="invoice-dish">
                    {d.name}: {formatPct(d.beforePct)} → {formatPct(d.afterPct)}
                    {d.nowOver && <span className="text-bad"> Now over target. Price it at {formatMoney(d.suggested)}.</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {step.report.rises.length === 0 && step.report.dishes.length === 0 && (
            <p className="text-sm text-muted" data-testid="invoice-no-rises">
              No price went up enough to move a dish.
            </p>
          )}
          {step.delivered > 0 && (
            <p className="text-sm text-muted" data-testid="invoice-delivered">
              Logged what came in ({step.delivered} item{step.delivered === 1 ? '' : 's'}), so your next inventory count fills in Received.
            </p>
          )}
          {step.deliveryError && <ErrorText testId="invoice-delivery-error">{step.deliveryError}</ErrorText>}
          {step.summary.added > 0 && (
            <p className="text-sm text-muted">New ingredients start at 100% yield. Set each one&apos;s trim and cooking yield below so its cost is real.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setStep({ kind: 'pick' })} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink" data-testid="invoice-again">
              {step.sample ? 'Scan your own invoice' : 'Scan another'}
            </button>
            <button type="button" onClick={close} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted">
              Done
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
