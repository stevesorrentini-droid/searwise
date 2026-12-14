'use client';

import { useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { dishesForRequest, reportDay, soldByDish, cleanSalesRead, type ReportDish, type SalesReportLine } from '@/lib/sales-report';
import { getSupabase } from '@/lib/supabase';
import { fileUpload, salesUpload } from '@/lib/upload-history';
import { readXlsx, parseCsv, toCsv, SpreadsheetError } from '@/lib/table-files';
import { reportLabel } from '@/lib/sales-periods';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';
import { attachFile, prepareFile } from './InvoiceScanner';
import { ErrorText } from './ui';

type Step =
  | { kind: 'idle'; error?: string }
  | { kind: 'reading'; what: string }
  | { kind: 'review'; lines: SalesReportLine[]; from: string; to: string; fileName: string };

/** The dates a report covers, as yyyy-mm-dd ('' when none were printed on it). */
export type ReportDates = { from: string; to: string };

const field = 'min-h-9 rounded-md border border-line bg-raised px-2 py-1.5 text-sm text-cream focus:border-copper focus:outline-none';

/** A spreadsheet's tabs as one text, each marked, for the reader (long ones are read in parts). */
async function sheetText(file: File, excel: boolean): Promise<string> {
  const sheets = excel ? readXlsx(new Uint8Array(await file.arrayBuffer())) : [{ name: file.name, rows: parseCsv(await file.text()) }];
  return sheets
    .map((s) => ({ name: s.name, rows: s.rows.filter((r) => r.some((c) => String(c).trim())) }))
    .filter((s) => s.rows.length)
    .map((s) => `## Sheet: ${s.name}\n${toCsv(s.rows)}`)
    .join('\n\n');
}

/**
 * Upload the POS sales report (product mix) instead of typing plates sold (ported from Shakewise):
 * the AI reads it and matches items to your dishes, you check every match, then it's applied.
 */
export default function SalesUpload({
  dishes,
  onApply,
  applyLabel = (n) => `Use these ${n} dish${n === 1 ? '' : 'es'}`,
  intro,
}: {
  dishes: ReportDish[];
  onApply: (sold: Record<string, number>, dates: ReportDates, fileName: string) => void | Promise<void>;
  applyLabel?: (dishes: number) => string;
  intro?: string;
}) {
  const { session } = useAuth();
  const venueId = useVenue().venue?.id ?? null;
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [applying, setApplying] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function read(file: File) {
    const name = file.name.toLowerCase();
    const excel = name.endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const csv = /\.(csv|tsv|txt)$/.test(name) || file.type === 'text/csv';
    const form = new FormData();
    form.append('dishes', JSON.stringify(dishesForRequest(dishes)));
    if (venueId) form.append('venue', venueId);
    if (excel || csv) {
      setStep({ kind: 'reading', what: `Opening ${file.name}…` });
      try {
        const text = await sheetText(file, excel);
        if (!text.trim()) return setStep({ kind: 'idle', error: 'That report looks empty.' });
        form.append('text', text);
      } catch (e) {
        return setStep({ kind: 'idle', error: e instanceof SpreadsheetError ? e.message : `Couldn't open ${file.name}. Save it again as .xlsx or CSV and try that.` });
      }
    } else if (name.endsWith('.xls')) {
      return setStep({ kind: 'idle', error: 'Older Excel files (.xls) can’t be opened here. Save it as Excel Workbook (.xlsx), then upload that.' });
    } else {
      const prepared = await prepareFile(file);
      if ('error' in prepared) return setStep({ kind: 'idle', error: prepared.error });
      try {
        await attachFile(form, prepared, session?.user.id, () => setStep({ kind: 'reading', what: `Uploading ${file.name}…` }));
      } catch (e) {
        return setStep({ kind: 'idle', error: e instanceof Error ? e.message : "Couldn't upload that file. Try again." });
      }
    }
    setStep({ kind: 'reading', what: 'Reading your sales report… A long one can take a minute.' });
    track('sales_report_started', { kind: excel ? 'xlsx' : csv ? 'csv' : file.type === 'application/pdf' ? 'pdf' : 'photo' });
    try {
      const res = await fetch('/api/sales/read', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token ?? ''}` }, body: form });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown; from?: unknown; to?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that report. Try again.");
      // The server checked the matches; checking again here costs nothing.
      const lines = cleanSalesRead({ lines: body.lines }, dishes);
      if (lines.length === 0) throw new Error('No dishes found in that report. Check it shows quantities sold, or type them in.');
      const from = reportDay(body.from);
      setStep({ kind: 'review', lines, from, to: reportDay(body.to) || from, fileName: file.name });
      track('sales_report_read', { lines: lines.length, matched: lines.filter((l) => l.match).length });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so the report wasn’t read. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  if (step.kind === 'review') {
    const matched = Object.keys(soldByDish(step.lines)).length;
    const setMatch = (id: string, match: string | null) =>
      setStep({ ...step, lines: step.lines.map((l) => (l.id === id ? { ...l, match } : l)) });
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-copper/40 bg-panel p-4" data-testid="sales-review">
        <p className="text-sm text-cream" data-testid="sales-review-summary">
          {step.fileName}
          {step.from ? ` · ${reportLabel(step.from, step.to)}` : ''} · {step.lines.length} item{step.lines.length === 1 ? '' : 's'}, {matched} matched to your dishes. Check
          each one; anything left as &ldquo;Not one of my dishes&rdquo; is left out.
        </p>
        <ul className="flex flex-col gap-2">
          {step.lines.map((l) => (
            <li key={l.id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12" data-testid="sales-line">
              <span className="text-sm text-cream sm:col-span-5" data-testid="sales-line-name">
                {l.name}
                {l.note && <span className="block text-xs text-muted">{l.note}</span>}
              </span>
              <span className="text-sm tabular-nums text-muted sm:col-span-2" data-testid="sales-line-sold">
                {l.sold} sold
              </span>
              <select
                className={field + ' sm:col-span-5'}
                value={l.match ?? ''}
                onChange={(e) => setMatch(l.id, e.target.value || null)}
                aria-label={`Which dish is ${l.name}`}
                data-testid="sales-line-match"
              >
                <option value="">Not one of my dishes</option>
                {dishes.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={matched === 0 || applying}
            onClick={async () => {
              setApplying(true);
              try {
                const sold = soldByDish(step.lines);
                await onApply(sold, { from: step.from, to: step.to }, step.fileName);
                track('sales_report_applied', { dishes: matched });
                // Filed under Invoices & sales: what the plates sold for, at their menu prices.
                const db = getSupabase();
                if (db && venueId) void fileUpload(db, venueId, salesUpload(sold, dishes, { from: step.from, to: step.to }, step.fileName));
                setStep({ kind: 'idle' });
              } catch (e) {
                setStep({ kind: 'idle', error: e instanceof Error ? e.message : "Couldn't use the report. Try again." });
              } finally {
                setApplying(false);
              }
            }}
            className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-50"
            data-testid="sales-apply"
          >
            {applying ? 'Saving…' : applyLabel(matched)}
          </button>
          <button type="button" onClick={() => setStep({ kind: 'idle' })} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="sales-upload">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={step.kind === 'reading' || dishes.length === 0}
          className="min-h-11 rounded-md border border-copper/60 px-4 text-sm text-cream hover:bg-copper/10 disabled:opacity-50"
          data-testid="sales-upload-open"
        >
          Upload your POS sales report
        </button>
        <span className="text-xs text-muted">{intro ?? 'Product mix from Toast, Square or any POS: Excel, CSV, PDF or a photo.'}</span>
        <input
          ref={input}
          type="file"
          className="hidden"
          accept=".xlsx,.csv,.tsv,.txt,.pdf,image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
          data-testid="sales-file"
        />
      </div>
      {dishes.length === 0 && <p className="text-xs text-muted">Save your dishes with a menu price first, so the report has something to match.</p>}
      {step.kind === 'reading' && (
        <p className="text-sm text-cream" role="status" data-testid="sales-reading">
          {step.what}
        </p>
      )}
      {step.kind === 'idle' && step.error && <ErrorText testId="sales-error">{step.error}</ErrorText>}
    </div>
  );
}
