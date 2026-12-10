import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/**
 * Spreadsheet files without a heavy library: CSV in and out, and Excel (.xlsx) in and out.
 * An .xlsx file is a zip of XML parts (SpreadsheetML). Reading takes the cell values of every
 * sheet; writing makes one sheet with a bold header, money and number formats, and column widths.
 * No DOM needed, so the same code runs in the browser and in the unit tests.
 */

/** A sheet as text: rows of cells, empty cells as ''. Dates come out as YYYY-MM-DD. */
export type Grid = string[][];

// ---------- CSV ----------

/** Comma, semicolon (European Excel) or tab, whichever splits the first lines most evenly. */
function guessDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).filter((l) => l.trim());
  let best = ',';
  let bestScore = -1;
  for (const d of [',', ';', '\t']) {
    const counts = sample.map((l) => l.split(d).length - 1);
    if (counts.length === 0 || counts[0] === 0) continue;
    const score = counts.filter((c) => c === counts[0]).length * 10 + counts[0];
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** CSV or TSV text to a grid. Handles quotes, "" inside quotes, line breaks inside quotes and a BOM. */
export function parseCsv(input: string, delimiter?: string): Grid {
  const text = input.replace(/^﻿/, '');
  const d = delimiter ?? guessDelimiter(text);
  const rows: Grid = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === d) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim()));
}

/** A cell for CSV: quoted when it holds the delimiter, a quote or a line break. */
function csvCell(value: string | number, d: string): string {
  const s = String(value);
  return s.includes(d) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((c) => csvCell(c, ',')).join(',')).join('\r\n') + '\r\n';
}

/** Tab-separated, the way Google Sheets and Excel take a paste. */
export function toTsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

// ---------- XML helpers ----------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function encodeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Control characters are not allowed in XML 1.0, and Excel refuses the file.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

/** The attributes of one tag: <c r="A1" t="s"> -> { r: 'A1', t: 's' }. */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]] = decodeXml(m[3] ?? m[4] ?? '');
  return out;
}

/** All the text inside <t> elements (a shared or inline string may be split into styled runs). */
function textOf(xml: string): string {
  // Phonetic hints (<rPh>) repeat the text in another script; leave them out.
  const body = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += decodeXml(m[1] ?? '');
  return out;
}

// ---------- Reading .xlsx ----------

export class SpreadsheetError extends Error {}

/** "B12" -> column 1 (zero-based). */
function columnIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Built-in Excel number formats that show a date. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);

