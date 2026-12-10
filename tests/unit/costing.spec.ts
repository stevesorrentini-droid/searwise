import { test, expect } from '@playwright/test';
import {
  CostingError,
  analyzeMenu,
  convert,
  costPerPortion,
  costPerUsableUnit,
  foodCostPct,
  formatMoney,
  formatPct,
  priceCheck,
  recipeCost,
  subRecipeCostPerUnit,
  suggestedPrice,
  targetStatus,
  usableAfterLoss,
  yieldFromTest,
  type PurchasedItem,
  type Recipe,
  type RecipeBook,
} from '../../src/lib/costing';

// Known answers, worked by hand. If one of these changes, a price on a real menu is wrong.

test.describe('Units', () => {
  test('16 oz is 1 lb', () => {
    expect(convert(16, 'oz', 'lb')).toBeCloseTo(1, 9);
  });

  test('1 kg is 2.2046 lb', () => {
    expect(convert(1, 'kg', 'lb')).toBeCloseTo(2.20462, 4);
  });

  test('1 qt is 4 cups and 32 fl oz', () => {
    expect(convert(1, 'qt', 'cup')).toBeCloseTo(4, 9);
    expect(convert(1, 'qt', 'floz')).toBeCloseTo(32, 9);
  });

  test('3 tsp is 1 tbsp', () => {
    expect(convert(3, 'tsp', 'tbsp')).toBeCloseTo(1, 9);
  });

  test('weight to volume is refused with a reason', () => {
    expect(() => convert(1, 'lb', 'cup')).toThrow(CostingError);
    expect(() => convert(1, 'lb', 'cup')).toThrow("Can't turn lb into cup");
  });

  test('each only converts to each', () => {
    expect(convert(12, 'each', 'each')).toBe(12);
    expect(() => convert(1, 'each', 'oz')).toThrow(CostingError);
  });
});

test.describe('Yield test: whole salmon, $85 for 10 lb, 6.2 lb usable', () => {
  const yieldPct = yieldFromTest(10, 6.2);
  const salmon: PurchasedItem = { price: 85, packSize: 10, packUnit: 'lb', yieldPct };

  test('yields 62.0%', () => {
    expect(formatPct(yieldPct)).toBe('62.0%');
  });

  test('true cost is $13.71 per usable lb, not the $8.50 on the invoice', () => {
    expect(formatMoney(costPerUsableUnit(salmon, 'lb'))).toBe('$13.71');
  });

  test('a 6 oz portion costs $5.14', () => {
    expect(formatMoney(6 * costPerUsableUnit(salmon, 'oz'))).toBe('$5.14');
  });

  test('trim 2.5 lb and cooking loss 1.3 lb leaves 6.2 lb', () => {
    expect(usableAfterLoss({ asPurchased: 10, trimLoss: 2.5, cookingLoss: 1.3 })).toBeCloseTo(6.2, 9);
  });

  test('usable more than purchased is refused', () => {
    expect(() => yieldFromTest(10, 11)).toThrow("can't be more than what you bought");
  });

  test('losses that use up everything are refused', () => {
    expect(() => usableAfterLoss({ asPurchased: 10, trimLoss: 6, cookingLoss: 4 })).toThrow(CostingError);
  });

  test('a yield over 100% is refused', () => {
    expect(() => costPerUsableUnit({ ...salmon, yieldPct: 1.2 }, 'lb')).toThrow('Yield must be');
  });
});

