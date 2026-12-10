'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { countRowsForPaste, countSheet, exportFileName, exportTable } from '@/lib/inventory-export';
import type { FoodCount } from '@/lib/inventory';
import { toCsv, toTsv, writeXlsx } from '@/lib/table-files';
import { ErrorText } from './ui';

/** Saves a file the browser made, under a name. */
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Download a saved count as Excel or PDF, or copy it into a new Google Sheet. */
export default function CountExport({ count, venueName }: { count: FoodCount; venueName: string }) {
  const [busy, setBusy] = useState<'pdf' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const name = exportFileName(count, venueName);

  function excel() {
    setError('');
    setMessage('');
    const bytes = writeXlsx(countSheet(exportTable(count, venueName)));
    download(new Blob([bytes as BlobPart], { type: XLSX_TYPE }), `${name}.xlsx`);
    track('inventory_exported', { format: 'excel' });
  }

  async function pdf() {
    setError('');
    setMessage('');
    setBusy('pdf');
    try {
      const { countPdf } = await import('@/lib/count-pdf');
      download(await countPdf(exportTable(count, venueName)), `${name}.pdf`);
      track('inventory_exported', { format: 'pdf' });
    } catch {
      setError("Couldn't make the PDF. Try again, or download Excel.");
    } finally {
      setBusy(null);
    }
  }

  async function sheets() {
    setError('');
    setMessage('');
    const rows = countRowsForPaste(exportTable(count, venueName));
    // Opened right away, in the click, so the browser doesn't block it as a pop-up.
    const tab = window.open('https://sheets.new', '_blank');
    if (tab) tab.opener = null;
    try {
      await navigator.clipboard.writeText(toTsv(rows));
      setMessage(
        `Copied ${rows.length} rows. ${tab ? 'A new Google Sheet is opening:' : 'Open a new Google Sheet (sheets.new),'} click cell A1 and paste (Ctrl+V, or ⌘V on a Mac).`,
      );
    } catch {
      // No clipboard (an older browser, or permission denied): a CSV that Sheets imports instead.
      download(new Blob([toCsv(rows)], { type: 'text/csv' }), `${name}.csv`);
      setMessage('Downloaded a CSV. In the new Google Sheet, choose File › Import › Upload and pick it.');
    }
    track('inventory_exported', { format: 'google_sheets' });
  }

  const button = 'min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper disabled:opacity-60';
  return (
    <div className="flex flex-col gap-2" data-testid="count-export">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wider text-copper">Download</span>
        <button type="button" className={button} onClick={excel} data-testid="export-excel">
          Excel
        </button>
        <button type="button" className={button} onClick={() => void pdf()} disabled={busy === 'pdf'} data-testid="export-pdf">
          {busy === 'pdf' ? 'Making PDF…' : 'PDF'}
        </button>
        <button type="button" className={button} onClick={() => void sheets()} data-testid="export-sheets">
          Google Sheets
        </button>
      </div>
      {message && (
        <p className="text-sm text-muted" role="status" data-testid="export-message">
          {message}
        </p>
      )}
      {error && <ErrorText testId="export-error">{error}</ErrorText>}
    </div>
  );
}
