import { expect, test } from '@playwright/test';
import type { Dish, DishLine } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import { lineFor } from '../../src/lib/inventory';
import { barsByVenue, barSummary, kitchenCard, whenText } from '../../src/lib/pass';

// The Pass in Searwise: a venue's kitchen at a glance, and its bar in Shakewise.

const salmon: Ingredient = { id: 'sa', name: 'Salmon', category: 'seafood', price: 10.5, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null };
const rice: Ingredient = { id: 'ri', name: 'Rice', category: 'dry_goods', price: 25, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: null };
const linked = (i: Ingredient, qty: string): DishLine => ({ id: `${i.id}${qty}`, name: i.name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty, unit: 'oz', ingredientId: i.id });
// 6 oz salmon ($3.94) + 4 oz rice ($0.25) = $4.19.
const plate = (id: string, price: string): Dish => ({ id, name: id, kind: 'dish', lines: [linked(salmon, '6'), linked(rice, '4')], menuPrice: price, targetPct: '30' });
const sauce: Dish = { id: 'bb', name: 'Beurre blanc', kind: 'sub', lines: [], menuPrice: '', targetPct: '30', makesQty: '32', makesUnit: 'floz' };

test('menu food cost: the average of priced dishes, how many are over, and the last count under it', () => {
  // $4.1875 on $28 = 15.0%, and on $12 = 34.9% (over 30%). Average 24.9%. One dish has no price.
  const card = kitchenCard({
    ingredients: [salmon, rice],
    dishes: [plate('Seared salmon', '28'), plate('Salmon bowl', '12'), plate('Staff meal', ''), sauce],
    counts: [{ id: 'c', countedAt: '2026-11-30T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(rice), full: 1, loose: 5 }] }],
  });
  expect(card.glance).toMatchObject({ kind: 'menu', weighted: false, priced: 2, over: 1, dishes: 3 });
  if (card.glance.kind === 'menu') expect(card.glance.pct).toBeCloseTo((4.1875 / 28 + 4.1875 / 12) / 2, 6);
  // 1.2 bags × $25.
  expect(card.lastCount).toEqual({ at: '2026-11-30T22:00:00Z', value: 30 });
  expect(card.subs).toBe(1);
});

test('no priced dish: the shelf, then what has been started, then empty', () => {
  const count = { id: 'c', countedAt: '2026-11-30T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(rice), full: 2, loose: 0 }] };
  expect(kitchenCard({ ingredients: [rice], dishes: [], counts: [count] }).glance).toEqual({ kind: 'shelf', value: 50, at: '2026-11-30T22:00:00Z' });
  expect(kitchenCard({ ingredients: [rice], dishes: [plate('x', '')], counts: [] }).glance).toEqual({ kind: 'started', ingredients: 1, dishes: 1 });
  expect(kitchenCard(undefined).glance).toEqual({ kind: 'empty' });
});

test("the bar line counts what's in Shakewise; no bar, no line", () => {
  const bars = barsByVenue(
    [{ venue_id: 'a' }, { venue_id: 'a' }, { venue_id: 'b' }],
    [{ venue_id: 'a', batch: null }, { venue_id: 'a', batch: { yieldAmount: '1', yieldUnit: 'L' } }, { venue_id: 'a' }],
    [
      { venue_id: 'a', counted_at: '2026-11-20T12:00:00Z' },
      { venue_id: 'a', counted_at: '2026-11-28T12:00:00Z' },
    ],
  );
  expect(bars.get('a')).toEqual({ items: 2, cocktails: 2, batches: 1, lastCountAt: '2026-11-28T12:00:00Z' });
  expect(barSummary(bars.get('a'))).toBe('2 items priced · 2 cocktails · 1 batch');
  expect(barSummary(bars.get('b'))).toBe('1 item priced');
  expect(barSummary(bars.get('none'))).toBeNull();
});

test('when, in words', () => {
  const now = new Date('2026-12-10T15:00:00');
  expect(whenText('2026-12-10T09:00:00', now)).toBe('today');
  expect(whenText('2026-12-09T09:00:00', now)).toBe('yesterday');
  expect(whenText('2026-12-06T09:00:00', now)).toBe('4 days ago');
  expect(whenText('2026-11-30T09:00:00', now)).toBe('Nov 30');
});
