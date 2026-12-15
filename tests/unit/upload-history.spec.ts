import { test, expect } from '@playwright/test';
import { readXlsx } from '../../src/lib/table-files';
import { groupUploads, historyBucket, historyLabel, invoiceDateLabel, invoiceDay, invoiceUpload, salesUpload, uploadDates, uploadedLabel, uploadName, type UploadRecord } from '../../src/lib/upload-history';
import { uploadsReport } from '../../src/lib/uploads-report';
import { toExcel, toPdfBytes } from '../../src/lib/export-files';

const today = new Date(2026, 11, 14);

test.describe('The date on an invoice', () => {
  test('reads the usual ways a date is printed', () => {
    expect(invoiceDay('2026-11-30', today)).toBe('2026-11-30');
    expect(invoiceDay('11/30/2026', today)).toBe('2026-11-30');
    expect(invoiceDay('Invoice date: 11/3/26', today)).toBe('2026-11-03');
    expect(invoiceDay('Nov 30, 2026', today)).toBe('2026-11-30');
    expect(invoiceDay('November 3rd, 2026', today)).toBe('2026-11-03');
    expect(invoiceDay('30 Nov 2026', today)).toBe('2026-11-30');
  });

  test('nothing for no date, an impossible date or a future one', () => {
    expect(invoiceDay('', today)).toBe('');
    expect(invoiceDay('INV-20431', today)).toBe('');
    expect(invoiceDay('02/30/2026', today)).toBe('');
    expect(invoiceDay('01/15/2027', today)).toBe('');
  });
});

test.describe('What is kept', () => {
  test('an invoice: each line quantity × price, and the total; filed under its date', () => {
    const u = invoiceUpload(
      { vendor: "Southern Glazer's", invoiceDate: '11/28/2026' },
      [
        { name: 'Buffalo Trace', quantity: 12, cost: 27.75 },
        { name: 'Campari', quantity: 6, cost: 31.5 },
        { name: 'Mystery', quantity: null, cost: 10 },
      ],
      'invoice.pdf',
      today,
    );
    expect(u.docDate).toBe('2026-11-28');
    expect(u.invoiceDate).toBe('2026-11-28'); // the printed date, kept on its own
    expect(u.lines.map((l) => l.amount)).toEqual([333, 189, null]); // no quantity: no line total
    expect(u.total).toBe(522);
    expect(u.quantity).toBe(18);
    expect(u.fileName).toBe('invoice.pdf');
  });

  test('an invoice with no readable date is filed under the day it was saved, with no invoice date', () => {
    const u = invoiceUpload({ vendor: '', invoiceDate: '' }, [], '', today);
    expect(u.docDate).toBe('2026-12-14');
    expect(u.invoiceDate).toBeNull();
  });

  test('a date fixed on the review (yyyy-mm-dd from the date field) is the invoice date', () => {
    expect(invoiceUpload({ vendor: '', invoiceDate: '2026-11-03' }, [], '', today).invoiceDate).toBe('2026-11-03');
  });

  test('a sales report: plates sold × menu price, biggest first, filed under its last day', () => {
    const drinks = [
      { id: 'of', name: 'Old Fashioned', price: 14 },
      { id: 'bt', name: 'Buffalo Trace', price: 9 },
      { id: 'x', name: 'No price', price: null },
    ];
    const u = salesUpload({ bt: 20, of: 60, x: 5, gone: 0 }, drinks, { from: '2026-11-15', to: '2026-11-30' }, 'pmix.xlsx', today);
    expect(u.docDate).toBe('2026-11-30');
    expect(u.dateFrom).toBe('2026-11-15');
    expect(u.lines).toEqual([
      { name: 'Old Fashioned', quantity: 60, price: 14, amount: 840 },
      { name: 'Buffalo Trace', quantity: 20, price: 9, amount: 180 },
      { name: 'No price', quantity: 5, price: null, amount: null },
    ]);
    expect(u.total).toBe(1020);
    expect(u.quantity).toBe(85);
  });

  test('a sales report with no dates is filed under today', () => {
    const u = salesUpload({ a: 1 }, [], { from: '', to: '' }, '', today);
    expect(u.docDate).toBe('2026-12-14');
    expect(u.dateFrom).toBeNull();
  });
});

