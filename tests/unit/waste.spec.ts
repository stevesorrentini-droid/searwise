import { test, expect } from '@playwright/test';
import type { Ingredient } from '../../src/lib/ingredients';
import { summarizeVariance, variance, type Usage } from '../../src/lib/inventory';
import { entriesBetween, loggedAtFor, wasteAmountText, wasteBetween, wasteByReason, wastePacks, wasteValue, type WasteEntry } from '../../src/lib/waste';

/** The kitchen's waste log: amounts as packs, the period they fall in, and what comes out of the gap. */

const CHICKEN = { id: 'ch', name: 'Chicken breast', pack_size: 40, pack_unit: 'lb', price: 120 } as Ingredient;
const entry = (o: Partial<WasteEntry>): WasteEntry => ({
  id: 'w', ingredientId: 'ch', name: 'Chicken breast', amount: 0.25, unitCost: 120, reason: 'spoiled', note: '', loggedAt: '2026-11-10T12:00:00Z', createdAt: '2026-11-10T12:00:00Z', userId: null, ...o,
});

test.describe('Waste log', () => {
  test('typed in the ingredient’s unit or whole packs, kept as packs', () => {
    expect(wastePacks(10, 'unit', CHICKEN)).toBe(0.25);
    expect(wastePacks(2, 'pack', CHICKEN)).toBe(2);
    expect(wastePacks(0, 'unit', CHICKEN)).toBeNull();
    expect(wastePacks(null, 'unit', CHICKEN)).toBeNull();
    expect(wasteAmountText(0.25, CHICKEN)).toBe('10 lb');
    expect(wasteValue(entry({}))).toBe(30);
  });

  test('only what was logged after one count up to the next counts for it', () => {
    const list = [entry({ id: 'a', loggedAt: '2026-11-01T12:00:00Z' }), entry({ id: 'b' }), entry({ id: 'c', amount: 0.5, reason: 'dropped' }), entry({ id: 'd', loggedAt: '2026-11-20T12:00:00Z' })];
    expect(entriesBetween(list, '2026-11-01T12:00:00Z', '2026-11-15T12:00:00Z').map((e) => e.id)).toEqual(['b', 'c']);
    expect(wasteBetween(list, '2026-11-01T12:00:00Z', '2026-11-15T12:00:00Z').get('ch')).toBe(0.75);
    expect(wasteByReason(list.slice(1, 3)).map((r) => [r.reason, r.value])).toEqual([
      ['dropped', 60],
      ['spoiled', 30],
    ]);
  });

  test('logged waste comes out of the gap, not out of what was used', () => {
    const usage = [{ ingredientId: 'ch', name: 'Chicken breast', packSize: 40, packUnit: 'lb', price: 120, start: 3, received: 0, end: 1, used: 2 } as Usage];
    const [line] = variance(usage, new Map([['ch', 1.25]]), new Map([['ch', 0.5]]));
    expect(line).toMatchObject({ used: 2, expected: 1.25, wasted: 0.5, gap: 0.25, gapValue: 30 });
    expect(summarizeVariance(usage, new Map([['ch', 1.25]]), new Map([['ch', 0.5]]))).toEqual({ usedValue: 240, expectedValue: 150, wastedValue: 60, gapValue: 30 });
  });

  test('a day in the past is midday that day; today is now', () => {
    const now = new Date(2026, 11, 15, 9, 30);
    expect(loggedAtFor('2026-12-15', now)).toBe(now.toISOString());
    expect(loggedAtFor('2026-12-10', now)).toBe(new Date(2026, 11, 10, 12).toISOString());
  });
});
