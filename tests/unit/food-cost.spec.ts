import { test, expect } from '@playwright/test';
import type { Dish } from '../../src/lib/dishes';
import { bucketLabel, bucketOf, costBuckets, costPct, dishPrice, usedShares } from '../../src/lib/food-cost';
import type { Ingredient } from '../../src/lib/ingredients';
import type { CountLine, FoodCount } from '../../src/lib/inventory';
import { periodForReport, periodLabel, reportLabel, salesFromSold, salesPeriods } from '../../src/lib/sales-periods';
import { cleanReportDishes, cleanSalesRead, dishesForPrompt, soldByDish } from '../../src/lib/sales-report';
import { inBatches, mergeReads, splitIntoParts } from '../../src/lib/read-parts';

/** Food cost from counts and sales, sales reports and their periods, and long files in parts. */

const STEAK: Ingredient = { id: 'steak', name: 'Strip steak', category: 'protein', price: 100, pack_size: 10, pack_unit: 'lb', yield_pct: 1, par: null, area: null } as Ingredient;
const FRIES: Ingredient = { id: 'fries', name: 'Fries', category: 'produce', price: 20, pack_size: 20, pack_unit: 'lb', yield_pct: 1, par: null, area: null } as Ingredient;
// 8 oz steak ($5) + 8 oz fries ($0.50) = $5.50 a plate, sold at $22.
const STEAK_FRITES = {
  id: 'sf',
  name: 'Steak frites',
  kind: 'dish',
  menuPrice: '22',
  lines: [
    { id: 'l1', name: 'Steak', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '8', unit: 'oz', ingredientId: 'steak' },
    { id: 'l2', name: 'Fries', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '8', unit: 'oz', ingredientId: 'fries' },
  ],
} as unknown as Dish;

const line = (i: Ingredient, full: number, received = 0): CountLine => ({
  ingredientId: i.id, name: i.name, category: i.category, area: null, packSize: i.pack_size, packUnit: i.pack_unit, price: i.price, full, loose: 0, received,
});
const count = (id: string, at: string, steak: number, fries: number, sold = 0, steakIn = 0): FoodCount => ({
  id, countedAt: at, note: '', lines: [line(STEAK, steak, steakIn), line(FRIES, fries)], sales: sold ? [{ dishId: 'sf', name: 'Steak frites', sold }] : [],
});

test.describe('Food cost from counts', () => {
  // Nov 1: 5 cases steak, 4 bags fries. Nov 15: 3 + 2 received → 4 cases used ($400); fries 4 → 3 ($20). Sold 100 plates ($2,200).
  // Dec 1: steak 2 (1 used, $100), fries 3 → 1 ($40), no sales entered.
  const counts = [count('a', '2026-11-01T12:00:00', 5, 4), count('b', '2026-11-15T12:00:00', 3, 3, 100, 2), count('c', '2026-12-01T12:00:00', 2, 1)];

  test('by month: what was used over what sold, periods without sales left out of the %', () => {
    const [dec, nov] = costBuckets(counts, [STEAK_FRITES], [STEAK, FRIES], 'month');
    expect(nov.key).toBe('2026-11');
    expect(nov.used.all).toBeCloseTo(420);
    expect(nov.sales.all).toBeCloseTo(2200);
    expect(costPct(nov)).toBeCloseTo(420 / 2200);
    expect(nov.opening?.value).toBeCloseTo(5 * 100 + 4 * 20);
    expect(nov.closing?.value).toBeCloseTo(3 * 100 + 3 * 20);
    expect(dec.used.all).toBeCloseTo(140);
    expect(dec.periodsWithoutSales).toBe(1);
    expect(costPct(dec)).toBeNull();
  });

  test('by category: a dish’s sales are shared out by what its ingredients cost', () => {
    const [, nov] = costBuckets(counts, [STEAK_FRITES], [STEAK, FRIES], 'month');
    // Per plate: $5 steak, $0.50 fries → 10/11 of $2,200 to protein.
    expect(nov.sales.protein).toBeCloseTo((2200 * 5) / 5.5);
    expect(nov.sales.produce).toBeCloseTo((2200 * 0.5) / 5.5);
    expect(costPct(nov, 'protein')).toBeCloseTo(400 / 2000);
    expect(usedShares(nov).map((s) => s.category)).toEqual(['protein', 'produce']);
  });

  test('quarters and years add the months up', () => {
    const [q4] = costBuckets(counts, [STEAK_FRITES], [STEAK, FRIES], 'quarter');
    expect(q4.key).toBe('2026-Q4');
    expect(q4.used.all).toBeCloseTo(560);
    expect(q4.periods).toBe(2);
    expect(bucketLabel('2026-Q4')).toBe('Q4 2026');
    expect(bucketLabel('2026-11', true)).toBe('November 2026');
    expect(bucketOf('2026-12-01T12:00:00', 'year')).toBe('2026');
  });

  test('a sub-recipe or a dish with no price has no sales value', () => {
    expect(dishPrice({ kind: 'sub', menuPrice: '10' } as Dish)).toBe(0);
    expect(dishPrice({ kind: 'dish', menuPrice: '' } as Dish)).toBe(0);
    expect(dishPrice(STEAK_FRITES)).toBe(22);
  });
});