const rec = (o: Partial<UploadRecord>): UploadRecord => ({
  id: Math.random().toString(36),
  kind: 'invoice',
  docDate: '2026-11-30',
  dateFrom: null,
  vendor: 'RNDC',
  fileName: '',
  total: 100,
  quantity: 1,
  lines: [{ name: 'Bottle', quantity: 1, price: 100, amount: 100 }],
  createdAt: '2026-12-01T17:00:00Z',
  userId: null,
  source: 'upload',
  invoiceDate: null,
  ...o,
});

test.describe('Weekly, monthly, quarterly, yearly', () => {
  test('the period a day falls in (weeks start Monday)', () => {
    expect(historyBucket('2026-11-30', 'week')).toBe('W2026-11-30'); // a Monday
    expect(historyBucket('2026-12-06', 'week')).toBe('W2026-11-30'); // the Sunday after
    expect(historyBucket('2027-01-01', 'week')).toBe('W2026-12-28'); // a week across the new year
    expect(historyBucket('2026-11-30', 'month')).toBe('2026-11');
    expect(historyBucket('2026-11-30', 'quarter')).toBe('2026-Q4');
    expect(historyBucket('2026-11-30', 'year')).toBe('2026');
    expect(historyLabel('W2026-11-30')).toBe('Week of Nov 30, 2026');
    expect(historyLabel('2026-Q4')).toBe('Q4 2026');
  });

  test('grouped newest first, with what was bought and what sold in each', () => {
    const uploads = [
      rec({ docDate: '2026-10-05', total: 50 }),
      rec({ docDate: '2026-11-02', total: 100 }),
      rec({ docDate: '2026-11-20', total: 200 }),
      rec({ kind: 'sales', docDate: '2026-11-30', dateFrom: '2026-11-01', total: 1000 }),
    ];
    const months = groupUploads(uploads, 'month');
    expect(months.map((b) => [b.key, b.invoices.length, b.spent, b.sales.length, b.sold])).toEqual([
      ['2026-11', 2, 300, 1, 1000],
      ['2026-10', 1, 50, 0, 0],
    ]);
    expect(months[0].invoices.map((u) => u.docDate)).toEqual(['2026-11-20', '2026-11-02']);
    expect(groupUploads(uploads, 'quarter').map((b) => [b.key, b.spent, b.sold])).toEqual([['2026-Q4', 350, 1000]]);
    expect(groupUploads(uploads, 'year').map((b) => b.key)).toEqual(['2026']);
    // Weeks sort by their Monday, across months.
    expect(groupUploads(uploads, 'week').map((b) => b.key)).toEqual(['W2026-11-30', 'W2026-11-16', 'W2026-11-02', 'W2026-10-05']);
  });

  test('names: the vendor, a sales report, or what an earlier one was read from', () => {
    expect(uploadName({ kind: 'invoice', vendor: 'RNDC', source: 'upload' })).toBe('RNDC');
    expect(uploadName({ kind: 'invoice', vendor: '', source: 'upload' })).toBe('Invoice');
    expect(uploadName({ kind: 'invoice', vendor: '', source: 'deliveries' })).toBe('Delivery');
    expect(uploadName({ kind: 'sales', vendor: '', source: 'upload' })).toBe('Sales report');
    expect(uploadName({ kind: 'sales', vendor: '', source: 'count' })).toBe('Plates sold on a count');
  });

  test('the invoice date, or why there is none; and when it was uploaded', () => {
    expect(invoiceDateLabel({ invoiceDate: '2026-11-28', source: 'upload' })).toBe('Nov 28, 2026');
    expect(invoiceDateLabel({ invoiceDate: null, source: 'upload' })).toBe('none read');
    expect(invoiceDateLabel({ invoiceDate: null, source: 'deliveries' })).toBe('not kept');
    expect(uploadedLabel('2026-12-14T19:58:00Z')).toMatch(/^Dec 14, 2026, \d{1,2}:58 (AM|PM)$/);
    expect(uploadedLabel('not a date')).toBe('');
  });

  test('dates as shown', () => {
    expect(uploadDates({ docDate: '2026-11-30', dateFrom: null })).toBe('Nov 30, 2026');
    expect(uploadDates({ docDate: '2026-11-30', dateFrom: '2026-11-15' })).toBe('Nov 15 – Nov 30, 2026');
    expect(uploadDates({ docDate: '2027-01-04', dateFrom: '2026-12-29' })).toBe('Dec 29, 2026 – Jan 4, 2027');
  });
});

