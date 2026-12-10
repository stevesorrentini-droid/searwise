import { expect, test } from '@playwright/test';
import type { Dish, DishLine } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import {
  byArea,
  countValue,
  expectedUsage,
  formatAmount,
  lineFor,
  onHand,
  orderList,
  previousCount,
  receivedSince,
  summarizeVariance,
  usageBetween,
  variance,
  type CountLine,
  type FoodCount,
} from '../../src/lib/inventory';

// Inventory, without a screen: a week between two counts, worked out by hand in the comments.

const ing = (id: string, name: string, over: Partial<Ingredient>): Ingredient => ({
  id, name, category: 'other', price: 0, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null, area: null, ...over,
});
const chicken = ing('ch', 'Chicken breast', { category: 'protein', price: 129.6, pack_size: 40, yield_pct: 0.92, par: 3, area: 'walk_in' });
const butter = ing('bu', 'Butter', { category: 'dairy', price: 118.8, pack_size: 36, par: 1, area: 'walk_in' });
const romaine = ing('ro', 'Romaine', { category: 'produce', price: 38.88, pack_size: 36, pack_unit: 'each', yield_pct: 0.85, area: 'walk_in' });
const rice = ing('ri', 'Jasmine rice', { category: 'dry_goods', price: 24.5, pack_size: 25, par: 2, area: 'dry' });
const INGREDIENTS = [chicken, butter, romaine, rice];

const linked = (i: Ingredient, qty: string, unit: DishLine['unit']): DishLine => ({
  id: `${i.id}-${qty}`, name: i.name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty, unit, ingredientId: i.id,
});
const sauce: Dish = { id: 'bb', name: 'Beurre blanc', kind: 'sub', lines: [linked(butter, '16', 'oz')], menuPrice: '', targetPct: '30', makesQty: '32', makesUnit: 'floz' };
const chickenPlate: Dish = {
  id: 'cp', name: 'Roast chicken', kind: 'dish', menuPrice: '24', targetPct: '30',
  lines: [linked(chicken, '7', 'oz'), linked(rice, '5', 'oz'), { id: 's', name: 'Beurre blanc', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '2', unit: 'floz', recipeId: 'bb' }],
};
const caesar: Dish = { id: 'cz', name: 'Chicken Caesar', kind: 'dish', menuPrice: '16', targetPct: '30', lines: [linked(chicken, '6', 'oz'), linked(romaine, '1', 'each'), { id: 't', name: 'Dressing', price: '9', packSize: '1', packUnit: 'qt', yieldPct: '100', qty: '2', unit: 'floz' }] };
const DISHES = [sauce, chickenPlate, caesar];

const counted = (i: Ingredient, full: number, loose: number, received = 0): CountLine => ({ ...lineFor(i, received), full, loose });
const PREVIOUS: FoodCount = {
  id: 'c1', countedAt: '2026-12-01T22:00:00Z', savedAt: '2026-12-01T22:05:00Z', note: '', sales: [],
  // 2 cases + 10 lb = 2.25; 1 bag + 12.5 lb = 1.5; 18 lb of 36 = 0.5; 1 case.
  lines: [counted(chicken, 2, 10), counted(rice, 1, 12.5), counted(butter, 0, 18), counted(romaine, 1, 0)],
};
const CURRENT: FoodCount = {
  id: 'c2', countedAt: '2026-12-08T22:00:00Z', note: 'Monday close',
  // 1 case + 8 lb = 1.2 (1 came in); 6.25 lb = 0.25 (1 came in); 9 lb = 0.25; 12 of 36 hearts (2 came in).
  lines: [counted(chicken, 1, 8, 1), counted(rice, 0, 6.25, 1), counted(butter, 0, 9), counted(romaine, 0, 12, 2)],
  sales: [{ dishId: 'cp', name: 'Roast chicken', sold: 100 }, { dishId: 'cz', name: 'Chicken Caesar', sold: 50 }],
};

test.describe('a count', () => {
  test('on hand is full packs plus the open one', () => {
    expect(onHand({ full: 2, loose: 10, packSize: 40 })).toBe(2.25);
    expect(onHand({ full: -1, loose: Number.NaN, packSize: 40 })).toBe(0);
    expect(formatAmount(2.25, 40, 'lb')).toBe('90 lb');
    expect(formatAmount(1 / 3, 36, 'each')).toBe('12 each');
  });

  test('what the shelves are worth, by category', () => {
    // $155.52 chicken + $29.70 butter + $12.96 romaine + $6.125 rice.
    const value = countValue(CURRENT.lines);
    expect(value.total).toBeCloseTo(204.305, 6);
    expect(value.byCategory.map((c) => [c.label, Math.round(c.value * 100) / 100])).toEqual([
      ['Meat and poultry', 155.52],
      ['Produce', 12.96],
      ['Dairy and eggs', 29.7],
      ['Dry goods', 6.13],
    ]);
  });

  test('the sheet goes area by area; anything not placed comes last', () => {
    const lines = [...CURRENT.lines, lineFor(ing('x', 'Lemons', {}))];
    expect(byArea(lines).map((g) => [g.label, g.lines.map((l) => l.name)])).toEqual([
      ['Walk-in cooler', ['Butter', 'Chicken breast', 'Romaine']],
      ['Dry storage', ['Jasmine rice']],
      ['Not placed yet', ['Lemons']],
    ]);
  });

  test('received fills in from deliveries after the last count was saved', () => {
    const got = receivedSince(
      [
        { ingredientId: 'ch', packs: 1, receivedAt: '2026-12-01T21:00:00Z' }, // before the count: already on the shelf
        { ingredientId: 'ch', packs: 1, receivedAt: '2026-12-03T15:00:00Z' },
        { ingredientId: 'ro', packs: 1, receivedAt: '2026-12-03T15:00:00Z' },
        { ingredientId: 'ro', packs: 1, receivedAt: '2026-12-06T15:00:00Z' },
      ],
      PREVIOUS.savedAt!,
    );
    expect(Object.fromEntries(got)).toEqual({ ch: 1, ro: 2 });
    expect(receivedSince([{ ingredientId: 'ch', packs: 1, receivedAt: '2026-12-03T15:00:00Z' }], null).size).toBe(0);
  });

  test('the order list rounds up to whole packs to get back to par', () => {
    // Chicken 1.2 of par 3: order 2 ($259.20). Butter 0.25 of 1: 1. Rice 0.25 of 2: 2. Romaine has no par.
    const order = orderList(CURRENT.lines, new Map(INGREDIENTS.map((i) => [i.id, i.par])));
    expect(order.map((o) => [o.name, o.order, o.cost])).toEqual([
      ['Chicken breast', 2, 259.2],
      ['Butter', 1, 118.8],
      ['Jasmine rice', 2, 49],
    ]);
    // 1.9 + 0.1 is 2, not "order 1 more" of par 2.
    expect(orderList([{ ...lineFor(rice), full: 1.9, loose: 2.5 }], new Map([['ri', 2]]))).toEqual([]);
  });

  test('the count before this one, by date', () => {
    expect(previousCount([CURRENT, PREVIOUS], CURRENT)?.id).toBe('c1');
    expect(previousCount([CURRENT, PREVIOUS], PREVIOUS)).toBeNull();
  });
});

