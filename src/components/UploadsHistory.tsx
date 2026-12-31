'use client';

import { useEffect, useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney } from '@/lib/costing';
import { getSupabase } from '@/lib/supabase';
import {
  deleteUpload,
  groupUploads,
  HISTORY_GRAINS,
  dayOf,
  listUploads,
  setInvoiceDate,
  invoiceDateLabel,
  uploadDates,
  uploadedLabel,
  uploadName,
  INVOICE_DATE_FIXED_EVENT,
  UPLOADS_CHANGED_EVENT,
  type HistoryGrain,
  type UploadKind,
  type UploadRecord,
} from '@/lib/upload-history';
import { uploadsReport } from '@/lib/uploads-report';
import { download, toExcel, toPdf } from '@/lib/export-files';
import { useCanEdit, useVenue } from './VenueProvider';

function Download({ build }: { build: () => ReturnType<typeof uploadsReport> }) {
  const [busy, setBusy] = useState(false);
  const go = async (format: 'xlsx' | 'pdf') => {
    setBusy(true);
    try {
      const report = build();
      download(format === 'xlsx' ? await toExcel(report) : await toPdf(report), `${report.fileName}.${format}`);
      track('uploads_exported', { format });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="uploads-download">
      <span className="text-muted">Download every period, invoice and sales report with its $ total:</span>
      <button type="button" disabled={busy} onClick={() => void go('xlsx')} className="min-h-9 rounded-md border border-line px-3 text-cream hover:border-copper" data-testid="export-uploads-xlsx">
        Excel
      </button>
      <button type="button" disabled={busy} onClick={() => void go('pdf')} className="min-h-9 rounded-md border border-line px-3 text-cream hover:border-copper" data-testid="export-uploads-pdf">
        PDF
      </button>
    </div>
  );
}


type Show = 'all' | UploadKind;
const SHOWS: { key: Show; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'invoice', label: 'Invoices' },
  { key: 'sales', label: 'Sales reports' },
];
const PAGE = 12;

/**
 * Invoices & sales: every invoice saved and every sales report used at this venue, by week, month,
 * quarter or year, with what each one cost or brought in. `reload` goes up when something new was
 * filed elsewhere on the page.
 */
