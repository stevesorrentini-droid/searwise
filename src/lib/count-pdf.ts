import { money, qty, type ExportTable } from './inventory-export';

/**
 * A count as a printable PDF (letter, landscape): the details, a table area by area, the total,
 * and the value by category. jsPDF is loaded only when someone asks for a PDF.
 */
export async function countPdf(table: ExportTable): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const left = 40;
  const copper: [number, number, number] = [184, 115, 51];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`Searwise · ${table.title}`, left, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(table.details.join('  ·  '), left, 66);
  doc.setTextColor(0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`On hand: ${money(table.total)}`, left, 86);

  const n = table.header.length;
  const numeric = new Set(table.header.map((h, i) => (['Full packs', 'Open', 'On hand', 'Received (packs)', 'Price per pack', 'Value'].includes(h) ? i : -1)).filter((i) => i >= 0));
  // The area is the section row, so the Area column is left off the PDF.
  const head = [table.header.slice(1)];
  const body = table.body.map((row) => {
    if (row.kind === 'area') {
      return [{ content: row.label, colSpan: n - 1, styles: { fontStyle: 'bold' as const, fillColor: [242, 235, 221] as [number, number, number], textColor: [60, 40, 20] as [number, number, number] } }];
    }
    return [
      row.name,
      row.category,
      row.pack,
      qty(row.full),
      qty(row.open),
      row.unit,
      qty(row.onHand),
      ...(table.withReceived ? [qty(row.received)] : []),
      money(row.price),
      money(row.value),
    ];
  });
  const columnStyles: Record<number, { halign: 'right' }> = {};
  for (const i of numeric) columnStyles[i - 1] = { halign: 'right' };

  autoTable(doc, {
    startY: 100,
    head,
    body,
    foot: [[{ content: 'Total', colSpan: n - 2, styles: { halign: 'left' } }, { content: money(table.total), styles: { halign: 'right' } }]],
    theme: 'grid',
    margin: { left, right: left, bottom: 40 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, lineColor: [220, 214, 204], lineWidth: 0.5 },
    headStyles: { fillColor: copper, textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [245, 242, 236], textColor: 0, fontStyle: 'bold' },
    columnStyles,
    showFoot: 'lastPage',
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 100;
  if (table.byCategory.length > 0) {
    autoTable(doc, {
      startY: finalY + 18,
      head: [['By category', 'Value']],
      body: table.byCategory.map((c) => [c.label, money(c.value)]),
      theme: 'grid',
      tableWidth: 260,
      margin: { left, bottom: 40 },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 4, lineColor: [220, 214, 204], lineWidth: 0.5 },
      headStyles: { fillColor: copper, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right' } },
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120);
    const h = doc.internal.pageSize.getHeight();
    const w = doc.internal.pageSize.getWidth();
    doc.text('Made with Searwise · searwise.app', left, h - 20);
    doc.text(`Page ${p} of ${pages}`, w - left, h - 20, { align: 'right' });
  }
  return doc.output('blob');
}
