'use client';

import { enterToNext } from '@/lib/enter-next';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney, formatPct, UNIT_LABELS } from '@/lib/costing';
import { isSub } from '@/lib/dishes';
import { countablePrep, formatBatches, resumePrep } from '@/lib/prep';
import {
  byArea,
  countValue,
  expectedUsage,
  formatAmount,
  lineFor,
  lineValue,
  onHand,
  orderList,
  prepOnHand,
  prepValue,
  previousCount,
  receivedBetween,
  refillReceived,
  summarizeVariance,
  usageBetween,
  variance,
  type CountLine,
  type FoodCount,
  type PrepCountLine,
  type SaleLine,
} from '@/lib/inventory';
import { deleteCount, insertCount, listCounts, listDeliveries, updateCountLines, updateCountSales, type Delivery } from '@/lib/inventory-db';
import { loadPendingSales, storePendingSales, type PendingSales } from '@/lib/pending-sales';
import { dishPrice } from '@/lib/food-cost';
import type { ReportDish } from '@/lib/sales-report';
import FoodCostView from './FoodCostView';
import MonthTotalsForm from './MonthTotalsForm';
import { deleteMonthTotals, listMonthTotals, saveMonthTotals, type MonthTotals } from '@/lib/month-totals';
import SalesByPeriod from './SalesByPeriod';
import SalesUpload from './SalesUpload';
import UploadsHistory from './UploadsHistory';
import WasteLog from './WasteLog';
import { listWaste, wasteBetween, type WasteEntry } from '@/lib/waste';
import { INVOICE_DATE_FIXED_EVENT, listUploads, UPLOADS_CHANGED_EVENT, type UploadRecord } from '@/lib/upload-history';
import {
  autosaveText,
  deleteAccountDraft,
  draftCounted,
  draftHasWork,
  loadAccountDraft,
  loadLocalDraft,
  newerDraft,
  resumeLines,
  saveAccountDraft,
  storeLocalDraft,
  type AutosaveState,
  type CountDraft,
} from '@/lib/count-drafts';
import { onOpenInventoryImport } from '@/lib/nav';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import CountExport from './CountExport';
import OrderSend from './OrderSend';
import { orderMessage } from '@/lib/order-message';
import { lastVendors, ordersByVendor } from '@/lib/order-vendors';
import InventoryDemo from './InventoryDemo';
import InventoryImport from './InventoryImport';
import { ProGate } from './Upgrade';
import { UploadIcon } from './UploadInventoryCard';
import VoiceCount from './VoiceCount';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';
import { DecimalInput, ErrorText, Field, Stat, inputClass } from './ui';

type Data = { venueId: string; counts: FoodCount[]; deliveries: Delivery[]; error?: string };

type View =
  | { kind: 'home'; openId?: string; message?: string }
  | { kind: 'importing' }
  | { kind: 'counting'; lines: CountLine[]; prep: PrepCountLine[]; sales: SaleLine[]; note: string; date: string; hasPrevious: boolean; error?: string };

const small = inputClass.replace('w-full ', '') + ' w-full min-w-0 py-1.5';

/** Today as YYYY-MM-DD in the browser's own time zone (what a cook means by "today"). */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The moment a count is stamped: now for today's, noon for an earlier day's. */
function countedAtFor(date: string): string {
  if (date === today()) return new Date().toISOString();
  const at = new Date(`${date}T12:00:00`);
  return Number.isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString();
}

/**
 * What invoices brought in for a count on `date`, by the dates on the invoices: after the count
 * before it, up to that date. Nothing when there's no count before (the first count is where stock starts).
 */
function invoicedFor(date: string, counts: FoodCount[], deliveries: Delivery[]): Map<string, number> {
  const at = countedAtFor(date);
  const prev = counts.filter((c) => c.countedAt < at).sort((a, b) => b.countedAt.localeCompare(a.countedAt))[0];
  return receivedBetween(deliveries, prev?.countedAt ?? null, at);
}

