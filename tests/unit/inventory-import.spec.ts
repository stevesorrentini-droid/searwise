import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import type { Ingredient } from '../../src/lib/ingredients';
import {
  areaOf,
  bestSheet,
  categoryOf,
  cleanAiRead,
  columnOf,
  countLinesFor,
  countUnitOf,
  findDate,
  findHeader,
  classifyHeader,
  monthEnd,
  sheetChoices,
  lineFromRow,
  linesFromRead,
  newItemFor,
  parseNumber,
  parsePack,
  parseSheetsLink,
  planImport,
  rowsFromGrid,
  sheetsCsvUrl,
  similarMatch,
  type ImportLine,
} from '../../src/lib/inventory-import';
import { lineValue } from '../../src/lib/inventory';
import { parseCsv, readXlsx, SpreadsheetError } from '../../src/lib/table-files';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '..', 'fixtures', name)));

const CHICKEN: Ingredient = { id: 'chicken', name: 'Chicken breast', category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 3, area: 'walk_in' };
const RICE: Ingredient = { id: 'rice', name: 'Jasmine rice', category: 'dry_goods', price: 24.5, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 2, area: 'dry' };
const LEMONS: Ingredient = { id: 'lemons', name: 'Lemons', category: 'produce', price: 42, pack_size: 115, pack_unit: 'each', yield_pct: 1, par: null, area: null };
const ROMAINE: Ingredient = { id: 'romaine', name: 'Romaine', category: 'produce', price: 29.4, pack_size: 28, pack_unit: 'lb', yield_pct: 0.8, par: null, area: 'walk_in' };
const LIST = [CHICKEN, RICE, LEMONS];

test.describe('Reading numbers, units and packs', () => {
  test('counts as cooks write them', () => {
    expect(parseNumber('2.5')).toBe(2.5);
    expect(parseNumber('$1,234.50')).toBe(1234.5);
    expect(parseNumber('1/2')).toBe(0.5);
    expect(parseNumber('1 1/2')).toBe(1.5);
    expect(parseNumber('(3)')).toBe(-3);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('—')).toBeNull();
    expect(parseNumber('two')).toBeNull();
    expect(parseNumber('1/0')).toBeNull();
  });

  test('packs: multiplied out to one pack', () => {
    expect(parsePack('4/10 LB')).toEqual({ size: 40, unit: 'lb' });
    expect(parsePack('12/1 QT')).toEqual({ size: 12, unit: 'qt' });
    expect(parsePack('6/#10')).toEqual({ size: 6, unit: 'each' });
    expect(parsePack('50#')).toEqual({ size: 50, unit: 'lb' });
    expect(parsePack('115 CT')).toEqual({ size: 115, unit: 'each' });
    expect(parsePack('15 DZ')).toEqual({ size: 180, unit: 'each' });
    expect(parsePack('6x64 oz')).toEqual({ size: 384, unit: 'oz' });
    expect(parsePack('Bottle (750 Milliliters)')).toEqual({ size: 750, unit: 'ml' });
    expect(parsePack('Bottle (750 Milliters)')).toEqual({ size: 750, unit: 'ml' });
    expect(parsePack('1.75L')).toEqual({ size: 1.75, unit: 'L' });
    expect(parsePack('case')).toBeNull();
    expect(parsePack('')).toBeNull();
  });

  test('what a line was counted in', () => {
    expect(countUnitOf('CS')).toBe('pack');
    expect(countUnitOf('bag')).toBe('pack');
    expect(countUnitOf('LB')).toBe('lb');
    expect(countUnitOf('EA')).toBe('each');
    expect(countUnitOf('dozen')).toBe('each');
    expect(countUnitOf('')).toBe('pack');
    expect(countUnitOf('flat')).toBe('pack');
  });

  test('areas and categories from section names', () => {
    expect(areaOf('WALK-IN')).toBe('walk_in');
    expect(areaOf('Walk in cooler')).toBe('walk_in');
    expect(areaOf('REACH-INS')).toBe('reach_in');
    expect(areaOf('Dry Storage')).toBe('dry');
    expect(areaOf('freezer')).toBe('freezer');
    expect(areaOf('Office')).toBeNull();
    expect(categoryOf('Meat & Poultry')).toBe('protein');
    expect(categoryOf('Shrimp 16/20')).toBe('seafood');
    expect(categoryOf('dry_goods')).toBe('dry_goods');
    expect(categoryOf('Paper')).toBeNull();
    expect(categoryOf('Liquor')).toBe('beverage');
    expect(categoryOf('Ginger')).toBe('produce');
  });

  test('dates in titles and file names', () => {
    expect(findDate('Zoto Kitchen Inventory - Nov 30, 2026')).toBe('2026-11-30');
    expect(findDate('count 11/30/26')).toBe('2026-11-30');
    expect(findDate('Inventory 2026-12-01.xlsx')).toBe('2026-12-01');
    expect(findDate('30 November 2026')).toBe('2026-11-30');
    expect(findDate('2/30/2026')).toBeNull();
    expect(findDate('Week 12')).toBeNull();
  });

  test('a month and year in a tab or file name means the end of that month', () => {
    expect(monthEnd('ZOTO WINE INV OCT 25')).toBe('2025-10-31');
    expect(monthEnd('Hand Inventory_MAR26')).toBe('2026-03-31');
    expect(monthEnd('INV FEB 24')).toBe('2024-02-29');
    expect(monthEnd('November 2026')).toBe('2026-11-30');
    expect(monthEnd('Inventory DEC 2099')).toBeNull();
    expect(monthEnd('Written 2')).toBeNull();
  });
});

