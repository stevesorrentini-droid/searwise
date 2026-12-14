/**
 * Turns a Report into a file. Loaded only when someone exports, so the app stays small.
 * Excel: a Summary sheet, then one sheet per section, with real numbers in money and percent
 * formats (so totals and sorting work). PDF: one landscape report with the same content.
 */
import writeExcelFile, { type Cell, type SheetData } from 'write-excel-file/universal';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { isHeading, isSubtotal, type ColumnKind, type Report, type ReportCell, type ReportSection } from './export-report';

const EXCEL_FORMAT: Partial<Record<ColumnKind, string>> = {
  money: '[$$-409]#,##0.00',
  percent: '0.0%',
  units: '0.00',
  count: '0',
};

const HEADER_STYLE = { fontWeight: 'bold', backgroundColor: '#EFE8DB' } as const;

/** Excel sheet names: 31 characters, none of \ / ? * [ ] : */
export function sheetName(title: string, taken: Set<string>): string {
  const base = title.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

function excelCell(value: ReportCell, kind: ColumnKind, bold = false): Cell {
  if (value === null || value === '') return null;
  if (typeof value === 'number') {
    return { value, type: Number, format: EXCEL_FORMAT[kind], ...(bold ? { fontWeight: 'bold' } : {}) };
  }
  return { value, type: String, ...(bold ? { fontWeight: 'bold' } : {}) };
}

function sectionSheet(section: ReportSection): SheetData {
  const data: SheetData = [];
  if (section.note) data.push([{ value: section.note, type: String, columnSpan: section.columns.length }]);
  data.push(
    section.columns.map((c) => ({ value: c.header, type: String, ...HEADER_STYLE, ...(c.kind === 'text' ? {} : { align: 'right' as const }) })),
  );
  if (section.rows.length === 0 && section.empty) data.push([{ value: section.empty, type: String }]);
  for (const row of section.rows) {
    if (isHeading(row)) {
      data.push([{ value: row.heading, type: String, fontWeight: 'bold', backgroundColor: '#F7F3EC', columnSpan: section.columns.length }]);
    } else if (isSubtotal(row)) {
      data.push(row.subtotal.map((v, i) => excelCell(v, section.columns[i].kind, true)));
    } else {
      data.push(row.map((v, i) => excelCell(v, section.columns[i].kind)));
    }
  }
  if (section.total) data.push(section.total.map((v, i) => excelCell(v, section.columns[i].kind, true)));
  return data;
}

/** The .xlsx file, as a Blob. */
export async function toExcel(report: Report): Promise<Blob> {
  const taken = new Set<string>();
  const summary: SheetData = [
    [{ value: `${report.brand ?? 'Shakewise'} · ${report.title}`, type: String, fontWeight: 'bold', fontSize: 14 }],
    [report.subtitle ? { value: report.subtitle, type: String } : null],
    [null],
    ...report.summary.map(([label, value]): Cell[] => [{ value: label, type: String, fontWeight: 'bold' }, { value, type: String }]),
  ];
  return writeExcelFile([
    { data: summary, sheet: sheetName('Summary', taken), columns: [{ width: 24 }, { width: 44 }] },
    ...report.sections.map((s) => ({
      data: sectionSheet(s),
      sheet: sheetName(s.title, taken),
      columns: s.columns.map((c) => ({ width: c.width })),
      stickyRowsCount: s.note ? 2 : 1,
    })),
  ]).toBlob();
}

// ---------- PDF ----------

/**
 * The PDF's built-in fonts only have Western European letters. Swap the few typographic marks we
 * use for plain ones, and drop anything else (an emoji in a drink name) instead of printing junk.
 */
export function pdfText(s: string): string {
  return s
    .replace(/[−–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[^ -~ -ÿ]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function pdfCell(value: ReportCell, kind: ColumnKind): string {
  if (value === null || value === '') return '';
  if (typeof value === 'string') return pdfText(value);
  switch (kind) {
    case 'money':
      return (value < 0 ? '-$' : '$') + Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'percent':
      return `${(value * 100).toFixed(1)}%`;
    case 'count':
      return String(Math.round(value));
    default:
      return String(Math.round(value * 100) / 100);
  }
}

const INK: [number, number, number] = [29, 26, 22];
const MUTED: [number, number, number] = [122, 114, 102];
const BRASS: [number, number, number] = [154, 123, 63];
const RULE: [number, number, number] = [231, 225, 214];

/** The PDF file, as bytes. */
export function toPdfBytes(report: Report): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const margin = 40;
  let y = margin;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...BRASS);
  doc.text((report.brand ?? 'Shakewise').toUpperCase(), margin, y);
  y += 26;
  doc.setFont('times', 'normal');
  doc.setFontSize(26);
  doc.setTextColor(...INK);
  doc.text(pdfText(report.title), margin, y);
  y += 18;
  if (report.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    doc.text(pdfText(report.subtitle), margin, y);
    y += 14;
  }

  autoTable(doc, {
    startY: y + 6,
    margin: { left: margin, right: margin },
    theme: 'plain',
    tableWidth: 360,
    styles: { font: 'helvetica', fontSize: 10, textColor: INK, cellPadding: { top: 3, bottom: 3, left: 0, right: 8 } },
    columnStyles: { 0: { textColor: MUTED, cellWidth: 140 } },
    body: report.summary.map(([k, v]) => [pdfText(k), pdfText(v)]),
  });

  for (const section of report.sections) {
    const last = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    let top = last + 26;
    // Start a section on a new page rather than leave its heading alone at the bottom.
    if (top > doc.internal.pageSize.getHeight() - 120) {
      doc.addPage();
      top = margin;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(pdfText(section.title), margin, top);
    top += 6;
    if (section.note) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      const wrapped = doc.splitTextToSize(pdfText(section.note), doc.internal.pageSize.getWidth() - margin * 2);
      doc.text(wrapped, margin, top + 10);
      top += 4 + wrapped.length * 11;
    }
    const numeric = section.columns.map((c) => c.kind !== 'text');
    // Only the $ columns the section totals (Value, Gap $), never a per-unit price like Cost each.
    const money = section.columns.map((c, i) => c.kind === 'money' && typeof section.total?.[i] === 'number');
    const SHADE: [number, number, number] = [247, 243, 236];
    const body =
      section.rows.length === 0 && section.empty
        ? [[{ content: pdfText(section.empty), colSpan: section.columns.length, styles: { textColor: MUTED } }]]
        : section.rows.map((r) =>
            isHeading(r)
              ? [{ content: pdfText(r.heading), colSpan: section.columns.length, styles: { fontStyle: 'bold' as const, fillColor: SHADE } }]
              : isSubtotal(r)
                ? r.subtotal.map((v, i) => ({ content: pdfCell(v, section.columns[i].kind), styles: { fontStyle: 'bold' as const } }))
                : r.map((v, i) => pdfCell(v, section.columns[i].kind)),
          );
    const totalRow = section.total ? section.total.map((v, i) => pdfCell(v, section.columns[i].kind)) : null;
    const options = (foot: string[][] | undefined, showFoot: 'lastPage' | 'everyPage') => ({
      startY: top + 6,
      margin: { left: margin, right: margin },
      theme: 'grid' as const,
      head: [section.columns.map((c) => pdfText(c.header))],
      body,
      foot,
      showFoot,
      rowPageBreak: 'avoid' as const,
      styles: { font: 'helvetica' as const, fontSize: 8.5, textColor: INK, lineColor: RULE, lineWidth: 0.5, cellPadding: 4 },
      headStyles: { fillColor: [239, 232, 219] as [number, number, number], textColor: INK, fontStyle: 'bold' as const },
      footStyles: { fillColor: SHADE, textColor: INK, fontStyle: 'bold' as const },
      columnStyles: Object.fromEntries(numeric.map((n, i) => [i, n ? { halign: 'right' as const } : {}])),
    });

    // A table with $ totals that runs over a page gets a "Page total" and a running total at the
    // foot of every page, so each printed page adds up on its own. A dry run on a scratch document
    // tells whether it will run over.
    let spansPages = false;
    if (totalRow && money.some(Boolean) && section.rows.length > 0) {
      const scratch = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
      autoTable(scratch, options([totalRow], 'lastPage'));
      spansPages = scratch.getNumberOfPages() > 1;
    }

    if (!spansPages) {
      autoTable(doc, {
        ...options(totalRow ? [totalRow] : undefined, 'lastPage'),
        didParseCell: (data) => {
          // Totals and headers line up with their numbers.
          if ((data.section === 'head' || data.section === 'foot') && numeric[data.column.index]) data.cell.styles.halign = 'right';
        },
      });
      continue;
    }

    const lineRows = new Set(section.rows.flatMap((r, i) => (Array.isArray(r) ? [i] : [])));
    const pageSums: number[][] = [];
    let lastRowDrawn = -1;
    const lastRow = body.length - 1;
    const summed = new Set<string>();
    autoTable(doc, {
      ...options([section.columns.map((_, i) => (i === 0 ? 'Running total' : '')), totalRow!], 'everyPage'),
      didParseCell: (data) => {
        if ((data.section === 'head' || data.section === 'foot') && numeric[data.column.index]) data.cell.styles.halign = 'right';
        if (data.section === 'foot' && data.row.index === 0) {
          data.cell.styles.fillColor = [255, 255, 255];
          data.cell.styles.fontStyle = 'normal';
        }
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        lastRowDrawn = Math.max(lastRowDrawn, data.row.index);
        const c = data.column.index;
        const key = `${data.row.index}:${c}`;
        if (!money[c] || !lineRows.has(data.row.index) || summed.has(key)) return;
        summed.add(key);
        const v = (section.rows[data.row.index] as ReportCell[])[c];
        if (typeof v !== 'number') return;
        const sums = (pageSums[data.pageNumber - 1] ??= section.columns.map(() => 0));
        sums[c] += v;
      },
      willDrawCell: (data) => {
        if (data.section !== 'foot') return;
        const page = data.pageNumber - 1;
        const isLast = lastRowDrawn >= lastRow;
        const c = data.column.index;
        const here = pageSums[page]?.[c] ?? 0;
        const soFar = pageSums.slice(0, page + 1).reduce((t, p) => t + (p?.[c] ?? 0), 0);
        if (data.row.index === 0) {
          // This page's own lines.
          data.cell.text = [c === 0 ? 'Page total' : money[c] ? pdfCell(Math.round(here * 100) / 100, 'money') : ''];
        } else if (!isLast) {
          // Everything up to and including this page; the last page shows the report's total.
          data.cell.text = [c === 0 ? 'Running total' : money[c] ? pdfCell(Math.round(soFar * 100) / 100, 'money') : ''];
        } else {
          // The foot's cells are the same on every page: put the total back.
          data.cell.text = [totalRow![c]];
        }
      },
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const h = doc.internal.pageSize.getHeight();
    doc.text(report.site ?? 'shakewise.app', margin, h - 20);
    doc.text(`Page ${p} of ${pages}`, doc.internal.pageSize.getWidth() - margin, h - 20, { align: 'right' });
  }
  return doc.output('arraybuffer');
}

export async function toPdf(report: Report): Promise<Blob> {
  return new Blob([toPdfBytes(report)], { type: 'application/pdf' });
}

/** Saves a file to the person's downloads. */
export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
