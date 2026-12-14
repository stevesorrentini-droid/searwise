/**
 * Long files read by the AI in parts (ported from Shakewise): a long sales report or inventory is
 * split into parts of rows, each part keeping its tab's name and headings, read side by side, and
 * the reads put back together. Pure functions, plus a small task runner.
 */
const SHEET_MARK = '## Sheet: ';
/** Rows the AI reads at once. Parts are read side by side, so a long list takes about as long as a short one. */
export const ROWS_PER_PART = 80;
/** Rows read per file. */
export const MAX_PART_ROWS = 2000;

/**
 * Splits a long list into parts of ROWS_PER_PART rows for the AI. Each part repeats its tab's
 * name and first row (usually the column headings), so every part knows which column is the price.
 * Returns the parts and how many rows were left out past MAX_IMPORT_ROWS.
 */
export function splitIntoParts(text: string, rowsPerPart = ROWS_PER_PART, maxRows = MAX_PART_ROWS): { parts: string[]; skippedRows: number } {
  const parts: string[] = [];
  let sheet = 'Sheet';
  let header: string | null = null;
  let current: string[] = [];
  let rowsInPart = 0;
  let rows = 0;
  let skippedRows = 0;

  const flush = () => {
    if (rowsInPart > 0) parts.push(current.join('\n'));
    current = [];
    rowsInPart = 0;
  };
  const startPart = (continued: boolean) => {
    current = [`${SHEET_MARK}${sheet}${continued ? ' (continued)' : ''}`];
    if (header !== null) current.push(header);
  };

  // Form uploads turn every line break into \r\n, so both kinds are line breaks here.
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    if (line.startsWith(SHEET_MARK)) {
      flush();
      sheet = line.slice(SHEET_MARK.length).trim() || 'Sheet';
      header = null;
      startPart(false);
      continue;
    }
    if (current.length === 0) startPart(false);
    if (header === null) {
      // A tab's first row is its headings: kept with every part, not counted as a row.
      header = line;
      current.push(line);
      continue;
    }
    if (rows >= maxRows) {
      skippedRows += 1;
      continue;
    }
    if (rowsInPart >= rowsPerPart) {
      flush();
      startPart(true);
    }
    current.push(line);
    rowsInPart += 1;
    rows += 1;
  }
  flush();
  return { parts, skippedRows };
}

/** One combined read from several parts. */
export function mergeReads(reads: unknown[]): { vendor: null; invoice_date: null; lines: unknown[] } {
  const lines: unknown[] = [];
  for (const read of reads) {
    const r = read && typeof read === 'object' ? (read as { lines?: unknown }) : {};
    if (Array.isArray(r.lines)) lines.push(...r.lines);
  }
  return { vendor: null, invoice_date: null, lines };
}

/** Runs tasks with at most `limit` at once, keeping their order. */
export async function inBatches<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/** A yyyy-mm-dd date that's real and not in the future, or ''. */
export function cleanPastDate(d: unknown, today: Date = new Date()): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const [y, m, day] = d.split('-').map(Number);
  const date = new Date(y, m - 1, day);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== day) return '';
  if (y < 2000 || date.getTime() > today.getTime()) return '';
  return d;
}
