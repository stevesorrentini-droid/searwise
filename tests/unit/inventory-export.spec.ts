import { test, expect } from '@playwright/test';
import { countPdf } from '../../src/lib/count-pdf';
import { countRowsForPaste, countSheet, exportFileName, exportTable } from '../../src/lib/inventory-export';
import type { CountLine, FoodCount } from '../../src/lib/inventory';
import { readXlsx, toTsv, writeXlsx } from '../../src/lib/table-files';

const line = (over: Partial<CountLine>): CountLine => ({
  ingredientId: 'x', name: 'x', category: 'other', area: null, packSize: 1, packUnit: 'each', price: 0, full: 0, loose: 0, received: 0, ...over,
});

const COUNT: FoodCount = {
  id: 'c1',
  countedAt: '2026-12-01T17:00:00Z',
  note: 'Monday close',
  sales: [],
  lines: [
    line({ ingredientId: 'rice', name: 'Jasmine rice', category: 'dry_goods', area: 'dry', packSize: 25, packUnit: 'lb', price: 24.5, full: 1, loose: 5 }),
    line({ ingredientId: 'chicken', name: 'Chicken breast', category: 'protein', area: 'walk_in', packSize: 40, packUnit: 'lb', price: 129.6, full: 2, loose: 20 }),
    line({ ingredientId: 'lemons', name: 'Lemons', category: 'produce', area: null, packSize: 115, packUnit: 'each', price: 42.55, full: 0, loose: 40 }),
  ],
};

test.describe('A count as a table', () => {
  test('area by area, with the total and the value by category', () => {
    const table = exportTable(COUNT, 'Zoto');
    expect(table.details).toEqual(['Zoto', 'Counted Dec 1, 2026', 'Monday close']);
    expect(table.header).toEqual(['Area', 'Item', 'Category', 'Pack', 'Full packs', 'Open', 'Unit', 'On hand', 'Price per pack', 'Value']);
    expect(table.body.map((r) => (r.kind === 'area' ? `# ${r.label}` : `${r.name} ${r.onHand} ${r.value}`))).toEqual([
      '# Walk-in cooler',
      'Chicken breast 100 324',
      '# Dry storage',
      'Jasmine rice 30 29.4',
      '# Not placed yet',
      'Lemons 40 14.8',
    ]);
    expect(table.total).toBe(368.2);
    expect(table.byCategory).toEqual([
      { label: 'Meat and poultry', value: 324 },
      { label: 'Produce', value: 14.8 },
      { label: 'Dry goods', value: 29.4 },
    ]);
    expect(table.withReceived).toBe(false);
    expect(exportTable({ ...COUNT, lines: [{ ...COUNT.lines[0], received: 2 }] }, 'Zoto').header).toContain('Received (packs)');
  });

  test('file names keep only letters, digits, spaces and . _ -', () => {
    expect(exportFileName(COUNT, 'Café Zoto #2 / St. Pete')).toBe('Searwise count - Cafe Zoto 2 St. Pete - 2026-12-01');
    expect(exportFileName(COUNT, '')).toBe('Searwise count - 2026-12-01');
  });
});

test.describe('Excel', () => {
  test('the file reads back: title, frozen header, every item, a SUM total', () => {
    const sheet = countSheet(exportTable(COUNT, 'Zoto'));
    const [read] = readXlsx(writeXlsx(sheet));
    expect(read.name).toBe('Inventory count');
    expect(read.rows[0]).toEqual(['Inventory count']);
    expect(read.rows[5]).toEqual(['Area', 'Item', 'Category', 'Pack', 'Full packs', 'Open', 'Unit', 'On hand', 'Price per pack', 'Value']);
    expect(read.rows[6]).toEqual(['Walk-in cooler', 'Chicken breast', 'Meat and poultry', '40 lb', '2', '20', 'lb', '100', '129.6', '324']);
    expect(read.rows[9].at(0)).toBe('Total');
    expect(read.rows[9].at(-1)).toBe('368.2');
    expect(sheet.rows[9].at(-1)).toEqual({ formula: 'SUM(J7:J9)', value: 368.2 });
  });

  test('text that would break the file is escaped', () => {
    const [read] = readXlsx(writeXlsx({ name: 'A/B: [test]', columns: [{ width: 10 }], rows: [['Fish & <chips> "x"\u0001']] }));
    expect(read.name).toBe('A B   test');
    expect(read.rows[0][0]).toBe('Fish & <chips> "x"');
  });
});

test.describe('Google Sheets and PDF', () => {
  test('paste rows: the same table, tab-separated', () => {
    const rows = countRowsForPaste(exportTable(COUNT, 'Zoto'));
    expect(rows[5]).toEqual(['Area', 'Item', 'Category', 'Pack', 'Full packs', 'Open', 'Unit', 'On hand', 'Price per pack', 'Value']);
    expect(rows[9]).toEqual(['Total', '', '', '', '', '', '', '', '', 368.2]);
    expect(toTsv([['a\tb', 1], ['line\nbreak', 2]])).toBe('a b\t1\nline break\t2');
  });

  test('the PDF has the venue, every item and the total', async () => {
    const blob = await countPdf(exportTable(COUNT, 'Zoto'));
    const text = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    for (const words of ['Inventory count', 'Zoto', 'Chicken breast', 'Walk-in cooler', 'Lemons', '$368.20', 'Page 1 of 1']) {
      expect(text).toContain(words);
    }
  });
});