export default function UploadsHistory({ userId, venueId, reload = 0 }: { userId: string; venueId: string; reload?: number }) {
  const canEdit = useCanEdit();
  const venueName = useVenue().venue?.name ?? '';
  const [uploads, setUploads] = useState<UploadRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grain, setGrain] = useState<HistoryGrain>('month');
  const [show, setShow] = useState<Show>('all');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  // Something new filed elsewhere on the page (an invoice saved, a sales report used): load again.
  const [filed, setFiled] = useState(0);
  useEffect(() => {
    const again = () => setFiled((n) => n + 1);
    window.addEventListener(UPLOADS_CHANGED_EVENT, again);
    return () => window.removeEventListener(UPLOADS_CHANGED_EVENT, again);
  }, []);

  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    listUploads(db, venueId)
      .then((list) => {
        if (cancelled) return;
        setUploads(list);
        setError(null);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load them.'));
    return () => {
      cancelled = true;
    };
  }, [venueId, reload, filed]);

  useEffect(() => {
    if (uploads) track('uploads_opened', { uploads: uploads.length });
    // Once per load of the tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploads === null]);

  const visible = useMemo(() => (uploads ?? []).filter((u) => show === 'all' || u.kind === show), [uploads, show]);
  const buckets = useMemo(() => groupUploads(visible, grain), [visible, grain]);

  function pick(next: { grain?: HistoryGrain; show?: Show }) {
    const g = next.grain ?? grain;
    const s = next.show ?? show;
    setGrain(g);
    setShow(s);
    setShown(PAGE);
    track('uploads_view_changed', { grain: g, show: s });
  }

  async function remove(u: UploadRecord) {
    const db = getSupabase();
    if (!db) return;
    setDeleting(u.id);
    try {
      await deleteUpload(db, u.id);
      setUploads((prev) => (prev ?? []).filter((x) => x.id !== u.id));
      track('upload_deleted', { kind: u.kind });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete it.');
    } finally {
      setDeleting(null);
    }
  }

  const segment = (active: boolean) => 'rounded px-3 py-1.5 text-sm ' + (active ? 'bg-copper text-ink' : 'text-cream hover:text-copper');

  return (
    <div className="flex flex-col gap-4" data-testid="uploads-history">
      <div className="flex flex-col gap-1">
        <p className="font-serif text-2xl text-cream">Invoices &amp; sales</p>
        <p className="max-w-2xl text-xs text-muted">
          Every invoice you scan and every sales report you upload, filed under the date on it. Invoices show what the delivery cost; sales reports show what the
          plates sold for at your menu prices.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="View by">
          {HISTORY_GRAINS.map((g) => (
            <button key={g.key} type="button" className={segment(grain === g.key)} aria-pressed={grain === g.key} onClick={() => pick({ grain: g.key })} data-testid={`uploads-grain-${g.key}`}>
              {g.label}
            </button>
          ))}
        </div>
        <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="Show">
          {SHOWS.map((s) => (
            <button key={s.key} type="button" className={segment(show === s.key)} aria-pressed={show === s.key} onClick={() => pick({ show: s.key })} data-testid={`uploads-show-${s.key}`}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="uploads-error">
          {error}
        </p>
      )}

      {uploads === null && !error ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : uploads !== null && visible.length === 0 ? (
        <p className="rounded-xl border border-line p-4 text-sm text-muted" data-testid="uploads-empty">
          {uploads.length === 0
            ? 'Nothing here yet. Invoices you save with Scan an invoice, and sales reports you upload on Inventory, show up here by date.'
            : show === 'invoice'
              ? 'No invoices yet.'
              : 'No sales reports yet.'}
        </p>
      ) : (
        <>
          <Download build={() => uploadsReport(visible, grain, new Date(), venueName)} />
          <ul className="flex flex-col gap-3">
            {buckets.slice(0, shown).map((b) => {
              const pct = b.spent > 0 && b.sold > 0 ? b.spent / b.sold : null;
              const docs = [...b.invoices, ...b.sales].sort((x, y) => y.docDate.localeCompare(x.docDate) || y.createdAt.localeCompare(x.createdAt));
              return (
                <li key={b.key} className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="uploads-period">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-serif text-xl text-cream" data-testid="uploads-period-label">
                      {b.label}
                    </p>
                    {pct !== null && (
                      <p className="text-xs text-muted" data-testid="uploads-period-pct">
                        Purchases: {(pct * 100).toFixed(1)}% of sales
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    {show !== 'sales' && (
                      <div data-testid="uploads-period-invoices">
                        <p className="text-xs text-muted">
                          {b.invoices.length} invoice{b.invoices.length === 1 ? '' : 's'}
                        </p>
                        <p className="tabular-nums text-cream">{formatMoney(b.spent)}</p>
                      </div>
                    )}
                    {show !== 'invoice' && (
                      <div data-testid="uploads-period-sales">
                        <p className="text-xs text-muted">
                          {b.sales.length} sales report{b.sales.length === 1 ? '' : 's'}
                        </p>
                        <p className="tabular-nums text-cream">{formatMoney(b.sold)}</p>
                      </div>
                    )}
                  </div>
                  <ul className="flex flex-col divide-y divide-line border-t border-line">
                    {docs.map((u) => (
                      <li key={u.id} className="py-2" data-testid="uploads-doc">
                        <button
                          type="button"
                          className="flex w-full items-center gap-3 text-left"
                          aria-expanded={open === u.id}
                          onClick={() => setOpen(open === u.id ? null : u.id)}
                          data-testid="uploads-doc-toggle"
                        >
                          <span
                            className={'w-16 shrink-0 rounded-full border px-2 py-0.5 text-center text-[10px] uppercase tracking-wider ' + (u.kind === 'invoice' ? 'border-copper/50 text-copper' : 'border-line text-muted')}
                          >
                            {u.kind === 'invoice' ? 'Invoice' : 'Sales'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-cream" data-testid="uploads-doc-name">
                              {uploadName(u)}
                            </span>
                            <span className="block text-xs text-muted" data-testid="uploads-doc-dates">
                              {u.kind === 'invoice' ? (
                                <>
                                  Invoice date <span className="text-cream" data-testid="uploads-doc-invoice-date">{invoiceDateLabel(u)}</span>
                                </>
                              ) : (
                                <>
                                  Covers <span className="text-cream">{uploadDates(u)}</span>
                                </>
                              )}
                              {' · '}
                              {u.source === 'upload' ? 'Uploaded' : 'Saved'}{' '}
                              <span className="text-cream" data-testid="uploads-doc-uploaded">
                                {uploadedLabel(u.createdAt)}
                              </span>
                            </span>
                            <span className="block truncate text-xs text-muted">
                              {u.fileName ? `${u.fileName} · ` : ''}
                              {u.lines.length} line{u.lines.length === 1 ? '' : 's'}
                              {u.source !== 'upload' && ' · from before this tab'}
                            </span>
                          </span>
                          <span className="tabular-nums text-sm text-cream" data-testid="uploads-doc-total">
                            {formatMoney(u.total)}
                          </span>
                        </button>
                        {open === u.id && (
                          <div className="mt-2 flex flex-col gap-2 pl-0 sm:pl-[76px]">
                            <table className="w-full text-sm tabular-nums" data-testid="uploads-lines">
                              <thead>
                                <tr className="text-left text-xs text-muted">
                                  <th className="py-1 font-normal">{u.kind === 'invoice' ? 'Item' : 'Drink'}</th>
                                  <th className="py-1 text-right font-normal">{u.kind === 'invoice' ? 'Qty' : 'Sold'}</th>
                                  <th className="py-1 text-right font-normal">Each</th>
                                  <th className="py-1 text-right font-normal">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {u.lines.map((l, i) => (
                                  <tr key={i} className="border-t border-line/60">
                                    <td className="py-1 pr-2 text-cream">{l.name}</td>
                                    <td className="py-1 text-right text-muted">{Math.round(l.quantity * 100) / 100}</td>
                                    <td className="py-1 text-right text-muted">{l.price === null ? '—' : formatMoney(l.price)}</td>
                                    <td className="py-1 text-right text-cream">{l.amount === null ? '—' : formatMoney(l.amount)}</td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="border-t border-line font-medium">
                                  <td className="py-1 text-cream">Total</td>
                                  <td className="py-1 text-right text-cream">{Math.round(u.quantity * 100) / 100}</td>
                                  <td />
                                  <td className="py-1 text-right text-cream" data-testid="uploads-lines-total">
                                    {formatMoney(u.total)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                            {u.kind === 'invoice' && u.source === 'upload' && !u.invoiceDate && (
                              <p className="text-xs text-muted" data-testid="uploads-no-date-note">
                                No date was read on this invoice, so it&apos;s filed under the day it was uploaded.
                              </p>
                            )}
                            {u.source === 'deliveries' && (
                              <p className="text-xs text-muted" data-testid="uploads-earlier-note">
                                Saved before this tab existed: read from what the invoice logged as received, priced at each ingredient&apos;s cost now. The date printed on it wasn&apos;t kept then.
                              </p>
                            )}
                            {u.source === 'count' && (
                              <p className="text-xs text-muted" data-testid="uploads-earlier-note">
                                Saved before this tab existed: the plates sold on your count, for the period it closes, at today&apos;s menu prices.
                              </p>
                            )}
                            {u.kind === 'sales' && u.lines.some((l) => l.price === null) && (
                              <p className="text-xs text-muted">Dishes with no menu price when the report was used count as $0.</p>
                            )}
                            {u.kind === 'invoice' && (canEdit || u.userId === userId) && (
                              <InvoiceDateEditor
                                key={`${u.id}:${u.invoiceDate ?? ''}`}
                                upload={u}
                                onSaved={(dates) => setUploads((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...dates } : x)))}
                              />
                            )}
                            {(canEdit || u.userId === userId) && (
                              <button
                                type="button"
                                className="self-start text-xs text-muted underline hover:text-bad disabled:opacity-60"
                                disabled={deleting === u.id}
                                onClick={() => void remove(u)}
                                data-testid="uploads-doc-delete"
                              >
                                {deleting === u.id ? 'Removing…' : 'Remove from this list'}
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {buckets.length > shown && (
            <button type="button" className="self-start text-sm text-copper underline" onClick={() => setShown(shown + PAGE)} data-testid="uploads-more">
              Show older
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Change the date printed on a filed invoice; it moves to that date's week, month, quarter and year. */
function InvoiceDateEditor({ upload, onSaved }: { upload: UploadRecord; onSaved: (dates: { docDate: string; invoiceDate: string | null }) => void }) {
  const [day, setDay] = useState(upload.invoiceDate ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = day !== (upload.invoiceDate ?? '');

  async function save() {
    const db = getSupabase();
    if (!db || !changed) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await setInvoiceDate(db, upload.id, day || null));
      window.dispatchEvent(new Event(INVOICE_DATE_FIXED_EVENT));
      track('invoice_date_fixed', { cleared: day === '', earlier: upload.source !== 'upload' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the date.');
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-1" data-testid="uploads-date-editor">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 text-muted">
          {upload.invoiceDate ? 'Change the invoice date' : 'Add the invoice date'}
          <input
            type="date"
            value={day}
            max={dayOf()}
            onChange={(e) => setDay(e.target.value)}
            className="rounded-md border border-line bg-ink px-2 py-1 text-cream"
            data-testid="uploads-date-input"
          />
        </label>
        {changed && (
          <button
            type="button"
            className="rounded-md bg-copper px-3 py-1 text-sm text-ink disabled:opacity-60"
            disabled={saving}
            onClick={() => void save()}
            data-testid="uploads-date-save"
          >
            {saving ? 'Saving…' : day ? 'Save date' : 'Clear date'}
          </button>
        )}
      </div>
      {error && (
        <p className="text-xs text-bad" role="alert" data-testid="uploads-date-error">
          {error}
        </p>
      )}
    </div>
  );
}
