import { test, expect } from '@playwright/test';
import { formatMoney } from '../../src/lib/costing';
import { context, dishCost, lineCost, linkLine, toRow, type DishLine } from '../../src/lib/dishes';
import { sameName, sortIngredients, usableCostPerPackUnit, validateIngredient, type Ingredient } from '../../src/lib/ingredients';

const salmon: Ingredient = {
  id: 'salmon',
  name: 'Salmon, whole',
  category: 'seafood',
  price: 85,
  pack_size: 10,
  pack_unit: 'lb',
  yield_pct: 0.62,
  par: null,
};
const rice: Ingredient = { id: 'rice', name: 'Jasmine rice', category: 'dry_goods', price: 25, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: 1 };

const blank: DishLine = { id: 'l1', name: '', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '', unit: 'oz' };

test.describe('Ingredient price list', () => {
  test('a valid ingredient passes', () => {
    expect(validateIngredient(salmon)).toBeNull();
  });

  test('every rule the database enforces is checked first, with a plain message', () => {
    expect(validateIngredient({ ...salmon, name: '  ' })).toBe('Give the ingredient a name.');
    expect(validateIngredient({ ...salmon, name: 'x'.repeat(121) })).toMatch('too long');
    expect(validateIngredient({ ...salmon, price: -1 })).toBe("Price can't be negative.");
    expect(validateIngredient({ ...salmon, pack_size: 0 })).toBe('Pack size must be more than zero.');
    expect(validateIngredient({ ...salmon, yield_pct: 0 })).toMatch('Yield must be');
    expect(validateIngredient({ ...salmon, yield_pct: 1.2 })).toMatch('Yield must be');
    expect(validateIngredient({ ...salmon, par: -2 })).toBe("Par can't be negative.");
    expect(validateIngredient({ ...salmon, pack_unit: 'bushel' as never })).toBe('Pick a unit.');
  });

  test('real cost per usable lb of salmon at 62% yield is $13.71', () => {
    expect(formatMoney(usableCostPerPackUnit(salmon))).toBe('$13.71');
  });

  test('names match like Shakewise bottles: case, spaces and apostrophes ignored', () => {
    expect(sameName("Chef's  Garlic", 'chefs garlic')).toBe(true);
    expect(sameName('Garlic', 'Garlic powder')).toBe(false);
  });

  test('sorted by category, then A to Z', () => {
    const order = sortIngredients([rice, salmon, { ...salmon, id: 'cod', name: 'Cod loin' }]).map((i) => i.name);
    expect(order).toEqual(['Cod loin', 'Salmon, whole', 'Jasmine rice']);
  });
});

test.describe('Dish lines linked to the price list', () => {
  const book = new Map([[salmon.id, salmon]]);

  test('a linked 6 oz salmon line costs $5.14 from the price list', () => {
    const line = { ...linkLine(blank, salmon), qty: '6', unit: 'oz' as const };
    expect(formatMoney(lineCost(line, context(book)).cost!)).toBe('$5.14');
  });

  test('a price change on the list reprices the dish', () => {
    const line = { ...linkLine(blank, salmon), qty: '6', unit: 'oz' as const };
    const pricier = new Map([[salmon.id, { ...salmon, price: 102 }]]);
    // $102 / 10 lb / 0.62 yield = $16.45 per usable lb; 6 oz = $6.17.
    expect(formatMoney(lineCost(line, context(pricier)).cost!)).toBe('$6.17');
  });

  test('if the ingredient was deleted, the line falls back to the prices it copied', () => {
    const line = { ...linkLine(blank, salmon), qty: '6', unit: 'oz' as const };
    expect(formatMoney(lineCost(line, context(new Map())).cost!)).toBe('$5.14');
    expect(lineCost(line, context(new Map())).linked).toBeNull();
  });

  test('plate cost adds the lines, and waits while any line has a problem', () => {
    const lines: DishLine[] = [
      { ...linkLine(blank, salmon), id: 'a', qty: '6', unit: 'oz' },
      { ...linkLine(blank, rice), id: 'b', qty: '3', unit: 'oz' },
    ];
    // $5.14 salmon + $0.19 rice ($1/lb, 3 oz).
    expect(formatMoney(dishCost(lines, context(new Map([[salmon.id, salmon], [rice.id, rice]]))).total!)).toBe('$5.33');
    const broken = [...lines, { ...blank, id: 'c', price: '4', packSize: '1', qty: '1', unit: 'cup' as const }];
    const result = dishCost(broken, context(new Map([[salmon.id, salmon], [rice.id, rice]])));
    expect(result.total).toBeNull();
    expect(result.lines[2].error).toContain("Can't turn lb into cup");
  });

  test('saving reads typed prices the same way every screen does', () => {
    const row = toRow({ id: 'd', name: '  Seared salmon ', lines: [], menuPrice: '$28.00', targetPct: '30' }, 'venue');
    expect(row).toMatchObject({ name: 'Seared salmon', menu_price: 28, target_pct: 30, venue_id: 'venue', kind: 'dish' });
    expect(toRow({ id: 'd', name: 'x', lines: [], menuPrice: '', targetPct: '150' }, 'v')).toMatchObject({ menu_price: null, target_pct: null });
  });
});