const dateText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** One count's results: value, what to order, and (from the second count on) usage and variance. */
function CountReport({
  count,
  counts,
  venueName,
  venueId,
  onDelete,
  canChange = true,
  waste = [],
  deliveries = [],
  onSaveLines,
}: {
  count: FoodCount;
  /** Saves new lines on this count (Received updated from invoices dated in its period). */
  onSaveLines?: (lines: CountLine[]) => Promise<void>;
  /** Recent deliveries: who last brought each ingredient in, so the order splits by vendor. */
  deliveries?: Delivery[];
  counts: FoodCount[];
  venueName: string;
  venueId: string | null;
  onDelete: () => Promise<void>;
  /** The venue's waste log: what was logged in this count's period comes out of the gap. */
  waste?: WasteEntry[];
  /** False for Staff looking at a teammate's count: they can read it, not delete it. */
  canChange?: boolean;
}) {
  const { ingredients, dishes } = useKitchen();
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const value = countValue(count.lines, count.prep);
  const prepOnHandLines = (count.prep ?? []).filter((p) => prepOnHand(p) > 0);
  const parById = new Map(ingredients.map((i) => [i.id, i.par]));
  const order = orderList(count.lines, parById);
  const byVendor = ordersByVendor(order, lastVendors(deliveries));
  const previous = previousCount(counts, count);
  const usage = previous ? usageBetween(previous, count) : [];
  const usageById = new Map(usage.map((u) => [u.ingredientId, u]));
  const withSales = count.sales.some((s) => s.sold > 0);
  const expected = expectedUsage(count.sales, dishes, ingredients);
  const wasted = previous ? wasteBetween(waste, previous.countedAt, count.countedAt) : new Map<string, number>();
  const gaps = variance(usage, expected, wasted).filter((v) => v.used !== 0 || v.expected !== 0 || v.wasted !== 0);
  const summary = summarizeVariance(usage, expected, wasted);
  const anyWaste = gaps.some((v) => v.wasted !== 0);

  // Invoices dated in this count's period, which may have been scanned (or had their date fixed)
  // after it was saved: what they brought in that Received doesn't show yet.
  const invoiced = previous ? receivedBetween(deliveries, previous.countedAt, count.countedAt) : new Map<string, number>();
  const notReceived = count.lines
    .map((line) => ({ line, invoiced: invoiced.get(line.ingredientId) ?? 0 }))
    .filter(({ line, invoiced: packs }) => packs - (line.received ?? 0) > 0.0001);
  const [updating, setUpdating] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  async function updateReceived() {
    if (!onSaveLines) return;
    setUpdating('saving');
    try {
      await onSaveLines(count.lines.map((l) => ((invoiced.get(l.ingredientId) ?? 0) > (l.received ?? 0) ? { ...l, received: invoiced.get(l.ingredientId)! } : l)));
      setUpdating('done');
    } catch {
      setUpdating('error');
    }
  }

  return (
    <section aria-label={`Count of ${dateText(count.countedAt)}`} className="flex flex-col gap-5 rounded-xl border border-line bg-panel p-5" data-testid="count-report">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-2xl text-cream" data-testid="report-date">
          Count of {dateText(count.countedAt)}
        </h2>
        {count.note && <p className="text-sm text-muted">{count.note}</p>}
      </div>

      <CountExport count={count} previous={previous} venueName={venueName} venueId={venueId} waste={waste} />

      {previous && canChange && onSaveLines && notReceived.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-copper/60 bg-raised p-4" data-testid="count-invoices-missing">
          <p className="text-sm text-cream">
            Invoices dated between {dateText(previous.countedAt)} and this count brought in more than its Received shows
            {notReceived.length === 1 ? '' : ` for ${notReceived.length} ingredients`}:
          </p>
          <ul className="text-sm text-muted">
            {notReceived.slice(0, 8).map(({ line, invoiced: packs }) => (
              <li key={line.ingredientId} data-testid="count-invoices-missing-line">
                {line.name}: {formatAmount(packs, line.packSize, line.packUnit)} on invoices, Received{' '}
                {formatAmount(line.received ?? 0, line.packSize, line.packUnit)}
              </li>
            ))}
            {notReceived.length > 8 && <li>and {notReceived.length - 8} more</li>}
          </ul>
          <p className="text-xs text-muted">
            Usually an invoice scanned after this count was saved, or one whose date was fixed later. Updating Received changes what
            this period used; what was counted stays as it is.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={updating === 'saving'}
              onClick={() => void updateReceived()}
              className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
              data-testid="count-invoices-apply"
            >
              {updating === 'saving' ? 'Updating…' : 'Update Received from invoices'}
            </button>
            {updating === 'error' && (
              <p className="text-sm text-bad" role="alert">
                Couldn&apos;t update it. Try again.
              </p>
            )}
          </div>
        </div>
      )}
      {updating === 'done' && notReceived.length === 0 && (
        <p className="text-sm text-good" role="status" data-testid="count-invoices-updated">
          Received updated from the invoices dated in this period. Usage below is updated.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="On hand" value={formatMoney(value.total)} testId="report-value" />
        <Stat label="To order" value={order.length ? formatMoney(order.reduce((s, o) => s + o.cost, 0)) : '—'} testId="report-order-total" />
        {previous && withSales && <Stat label="Unexplained use" value={formatMoney(summary.gapValue)} testId="report-gap" />}
        {previous && anyWaste && <Stat label="Waste logged" value={formatMoney(summary.wastedValue)} testId="report-waste" />}
        {prepOnHandLines.length > 0 && <Stat label="Prep on hand" value={formatMoney(value.prep)} testId="report-prep" />}
      </div>
      {prepOnHandLines.length > 0 && (
        <div>
          <h3 className="text-xs uppercase tracking-wider text-copper">Prep</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {prepOnHandLines.map((p) => (
              <li key={p.dishId} className="text-cream" data-testid="report-prep-line">
                {p.name}: {formatBatches(prepOnHand(p))} (makes {p.makes}) · {p.cost > 0 ? formatMoney(prepValue(p)) : 'no cost yet'}
              </li>
            ))}
          </ul>
        </div>
      )}
      {value.byCategory.length > 1 && (
        <p className="text-sm text-muted" data-testid="report-categories">
          {value.byCategory.map((c) => `${c.label} ${formatMoney(c.value)}`).join(' · ')}
        </p>
      )}

      <div>
        <h3 className="text-xs uppercase tracking-wider text-copper">Order list</h3>
        {order.length === 0 ? (
          <p className="mt-2 text-sm text-muted" data-testid="order-empty">
            Nothing is below par. Set a par on the Ingredients tab for anything you want on this list.
          </p>
        ) : (
          byVendor.map((g) => (
            <div key={g.vendor ?? ''} className="mt-3 flex flex-col gap-2" data-testid="order-vendor" data-vendor={g.vendor ?? ''}>
              {(byVendor.length > 1 || g.vendor) && (
                <h4 className="text-sm font-medium text-cream">
                  {g.vendor ?? 'No vendor yet'}{' '}
                  <span className="font-normal text-muted">
                    · {g.orders.length} item{g.orders.length === 1 ? '' : 's'}
                    {g.vendor ? '' : ' · scan their invoices to sort these by vendor'}
                  </span>
                </h4>
              )}
              <OrderSend message={orderMessage(g.orders, { venue: venueName, date: new Date(count.countedAt) })} venue={venueName} items={g.orders.length} />
              <ul className="flex flex-col gap-1 text-sm">
                {g.orders.map((o) => (
                  <li key={o.ingredientId} className="text-cream" data-testid="order-line">
                    {o.name}: order {o.order} × {o.packSize} {UNIT_LABELS[o.packUnit]} (have {formatAmount(o.onHand, o.packSize, o.packUnit)}, par {o.par}) · {formatMoney(o.cost)}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      {previous ? (
        <div>
          <h3 className="text-xs uppercase tracking-wider text-copper">Since {dateText(previous.countedAt)}</h3>
          {withSales ? (
            <p className="mt-2 text-sm text-muted" data-testid="variance-summary">
              Used {formatMoney(summary.usedValue)}. The plates sold explain {formatMoney(summary.expectedValue)}
              {anyWaste ? ` and the waste log ${formatMoney(summary.wastedValue)}` : ''}, so{' '}
              <span className={summary.gapValue > 0 ? 'text-bad' : 'text-good'}>{formatMoney(Math.abs(summary.gapValue))}</span>{' '}
              {summary.gapValue > 0 ? 'went out that sales don’t explain' : 'less was used than sales explain'}.
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted" data-testid="variance-no-sales">
              What was used is below. Add plates sold on your next count to see how much of it sales explain.
            </p>
          )}
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {gaps.map((v) => (
              <li key={v.ingredientId} className="text-cream" data-testid="variance-line">
                {v.name}: used {formatAmount(v.used, v.packSize, v.packUnit)}
                {(() => {
                  const u = usageById.get(v.ingredientId);
                  return u && (u.startInPrep > 0 || u.endInPrep > 0) ? (
                    <span className="text-muted" data-testid="variance-in-prep">
                      {' '}
                      (in prep: {formatAmount(u.startInPrep, v.packSize, v.packUnit)} then, {formatAmount(u.endInPrep, v.packSize, v.packUnit)} now)
                    </span>
                  ) : null;
                })()}
                {v.wasted ? <span data-testid="variance-waste">, wasted {formatAmount(v.wasted, v.packSize, v.packUnit)}</span> : null}
                {withSales && (
                  <>
                    , sales explain {formatAmount(v.expected, v.packSize, v.packUnit)}
                    {Math.abs(v.gap) * v.packSize >= 0.01 && (
                      <span className={v.gap > 0 ? 'text-bad' : 'text-good'}>
                        {' '}
                        ({v.gap > 0 ? '+' : '−'}
                        {formatAmount(Math.abs(v.gap), v.packSize, v.packUnit)}, {formatMoney(Math.abs(v.gapValue))}
                        {v.gapPct !== null ? `, ${formatPct(Math.abs(v.gapPct))}` : ''})
                      </span>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted" data-testid="report-first">
          Your first count. From the next one on, this shows what was used in between, and how much of it the plates sold explain.
        </p>
      )}

      {canChange && (
      <div>
        {confirming ? (
          <span className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-cream">Delete this count? It can&apos;t be undone.</span>
            <button
              type="button"
              className="min-h-11 text-bad underline"
              onClick={() => onDelete().catch((e) => setDeleteError(e instanceof Error ? e.message : "Couldn't delete. Try again."))}
              data-testid="report-delete-confirm"
            >
              Delete
            </button>
            <button type="button" className="min-h-11 text-muted underline" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" className="min-h-11 text-sm text-muted underline" onClick={() => setConfirming(true)} data-testid="report-delete">
            Delete count
          </button>
        )}
        {deleteError && <ErrorText>{deleteError}</ErrorText>}
      </div>
      )}
    </section>
  );
}

/**
 * Inventory: count the kitchen area by area, see what's on hand and what to order, and from the
 * second count on, what was used and how much of it the plates sold explain. Signed in only.
 */
export default function InventoryView() {
  const { session } = useAuth();
  // Signed in, inventory is a Pro feature (open during the beta).
  return session ? (
    <ProGate feature="Inventory">
      <InventoryScreen />
    </ProGate>
  ) : (
    <InventoryScreen />
  );
}

function InventoryScreen() {
  const { session, enabled, openSignIn } = useAuth();
  const { venue } = useVenue();
  const venueName = venue?.name ?? '';
  const { ingredients, dishes, status: kitchenStatus, canEdit } = useKitchen();
  const venueId = venue?.id ?? null;
  const [data, setData] = useState<Data | null>(null);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState<'idle' | 'busy' | 'failed'>('idle');

  const signedIn = Boolean(session);
  const [reloads, setReloads] = useState(0);
  const userId = session?.user.id ?? null;

  // Autosave: a count in progress is kept on this device as it's typed, and goes to the account
  // (food_count_drafts) a moment after each change and as soon as a box is left, so it survives a
  // closed tab or a switch to another phone. `waiting` is one found when the page opens.
  const [autosave, setAutosave] = useState<AutosaveState>({ kind: 'idle' });
  const [waiting, setWaiting] = useState<CountDraft | null>(null);
  // Sales uploaded for a period not counted yet: they go on the next count saved.
  const [pending, setPendingState] = useState<PendingSales | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once per venue, from this device
    setPendingState(loadPendingSales(venueId));
  }, [venueId]);
  const setPending = useCallback(
    (p: PendingSales | null) => {
      setPendingState(p);
      storePendingSales(venueId, p);
    },
    [venueId],
  );
  // The Waste log: what was logged between two counts comes out of that count's gap.
  const [waste, setWaste] = useState<WasteEntry[]>([]);
  const [wasteVersion, setWasteVersion] = useState(0);
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !signedIn) return;
    let cancelled = false;
    listWaste(db, venueId, ingredients)
      .then((list) => !cancelled && setWaste(list))
      .catch(() => {
        // Without it the gap just includes the waste, as before.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, signedIn, ingredients, wasteVersion]);

  // Past months entered from the kitchen's own sheet (Add a past month), and the form: closed, open
  // for a new month, or open on a saved one.
  const [sheets, setSheets] = useState<MonthTotals[]>([]);
  const [addingMonth, setAddingMonth] = useState<false | 'new' | MonthTotals>(false);
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !signedIn) return;
    let cancelled = false;
    listMonthTotals(db, venueId)
      .then((rows) => !cancelled && setSheets(rows))
      .catch(() => !cancelled && setSheets([]));
    return () => {
      cancelled = true;
    };
  }, [venueId, signedIn]);
  async function saveSheet(t: MonthTotals) {
    const db = getSupabase();
    if (!db || !venueId) throw new Error('offline');
    await saveMonthTotals(db, venueId, t);
    setSheets((prev) => [t, ...prev.filter((p) => p.month !== t.month)].sort((a, b) => b.month.localeCompare(a.month)));
    setAddingMonth(false);
  }
  async function removeSheet(month: string) {
    const db = getSupabase();
    if (!db || !venueId) return;
    await deleteMonthTotals(db, venueId, month);
    setSheets((prev) => prev.filter((p) => p.month !== month));
    track('month_totals_removed', {});
  }

  // Invoices & sales, for what was bought in a month or any dates (by the date on each invoice).
  const [uploads, setUploads] = useState<UploadRecord[]>([]);
  const [uploadsVersion, setUploadsVersion] = useState(0);
  useEffect(() => {
    const bump = () => setUploadsVersion((n) => n + 1);
    window.addEventListener(UPLOADS_CHANGED_EVENT, bump);
    window.addEventListener(INVOICE_DATE_FIXED_EVENT, bump);
    return () => {
      window.removeEventListener(UPLOADS_CHANGED_EVENT, bump);
      window.removeEventListener(INVOICE_DATE_FIXED_EVENT, bump);
    };
  }, []);
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !signedIn) return;
    let cancelled = false;
    listUploads(db, venueId)
      .then((list) => !cancelled && setUploads(list))
      .catch(() => {
        // The summary just shows no purchases.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, signedIn, uploadsVersion]);
  // An invoice filed or its date fixed: what came in moves with it, so the next count's Received follows.
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !signedIn || uploadsVersion === 0) return;
    let cancelled = false;
    listDeliveries(db, venueId)
      .then((deliveries) => !cancelled && setData((d) => (d && d.venueId === venueId ? { ...d, deliveries } : d)))
      .catch(() => {
        // Keep the ones already loaded.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, signedIn, uploadsVersion]);

  // Dishes a sales report can be matched to: saved dishes (not sub-recipes), with their price.
  const reportDishes = useMemo<ReportDish[]>(
    () =>
      dishes
        .filter((d) => !isSub(d))
        .map((d) => ({ id: d.id, name: d.name || 'Untitled dish', detail: dishPrice(d) ? `$${dishPrice(d).toFixed(2)}` : '', price: dishPrice(d) || null })),
    [dishes],
  );
  const toSync = useRef<CountDraft | null | undefined>(undefined); // undefined: nothing waiting
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncing = useRef(false);
  const retry = useRef<() => void>(() => {});

  const sync = useCallback(async () => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = null;
    const db = getSupabase();
    if (!db || !userId || !venueId || syncing.current) return;
    syncing.current = true;
    let failed = false;
    try {
      // Changes made while one save is on its way go up right after it, newest last.
      while (toSync.current !== undefined) {
        const next = toSync.current;
        toSync.current = undefined;
        if (next) setAutosave({ kind: 'saving' });
        try {
          if (next) await saveAccountDraft(db, userId, venueId, next);
          else await deleteAccountDraft(db, userId, venueId);
          if (next) setAutosave({ kind: 'saved', at: Date.now() });
        } catch {
          // Kept on this phone meanwhile; the newest change is tried again shortly.
          if (toSync.current === undefined) toSync.current = next;
          if (next) setAutosave({ kind: 'offline' });
          failed = true;
          break;
        }
      }
    } finally {
      syncing.current = false;
    }
    if (failed) syncTimer.current = setTimeout(() => retry.current(), 10000);
  }, [userId, venueId]);
  useEffect(() => {
    retry.current = () => void sync();
  }, [sync]);

  /** Keeps the count in progress (or, with null, clears it) here and in the account. */
  const keepDraft = useCallback(
    (draft: CountDraft | null) => {
      if (!userId || !venueId) return;
      storeLocalDraft(userId, venueId, draft);
      toSync.current = draft;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      // Finished or thrown away: clear it from the account straight away. Otherwise wait for a pause.
      syncTimer.current = setTimeout(() => void sync(), draft ? 1500 : 0);
    },
    [userId, venueId, sync],
  );

  // Every change to a count in progress is kept.
  useEffect(() => {
    if (view.kind !== 'counting') return;
    const draft: CountDraft = { date: view.date, note: view.note, lines: view.lines, prep: view.prep, sales: view.sales, hasPrevious: view.hasPrevious, changedAt: Date.now() };
    if (draftHasWork(draft)) keepDraft(draft);
  }, [view, keepDraft]);

  // A count started on another phone (or before this tab was closed) is offered back; one typed
  // here while offline goes up to the account.
  useEffect(() => {
    if (!userId || !venueId) return;
    const local = loadLocalDraft(userId, venueId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- this device's copy shows straight away
    if (draftHasWork(local)) setWaiting(local);
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    loadAccountDraft(db, userId, venueId)
      .then((saved) => {
        if (cancelled) return;
        const best = newerDraft(local, saved);
        if (draftHasWork(best)) setWaiting(best);
        if (best && best === local && local !== saved) {
          toSync.current = local;
          void sync();
        }
      })
      .catch(() => {
        // No account copy reachable: this phone's copy carries on, and saves once it's back.
      });
    return () => {
      cancelled = true;
    };
  }, [userId, venueId, sync]);

  // Leaving the page or switching apps saves what's waiting.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void sync();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void sync();
    };
  }, [sync]);

  // "Upload inventory" pressed on another tab.
  useEffect(() => onOpenInventoryImport(() => setView((v) => (v.kind === 'counting' ? v : { kind: 'importing' }))), []);

  // Signed in with a venue open: load its counts and recent deliveries (again after "Try again").
  useEffect(() => {
    const db = getSupabase();
    if (!db || !signedIn || !venueId) return;
    let cancelled = false;
    (async () => {
      try {
        const [counts, deliveries] = await Promise.all([listCounts(db, venueId), listDeliveries(db, venueId)]);
        if (!cancelled) setData({ venueId, counts, deliveries });
      } catch (e) {
        if (!cancelled) setData({ venueId, counts: [], deliveries: [], error: e instanceof Error ? e.message : 'Try again.' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, venueId, reloads]);

  // Data for another venue (or a signed-out session) is never shown.
  const ready = session && venueId && data?.venueId === venueId ? data : null;
  const counts = useMemo(() => ready?.counts ?? [], [ready]);
  const openCount = view.kind === 'home' ? (counts.find((c) => c.id === view.openId) ?? counts[0] ?? null) : null;

  if (!session) {
    return (
      <div className="flex flex-col gap-6">
        <InventoryDemo />
      <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-5" data-testid="inventory-signed-out">
        <h2 className="font-serif text-2xl text-cream">Inventory</h2>
        <p className="text-sm text-muted">
          Count your walk-in, freezer and dry storage on your phone, or upload last month&apos;s count from Excel, Google Sheets or a PDF.
          See what it&apos;s worth, get an order list from your pars, and see what went missing between counts. Counts are kept with your
          venue, so sign in first.
        </p>
        {enabled && (
          <button type="button" onClick={() => openSignIn('inventory')} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink">
            Sign in to count or upload
          </button>
        )}
      </section>
      </div>
    );
  }
  if (!ready || kitchenStatus === 'loading') {
    return (
      <p className="text-sm text-muted" role="status" data-testid="inventory-loading">
        Loading your counts…
      </p>
    );
  }
  if (ready.error) {
    return (
      <div className="flex flex-col gap-2" data-testid="inventory-error">
        <ErrorText>Couldn&apos;t load your counts: {ready.error}</ErrorText>
        <button type="button" className="min-h-11 self-start text-sm text-copper underline" onClick={() => setReloads((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }

  /** A blank sheet to count on paper: every ingredient by storage area, then the prep. No costs on it. */
  async function printSheet() {
    setPrinting('busy');
    try {
      const { printableCount, printableCountPdfBytes, printableFileName } = await import('@/lib/printable-count');
      const { download } = await import('@/lib/export-files');
      const sheet = printableCount(ingredients, countablePrep(dishes, ingredients), venueName);
      download(new Blob([printableCountPdfBytes(sheet)], { type: 'application/pdf' }), `${printableFileName(sheet)}.pdf`);
      track('count_sheet_printed', { items: sheet.rows });
      setPrinting('idle');
    } catch (e) {
      console.error('Count sheet failed', e);
      setPrinting('failed');
    }
  }

  function start() {
    // Starting fresh replaces a count left in progress.
    if (waiting) discard();
    const latest = counts[0] ?? null;
    // Received starts with what invoices dated since the count before brought in.
    const received = invoicedFor(today(), counts, ready!.deliveries);
    setView({
      kind: 'counting',
      lines: ingredients.map((i) => lineFor(i, received.get(i.id) ?? 0)),
      prep: countablePrep(dishes, ingredients),
      sales: latest || pending ? dishes.filter((d) => !isSub(d)).map((d) => ({ dishId: d.id, name: d.name, sold: pending?.sold[d.id] ?? 0 })) : [],
      note: '',
      date: today(),
      hasPrevious: Boolean(latest),
    });
  }

  function resume(draft: CountDraft) {
    setWaiting(null);
    track('inventory_draft_resumed', { counted: draftCounted(draft) });
    setView({
      kind: 'counting',
      lines: resumeLines(draft, ingredients.map((i) => lineFor(i, 0))),
      prep: resumePrep(draft.prep, countablePrep(dishes, ingredients)),
      sales: draft.sales,
      note: draft.note,
      date: draft.date,
      hasPrevious: draft.hasPrevious,
    });
  }

  function discard() {
    setWaiting(null);
    setAutosave({ kind: 'idle' });
    keepDraft(null);
  }

  async function save() {
    if (view.kind !== 'counting' || !venueId) return;
    const db = getSupabase();
    if (!db) return;
    // Today's count is stamped now; a count for an earlier day, at noon that day.
    const countedAt = countedAtFor(view.date);
    if (Number.isNaN(Date.parse(countedAt)) || Date.parse(countedAt) > Date.now() + 60_000) {
      return setView({ ...view, error: 'Pick the day you counted (not a future day).' });
    }
    setSaving(true);
    try {
      const sales = view.sales.filter((s) => s.sold > 0);
      const saved = await insertCount(db, venueId, { countedAt, note: view.note.trim(), lines: view.lines, prep: view.prep, sales });
      track('inventory_count_saved', { lines: view.lines.length, with_sales: sales.length > 0, prep: view.prep.filter((p) => p.full > 0 || p.partial > 0).length });
      // Saved as a real count: the draft is done with, and so are sales that were waiting for it.
      discard();
      if (pending && sales.length) setPending(null);
      setData((d) => (d ? { ...d, counts: [saved, ...d.counts].sort((a, b) => Date.parse(b.countedAt) - Date.parse(a.countedAt)) } : d));
      setView({ kind: 'home', openId: saved.id });
    } catch (e) {
      setView({ ...view, error: e instanceof Error ? e.message : "Couldn't save the count. Try again." });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const db = getSupabase();
    if (!db) return;
    await deleteCount(db, id);
    setData((d) => (d ? { ...d, counts: d.counts.filter((c) => c.id !== id) } : d));
    setView({ kind: 'home' });
  }

  if (view.kind === 'importing') {
    return (
      <InventoryImport
        onClose={() => setView({ kind: 'home' })}
        onSaved={(saved, message) => {
          setData((d) => (d ? { ...d, counts: [saved, ...d.counts].sort((a, b) => Date.parse(b.countedAt) - Date.parse(a.countedAt)) } : d));
          setView({ kind: 'home', openId: saved.id, message });
        }}
      />
    );
  }

  if (view.kind === 'counting') {
    const setLine = (id: string, patch: Partial<CountLine>) =>
      setView({ ...view, lines: view.lines.map((l) => (l.ingredientId === id ? { ...l, ...patch } : l)) });
    const setPrep = (id: string, patch: Partial<PrepCountLine>) =>
      setView({ ...view, prep: view.prep.map((p) => (p.dishId === id ? { ...p, ...patch } : p)) });
    const total = view.lines.reduce((s, l) => s + lineValue(l), 0) + view.prep.reduce((s, p) => s + prepValue(p), 0);
    return (
      <section
        aria-label="Count"
        className="flex flex-col gap-5"
        data-testid="count-sheet"
        onKeyDown={enterToNext}
        onBlur={(e) => {
          // Leaving one box for another saves too, so nothing waits on the Save button.
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) void sync();
        }}
      >
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-ink/95 py-3">
          <h2 className="font-serif text-2xl text-cream">New count</h2>
          <div className="flex flex-col items-end">
            <span className="text-lg tabular-nums text-cream">
              On hand <span data-testid="count-total">{formatMoney(total)}</span>
            </span>
            <span className={'text-xs ' + (autosave.kind === 'offline' ? 'text-bad' : 'text-muted')} data-testid="count-autosave" aria-live="polite">
              {autosaveText(autosave)}
            </span>
          </div>
        </div>
        <p className="text-sm text-muted">
          For each item, count the full cases or packs, then how much is left in the open one. {view.hasPrevious &&
            "Received is what came in between your last count and this count's date, by the dates on your invoices. Change the date and it follows; fix any that came in another way."}
        </p>

        <VoiceCount
          venueId={venueId}
          items={view.lines.map((l) => ({ id: l.ingredientId, name: l.name, category: l.category, area: l.area, packSize: l.packSize, packUnit: l.packUnit }))}
          onApply={(totals) => {
            const byItem = new Map(totals.map((t) => [t.itemId, t]));
            setView({ ...view, lines: view.lines.map((l) => (byItem.has(l.ingredientId) ? { ...l, full: byItem.get(l.ingredientId)!.full, loose: byItem.get(l.ingredientId)!.loose } : l)) });
          }}
        />

        {byArea(view.lines).map((group) => (
          <div key={group.label} className="flex flex-col gap-2">
            <h3 className="text-xs uppercase tracking-wider text-copper" data-testid="count-area">
              {group.label}
            </h3>
            <ul className="flex flex-col gap-2">
              {group.lines.map((l) => (
                <li key={l.ingredientId} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-line bg-panel p-3 sm:grid-cols-12" data-testid="count-line">
                  <div className="col-span-2 sm:col-span-4">
                    <div className="font-medium text-cream" data-testid="count-name">
                      {l.name}
                    </div>
                    <div className="text-xs text-muted">
                      {l.packSize} {UNIT_LABELS[l.packUnit]} pack · {formatMoney(l.price)}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Full packs">
                      <DecimalInput className={small} value={l.full} onValue={(full) => setLine(l.ingredientId, { full })} label={`Full packs of ${l.name}`} testId="count-full" enterNext="full" />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label={`Open (${UNIT_LABELS[l.packUnit]})`}>
                      <DecimalInput className={small} value={l.loose} onValue={(loose) => setLine(l.ingredientId, { loose })} label={`Open pack of ${l.name}, in ${UNIT_LABELS[l.packUnit]}`} testId="count-loose" enterNext="open" />
                    </Field>
                  </div>
                  {view.hasPrevious ? (
                    <div className="sm:col-span-2">
                      <Field label="Received (packs)">
                        <DecimalInput className={small} value={l.received} onValue={(received) => setLine(l.ingredientId, { received })} label={`Packs of ${l.name} received`} testId="count-received" enterNext="received" />
                      </Field>
                    </div>
                  ) : (
                    <div className="hidden sm:col-span-2 sm:block" />
                  )}
                  <div className="col-span-2 text-right text-sm tabular-nums text-cream sm:col-span-2" data-testid="count-line-value">
                    {formatAmount(onHand(l), l.packSize, l.packUnit)} · {formatMoney(lineValue(l))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}

        {view.prep.length > 0 && (
          <div className="flex flex-col gap-2" data-testid="count-prep">
            <h3 className="text-xs uppercase tracking-wider text-copper">Prep</h3>
            <p className="text-sm text-muted">
              Sauces, stocks, dressings and other sub-recipes: whole batches, then how much of the open one is left. What&apos;s in them
              counts as still on hand.
            </p>
            <ul className="flex flex-col gap-2">
              {view.prep.map((p) => (
                <li key={p.dishId} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-line bg-panel p-3 sm:grid-cols-12" data-testid="count-prep-line" data-prep={p.name}>
                  <div className="col-span-2 sm:col-span-5">
                    <div className="font-medium text-cream">{p.name}</div>
                    <div className="text-xs text-muted">
                      Makes {p.makes} · {p.cost > 0 ? `${formatMoney(p.cost)} a batch` : 'no cost yet'}
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <Field label="Full batches">
                      <div className="flex">
                        <button type="button" onClick={() => setPrep(p.dishId, { full: Math.max(0, p.full - 1) })} className="min-h-10 rounded-l-md border border-line px-3 text-cream" aria-label={`One fewer batch of ${p.name}`}>
                          −
                        </button>
                        <span className="flex min-w-10 flex-1 items-center justify-center border-y border-line bg-raised tabular-nums text-cream" data-testid="count-prep-full">
                          {p.full}
                        </span>
                        <button type="button" onClick={() => setPrep(p.dishId, { full: p.full + 1 })} className="min-h-10 rounded-r-md border border-line px-3 text-cream" aria-label={`One more batch of ${p.name}`} data-testid="count-prep-plus">
                          +
                        </button>
                      </div>
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Open one">
                      <select className={small} value={String(p.partial)} onChange={(e) => setPrep(p.dishId, { partial: Number(e.target.value) })} aria-label={`Open batch of ${p.name}`} data-testid="count-prep-partial">
                        {[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((t) => (
                          <option key={t} value={String(t)}>
                            {t === 0 ? 'None' : `${Math.round(t * 10)}/10`}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-span-2 text-right text-sm tabular-nums text-cream sm:col-span-2" data-testid="count-prep-value">
                    {formatMoney(prepValue(p))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.sales.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4">
            <h3 className="text-xs uppercase tracking-wider text-copper">Plates sold since your last count</h3>
            <p className="text-sm text-muted">From your POS product mix. Leave blank to see usage without the sales comparison.</p>
            <SalesUpload
              dishes={reportDishes}
              applyLabel={(n) => `Fill in ${n} dish${n === 1 ? '' : 'es'} sold`}
              onApply={(sold) => setView({ ...view, sales: view.sales.map((x) => ({ ...x, sold: sold[x.dishId] ?? x.sold })) })}
            />
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {view.sales.map((s) => (
                <li key={s.dishId} className="flex items-center justify-between gap-3">
                  <span className="text-sm text-cream">{s.name || 'Untitled dish'}</span>
                  <DecimalInput
                    className={small + ' w-24'}
                    value={s.sold}
                    onValue={(sold) => setView({ ...view, sales: view.sales.map((x) => (x.dishId === s.dishId ? { ...x, sold } : x)) })}
                    label={`Plates of ${s.name} sold`}
                    testId="count-sold"
                  />
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Counted on">
            <input type="date" className={inputClass} value={view.date} max={today()} onChange={(e) => {
                const date = e.target.value;
                if (!date) return setView({ ...view, date });
                // Received follows the invoices for the new date; anything typed by hand stays.
                const lines = view.date
                  ? refillReceived(view.lines, invoicedFor(view.date, counts, ready.deliveries), invoicedFor(date, counts, ready.deliveries))
                  : view.lines;
                setView({ ...view, date, lines });
              }}
              data-testid="count-date"
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Note (optional)">
              <input className={inputClass} value={view.note} maxLength={500} placeholder="e.g. Sunday close" onChange={(e) => setView({ ...view, note: e.target.value })} data-testid="count-note" />
            </Field>
          </div>
        </div>
        {view.error && <ErrorText testId="count-error">{view.error}</ErrorText>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void save()} disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="count-save">
            {saving ? 'Saving…' : 'Save count'}
          </button>
          <button
            type="button"
            onClick={() => {
              // Kept to pick up later (Discard on the Inventory page throws it away).
              void sync();
              const d: CountDraft = { date: view.date, note: view.note, lines: view.lines, prep: view.prep, sales: view.sales, hasPrevious: view.hasPrevious, changedAt: Date.now() };
              setWaiting(draftHasWork(d) ? d : null);
              setView({ kind: 'home' });
            }}
            disabled={saving}
            className="min-h-11 rounded-md border border-line px-4 text-sm text-muted"
            data-testid="count-later"
          >
            Finish later
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-xl border border-copper/40 bg-copper/5 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl text-cream">Inventory</h2>
          <p className="text-sm text-muted">
            {ingredients.length === 0
              ? 'Add ingredients first (by hand or by scanning an invoice), or bring in your last inventory from Excel, Google Sheets or a PDF.'
              : `${ingredients.length} ingredient${ingredients.length === 1 ? '' : 's'} to count, grouped by where they're kept.`}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={start}
            disabled={ingredients.length === 0}
            className={
              'min-h-11 rounded-md px-4 text-sm font-medium disabled:opacity-50 ' +
              (ingredients.length === 0 ? 'border border-line text-muted' : 'bg-copper text-ink')
            }
            data-testid="count-start"
          >
            Start a count
          </button>
          <button
            type="button"
            onClick={() => setView({ kind: 'importing' })}
            className={
              'flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium ' +
              (ingredients.length === 0 ? 'bg-copper text-ink' : 'border border-copper/60 text-cream hover:bg-copper/10')
            }
            data-testid="import-open"
          >
            <UploadIcon />
            Upload inventory
          </button>
          <p className="text-center text-xs text-muted sm:col-span-2 sm:text-right">Upload from Excel, CSV, Google Sheets, a PDF or a photo</p>
          {ingredients.length > 0 && (
            <button
              type="button"
              onClick={() => void printSheet()}
              disabled={printing === 'busy'}
              className="min-h-11 rounded-md border border-line px-4 text-sm text-cream hover:border-copper disabled:opacity-50 sm:col-span-2"
              data-testid="count-print-sheet"
            >
              {printing === 'busy' ? 'Making the sheet…' : 'Print a count sheet to count on paper'}
            </button>
          )}
          {printing === 'failed' && (
            <p className="text-sm text-bad sm:col-span-2" role="alert" data-testid="count-print-error">
              The count sheet couldn&apos;t be made. Try again.
            </p>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setAddingMonth('new')}
              className="min-h-11 rounded-md border border-line px-4 text-sm text-cream hover:border-copper sm:col-span-2"
              data-testid="inventory-add-month"
            >
              Add a past month from your sheet
            </button>
          )}
        </div>
      </section>
      {addingMonth && (
        <MonthTotalsForm
          key={addingMonth === 'new' ? 'new' : addingMonth.month}
          today={today()}
          existing={sheets}
          start={addingMonth === 'new' ? undefined : addingMonth}
          onSave={saveSheet}
          onClose={() => setAddingMonth(false)}
        />
      )}
      {waiting && (
        <section className="flex flex-col gap-3 rounded-xl border border-copper/60 bg-panel p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="count-waiting">
          <p className="text-sm text-cream">
            A count in progress for {dateText(`${waiting.date}T12:00:00`)}: {draftCounted(waiting)} of {waiting.lines.length} items counted, saved as you went.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => resume(waiting)} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink" data-testid="count-resume">
              Carry on counting
            </button>
            <button type="button" onClick={discard} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted" data-testid="count-discard">
              Discard
            </button>
          </div>
        </section>
      )}
      {view.kind === 'home' && view.message && (
        <p className="text-sm text-good" role="status" data-testid="import-done">
          {view.message}
        </p>
      )}

      {openCount && <CountReport key={openCount.id} count={openCount} counts={counts} venueName={venueName} venueId={venueId} onDelete={() => remove(openCount.id)} canChange={canEdit || !openCount.userId || openCount.userId === session?.user.id} waste={waste} deliveries={ready?.deliveries} onSaveLines={async (lines) => {
            const db = getSupabase();
            if (!db) throw new Error('Accounts are not available right now.');
            const saved = await updateCountLines(db, openCount.id, lines);
            setData((d) => (d ? { ...d, counts: d.counts.map((c) => (c.id === saved.id ? { ...c, lines: saved.lines } : c)) } : d));
            track('inventory_received_updated', { items: lines.length });
          }} />}

      <SalesByPeriod
        counts={counts}
        dishes={reportDishes}
        pending={pending}
        canChange={(c) => canEdit || !c.userId || c.userId === session?.user.id}
        onPending={setPending}
        onSaveToCount={async (countId, sales) => {
          const db = getSupabase();
          if (!db) throw new Error('Accounts are not available right now.');
          const saved = await updateCountSales(db, countId, sales);
          setData((d) => (d ? { ...d, counts: d.counts.map((c) => (c.id === countId ? { ...c, sales: saved.sales } : c)) } : d));
        }}
      />

      <FoodCostView
        counts={counts}
        dishes={dishes}
        ingredients={ingredients}
        uploads={uploads}
        waste={waste}
        sheets={sheets}
        canEdit={canEdit}
        onEditSheet={(t) => setAddingMonth(t)}
        onRemoveSheet={removeSheet}
      />

      {session && venueId && (
        <section className="rounded-xl border border-line p-5">
          <WasteLog key={venueId} userId={session.user.id} venueId={venueId} onChanged={() => setWasteVersion((n) => n + 1)} />
        </section>
      )}

      {session && venueId && (
        <section className="rounded-xl border border-line p-5">
          <UploadsHistory userId={session.user.id} venueId={venueId} />
        </section>
      )}

      {counts.length > 1 && (
        <div>
          <h3 className="text-xs uppercase tracking-wider text-copper">Past counts</h3>
          <ul className="mt-2 flex flex-col gap-1">
            {counts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setView({ kind: 'home', openId: c.id })}
                  className={'min-h-11 w-full rounded-md px-3 text-left text-sm ' + (c.id === openCount?.id ? 'bg-raised text-cream' : 'text-muted hover:text-cream')}
                  data-testid="count-history-item"
                >
                  {dateText(c.countedAt)} · {formatMoney(countValue(c.lines, c.prep).total)}
                  {c.note ? ` · ${c.note}` : ''}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