test.describe('Finding the columns', () => {
  test('headers kitchens use', () => {
    expect(columnOf('Item Description')).toBe('name');
    expect(columnOf('Item #')).toBeNull();
    expect(columnOf('SUPC')).toBeNull();
    expect(columnOf('On Hand')).toBe('quantity');
    expect(columnOf('Ending Count')).toBe('quantity');
    expect(columnOf('Last Count')).toBeNull();
    expect(columnOf('UOM')).toBe('unit');
    expect(columnOf('Unit Cost')).toBe('price');
    expect(columnOf('Ext. Value')).toBe('total');
    expect(columnOf('Total Count')).toBe('quantity');
    expect(columnOf('Pack/Size')).toBe('pack');
    expect(columnOf('Storage Area')).toBe('area');
    expect(columnOf('Category')).toBe('category');
    expect(columnOf('Par')).toBe('par');
    expect(columnOf('Counted in')).toBe('unit');
  });

  test('counts are ranked: what was counted, then end of month, then any count', () => {
    expect(classifyHeader('ACTUAL TOTAL (CT)')).toEqual({ column: 'quantity', rank: 3 });
    expect(classifyHeader('EOM TOTAL')).toEqual({ column: 'quantity', rank: 2 });
    expect(classifyHeader('On Hand')).toEqual({ column: 'quantity', rank: 1 });
    expect(classifyHeader('TOTAL ON-HAND')).toEqual({ column: 'total', rank: 0 });
    expect(classifyHeader('SRT TOTAL')).toBeNull();
    expect(classifyHeader('RCVD WEEK OF 2025-10-06')).toBeNull();
    expect(classifyHeader('USAGE WEEK OF')).toBeNull();
    expect(classifyHeader('UNDER OVER')).toBeNull();
    expect(classifyHeader('COST %')).toBeNull();
    expect(classifyHeader('BTL COST')).toEqual({ column: 'price', rank: 0 });
  });

  test('the header row is found below a title', () => {
    const grid = [['Inventory Nov 30, 2026'], [], ['Item', 'Count', 'Price'], ['Lemons', '40', '0.37']];
    expect(findHeader(grid)).toMatchObject({ headerRow: 2, columns: { name: 0, quantity: 1, price: 2 } });
    expect(findHeader([['Name', 'Price'], ['x', '1']])).toBeNull();
  });
});

