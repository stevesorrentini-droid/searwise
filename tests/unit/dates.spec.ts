import { test, expect } from '@playwright/test';
import { receivedAtFor } from '../../src/lib/inventory-db';
import { receivedBetween, refillReceived, type FoodCount } from '../../src/lib/inventory';
import { bucketRange, purchasesIn, rangeBucket, rangeLabel, wasteIn } from '../../src/lib/food-cost';

/** By the date it happened: invoices' deliveries, counts and the summary over any dates. */

const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();

test.describe('Deliveries by the invoice date', () => {
  test('midday on the date printed, never in the future; now when there is none', () => {
    const now = new Date('2026-12-15T15:00:00');
    expect(receivedAtFor('2026-12-08', now)).toBe(new Date(2026, 11, 8, 12).toISOString());
    expect(receivedAtFor('', now)).toBe(now.toISOString());
    expect(receivedAtFor('nonsense', now)).toBe(now.toISOString());
    expect(receivedAtFor('2026-12-20', now)).toBe(now.toISOString());
  });

  test('between the count before and this count, both ends handled', () => {
    const d = [
      { ingredientId: 'a', packs: 1, receivedAt: noon('2026-12-01') }, // the moment of the count before: not in
      { ingredientId: 'a', packs: 2, receivedAt: noon('2026-12-03') },
      { ingredientId: 'b', packs: 0.5, receivedAt: noon('2026-12-05') }, // the moment of this count: in
      { ingredientId: 'b', packs: 9, receivedAt: noon('2026-12-06') },
    ];
    const got = receivedBetween(d, noon('2026-12-01'), noon('2026-12-05'));
    expect(Object.fromEntries(got)).toEqual({ a: 2, b: 0.5 });
    expect(receivedBetween(d, null, noon('2026-12-05')).size).toBe(0);
  });

  test('a date change: invoiced amounts follow, typed ones stay', () => {
    const lines = [
      { ingredientId: 'a', received: 2 }, // from invoices
      { ingredientId: 'b', received: 5 }, // typed over the invoices' 1
      { ingredientId: 'c', received: 0 },
    ];
    const before = new Map([['a', 2], ['b', 1]]);
    const after = new Map([['a', 0.5], ['c', 3], ['b', 4]]);
    expect(refillReceived(lines, before, after)).toEqual([
      { ingredientId: 'a', received: 0.5 },
      { ingredientId: 'b', received: 5 },
      { ingredientId: 'c', received: 3 },
    ]);
  });
});

test.describe('Any dates on the summary', () => {
  const line = (full: number) => ({ ingredientId: 'ch', name: 'Chicken', category: 'protein' as const, area: null, packSize: 40, packUnit: 'lb' as const, price: 100, full, loose: 0, received: 0 });
  const counts: FoodCount[] = [
    { id: '1', countedAt: noon('2026-11-01'), note: '', lines: [line(5)], sales: [] },
    { id: '2', countedAt: noon('2026-11-15'), note: '', lines: [line(3)], sales: [] },
    { id: '3', countedAt: noon('2026-12-01'), note: '', lines: [line(2)], sales: [] },
  ] as FoodCount[];

  test('months, quarters and years as days', () => {
    expect(bucketRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(bucketRange('2026-Q4')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(bucketRange('2026-Q1')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(bucketRange('2026')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(rangeLabel({ from: '2026-11-10', to: '2026-12-05' })).toBe('Nov 10 – Dec 5, 2026');
    expect(rangeLabel({ from: '2025-12-20', to: '2026-01-05' })).toBe('Dec 20, 2025 – Jan 5, 2026');
    expect(rangeLabel({ from: '2026-12-05', to: '2026-12-05' })).toBe('Dec 5, 2026');
  });

  test('every period ending in the range, opening at the count before it', () => {
    const b = rangeBucket(counts, [], [], { from: '2026-11-10', to: '2026-12-05' });
    expect(b.periods).toBe(2);
    expect(Math.round(b.used.all * 100) / 100).toBe(300);
    expect(b.opening).toEqual({ at: noon('2026-11-01'), value: 500 });
    expect(b.closing).toEqual({ at: noon('2026-12-01'), value: 200 });
    expect(b.counts).toBe(2);
  });

  test('no count in the range: stock as the last count before it left it', () => {
    const b = rangeBucket(counts, [], [], { from: '2026-12-05', to: '2026-12-10' });
    expect(b.periods).toBe(0);
    expect(b.counts).toBe(0);
    expect(b.opening?.value).toBe(200);
    expect(b.closing?.value).toBe(200);
    expect(rangeBucket(counts, [], [], { from: '2026-10-01', to: '2026-10-31' }).closing).toBeNull();
  });

  test('purchases by the invoice date, waste by the day it happened', () => {
    const uploads = [
      { kind: 'invoice', docDate: '2026-11-12', total: 300.1 },
      { kind: 'invoice', docDate: '2026-10-31', total: 99 },
      { kind: 'sales', docDate: '2026-11-20', total: 5000 },
    ];
    expect(purchasesIn(uploads, { from: '2026-11-01', to: '2026-11-30' })).toEqual({ total: 300.1, invoices: 1 });
    const waste = [
      { loggedAt: noon('2026-11-20'), amount: 0.25, unitCost: 100 },
      { loggedAt: noon('2026-12-02'), amount: 1, unitCost: 3.333 },
    ];
    expect(wasteIn(waste, { from: '2026-11-01', to: '2026-12-31' })).toEqual({ total: 28.33, entries: 2 });
  });
});