test.describe('Sales periods', () => {
  const counts = [count('a', '2026-11-01T12:00:00', 1, 1), count('b', '2026-11-15T12:00:00', 1, 1), count('c', '2026-11-30T12:00:00', 1, 1, 5)];

  test('a report goes on the count that closes the period its dates cover, a day or so either way', () => {
    const periods = salesPeriods(counts);
    expect(periods.map((p) => p.countId)).toEqual(['c', 'b']);
    expect(periods[0].dishes).toBe(1);
    expect(periodForReport(periods, '2026-11-15', '2026-11-30')?.countId).toBe('c');
    expect(periodForReport(periods, '2026-11-02', '2026-11-14')?.countId).toBe('b');
    expect(periodForReport(periods, '2026-12-01', '2026-12-15')).toBeNull();
    expect(periodForReport(periods, '', '')).toBeNull();
    expect(periodLabel(periods[0])).toBe('Nov 15 to Nov 30');
    expect(reportLabel('2026-11-15', '2026-11-15')).toBe('Nov 15');
  });

  test('plates sold become a count’s sales: named, whole, nothing at zero or for a dish that’s gone', () => {
    expect(salesFromSold({ sf: 12.7, gone: 3, zero: 0 }, [{ id: 'sf', name: 'Steak frites' }, { id: 'zero', name: 'Soup' }])).toEqual([{ dishId: 'sf', name: 'Steak frites', sold: 12 }]);
  });
});

test.describe('Sales reports', () => {
  test('only real dishes go to the reader, and only its matches to them come back', () => {
    const dishes = cleanReportDishes([{ id: 'sf', name: 'Steak frites', detail: '$22.00' }, { id: 'bad id!', name: 'x' }, { id: 'sf', name: 'dup' }, { id: 'nn', name: '' }]);
    expect(dishes).toEqual([{ id: 'sf', name: 'Steak frites', detail: '$22.00' }]);
    expect(dishesForPrompt(dishes)).toBe('sf | Steak frites | $22.00');
    const lines = cleanSalesRead(
      { lines: [{ name: 'STK FRITES', sold: 41, match: 'sf', note: '' }, { name: 'Mystery', sold: 2, match: 'nope', note: '' }, { name: 'Dollars', sold: 0, match: 'sf' }, { name: '', sold: 3 }] },
      dishes,
    );
    expect(lines.map((l) => [l.name, l.sold, l.match])).toEqual([
      ['STK FRITES', 41, 'sf'],
      ['Mystery', 2, null],
    ]);
    expect(soldByDish([...lines, { match: 'sf', sold: 4 }])).toEqual({ sf: 45 });
  });
});

test.describe('Long files in parts', () => {
  test('each part keeps its tab and headings, and the reads come back together in order', async () => {
    const text = ['## Sheet: Week 1', 'Item,Qty', ...Array.from({ length: 170 }, (_, i) => `Dish ${i},${i}`)].join('\n');
    const { parts } = splitIntoParts(text, 80);
    expect(parts).toHaveLength(3);
    expect(parts[1].split('\n').slice(0, 2)).toEqual(['## Sheet: Week 1 (continued)', 'Item,Qty']);
    expect(mergeReads([{ lines: [1, 2] }, { lines: [3] }]).lines).toEqual([1, 2, 3]);
    const order: number[] = [];
    const out = await inBatches([3, 1, 2].map((n) => async () => (order.push(n), n * 10)), 2);
    expect(out).toEqual([30, 10, 20]);
  });
});
