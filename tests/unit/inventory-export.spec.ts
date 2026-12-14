import { test, expect } from '@playwright/test';
import { closestCount, combineReports, type ReportPart } from '../../src/lib/combined-report';
import type { Dish, DishLine } from '../../src/lib/dishes';
import { toExcel, toPdfBytes } from '../../src/lib/export-files';
import { isHeading, isSubtotal, reportRowsForPaste, type Report } from '../../src/lib/export-report';
import type { Ingredient } from '../../src/lib/ingredients';
import { lineFor, type CountLine, type FoodCount } from '../../src/lib/inventory';
import { exportFileName, inventoryReport, inventoryTotals } from '../../src/lib/inventory-export';
import { readXlsx } from '../../src/lib/table-files';

// The kitchen's count as a report (Excel, PDF, Google Sheets), and the bar + kitchen file.

const ing = (id: string, name: string, over: Partial<Ingredient>): Ingredient => ({
  id, name, category: 'other', price: 0, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null, area: null, ...over,
});
const chicken = ing('ch', 'Chicken breast', { category: 'protein', price: 129.6, pack_size: 40, yield_pct: 0.92, par: 3, area: 'walk_in' });
const rice = ing('ri', 'Jasmine rice', { category: 'dry_goods', price: 24, pack_size: 25, par: 2, area: 'dry' });
const lemons = ing('le', 'Lemons', { category: 'produce', price: 42, pack_size: 115, pack_unit: 'each' });
const INGREDIENTS = [chicken, rice, lemons];
const linked = (i: Ingredient, qty: string, unit: DishLine['unit']): DishLine => ({
  id: `${i.id}-${qty}`, name: i.name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty, unit, ingredientId: i.id,
});
const roast: Dish = { id: 'rc', name: 'Roast chicken', kind: 'dish', menuPrice: '24', targetPct: '30', lines: [linked(chicken, '7', 'oz')] };
const DISHES = [roast];

const counted = (i: Ingredient, full: number, loose: number, received = 0): CountLine => ({ ...lineFor(i, received), full, loose });
// Last Monday: 2 cases + 10 lb of chicken (2.25), a bag + 12.5 lb of rice (1.5).
const PREVIOUS: FoodCount = { id: 'c1', countedAt: '2026-12-01T22:00:00Z', note: '', sales: [], lines: [counted(chicken, 2, 10), counted(rice, 1, 12.5)] };
// This Monday: a case of chicken and a bag of rice came in; 100 roast chickens sold.
const CURRENT: FoodCount = {
  id: 'c2',
  countedAt: '2026-12-08T22:00:00Z',
  note: 'Monday close',
  sales: [{ dishId: 'rc', name: 'Roast chicken', sold: 100 }],
  lines: [counted(chicken, 1, 8, 1), counted(rice, 0, 6.25, 1), counted(lemons, 0, 46)],
};

const section = (r: Report, title: string) => r.sections.find((s) => s.title === title)!;