test.describe('An Excel inventory', () => {
  for (const file of ['inventory-nov.xlsx', 'inventory-nov-libreoffice.xlsx']) {
    test(`${file}: sections become areas, totals and hidden sheets are left out`, () => {
      const sheets = readXlsx(fixture(file));
      expect(sheets.map((s) => s.name)).toEqual(['Count']);
      // The date cell comes out as a date, not Excel's day number.
      expect(sheets[0].rows[1]).toContain('2026-11-30');
      const read = bestSheet(sheets, file)!;
      expect(read.date).toBe('2026-11-30');
      expect(read.rows.map((r) => [r.name, r.quantity, r.unit, r.area])).toEqual([
        ['Chicken Breast', 2.5, 'CS', 'WALK-IN'],
        ['Heavy Cream 40%', 1, 'CS', 'WALK-IN'],
        ['Butter, unsalted', 14, 'LB', 'WALK-IN'],
        ['Shrimp 16/20', 1.5, 'CS', 'FREEZER'],
        ['Butter unsalted', 4, 'LB', 'REACH-INS'],
        ['Jasmine Rice', 30, 'LB', 'DRY STORAGE'],
        ['Lemons', 40, 'EA', 'DRY STORAGE'],
      ]);
      expect(read.rows[0]).toMatchObject({ pack: '4/10 LB', price: 129.6, par: 3 });
    });
  }

  test('the plan: matches the price list, adds what is new, adds up the same item on two rows', () => {
    const read = bestSheet(readXlsx(fixture('inventory-nov-libreoffice.xlsx')))!;
    const lines = linesFromRead(read);
    const plan = planImport(lines, LIST);
    expect(plan.problems).toEqual({});
    expect(plan.matched).toBe(3);
    expect(plan.newItems).toBe(3);

    const added = new Map<string, Ingredient>();
    for (const t of plan.targets) if (t.input) added.set(t.key, { ...t.input, id: `new-${t.input.name}` } as Ingredient);
    expect([...added.values()].map((i) => [i.name, i.category, i.area, i.pack_size, i.pack_unit, i.price, i.par])).toEqual([
      ['Heavy Cream 40%', 'dairy', 'walk_in', 12, 'qt', 48, null],
      ['Butter, unsalted', 'dairy', 'walk_in', 36, 'lb', 111.6, null],
      ['Shrimp 16/20', 'seafood', 'freezer', 10, 'lb', 92.5, 2],
    ]);

    const counted = countLinesFor(plan.targets, added);
    const by = (name: string) => counted.find((l) => l.name === name)!;
    // 2.5 cases of 4/10 LB = 100 lb = 2 of your 40 lb cases + 20 lb.
    expect(by('Chicken breast')).toMatchObject({ ingredientId: 'chicken', full: 2, loose: 20, price: 129.6, area: 'walk_in' });
    // 14 lb in the walk-in + 4 lb on the line, of a 36 lb case.
    expect(by('Butter, unsalted')).toMatchObject({ full: 0, loose: 18, price: 111.6 });
    expect(by('Shrimp 16/20')).toMatchObject({ full: 1, loose: 5 });
    // 30 lb of a 25 lb bag, at $0.98/lb = $24.50 a bag.
    expect(by('Jasmine rice')).toMatchObject({ full: 1, loose: 5, price: 24.5 });
    // 40 each at $0.37 = $42.55 a case of 115.
    expect(by('Lemons')).toMatchObject({ full: 0, loose: 40, price: 42.55 });
    const total = counted.reduce((s, l) => s + lineValue(l), 0);
    expect(Math.round(total * 100) / 100).toBe(610.75);
  });

  test('not a workbook, or an old .xls', () => {
    expect(() => readXlsx(new TextEncoder().encode('Item,Count\nLemons,4'))).toThrow(SpreadsheetError);
    expect(() => readXlsx(fixture('inventory-old.xls'))).toThrow(SpreadsheetError);
  });
});

