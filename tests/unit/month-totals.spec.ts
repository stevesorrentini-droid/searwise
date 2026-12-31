import { test, expect } from '@playwright/test';
import { monthCost, monthPct, monthSalesTotal, readMonthSheet, sheetChecks, type MonthTotals } from '../../src/lib/month-totals';
import { costBuckets, costBucketsWithSheets, costPct } from '../../src/lib/food-cost';
import type { FoodCount } from '../../src/lib/inventory';

// Add a past month: reading a kitchen's own month-end sheet, and its month in the food cost comparison.

// The layout a manager keeps: one column, "label: $amount" (numbers made up), with the bar's lines on it too.
const SHEET = [
  'November Inventory Breakdown:',
  '"October Ending Inventory: $12,000.00"',
  '"November Food Purchases: $14,000.00"',
  '"November Ending Inventory: $11,500.00"',
  'Staff Meals: $300.00',
  '"Total Food Cost: $14,200.00"',
  'November Sales:',
  '"Food Sales: $40,000.00"',
  '"Catering Sales: $5,000.00"',
  '"Liquor Sales: $9,000.00"',
  '"Total Food Sales: $45,000.00"',
  'November Food Cost Percentage: 31.56%',
].join('\n');

test.describe('Reading a month-end sheet', () => {
  test('reads the month, every food number and the staff meals, leaves the bar out, and agrees with the sheet', () => {
    const r = readMonthSheet(SHEET, '2026-12-30');
    expect(r.month).toBe('2026-11');
    expect(r.totals).toMatchObject({ opening: 12000, purchases: 14000, closing: 11500, otherOut: 300, otherNote: 'Staff Meals' });
    expect(r.totals.sales).toEqual({ food: 40000, catering: 5000, other: 0 });
    expect(r.skipped).toEqual(['Liquor Sales']);
    expect(r.stated).toEqual({ salesTotal: 45000, cost: 14200, pct: 0.3156 });
    expect(monthCost(r.totals)).toBe(14200);
    expect(monthSalesTotal(r.totals)).toBe(45000);
    expect(monthPct(r.totals)).toBeCloseTo(0.315556, 5);
    expect(sheetChecks(r.totals, r.stated)).toEqual([]);
  });

  test('a label and its amount in side-by-side cells, with the year written in; one sales line is all food', () => {
    const text = ['March 2026,', 'Beginning inventory,"$1,000.00"', 'Purchases,400', 'Ending inventory,900', 'Net sales,"2,000"'].join('\n');
    const r = readMonthSheet(text, '2026-12-30');
    expect(r.month).toBe('2026-03');
    expect(r.totals).toMatchObject({ opening: 1000, purchases: 400, closing: 900, otherOut: 0 });
    expect(r.totals.sales.food).toBe(2000);
    expect(monthPct(r.totals)).toBeCloseTo(0.25, 5);
  });

  test('a month later than today is last year’s', () => {
    expect(readMonthSheet(SHEET, '2027-01-05').month).toBe('2026-11');
  });

  test('says where the sheet’s own totals disagree with its lines', () => {
    const r = readMonthSheet(SHEET.replace('$45,000.00', '$45,500.00'), '2026-12-30');
    expect(sheetChecks(r.totals, r.stated)).toEqual(["The sheet's total sales are $45,500.00, but its categories add up to $45,000.00."]);
  });

  test('a sheet with nothing it knows finds nothing', () => {
    expect(readMonthSheet('Hello,there', '2026-12-30').found).toBe(0);
  });
});

const line = (full: number) => ({ ingredientId: 'ch', name: 'Chicken', category: 'protein' as const, area: null, packSize: 40, packUnit: 'lb' as const, price: 100, full, loose: 0, received: 0 });
const c = (id: string, day: string, full: number): FoodCount => ({ id, countedAt: new Date(`${day}T12:00:00`).toISOString(), note: '', lines: [line(full)], sales: [] }) as FoodCount;
const nov: MonthTotals = { month: '2026-11', opening: 12000, purchases: 14000, closing: 11500, otherOut: 300, otherNote: '', sales: { food: 40000, catering: 5000, other: 0 }, source: 'nov.xlsx' };

test.describe('Sheet months in the food cost comparison', () => {
  test('a sheet month takes the place of counts ending in it; other months stay from counts', () => {
    const counts = [c('a', '2026-10-31', 10), c('b', '2026-11-30', 8), c('d', '2026-12-20', 7)];
    const plain = costBuckets(counts, [], [], 'month');
    const withSheet = costBucketsWithSheets(counts, [], [], 'month', [nov]);
    expect(withSheet.map((b) => b.key)).toEqual(['2026-12', '2026-11']);
    expect(withSheet[1]).toMatchObject({ sheetMonths: 1, periods: 1 });
    expect(withSheet[1].sheet?.source).toBe('nov.xlsx');
    expect(costPct(withSheet[1], 'all')).toBeCloseTo(14200 / 45000, 6);
    expect(costPct(withSheet[1], 'protein')).toBeNull();
    expect(withSheet[0].used.all).toBeCloseTo(plain[0].used.all, 6);
    expect(withSheet[0].sheetMonths ?? 0).toBe(0);
  });

  test('a quarter adds its sheet month to its counted months', () => {
    const counts = [c('a', '2026-11-30', 10), c('d', '2026-12-20', 7)];
    const months = costBucketsWithSheets(counts, [], [], 'month', [nov]);
    const [q] = costBucketsWithSheets(counts, [], [], 'quarter', [nov]);
    expect(q.key).toBe('2026-Q4');
    expect(q.sheetMonths).toBe(1);
    expect(q.used.all).toBeCloseTo(months[0].used.all + months[1].used.all, 6);
    expect(q.sales.all).toBeCloseTo(months[0].sales.all + months[1].sales.all, 6);
    expect(q.opening?.value).toBe(12000);
  });

  test('with no sheets it is the same as before', () => {
    const counts = [c('a', '2026-10-31', 10), c('b', '2026-11-30', 8)];
    expect(costBucketsWithSheets(counts, [], [], 'quarter', [])).toEqual(costBuckets(counts, [], [], 'quarter'));
  });
});
