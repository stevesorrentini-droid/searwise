/**
 * A saved count as a table, for Excel, PDF and Google Sheets. One builder makes the rows, so the
 * three downloads always agree. Pure functions, unit-tested; the files are made in the browser.
 */
import { UNIT_LABELS } from './costing';
import { CATEGORY_LABELS } from './ingredients';
import { byArea, countValue, lineValue, onHand, type FoodCount } from './inventory';
import type { XlsxSheet } from './table-files';

export interface ExportTable {
  title: string;
  /** "Test Kitchen · Counted Dec 1, 2026 · Monday close" */
  details: string[];
  header: string[];
  /** Area name rows (a single cell) between the item rows. */
  body: ExportRow[];
  total: number;
  byCategory: { label: string; value: number }[];
  /** Received is shown only when something was received. */
  withReceived: boolean;
}

export type ExportRow =
  | { kind: 'area'; label: string }
  | {
      kind: 'item';
      area: string;
      name: string;
      category: string;
      pack: string;
      full: number;
      open: number;
      unit: string;
      onHand: number;
      received: number;
      price: number;
      value: number;
    };

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** "Dec 1, 2026" in the browser's own time zone. */
export function countDateText(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** YYYY-MM-DD in the browser's own time zone, for file names. */
export function countDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function exportTable(count: FoodCount, venueName: string): ExportTable {
  const withReceived = count.lines.some((l) => l.received > 0);
  const body: ExportRow[] = [];
  for (const group of byArea(count.lines)) {
    body.push({ kind: 'area', label: group.label });
    for (const l of group.lines) {
      const packs = onHand(l);
      body.push({
        kind: 'item',
        area: group.label,
        name: l.name,
        category: CATEGORY_LABELS[l.category] ?? 'Other',
        pack: `${l.packSize} ${UNIT_LABELS[l.packUnit]}`,
        full: r4(l.full),
        open: r4(l.loose),
        unit: UNIT_LABELS[l.packUnit],
        onHand: r4(packs * l.packSize),
        received: r4(l.received),
        price: r2(l.price),
        value: r2(lineValue(l)),
      });
    }
  }
  const value = countValue(count.lines);
  const details = [venueName, `Counted ${countDateText(count.countedAt)}`, count.note].filter(Boolean);
  return {
    title: 'Inventory count',
    details,
    header: ['Area', 'Item', 'Category', 'Pack', 'Full packs', 'Open', 'Unit', 'On hand', ...(withReceived ? ['Received (packs)'] : []), 'Price per pack', 'Value'],
    body,
    total: r2(value.total),
    byCategory: value.byCategory.map((c) => ({ label: c.label, value: r2(c.value) })),
    withReceived,
  };
}

/** The item rows as plain cells, in header order. */
function itemCells(row: Extract<ExportRow, { kind: 'item' }>, withReceived: boolean): (string | number)[] {
  return [row.area, row.name, row.category, row.pack, row.full, row.open, row.unit, row.onHand, ...(withReceived ? [row.received] : []), row.price, row.value];
}

/** The count as an Excel sheet: details on top, a frozen header with filters, the total as a SUM. */
export function countSheet(table: ExportTable): XlsxSheet {
  const rows: XlsxSheet['rows'] = [[table.title], ...table.details.map((d) => [d]), []];
  const headerRow = rows.length;
  rows.push(table.header);
  const firstItem = rows.length + 1;
  for (const row of table.body) if (row.kind === 'item') rows.push(itemCells(row, table.withReceived));
  const lastItem = rows.length;
  const valueCol = String.fromCharCode(64 + table.header.length);
  const totalRow = rows.length;
  rows.push([
    'Total',
    ...Array(table.header.length - 2).fill(null),
    { formula: lastItem >= firstItem ? `SUM(${valueCol}${firstItem}:${valueCol}${lastItem})` : '0', value: table.total },
  ]);
  rows.push([]);
  for (const c of table.byCategory) rows.push(['By category', c.label, ...Array(table.header.length - 3).fill(null), c.value]);

  const n = table.header.length;
  const columns: XlsxSheet['columns'] = [
    { width: 20 },
    { width: 32 },
    { width: 18 },
    { width: 12 },
    { width: 11, format: 'number' },
    { width: 9, format: 'number' },
    { width: 8 },
    { width: 11, format: 'number' },
    ...(table.withReceived ? [{ width: 15, format: 'number' as const }] : []),
    { width: 14, format: 'money' },
    { width: 13, format: 'money' },
  ];
  return {
    name: 'Inventory count',
    columns: columns.slice(0, n),
    rows,
    boldRows: [0, headerRow, totalRow],
    headerRow,
  };
}

/** The count as tab-separated text, to paste into a new Google Sheet. */
export function countRowsForPaste(table: ExportTable): (string | number)[][] {
  const rows: (string | number)[][] = [[table.title], ...table.details.map((d) => [d]), [], table.header];
  for (const row of table.body) if (row.kind === 'item') rows.push(itemCells(row, table.withReceived));
  rows.push(['Total', ...Array(table.header.length - 2).fill(''), table.total]);
  rows.push([]);
  for (const c of table.byCategory) rows.push(['By category', c.label, ...Array(table.header.length - 3).fill(''), c.value]);
  return rows;
}

/** "Searwise count - Test Kitchen - 2026-12-01" (letters, digits, spaces and . _ - only). */
export function exportFileName(count: FoodCount, venueName: string): string {
  const venue = venueName.normalize('NFKD').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return ['Searwise count', venue, countDay(count.countedAt)].filter(Boolean).join(' - ');
}

/** "$1,234.50" for the PDF. */
export function money(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

/** 2.5 -> "2.5", 3 -> "3", 0 -> "0": counts as a cook writes them. */
export function qty(n: number): string {
  return String(Math.round(n * 100) / 100);
}