test.describe('A monthly workbook with two header rows', () => {
  test('the tabs to pick from, the counted column (EOM when ACTUAL is blank), and the category words', () => {
    const { choices, pick } = sheetChoices(readXlsx(fixture('kitchen-monthly.xlsx')), 'kitchen-monthly.xlsx');
    expect(choices.map((c) => [c.name, c.read.rows.length, c.read.date])).toEqual([
      ['KITCHEN INV OCT 25', 3, '2025-10-31'],
      ['KITCHEN INV NOV 25', 3, '2025-11-30'],
      ['ORDER NOTES', 2, null],
    ]);
    expect(pick).toBe(0);
    const lines = linesFromRead(choices[0].read);
    expect(lines.map((l) => [l.name, l.quantity, l.countUnit, l.packSize, l.packUnit, l.price, l.category])).toEqual([
      ['Chicken breast', 2.5, 'pack', 40, 'lb', 129.6, 'protein'],
      ['Lemons', 1, 'pack', 115, 'each', 42, 'produce'],
      ['Jasmine rice', 2, 'pack', 25, 'lb', 24.5, 'dry_goods'],
    ]);
    expect(lines[1].note).toBe('ACTUAL TOTAL (CT) is blank, so the count is from EOM TOTAL.');
    expect(linesFromRead(choices[1].read).map((l) => l.quantity)).toEqual([1.5, 1, 4]);
  });

  test('sheets named for areas are offered together, first', () => {
    const sheet = (rows: string[][]) => [['Item', 'Count'], ...rows];
    const { choices, pick } = sheetChoices([
      { name: 'Walk-in', rows: sheet([['Butter', '2'], ['Cream', '1']]) },
      { name: 'Freezer', rows: sheet([['Shrimp', '3']]) },
      { name: 'Notes', rows: [['nothing here']] },
    ]);
    expect(choices.map((c) => c.name)).toEqual(['All areas', 'Walk-in', 'Freezer']);
    expect(pick).toBe(0);
    expect(choices[0].read.rows.map((r) => [r.name, r.area])).toEqual([
      ['Butter', 'Walk-in'],
      ['Cream', 'Walk-in'],
      ['Shrimp', 'Freezer'],
    ]);
  });
});

test.describe('A Google Sheets CSV', () => {
  test('a Location column, fractions, $ prices, and the total row left out', () => {
    const text = new TextDecoder().decode(fixture('inventory-sheets.csv'));
    const read = rowsFromGrid(parseCsv(text), 'inventory-sheets.csv')!;
    expect(read.rows.map((r) => [r.name, r.quantity, r.unit, r.pack, r.price, r.area, r.category])).toEqual([
      ['Chicken breast', 1.5, 'case', '40 LB', 129.6, 'Walk-in', 'Meat'],
      ['Romaine hearts', 12, 'lb', '', 1.05, 'Walk-in', 'Produce'],
      ['Flour, all-purpose', 2, 'bag', '50#', 18, 'Dry storage', 'Dry goods'],
    ]);
    const lines = linesFromRead(read);
    // "Romaine hearts" is only suggested as your Romaine, never matched on its own.
    expect(similarMatch(lines[1], [ROMAINE])?.id).toBe('romaine');
    const plan = planImport(lines, [CHICKEN, ROMAINE]);
    expect(plan.matched).toBe(1);
    expect(plan.newItems).toBe(2);
    expect(newItemFor(lines[1])).toMatchObject({ name: 'Romaine hearts', pack_size: 1, pack_unit: 'lb', price: 1.05, category: 'produce', area: 'walk_in' });
    // Chosen as your Romaine: 12 lb of a 28 lb case.
    const chosen = planImport([{ ...lines[1], matchId: 'romaine' }], [ROMAINE]);
    expect(countLinesFor(chosen.targets, new Map())[0]).toMatchObject({ ingredientId: 'romaine', full: 0, loose: 12, price: 29.4 });
  });

  test('CSV quirks: quotes, line breaks in a cell, semicolons, a BOM', () => {
    expect(parseCsv('﻿Item,Note\n"Butter, salted","said ""soft""\nlast week"\n')).toEqual([
      ['Item', 'Note'],
      ['Butter, salted', 'said "soft"\nlast week'],
    ]);
    expect(parseCsv('Item;Count\nLemons;4,5')).toEqual([
      ['Item', 'Count'],
      ['Lemons', '4,5'],
    ]);
  });
});