test.describe('The kitchen report', () => {
  test('a first count: the count by area, value by category and the order list', () => {
    const r = inventoryReport(PREVIOUS, null, INGREDIENTS, DISHES, 'Zoto');
    expect(r.brand).toBe('Searwise');
    expect(r.title).toBe('Kitchen inventory');
    expect(r.fileName).toBe('Searwise count - Zoto - 2026-12-01');
    expect(r.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list']);
    const count = section(r, 'Count');
    expect(
      count.rows.map((row) => (isHeading(row) ? `# ${row.heading}` : isSubtotal(row) ? `= ${row.subtotal[0]} ${row.subtotal[8]}` : `${row[0]} ${row[5]} ${row[6]} ${row[8]}`)),
    ).toEqual(['# Walk-in cooler', 'Chicken breast 90 lb 291.6', '= Walk-in cooler total 291.6', '# Dry storage', 'Jasmine rice 37.5 lb 36', '= Dry storage total 36']);
    expect(count.total?.[8]).toBe(327.6);
    expect(section(r, 'Order list').rows).toEqual([
      ['Chicken breast', '40 lb', 2.25, 3, 1, 129.6],
      ['Jasmine rice', '25 lb', 1.5, 2, 1, 24],
    ]);
    expect(r.summary).toEqual([
      ['Count date', 'Tue, Dec 1, 2026'],
      ['On hand', '$327.60'],
      ['Items counted', '2'],
      ['Order list', '2 items, about $153.60'],
    ]);
  });

  test('the next count adds usage, variance against plates sold, and the plates sold', () => {
    const r = inventoryReport(CURRENT, PREVIOUS, INGREDIENTS, DISHES, 'Zoto');
    expect(r.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list', 'Usage and variance', 'Plates sold']);
    const usage = section(r, 'Usage and variance');
    expect(usage.note).toContain('Since Tue, Dec 1, 2026.');
    // Chicken: 90 lb + 40 received − 48 = 82 lb used; 100 × 7 oz ÷ 92% = 47.55 lb explained.
    // Rice: 37.5 + 25 − 6.25 = 56.25 lb used, no dish uses it.
    // Used $, Sales explain $ and Gap $ at the count's prices; totals on every $ column.
    expect(usage.rows.map((row) => (row as unknown[]).slice(0, 11))).toEqual([
      ['Chicken breast', 'lb', 90, 40, 48, 82, 47.5544, 34.4456, 265.68, 154.08, 111.6],
      ['Jasmine rice', 'lb', 37.5, 25, 6.25, 56.25, 0, 56.25, 54, 0, 54],
    ]);
    expect(usage.total?.slice(8, 11)).toEqual([319.68, 154.08, 165.6]);
    expect(section(r, 'Plates sold').rows).toEqual([['Roast chicken', 100, 24, 2400]]);
    expect(section(r, 'Plates sold').total).toEqual(['Total', 100, null, 2400]);
    expect(r.summary.slice(-5)).toEqual([
      ['Used since last count', '$319.68'],
      ['Sales explain', '$154.08'],
      ['Unaccounted', '$165.60 (51.8% of use)'],
      ['Sales', '$2,400.00'],
      ['Food cost', '13.3%'],
    ]);
    expect(inventoryTotals(CURRENT, PREVIOUS, INGREDIENTS, DISHES)).toEqual({
      countedAt: CURRENT.countedAt,
      previousAt: PREVIOUS.countedAt,
      onHand: 178.32,
      toOrder: 307.2,
      orderItems: 2,
      used: 319.68,
      explained: 154.08,
      unaccounted: 165.6,
    });
  });

  test('without plates sold, usage is shown and nothing is called unaccounted', () => {
    const noSales = { ...CURRENT, sales: [] };
    const totals = inventoryTotals(noSales, PREVIOUS, INGREDIENTS, DISHES);
    expect([totals.used, totals.explained, totals.unaccounted]).toEqual([319.68, null, null]);
    expect(section(inventoryReport(noSales, PREVIOUS, INGREDIENTS, DISHES), 'Usage and variance').note).toContain('No plates sold were entered');
  });

  test('file names keep only letters, digits, spaces and . _ -', () => {
    expect(exportFileName(PREVIOUS, 'Café Zoto #2 / St. Pete')).toBe('Searwise count - Cafe Zoto 2 St. Pete - 2026-12-01');
    expect(exportFileName(PREVIOUS, '')).toBe('Searwise count - 2026-12-01');
  });

  test('Google Sheets: the summary, then every table under its title', () => {
    const rows = reportRowsForPaste(inventoryReport(CURRENT, PREVIOUS, INGREDIENTS, DISHES, 'Zoto'));
    expect(rows[0]).toEqual(['Searwise · Kitchen inventory']);
    expect(rows).toContainEqual(['Usage and variance']);
    expect(rows).toContainEqual(['Item', 'Category', 'Pack', 'Full packs', 'Open', 'On hand', 'Unit', 'Price per pack', 'Value', 'Par (packs)', 'Received (packs)']);
    expect(rows).toContainEqual(['Walk-in cooler']);
  });

  test('the Excel file has a Summary sheet and one sheet per table; the PDF is a PDF', async () => {
    const report = inventoryReport(CURRENT, PREVIOUS, INGREDIENTS, DISHES, 'Zoto');
    const sheets = readXlsx(new Uint8Array(await (await toExcel(report)).arrayBuffer()));
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Count', 'Value by category', 'Order list', 'Usage and variance', 'Plates sold']);
    expect(sheets[0].rows[0]).toEqual(['Searwise · Kitchen inventory']);
    expect(Buffer.from(toPdfBytes(report)).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

test.describe('Bar and kitchen in one file', () => {
  const bar: ReportPart = {
    report: {
      title: 'Inventory',
      subtitle: '',
      fileName: 'shakewise-inventory-2026-12-08',
      summary: [],
      sections: [
        { title: 'Count', columns: [{ header: 'Bottle', kind: 'text', width: 20 }], rows: [['Tito’s']] },
        { title: 'Order list', columns: [{ header: 'Bottle', kind: 'text', width: 20 }], rows: [] },
      ],
    },
    totals: { countedAt: '2026-12-08T23:30:00Z', previousAt: '2026-12-01T23:00:00Z', onHand: 4210.5, toOrder: 380, orderItems: 6, used: 1500, explained: 1350, unaccounted: 150 },
  };

  test('an overview of both, then every bar table, then every kitchen table', () => {
    const kitchen: ReportPart = { report: inventoryReport(CURRENT, PREVIOUS, INGREDIENTS, DISHES, 'Zoto'), totals: inventoryTotals(CURRENT, PREVIOUS, INGREDIENTS, DISHES) };
    const r = combineReports(bar, kitchen, 'Zoto');
    expect(r.brand).toBe('Shakewise + Searwise');
    expect(r.title).toBe('Bar and kitchen inventory');
    expect(r.fileName).toBe('Bar and kitchen inventory - Zoto - 2026-12-08');
    expect(r.sections.map((s) => s.title)).toEqual([
      'Overview',
      'Bar · Count',
      'Bar · Order list',
      'Kitchen · Count',
      'Kitchen · Value by category',
      'Kitchen · Order list',
      'Kitchen · Usage and variance',
      'Kitchen · Plates sold',
    ]);
    expect(r.sections[0].rows).toEqual([
      ['On hand', 4210.5, 178.32, 4388.82],
      ['To order (to par)', 380, 307.2, 687.2],
      ['Used since last count', 1500, 319.68, 1819.68],
      ['Sales explain', 1350, 154.08, 1504.08],
      ['Unaccounted', 150, 165.6, 315.6],
    ]);
    expect(r.summary).toEqual([
      ['Bar count', 'Tue, Dec 8, 2026'],
      ['Kitchen count', 'Tue, Dec 8, 2026'],
      ['On hand', '$4,388.82 (bar $4,210.50, kitchen $178.32)'],
      ['Order list', '8 items, about $687.20 (bar $380.00, kitchen $307.20)'],
      ['Used since last count', 'bar $1,500.00, kitchen $319.68'],
      ['Unaccounted', '$315.60 (bar $150.00, kitchen $165.60)'],
    ]);
  });

  test('a first count on one side leaves its totals blank rather than guessing', () => {
    const kitchen: ReportPart = { report: inventoryReport(PREVIOUS, null, INGREDIENTS, DISHES), totals: inventoryTotals(PREVIOUS, null, INGREDIENTS, DISHES) };
    const r = combineReports(bar, kitchen);
    expect(r.sections[0].rows[2]).toEqual(['Used since last count', 1500, null, null]);
    expect(r.summary).toContainEqual(['Used since last count', 'bar $1,500.00, kitchen: first count']);
    expect(r.summary).toContainEqual(['Unaccounted', 'bar $150.00, kitchen: no sales entered']);
  });

  test('the other app’s count closest in time to this one is used', () => {
    const counts = [{ countedAt: '2026-12-08T23:30:00Z' }, { countedAt: '2026-12-01T23:00:00Z' }, { countedAt: '2026-11-24T23:00:00Z' }];
    expect(closestCount(counts, '2026-12-08T22:00:00Z')).toBe(counts[0]);
    expect(closestCount(counts, '2026-12-02T10:00:00Z')).toBe(counts[1]);
    expect(closestCount([], '2026-12-02T10:00:00Z')).toBeNull();
  });
});