/** A custom format code that shows a date (d, m and y outside quotes and brackets), not just a time. */
function isDateFormat(code: string): boolean {
  const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').toLowerCase();
  return /[dy]/.test(bare) && !/^[hms:.\s/ap0#,]*$/.test(bare);
}

/** Excel's day number (1900 date system) to YYYY-MM-DD. */
export function excelDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

/** "0.1 + 0.2" noise from the file (0.30000000000000004) trimmed off, the way Excel shows it. */
function numberText(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return String(Math.round(n * 1e9) / 1e9);
}

export interface Sheet {
  name: string;
  rows: Grid;
}

/** Every sheet of an .xlsx file, in workbook order, as text grids. Throws SpreadsheetError on a file it can't read. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => (f.name.startsWith('xl/') && f.name.endsWith('.xml')) || f.name.endsWith('.rels') });
  } catch {
    throw new SpreadsheetError('This file is not an Excel workbook (.xlsx).');
  }
  const part = (name: string) => (files[name] ? strFromU8(files[name]) : null);
  const workbook = part('xl/workbook.xml');
  if (!workbook) throw new SpreadsheetError('This file is not an Excel workbook (.xlsx).');

  const shared: string[] = [];
  const sst = part('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(textOf(m[1] ?? ''));

  // Which cell styles show dates.
  const dateStyles = new Set<number>();
  const styles = part('xl/styles.xml');
  if (styles) {
    const custom = new Map<number, string>();
    for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) {
      const a = attrs(m[0]);
      custom.set(Number(a.numFmtId), a.formatCode ?? '');
    }
    const xfs = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
    [...xfs.matchAll(/<xf\b[^>]*>/g)].forEach((m, i) => {
      const id = Number(attrs(m[0]).numFmtId ?? 0);
      if (DATE_FORMAT_IDS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)!))) dateStyles.add(i);
    });
  }

  const rels = new Map<string, string>();
  for (const m of (part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const a = attrs(m[0]);
    rels.set(a.Id, a.Target);
  }

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (a.state === 'hidden' || a.state === 'veryHidden') continue;
    const target = rels.get(a['r:id'] ?? '') ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = part(path);
    if (!xml) continue;
    const rows: Grid = [];
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rowNumber = Number(attrs(`<row ${r[1]}>`).r ?? rows.length + 1);
      const cells: string[] = [];
      let nextCol = 0;
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ca = attrs(`<c ${c[1]}>`);
        const col = ca.r ? columnIndex(ca.r) : nextCol;
        nextCol = col + 1;
        const inner = c[2] ?? '';
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value = '';
        if (ca.t === 's') value = shared[Number(v)] ?? '';
        else if (ca.t === 'inlineStr') value = textOf(inner.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '');
        else if (ca.t === 'str' || ca.t === 'e') value = decodeXml(v ?? '');
        else if (ca.t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined) {
          value = dateStyles.has(Number(ca.s ?? -1)) && Number.isFinite(Number(v)) ? excelDate(Number(v)) : numberText(v);
        }
        cells[col] = value.trim();
      }
      // Keep blank rows where the file has them, so row numbers still mean something.
      while (rows.length < rowNumber - 1) rows.push([]);
      rows[rowNumber - 1] = Array.from(cells, (x) => x ?? '');
    }
    sheets.push({ name: a.name ?? `Sheet ${sheets.length + 1}`, rows });
  }
  if (sheets.length === 0) throw new SpreadsheetError('That workbook has no sheets with anything in them.');
  return sheets;
}

// ---------- Writing .xlsx ----------

export type CellFormat = 'text' | 'number' | 'money' | 'date';

export interface XlsxColumn {
  width: number;
  format?: CellFormat;
}

export interface XlsxSheet {
  name: string;
  columns: XlsxColumn[];
  /** Strings, numbers, or a formula with its result ({ formula: 'SUM(H2:H9)', value: 120 }). */
  rows: (string | number | null | { formula: string; value: number })[][];
  /** Rows (zero-based) shown in bold: titles, the header, totals. */
  boldRows?: number[];
  /** Zero-based header row: frozen at the top and filterable. */
  headerRow?: number;
}

function columnName(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Sheet names: 31 characters, none of []:*?/\ (Excel refuses the file otherwise). */
export function safeSheetName(name: string): string {
  return name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet1';
}

// Style index: 0 plain, 1 bold, 2 number, 3 bold number, 4 money, 5 bold money, 6 date, 7 bold date.
const FORMAT_STYLE: Record<CellFormat, number> = { text: 0, number: 2, money: 4, date: 6 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.##"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="14" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** One sheet as an .xlsx file (opens in Excel, Numbers and Google Sheets). */
export function writeXlsx(sheet: XlsxSheet): Uint8Array {
  const bold = new Set(sheet.boldRows ?? []);
  const rowsXml = sheet.rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          if (value === null || value === '') return '';
          const ref = `${columnName(c)}${r + 1}`;
          const format = sheet.columns[c]?.format ?? 'text';
          const isNumber = typeof value === 'number' || typeof value === 'object';
          const style = (isNumber ? FORMAT_STYLE[format] : 0) + (bold.has(r) ? 1 : 0);
          const s = style ? ` s="${style}"` : '';
          if (typeof value === 'object') {
            return `<c r="${ref}"${s}><f>${encodeXml(value.formula)}</f><v>${Number.isFinite(value.value) ? value.value : 0}</v></c>`;
          }
          if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${value}</v></c>` : '';
          return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${encodeXml(value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  const lastCol = columnName(Math.max(0, sheet.columns.length - 1));
  const header = sheet.headerRow;
  const pane =
    header !== undefined
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${header + 1}" topLeftCell="A${header + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : '';
  const cols = `<cols>${sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>`;
  const lastDataRow = sheet.rows.length;
  const filter = header !== undefined ? `<autoFilter ref="A${header + 1}:${lastCol}${lastDataRow}"/>` : '';
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${pane}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rowsXml}</sheetData>${filter}</worksheet>`;
  const name = encodeXml(safeSheetName(sheet.name));
  const definedName =
    header !== undefined
      ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${name.replace(/'/g, "''")}'!$A$${header + 1}:$${lastCol}$${lastDataRow}</definedName></definedNames>`
      : '';

  return zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>${definedName}</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(worksheet),
    'xl/styles.xml': strToU8(STYLES),
  });
}