test.describe('Lines that need a look', () => {
  const line = (over: Partial<ImportLine>): ImportLine => ({
    id: 'l1', name: 'Lemons', category: 'produce', area: null, quantity: 3, countUnit: 'lb', packSize: null, packUnit: null, price: null, par: null, include: true, note: '', ...over,
  });

  test('counted by weight, but your item is bought by count', () => {
    const plan = planImport([line({ countUnit: 'lb' })], [LEMONS]);
    expect(plan.problems.l1).toContain('Counted by weight, but your Lemons is bought by count');
  });

  test('no count, a negative count, a price from the line total, a dozen', () => {
    expect(lineFromRow({ name: 'Eggs', quantity: null, unit: '', pack: '', price: null, total: null, area: '', category: '' })).toMatchObject({ quantity: 0, note: 'No count: saved as 0.' });
    expect(lineFromRow({ name: 'Eggs', quantity: -2, unit: 'ea', pack: '', price: null, total: null, area: '', category: '' }).quantity).toBe(0);
    expect(lineFromRow({ name: 'Flour', quantity: 2, unit: 'bag', pack: '50#', price: null, total: 36, area: '', category: '' })).toMatchObject({ price: 18, countUnit: 'pack', packSize: 50, packUnit: 'lb' });
    expect(lineFromRow({ name: 'Eggs', quantity: 5, unit: 'dz', pack: '', price: 3.6, total: null, area: '', category: 'Dairy' })).toMatchObject({ quantity: 60, countUnit: 'each', price: 0.3 });
  });

  test('a pack of 1 lb counts as lb, and a new case with no size is 1 each', () => {
    expect(lineFromRow({ name: 'Parsley', quantity: 3, unit: 'bunch', pack: '1 LB', price: 2, total: null, area: '', category: '' })).toMatchObject({ countUnit: 'lb', packSize: null });
    expect(newItemFor(line({ countUnit: 'pack', price: 30 }))).toMatchObject({ pack_size: 1, pack_unit: 'each', price: 30 });
  });

  test('unticked and nameless lines', () => {
    const plan = planImport([line({ include: false }), line({ id: 'l2', name: '  ' })], LIST);
    expect(plan.targets).toHaveLength(0);
    expect(plan.problems).toEqual({ l2: 'Give the item a name, or untick it.' });
  });
});

test.describe('What the AI read', () => {
  test('never trusted: wrong types emptied, non-food dropped, the date checked', () => {
    const read = cleanAiRead({
      inventory_date: '2026-11-30',
      rows: [
        { name: 'Chicken breast', category: 'protein', area: 'walk_in', quantity: '2.5', count_unit: 'cs', pack_text: '4/10 LB', pack_size: 40, pack_unit: 'lb', unit_price: 129.6, total: null, par: null, note: '' },
        { name: 'Gloves', category: 'non_food', quantity: 3 },
        { name: '', quantity: 1 },
        'nonsense',
        { name: 'Mystery', quantity: { a: 1 }, pack_size: -4, pack_unit: 'bushel' },
      ],
    });
    expect(read.date).toBe('2026-11-30');
    expect(read.rows).toHaveLength(2);
    expect(read.rows[0]).toMatchObject({ name: 'Chicken breast', quantity: 2.5, unit: 'cs', packSize: 40, packUnit: 'lb', price: 129.6, area: 'walk_in' });
    expect(read.rows[1]).toMatchObject({ name: 'Mystery', quantity: null, packSize: null, packUnit: null });
    expect(cleanAiRead(null)).toEqual({ date: null, rows: [] });
  });
});

test.describe('Google Sheets links', () => {
  test('only docs.google.com sheet links, with the tab', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF';
    expect(parseSheetsLink(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=123`)).toEqual({ id, gid: '123' });
    expect(parseSheetsLink(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`)).toEqual({ id, gid: null });
    expect(parseSheetsLink(`https://evil.example/spreadsheets/d/${id}`)).toBeNull();
    expect(parseSheetsLink(`http://docs.google.com/spreadsheets/d/${id}`)).toBeNull();
    expect(parseSheetsLink('https://docs.google.com/document/d/abc')).toBeNull();
    expect(parseSheetsLink('not a link')).toBeNull();
    expect(sheetsCsvUrl({ id, gid: '123' })).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=123`);
  });
});