test.describe('The download', () => {
  const uploads = [
    rec({ docDate: '2026-11-02', invoiceDate: '2026-11-02', vendor: 'RNDC', total: 100, lines: [{ name: 'Tito’s', quantity: 4, price: 25, amount: 100 }] }),
    rec({ docDate: '2026-11-20', vendor: 'Breakthru', total: 200, quantity: 8, lines: [{ name: 'Campari', quantity: 8, price: 25, amount: 200 }] }),
    rec({ kind: 'sales', docDate: '2026-11-30', dateFrom: '2026-11-01', total: 1000, quantity: 70, fileName: 'pmix.xlsx' }),
  ];

  test('by period, each invoice and report with its period subtotal, and every line with its line total', async () => {
    const r = uploadsReport(uploads, 'month', today);
    expect(r.sections.map((s) => s.title)).toEqual(['By month', 'Invoices', 'Sales reports', 'Invoice lines']);
    expect(r.sections[0].rows).toEqual([['Nov 2026', 2, 300, 1, 1000, 0.3]]);
    expect(r.sections[0].total).toEqual(['Total', 2, 300, 1, 1000, 0.3]);
    const up = uploadedLabel('2026-12-01T17:00:00Z');
    // Each invoice: the date printed on it (or that none was read) and when it was uploaded.
    expect(r.sections[1].columns.slice(0, 2).map((c) => c.header)).toEqual(['Invoice date', 'Uploaded']);
    expect(r.sections[1].rows).toContainEqual(['Nov 2, 2026', up, 'RNDC', null, 1, 1, 100]);
    expect(r.sections[1].rows).toContainEqual(['none read', up, 'Breakthru', null, 1, 8, 200]);
    expect(r.sections[1].rows).toContainEqual({ subtotal: ['Nov 2026 total', null, null, null, 2, 9, 300] });
    expect(r.sections[2].rows).toContainEqual(['Nov 1 – Nov 30, 2026', up, 'pmix.xlsx', 1, 70, 1000]);
    expect(r.sections[3].rows).toEqual([
      ['none read', up, 'Breakthru', 'Campari', 8, 25, 200],
      ['Nov 2, 2026', up, 'RNDC', 'Tito’s', 4, 25, 100],
    ]);
    expect(r.sections[3].total).toEqual(['Total', null, null, null, null, null, 300]);
    expect(r.summary).toContainEqual(['Purchases as % of sales', '30.0%']);

    const book = readXlsx(new Uint8Array(await (await toExcel(r)).arrayBuffer()));
    expect(book.map((s) => s.name)).toEqual(['Summary', 'By month', 'Invoices', 'Sales reports', 'Invoice lines']);
    const pdf = Buffer.from(toPdfBytes(r)).toString('latin1');
    expect(pdf).toContain('Invoice lines');
    expect(pdf).toContain('$300.00');
  });

  test('weekly: one row per week', () => {
    const r = uploadsReport(uploads, 'week', today);
    expect(r.sections[0].title).toBe('By week');
    expect(r.sections[0].rows.map((x) => (x as unknown[])[0])).toEqual(['Week of Nov 30, 2026', 'Week of Nov 16, 2026', 'Week of Nov 2, 2026']);
  });
});