test.describe('between two counts', () => {
  test('used = start + received − end', () => {
    // Chicken 2.25 + 1 − 1.2 = 2.05 cases (82 lb). Rice 1.5 + 1 − 0.25 = 2.25 (56.25 lb).
    // Butter 0.5 − 0.25 = 0.25 (9 lb). Romaine 1 + 2 − 1/3 = 2.666667 (96 hearts).
    const used = usageBetween(PREVIOUS, CURRENT);
    expect(used.map((u) => [u.name, u.used])).toEqual([
      ['Butter', 0.25],
      ['Chicken breast', 2.05],
      ['Jasmine rice', 2.25],
      ['Romaine', 2.666667],
    ]);
  });

  test('a new ingredient, or one whose pack changed, has nothing to compare', () => {
    const repacked = { ...CURRENT, lines: [{ ...CURRENT.lines[0], packSize: 10 }, lineFor(ing('x', 'Lemons', {}))] };
    expect(usageBetween(PREVIOUS, repacked)).toEqual([]);
  });

  test('plates sold explain use through yield and sub-recipes; typed-in lines are left out', () => {
    const expected = expectedUsage(CURRENT.sales, DISHES, INGREDIENTS);
    // Chicken: 100 × 7 oz + 50 × 6 oz = 1,000 oz on plates; at 92% yield, 1,086.96 oz bought = 1.6984 cases.
    expect(expected.get('ch')).toBeCloseTo(1000 / 0.92 / 16 / 40, 4);
    // Rice: 500 oz = 31.25 lb = 1.25 bags.
    expect(expected.get('ri')).toBe(1.25);
    // Butter: 200 fl oz of beurre blanc is 6.25 batches × 1 lb = 6.25 lb = 0.1736 of a 36 lb case.
    expect(expected.get('bu')).toBeCloseTo(6.25 / 36, 4);
    // Romaine: 50 hearts at 85% yield = 58.82 bought = 1.634 cases of 36.
    expect(expected.get('ro')).toBeCloseTo(50 / 0.85 / 36, 4);
    expect(expected.size).toBe(4);
  });

  test('a loop, a deleted sub-recipe, or a dish sold that no longer exists is skipped, not crashed on', () => {
    const loop: Dish = { ...sauce, id: 'loop', lines: [{ ...chickenPlate.lines[2], recipeId: 'loop' }] };
    const plate: Dish = { ...caesar, id: 'p', lines: [{ ...chickenPlate.lines[2], recipeId: 'loop' }, { ...chickenPlate.lines[2], recipeId: 'gone' }] };
    const expected = expectedUsage([{ dishId: 'p', name: 'p', sold: 10 }, { dishId: 'nope', name: 'x', sold: 5 }], [loop, plate], INGREDIENTS);
    expect(expected.size).toBe(0);
  });

  test('variance: biggest dollar gap first', () => {
    const used = usageBetween(PREVIOUS, CURRENT);
    const expected = expectedUsage(CURRENT.sales, DISHES, INGREDIENTS);
    const lines = variance(used, expected);
    // Chicken 2.05 − 1.6984 = 0.3516 cases = 14.07 lb, $45.57. Romaine 1.0327 cases = 37.2 hearts, $40.15.
    // Rice exactly 1 bag over, $24.50. Butter 0.0764 cases = 2.75 lb, $9.08.
    expect(lines.map((l) => [l.name, Math.round(l.gapValue * 100) / 100])).toEqual([
      ['Chicken breast', 45.57],
      ['Romaine', 40.15],
      ['Jasmine rice', 24.5],
      ['Butter', 9.08],
    ]);
    expect(formatAmount(lines[0].gap, lines[0].packSize, lines[0].packUnit)).toBe('14.07 lb');
    expect(lines[2].gapPct).toBe(0.8);
    const summary = summarizeVariance(used, expected);
    expect(summary.gapValue).toBeCloseTo(lines.reduce((s, l) => s + l.gapValue, 0), 6);
    expect(summary.usedValue).toBeCloseTo(2.05 * 129.6 + 2.25 * 24.5 + 0.25 * 118.8 + (3 - 1 / 3) * 38.88, 3);
  });
});
