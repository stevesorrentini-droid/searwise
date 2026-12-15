'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { SISTER } from '@/lib/app-switch';
import { combineReports, type ReportPart } from '@/lib/combined-report';
import { reportRowsForPaste, type Report } from '@/lib/export-report';
import type { FoodCount } from '@/lib/inventory';
import { inventoryReport, inventoryTotals } from '@/lib/inventory-export';
import { getSupabase } from '@/lib/supabase';
import type { WasteEntry } from '@/lib/waste';
import { toCsv, toTsv } from '@/lib/table-files';
import { useAuth } from './AuthProvider';
import { useKitchen } from './KitchenProvider';
import { ErrorText } from './ui';

type Format = 'excel' | 'pdf' | 'sheets';

/**
 * Download a saved count: the whole report (the count by area, value by category, order list, and
 * from the second count on usage, variance and plates sold) as Excel or PDF, or copied into a new
 * Google Sheet. When the venue also counts its bar in Shakewise, the same in one file for both.
 */
export default function CountExport({
  count,
  previous,
  venueName,
  venueId,
  waste = [],
}: {
  count: FoodCount;
  previous: FoodCount | null;
  venueName: string;
  venueId: string | null;
  /** The venue's waste log: what was logged in this count's period comes out of the gap. */
  waste?: WasteEntry[];
}) {
  const { session } = useAuth();
  const { ingredients, dishes } = useKitchen();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // Whether this venue has bar counts in Shakewise (checked once; the button shows only then).
  const [hasBar, setHasBar] = useState<{ venueId: string; yes: boolean } | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !session) return;
    let cancelled = false;
    void (async () => {
      const { data, error: err } = await db.from('inventory_counts').select('counted_at').eq('venue_id', venueId).limit(1);
      if (!cancelled) setHasBar({ venueId, yes: !err && (data ?? []).length > 0 });
    })();
    return () => {
      cancelled = true;
    };
  }, [venueId, session]);

  const kitchen = (): Report => inventoryReport(count, previous, ingredients, dishes, venueName, waste);

  /** The bar's count closest to this one, from Shakewise, put with the kitchen's. */
  async function combined(): Promise<Report> {
    let res: Response;
    try {
      const near = encodeURIComponent(count.countedAt);
      res = await fetch(`${SISTER.url}/api/report/inventory?near=${near}`, {
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...(venueId ? { 'x-shakewise-venue': venueId } : {}) },
      });
    } catch {
      throw new Error("Couldn't reach Shakewise for the bar count. Check your connection and try again.");
    }
    const body = (await res.json().catch(() => ({}))) as Partial<ReportPart> & { error?: string };
    if (!res.ok || !body.report || !body.totals) throw new Error(body.error ?? "Couldn't load the bar count from Shakewise. Try again in a minute.");
    return combineReports({ report: body.report, totals: body.totals }, { report: kitchen(), totals: inventoryTotals(count, previous, ingredients, dishes, waste) }, venueName);
  }

  async function deliver(format: Format, both: boolean) {
    const key = `${both ? 'both' : 'kitchen'}-${format}`;
    setError('');
    setMessage('');
    // Google Sheets opens right away, in the click, so the browser doesn't block it as a pop-up.
    const tab = format === 'sheets' ? window.open('https://sheets.new', '_blank') : null;
    if (tab) tab.opener = null;
    setBusy(key);
    try {
      const report = both ? await combined() : kitchen();
      const files = await import('@/lib/export-files');
      if (format === 'excel') files.download(await files.toExcel(report), `${report.fileName}.xlsx`);
      else if (format === 'pdf') files.download(await files.toPdf(report), `${report.fileName}.pdf`);
      else {
        const rows = reportRowsForPaste(report);
        try {
          await navigator.clipboard.writeText(toTsv(rows));
          setMessage(
            `Copied ${rows.length} rows. ${tab ? 'A new Google Sheet is opening:' : 'Open a new Google Sheet (sheets.new),'} click cell A1 and paste (Ctrl+V, or ⌘V on a Mac).`,
          );
        } catch {
          // No clipboard (an older browser, or permission denied): a CSV that Sheets imports instead.
          files.download(new Blob([toCsv(rows)], { type: 'text/csv' }), `${report.fileName}.csv`);
          setMessage('Downloaded a CSV. In the new Google Sheet, choose File › Import › Upload and pick it.');
        }
      }
      track('inventory_exported', { format: format === 'sheets' ? 'google_sheets' : format, combined: both });
    } catch (e) {
      tab?.close();
      setError(e instanceof Error && both ? e.message : `Couldn't make the ${format === 'pdf' ? 'PDF' : 'file'}. Try again.`);
    } finally {
      setBusy(null);
    }
  }

  const button = 'min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper disabled:opacity-60';
  const buttons = (both: boolean) => {
    const id = (f: Format) => `export-${both ? 'both-' : ''}${f}`;
    const making = (f: Format) => busy === `${both ? 'both' : 'kitchen'}-${f}`;
    return (
      <>
        <button type="button" className={button} onClick={() => void deliver('excel', both)} disabled={busy !== null} data-testid={id('excel')}>
          {making('excel') ? 'Making Excel…' : 'Excel'}
        </button>
        <button type="button" className={button} onClick={() => void deliver('pdf', both)} disabled={busy !== null} data-testid={id('pdf')}>
          {making('pdf') ? 'Making PDF…' : 'PDF'}
        </button>
        <button type="button" className={button} onClick={() => void deliver('sheets', both)} disabled={busy !== null} data-testid={id('sheets')}>
          Google Sheets
        </button>
      </>
    );
  };

  return (
    <div className="flex flex-col gap-2" data-testid="count-export">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wider text-copper">Download</span>
        {buttons(false)}
      </div>
      {hasBar?.venueId === venueId && hasBar.yes && (
        <div className="flex flex-wrap items-center gap-2" data-testid="export-both">
          <span className="text-xs uppercase tracking-wider text-copper">Bar + kitchen</span>
          {buttons(true)}
          <span className="text-xs text-muted">With your Shakewise bar count, in one file.</span>
        </div>
      )}
      {message && (
        <p className="text-sm text-muted" role="status" data-testid="export-message">
          {message}
        </p>
      )}
      {error && <ErrorText testId="export-error">{error}</ErrorText>}
    </div>
  );
}
