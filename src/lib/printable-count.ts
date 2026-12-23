/**
 * A blank count sheet to print and fill in by hand: every ingredient on the price list, area by area
 * in walking order like the count screen, then the prep (sub-recipes with a batch size), with empty
 * boxes for Full and Open. No costs on it, so it can go to anyone counting. The sheet is plain data so
 * it's unit-tested; the PDF is drawn from it in the browser when someone downloads. (Ported from
 * Shakewise's printable count sheet.)
 */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { UNIT_LABELS } from './costing';
import { AREA_LABELS, AREAS, CATEGORY_LABELS, type Ingredient } from './ingredients';
import type { PrepCountLine } from './inventory';
import { pdfText } from './export-files';

export interface PrintRow {
  name: string;
  /** "36 lb pack · Dairy", "Makes 1.5 gal". */
  detail: string;
  /** How the open one is written down: in the pack's unit ("lb", "each"), or tenths of a batch. */
  open: string;
  /** Par, when one is set, as a reminder of what should be on hand. */
  par: string;
}

export interface PrintSection {
  heading: string;
  rows: PrintRow[];
}

export interface PrintableCount {
  venue: string;
  sections: PrintSection[];
  rows: number;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** The sheet: each storage area in walking order (unplaced ones last), A to Z, then the prep. Empty sections are left off. */
export function printableCount(ingredients: Ingredient[], prep: Pick<PrepCountLine, 'name' | 'makes'>[] = [], venue = ''): PrintableCount {
  const row = (i: Ingredient): PrintRow => ({
    name: i.name.trim() || 'Untitled',
    detail: `${i.pack_size} ${UNIT_LABELS[i.pack_unit]} pack · ${CATEGORY_LABELS[i.category]}`,
    open: UNIT_LABELS[i.pack_unit],
    par: i.par != null && i.par > 0 ? String(i.par) : '',
  });
  const placed = (i: Ingredient) => Boolean(i.area && AREAS.includes(i.area));
  const sections: PrintSection[] = [
    ...AREAS.map((area) => ({ heading: AREA_LABELS[area], rows: ingredients.filter((i) => i.area === area).sort(byName).map(row) })),
    { heading: 'Not placed yet', rows: ingredients.filter((i) => !placed(i)).sort(byName).map(row) },
  ].filter((s) => s.rows.length > 0);
  if (prep.length) {
    sections.push({
      heading: 'Prep',
      rows: [...prep].sort(byName).map((p) => ({ name: p.name.trim() || 'Untitled', detail: `Makes ${p.makes}`, open: 'tenths', par: '' })),
    });
  }
  return { venue: venue.trim(), sections, rows: sections.reduce((n, s) => n + s.rows.length, 0) };
}

export function printableFileName(sheet: PrintableCount, on: Date = new Date()): string {
  const slug = sheet.venue
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const day = `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
  return `${slug ? `${slug}-` : ''}count-sheet-${day}`;
}

const INK: [number, number, number] = [30, 27, 22];
const MUTED: [number, number, number] = [110, 102, 90];
const COPPER: [number, number, number] = [184, 115, 51];
const RULE: [number, number, number] = [200, 192, 178];

/** The PDF: letter, portrait, a header to fill in, then a table per section with tall rows for handwriting. */
export function printableCountPdfBytes(sheet: PrintableCount, printedOn: Date = new Date()): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const width = pageWidth - margin * 2;
  const printed = printedOn.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...COPPER);
  doc.text('SEARWISE · COUNT SHEET', margin, margin);
  doc.setTextColor(...MUTED);
  doc.text(pdfText(`Printed ${printed}`), margin + width, margin, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text(pdfText(sheet.venue ? `${sheet.venue} count` : 'Inventory count'), margin, margin + 30);

  // Blanks for the date and who counted.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  let y = margin + 58;
  const blank = (label: string, x: number, w: number) => {
    doc.setTextColor(...INK);
    doc.text(label, x, y);
    doc.setDrawColor(...RULE);
    doc.line(x + doc.getTextWidth(label) + 6, y + 2, x + w, y + 2);
  };
  blank('Date', margin, 170);
  blank('Counted by', margin + 190, width - 190);
  y += 18;
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  const help =
    'Full: whole packs (cases, bags, tubs). Open: how much of the open pack is left, in the unit shown (lb, each). ' +
    'Prep: whole batches, then tenths of the open one (.5 is half). Done? Type it in with Start a count, or photograph it for Upload inventory and type the prep.';
  const helpLines = doc.splitTextToSize(pdfText(help), width) as string[];
  doc.text(helpLines, margin, y);
  y += helpLines.length * 11 + 6;

  for (const section of sheet.sections) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, top: margin, bottom: margin + 14 },
      head: [[pdfText(section.heading), 'Par', 'Full', 'Open', 'Notes']],
      body: section.rows.map((r) => [`${pdfText(r.name)}\n${pdfText(r.detail)}`, r.par, '', pdfText(r.open), '']),
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 10, textColor: INK, lineColor: RULE, lineWidth: 0.5, cellPadding: { top: 5, bottom: 5, left: 5, right: 5 }, minCellHeight: 30, valign: 'middle' },
      headStyles: { fillColor: [244, 239, 230], textColor: INK, fontStyle: 'bold', fontSize: 10, minCellHeight: 18 },
      columnStyles: {
        0: { cellWidth: width - 36 - 64 - 64 - 110 },
        1: { cellWidth: 36, halign: 'center', textColor: MUTED },
        2: { cellWidth: 64 },
        3: { cellWidth: 64, halign: 'right', valign: 'bottom', textColor: [190, 182, 168], fontSize: 7 },
        4: { cellWidth: 110 },
      },
      didDrawCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 0) return;
        const [name, detail] = (data.cell.raw as string).split('\n');
        if (!detail) return;
        // Redraw the cell's text: the name in ink, the details muted beneath it.
        const { x, y: top, width: w, height: h } = data.cell;
        doc.setFillColor(255, 255, 255);
        doc.rect(x + 1, top + 1, w - 2, h - 2, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(name, w - 10)[0] as string, x + 5, top + h / 2 - 2);
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(doc.splitTextToSize(detail, w - 10)[0] as string, x + 5, top + h / 2 + 9);
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }

  if (sheet.rows === 0) {
    doc.setFontSize(11);
    doc.setTextColor(...MUTED);
    doc.text('Add ingredients to your price list and they show up here.', margin, y + 10);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const h = doc.internal.pageSize.getHeight();
    doc.text(pdfText(sheet.venue ? `${sheet.venue} · count sheet` : 'Count sheet'), margin, h - margin + 10);
    doc.text(`Page ${p} of ${pages}`, margin + width, h - margin + 10, { align: 'right' });
  }
  return doc.output('arraybuffer');
}
