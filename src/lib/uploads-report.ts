/**
 * The Invoices & sales tab as a file: totals by period, then every invoice and sales report (each
 * period with its own $ subtotal), then every invoice line with its line total. Pure functions.
 */
import { col, longDate, round, usd, type Report, type ReportRow } from './export-report';
import { groupUploads, HISTORY_GRAINS, invoiceDateLabel, uploadDates, uploadedLabel, uploadName, type HistoryGrain, type UploadRecord } from './upload-history';

export function uploadsReport(uploads: UploadRecord[], grain: HistoryGrain, today = new Date(), venue = ''): Report {
  const buckets = groupUploads(uploads, grain);
  const spent = round(buckets.reduce((s, b) => s + b.spent, 0), 2);
  const sold = round(buckets.reduce((s, b) => s + b.sold, 0), 2);
  const invoices = uploads.filter((u) => u.kind === 'invoice');
  const sales = uploads.filter((u) => u.kind === 'sales');
  const grainLabel = HISTORY_GRAINS.find((g) => g.key === grain)!.label;
  const period = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' }[grain];
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const invoiceRows: ReportRow[] = buckets
    .filter((b) => b.invoices.length)
    .flatMap((b): ReportRow[] => [
      { heading: b.label },
      ...b.invoices.map((u) => [invoiceDateLabel(u), uploadedLabel(u.createdAt), uploadName(u), u.fileName || null, u.lines.length, round(u.quantity, 2), u.total]),
      { subtotal: [`${b.label} total`, null, null, null, b.invoices.reduce((s, u) => s + u.lines.length, 0), round(b.invoices.reduce((s, u) => s + u.quantity, 0), 2), b.spent] },
    ]);
  const salesRows: ReportRow[] = buckets
    .filter((b) => b.sales.length)
    .flatMap((b): ReportRow[] => [
      { heading: b.label },
      ...b.sales.map((u) => [uploadDates(u), uploadedLabel(u.createdAt), u.source === 'count' ? 'Plates sold on a count' : u.fileName || null, u.lines.length, round(u.quantity, 2), u.total]),
      { subtotal: [`${b.label} total`, null, null, b.sales.reduce((s, u) => s + u.lines.length, 0), round(b.sales.reduce((s, u) => s + u.quantity, 0), 2), b.sold] },
    ]);
  const lineRows: ReportRow[] = [...invoices]
    .sort((a, b) => b.docDate.localeCompare(a.docDate))
    .flatMap((u) => u.lines.map((l) => [invoiceDateLabel(u), uploadedLabel(u.createdAt), u.vendor || null, l.name, l.quantity, l.price, l.amount]));

  return {
    brand: 'Searwise',
    site: 'searwise.app',
    title: 'Invoices and sales',
    subtitle: [venue, `${grainLabel} · ${longDate(today.toISOString())}`].filter(Boolean).join(' · '),
    fileName: `Searwise invoices and sales - ${grain} - ${stamp}`,
    summary: [
      ['Invoices', `${invoices.length}, ${usd(spent)}`],
      ['Sales reports', `${sales.length}, ${usd(sold)}`],
      ['Purchases as % of sales', sold > 0 && spent > 0 ? `${((spent / sold) * 100).toFixed(1)}%` : '—'],
    ],
    sections: [
      {
        title: `By ${period.toLowerCase()}`,
        note: 'Invoices: what the deliveries cost. Sales: what the plates on the sales reports sold for, at their menu prices.',
        columns: [col(period, 'text', 24), col('Invoices', 'count', 9), col('Purchases $', 'money', 13), col('Sales reports', 'count', 13), col('Sales $', 'money', 13), col('Purchases % of sales', 'percent', 19)],
        rows: buckets.map((b) => [b.label, b.invoices.length, b.spent, b.sales.length, b.sold, b.sold > 0 ? round(b.spent / b.sold) : null]),
        total: buckets.length ? ['Total', invoices.length, spent, sales.length, sold, sold > 0 ? round(spent / sold) : null] : undefined,
        empty: 'No invoices or sales reports yet.',
      },
      {
        title: 'Invoices',
        note: 'Invoice date: the date printed on it. Uploaded: when it was saved in Searwise.',
        columns: [col('Invoice date', 'text', 14), col('Uploaded', 'text', 21), col('Vendor', 'text', 24), col('File', 'text', 22), col('Lines', 'count', 7), col('Units', 'units', 9), col('Total $', 'money', 13)],
        rows: invoiceRows,
        total: invoices.length ? ['Total', null, null, null, invoices.reduce((s, u) => s + u.lines.length, 0), round(invoices.reduce((s, u) => s + u.quantity, 0), 2), spent] : undefined,
        empty: 'No invoices yet.',
      },
      {
        title: 'Sales reports',
        columns: [col('Dates covered', 'text', 22), col('Uploaded', 'text', 21), col('File', 'text', 26), col('Dishes', 'count', 8), col('Sold', 'count', 9), col('Sales $', 'money', 13)],
        rows: salesRows,
        total: sales.length ? ['Total', null, null, sales.reduce((s, u) => s + u.lines.length, 0), round(sales.reduce((s, u) => s + u.quantity, 0), 2), sold] : undefined,
        empty: 'No sales reports yet.',
      },
      {
        title: 'Invoice lines',
        note: 'Every line on every invoice: quantity × price each = line total.',
        columns: [col('Invoice date', 'text', 14), col('Uploaded', 'text', 21), col('Vendor', 'text', 22), col('Item', 'text', 28), col('Qty', 'units', 7), col('Price each', 'money', 11), col('Line total $', 'money', 13)],
        rows: lineRows,
        total: lineRows.length ? ['Total', null, null, null, null, null, spent] : undefined,
        empty: 'No invoice lines yet.',
      },
    ],
  };
}
