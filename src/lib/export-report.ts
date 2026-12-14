/**
 * What goes into an exported file, before it's an Excel sheet or a PDF: a title, a short summary,
 * and titled tables with typed columns. Both file writers read the same report, so the Excel file
 * and the PDF always hold the same numbers. The same shape as Shakewise's, so a bar count and a
 * kitchen count can be put into one file (combined-report.ts). Pure functions, unit-tested.
 */

/** How a column's numbers are shown: money as $1,234.50, percents as 20.5%, units to 2 places. */
export type ColumnKind = 'text' | 'money' | 'percent' | 'units' | 'count';

export interface ReportColumn {
  header: string;
  kind: ColumnKind;
  /** Approximate width in characters (Excel). */
  width: number;
}

export type ReportCell = string | number | null;

/** A bold heading row across the table, e.g. "Spirits · Bourbon", that starts a group. */
export interface ReportHeading {
  heading: string;
}

/** A bold row that closes a group, e.g. "Walk-in cooler total" with the group's $. */
export interface ReportSubtotal {
  subtotal: ReportCell[];
}

export type ReportRow = ReportCell[] | ReportHeading | ReportSubtotal;

export const isHeading = (row: ReportRow): row is ReportHeading => !Array.isArray(row) && 'heading' in row;
export const isSubtotal = (row: ReportRow): row is ReportSubtotal => !Array.isArray(row) && 'subtotal' in row;

export interface ReportSection {
  /** Also the Excel sheet name (31 characters at most). */
  title: string;
  /** One line under the title, e.g. the period a variance covers. */
  note?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** A bold last row, e.g. totals. */
  total?: ReportCell[];
  /** Said instead of an empty table. */
  empty?: string;
}

export interface Report {
  /** Whose report: shown on top of the Summary sheet and the PDF. Default Shakewise. */
  brand?: string;
  /** The web address in the PDF's footer. Default shakewise.app. */
  site?: string;
  title: string;
  subtitle: string;
  /** Without the extension. */
  fileName: string;
  /** Label and value pairs shown at the top (and on the Summary sheet). */
  summary: [string, string][];
  sections: ReportSection[];
}

export const col = (header: string, kind: ColumnKind, width = kind === 'text' ? 16 : 12): ReportColumn => ({ header, kind, width });

export const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;
export const usd = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (f: number) => `${(f * 100).toFixed(1)}%`;

/** yyyy-mm-dd in the browser's time zone, for file names. */
export function fileDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function longDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}


/** The whole report as rows of plain cells, to paste into a new Google Sheet: summary, then each table under its title. */
export function reportRowsForPaste(report: Report): (string | number)[][] {
  const cell = (v: ReportCell) => (v === null ? '' : v);
  const rows: (string | number)[][] = [[`${report.brand ?? 'Shakewise'} · ${report.title}`]];
  if (report.subtitle) rows.push([report.subtitle]);
  rows.push([], ...report.summary.map(([k, v]) => [k, v]));
  for (const s of report.sections) {
    rows.push([], [s.title]);
    if (s.note) rows.push([s.note]);
    rows.push(s.columns.map((c) => c.header));
    if (s.rows.length === 0 && s.empty) rows.push([s.empty]);
    for (const r of s.rows) rows.push(isHeading(r) ? [r.heading] : isSubtotal(r) ? r.subtotal.map(cell) : r.map(cell));
    if (s.total) rows.push(s.total.map(cell));
  }
  return rows;
}
