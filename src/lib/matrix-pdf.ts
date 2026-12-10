import { ALLERGEN_LABELS, ALLERGENS } from './allergens';
import { MATRIX_FOOTER, markSymbol, type MatrixTable } from './matrix-export';

/**
 * The food matrix as a printable PDF (letter, landscape): a row per checked dish with its
 * description, a column per allergen, and the front-of-house note. Helvetica has no ● or ○, so
 * the PDF draws them as filled and open circles.
 */
export async function matrixPdf(table: MatrixTable, venueName: string, now = new Date()): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const left = 32;
  const copper: [number, number, number] = [184, 115, 51];
  const dateText = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`Food matrix${venueName ? ` · ${venueName}` : ''}`, left, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80);
  doc.text(`Printed ${dateText}   Filled circle: contains.   Open circle: can be left off on request.   Blank: not in it.`, left, 58);
  doc.setTextColor(0);

  const allergenCols = ALLERGENS.length;
  const head = [['Dish', ...ALLERGENS.map((a) => ALLERGEN_LABELS[a]), 'Front-of-house note']];
  const body = table.rows.map((r) => [
    { content: r.description ? `${r.name}\n${r.description}` : r.name, styles: {} },
    // The symbol is drawn in didDrawCell; the text keeps the cell's meaning if the PDF is read aloud.
    ...ALLERGENS.map((a) => (r.marks[a] === 'contains' ? 'Yes' : r.marks[a] === 'removable' ? 'Off' : '')),
    r.note,
  ]);

  autoTable(doc, {
    startY: 70,
    head,
    body,
    theme: 'grid',
    margin: { left, right: left, bottom: 46 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, lineColor: [200, 194, 184], lineWidth: 0.5, valign: 'middle' },
    headStyles: { fillColor: copper, textColor: 255, fontStyle: 'bold', fontSize: 7.5, halign: 'center', cellPadding: 3 },
    columnStyles: {
      0: { cellWidth: 170, halign: 'left' },
      ...Object.fromEntries(Array.from({ length: allergenCols }, (_, i) => [i + 1, { cellWidth: 44, halign: 'center' as const, textColor: [255, 255, 255] as [number, number, number] }])),
      [allergenCols + 1]: { halign: 'left' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && (data.column.index === 0 || data.column.index === allergenCols + 1)) data.cell.styles.halign = 'left';
      if (data.section === 'body' && data.column.index === 0) {
        data.cell.styles.fontStyle = 'normal';
      }
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index < 1 || data.column.index > allergenCols) return;
      const row = table.rows[data.row.index];
      const mark = row?.marks[ALLERGENS[data.column.index - 1]];
      const symbol = markSymbol(mark);
      if (!symbol) return;
      const cx = data.cell.x + data.cell.width / 2;
      const cy = data.cell.y + data.cell.height / 2;
      doc.setDrawColor(30);
      doc.setLineWidth(1.2);
      if (mark === 'contains') {
        doc.setFillColor(30, 30, 30);
        doc.circle(cx, cy, 4.5, 'FD');
      } else {
        doc.circle(cx, cy, 4.5, 'S');
      }
    },
  });

  if (table.rows.length === 0) {
    doc.setFontSize(11);
    doc.text('No dishes checked yet. Check each dish on the Food matrix tab, then print again.', left, 110);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    const h = doc.internal.pageSize.getHeight();
    const w = doc.internal.pageSize.getWidth();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(90);
    doc.text(doc.splitTextToSize(MATRIX_FOOTER, w - left * 2 - 80), left, h - 28);
    doc.text(`Page ${p} of ${pages}`, w - left, h - 28, { align: 'right' });
  }
  return doc.output('blob');
}
