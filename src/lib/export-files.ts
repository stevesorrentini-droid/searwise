/**
 * Turns a Report into a file. Loaded only when someone exports, so the app stays small.
 * Excel: a Summary sheet, then one sheet per section, with real numbers in money and percent
 * formats (so totals and sorting work). PDF: one landscape report with the same content.
 */
import writeExcelFile, { type Cell, type SheetData } from 'write-excel-file/universal';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { isHeading, type ColumnKind, type Report, type ReportCell, type ReportSection } from './export-report';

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
    const body =
      section.rows.length === 0 && section.empty
        ? [[{ content: pdfText(section.empty), colSpan: section.columns.length, styles: { textColor: MUTED } }]]
        : section.rows.map((r) =>
            isHeading(r)
              ? [{ content: pdfText(r.heading), colSpan: section.columns.length, styles: { fontStyle: 'bold' as const, fillColor: [247, 243, 236] as [number, number, number] } }]
              : r.map((v, i) => pdfCell(v, section.columns[i].kind)),
          );
    autoTable(doc, {
      startY: top + 6,
      margin: { left: margin, right: margin },
      theme: 'grid',
      head: [section.columns.map((c) => pdfText(c.header))],
      body,
      foot: section.total ? [section.total.map((v, i) => pdfCell(v, section.columns[i].kind))] : undefined,
      showFoot: 'lastPage',
      styles: { font: 'helvetica', fontSize: 8.5, textColor: INK, lineColor: RULE, lineWidth: 0.5, cellPadding: 4 },
      headStyles: { fillColor: [239, 232, 219], textColor: INK, fontStyle: 'bold' },
      footStyles: { fillColor: [247, 243, 236], textColor: INK, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(numeric.map((n, i) => [i, n ? { halign: 'right' as const } : {}])),
      didParseCell: (data) => {
        // Totals and headers line up with their numbers.
        if ((data.section === 'head' || data.section === 'foot') && numeric[data.column.index]) data.cell.styles.halign = 'right';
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