test.describe('Plate with a sub-recipe: seared salmon, rice, beurre blanc', () => {
  const book: RecipeBook = {
    'beurre-blanc': {
      id: 'beurre-blanc',
      name: 'Beurre blanc',
      makes: { quantity: 16, unit: 'floz' },
      lines: [
        { name: 'Butter', quantity: 1, unit: 'lb', source: { kind: 'item', item: { price: 4.8, packSize: 1, packUnit: 'lb' } } },
        { name: 'White wine', quantity: 8, unit: 'floz', source: { kind: 'item', item: { price: 12, packSize: 750, packUnit: 'ml' } } },
        { name: 'Shallot', quantity: 2, unit: 'oz', source: { kind: 'item', item: { price: 3, packSize: 1, packUnit: 'lb', yieldPct: 0.8 } } },
      ],
    },
  };
  const plate: Recipe = {
    id: 'salmon-plate',
    name: 'Seared salmon',
    lines: [
      { name: 'Salmon', quantity: 6, unit: 'oz', source: { kind: 'item', item: { price: 85, packSize: 10, packUnit: 'lb', yieldPct: 0.62 } } },
      { name: 'Rice', quantity: 4, unit: 'oz', source: { kind: 'item', item: { price: 25, packSize: 25, packUnit: 'lb' } } },
      { name: 'Beurre blanc', quantity: 2, unit: 'floz', source: { kind: 'recipe', recipeId: 'beurre-blanc' } },
    ],
  };

  test('a 16 fl oz batch of beurre blanc costs $9.05', () => {
    expect(formatMoney(recipeCost(book['beurre-blanc'], book))).toBe('$9.05');
  });

  test('beurre blanc costs $0.57 per fl oz', () => {
    expect(formatMoney(subRecipeCostPerUnit(book['beurre-blanc'], 'floz', book))).toBe('$0.57');
  });

  test('the plate costs $6.52', () => {
    expect(formatMoney(recipeCost(plate, book))).toBe('$6.52');
  });

  test('at $28 the plate runs 23.3%, on a 30% target', () => {
    const pct = foodCostPct(recipeCost(plate, book), 28);
    expect(formatPct(pct)).toBe('23.3%');
    expect(targetStatus(pct, 0.3)).toBe('On target');
  });

  test('suggested price at 30% rounds up to $21.75', () => {
    expect(suggestedPrice(recipeCost(plate, book), 0.3)).toBe(21.75);
  });

  test('a butter price change flows through to the plate', () => {
    const pricier = structuredClone(book);
    const butter = pricier['beurre-blanc'].lines[0].source;
    if (butter.kind === 'item') butter.item.price = 6.4;
    expect(recipeCost(plate, pricier)).toBeGreaterThan(recipeCost(plate, book));
    expect(formatMoney(recipeCost(plate, pricier) - recipeCost(plate, book))).toBe('$0.20');
  });

  test('a recipe that uses itself is refused', () => {
    const loop: RecipeBook = {
      a: { id: 'a', name: 'Sauce A', makes: { quantity: 1, unit: 'cup' }, lines: [{ name: 'B', quantity: 1, unit: 'cup', source: { kind: 'recipe', recipeId: 'b' } }] },
      b: { id: 'b', name: 'Sauce B', makes: { quantity: 1, unit: 'cup' }, lines: [{ name: 'A', quantity: 1, unit: 'cup', source: { kind: 'recipe', recipeId: 'a' } }] },
    };
    expect(() => recipeCost(loop.a, loop)).toThrow('uses itself');
  });

  test('a sub-recipe without a batch size is refused', () => {
    const noMakes: RecipeBook = { s: { ...book['beurre-blanc'], id: 's', makes: undefined } };
    expect(() => subRecipeCostPerUnit(noMakes.s, 'floz', noMakes)).toThrow('set how much the batch makes');
  });

  test('a batch of 8 portions costs one eighth per plate', () => {
    const soup: Recipe = {
      id: 'soup',
      name: 'Tomato soup',
      portions: 8,
      lines: [{ name: 'Tomatoes', quantity: 4, unit: 'lb', source: { kind: 'item', item: { price: 2, packSize: 1, packUnit: 'lb' } } }],
    };
    expect(formatMoney(costPerPortion(soup))).toBe('$1.00');
  });
});

test.describe('Pricing', () => {
  test('without a menu price there is no % yet, only a suggested price', () => {
    const check = priceCheck(6.52, 0.3);
    expect(check.pct).toBeNull();
    expect(check.suggested).toBe(21.75);
  });

  test('exactly on the target counts as on target', () => {
    expect(targetStatus(0.3, 0.3)).toBe('On target');
  });

  test('a target outside 1% to 99% is refused', () => {
    expect(() => suggestedPrice(5, 0)).toThrow('Target must be');
    expect(() => suggestedPrice(5, 1.5)).toThrow('Target must be');
  });
});

test.describe('Menu engineering', () => {
  const result = analyzeMenu([
    { name: 'Burger', cost: 4.5, price: 16, sold: 120 },
    { name: 'Salmon', cost: 6.51, price: 28, sold: 90 },
    { name: 'Short rib', cost: 11, price: 34, sold: 25 },
    { name: 'Veg pasta', cost: 3.2, price: 19, sold: 15 },
  ]);
  const byName = Object.fromEntries(result.items.map((i) => [i.name, i]));

  test('sorts every dish into the right group', () => {
    expect(byName.Salmon.class).toBe('Star');
    expect(byName.Burger.class).toBe('Plowhorse');
    expect(byName['Short rib'].class).toBe('Puzzle');
    expect(byName['Veg pasta'].class).toBe('Dog');
  });

  test('average margin per plate sold is $16.50', () => {
    expect(formatMoney(result.averageMargin)).toBe('$16.50');
  });

  test('popular means at least 17.5% of plates with 4 dishes', () => {
    expect(result.popularityLine).toBeCloseTo(0.175, 9);
  });

  test('whole-menu food cost is 26.0%', () => {
    expect(formatPct(result.menuPct)).toBe('26.0%');
  });

  test('flags the short rib as over a 30% target', () => {
    expect(byName['Short rib'].status).toBe('Over target');
  });

  test('a menu with no plates sold is refused', () => {
    expect(() => analyzeMenu([{ name: 'X', cost: 1, price: 5, sold: 0 }])).toThrow(CostingError);
  });
});
