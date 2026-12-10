import { test, expect } from '@playwright/test';
import {
  allergensInName,
  cleanMatrix,
  confirmMatrix,
  matrixStatus,
  newSuggestions,
  nextMark,
  suggestAllergens,
  suggestedMarks,
} from '../../src/lib/allergens';
import { context, toRow, type Dish, type DishLine } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import { marksText, matrixFileName, matrixTable } from '../../src/lib/matrix-export';

const sorted = (name: string) => [...allergensInName(name)].sort();

test.describe('Allergens in a name', () => {
  test('the obvious ones', () => {
    expect(sorted('Butter, unsalted')).toEqual(['milk']);
    expect(sorted('Parmigiano-Reggiano')).toEqual(['milk']);
    expect(sorted('Panko breadcrumbs')).toEqual(['gluten', 'wheat']);
    expect(sorted('Shrimp 16/20')).toEqual(['shellfish']);
    expect(sorted('Atlantic salmon, whole')).toEqual(['fish']);
    expect(sorted('Toasted sesame oil')).toEqual(['sesame']);
    expect(sorted('Pine nuts')).toEqual(['tree_nuts']);
    expect(sorted('Peanut oil')).toEqual(['peanuts']);
    expect(sorted('Firm tofu')).toEqual(['soy']);
    expect(sorted('Large eggs')).toEqual(['eggs']);
  });

  test('hidden ones: sauces and kitchen words that carry an allergen', () => {
    expect(sorted('Soy sauce')).toEqual(['gluten', 'soy', 'wheat']);
    expect(sorted('Tamari')).toEqual(['soy']);
    expect(sorted('Caesar dressing')).toEqual(['eggs', 'fish', 'milk']);
    expect(sorted('Basil pesto')).toEqual(['milk', 'tree_nuts']);
    expect(sorted('Worcestershire')).toEqual(['fish']);
    expect(sorted('Spicy mayo')).toEqual(['eggs']);
    expect(sorted('Furikake')).toEqual(['fish', 'sesame']);
    expect(sorted('Kani (imitation crab)')).toEqual(['fish', 'gluten', 'shellfish', 'wheat']);
    expect(sorted('Beer batter')).toEqual(['gluten', 'wheat']);
    expect(sorted('Malt vinegar')).toEqual(['gluten']);
    expect(sorted('Brioche bun')).toEqual(['eggs', 'gluten', 'milk', 'wheat']);
  });

  test('look-alikes that are not the allergen', () => {
    expect(allergensInName('Eggplant')).toEqual([]);
    expect(allergensInName('Nutmeg')).toEqual([]);
    expect(allergensInName('Butternut squash')).toEqual([]);
    expect(allergensInName('Coconut milk')).toEqual([]);
    expect(allergensInName('Cream of tartar')).toEqual([]);
    expect(allergensInName('Water chestnuts')).toEqual([]);
    expect(allergensInName('Rice flour')).toEqual([]);
    expect(allergensInName('Corn tortillas')).toEqual([]);
    expect(allergensInName('Ginger ale')).toEqual([]);
    expect(allergensInName('Kale')).toEqual([]);
    expect(allergensInName('Buckwheat flour')).toEqual([]);
    expect(sorted('Almond milk')).toEqual(['tree_nuts']);
    expect(sorted('Peanut butter')).toEqual(['peanuts']);
    expect(sorted('Gluten-free bread')).toEqual([]);
  });

  test('a "not" word only clears its own words', () => {
    expect(sorted('Almond milk and heavy cream')).toEqual(['milk', 'tree_nuts']);
  });
});

const ing = (id: string, name: string): Ingredient => ({ id, name, category: 'other', price: 10, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null });
const line = (id: string, name: string, extra: Partial<DishLine> = {}): DishLine => ({ id, name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '1', unit: 'oz', ...extra });

const BUTTER = ing('butter', 'Butter, unsalted');
const SALMON = ing('salmon', 'Salmon, whole');
const BEURRE: Dish = { id: 'bb', name: 'Lemon beurre blanc', kind: 'sub', lines: [line('b1', 'x', { ingredientId: 'butter' }), line('b2', 'Lemon juice')], menuPrice: '', targetPct: '30', makesQty: '16', makesUnit: 'floz' };
const PLATE: Dish = {
  id: 'p1',
  name: 'Seared salmon',
  kind: 'dish',
  lines: [line('l1', 'Salmon', { ingredientId: 'salmon' }), line('l2', 'Beurre blanc', { recipeId: 'bb' }), line('l3', 'Asparagus')],
  menuPrice: '28',
  targetPct: '30',
};
const ctx = context([BUTTER, SALMON], [BEURRE, PLATE]);

test.describe('A dish', () => {
  test('suggestions follow sub-recipes and say where they come from', () => {
    expect(suggestAllergens(PLATE, ctx)).toEqual([
      { allergen: 'milk', from: ['Lemon beurre blanc', 'Butter, unsalted (in Lemon beurre blanc)'] },
      { allergen: 'fish', from: ['Seared salmon (the dish name)', 'Salmon, whole'] },
    ]);
  });

  test('the dish name counts, even before its main ingredient is on the list', () => {
    const noSalmon: Dish = { ...PLATE, lines: [line('l1', 'Brussels'), line('l2', 'Butter'), line('l3', 'Jasmine rice')] };
    expect(suggestAllergens(noSalmon, ctx)).toEqual([
      { allergen: 'milk', from: ['Butter'] },
      { allergen: 'fish', from: ['Seared salmon (the dish name)'] },
    ]);
    expect(suggestAllergens({ ...noSalmon, name: '  ' }, ctx).map((s) => s.allergen)).toEqual(['milk']);
  });

  test('a sub-recipe that uses itself is read once, not forever', () => {
    const loop: Dish = { ...BEURRE, lines: [...BEURRE.lines, line('b3', 'more', { recipeId: 'bb' })] };
    expect(suggestAllergens(PLATE, context([BUTTER, SALMON], [loop, PLATE])).map((s) => s.allergen)).toEqual(['milk', 'fish']);
  });

  test('checking it: confirmed marks are kept, a new ingredient later asks for a check again', () => {
    expect(matrixStatus(PLATE, ctx)).toBe('unchecked');
    const suggestions = suggestAllergens(PLATE, ctx);
    const confirmed = confirmMatrix({ allergens: { ...suggestedMarks(suggestions), milk: 'removable' }, checked: false, description: ' Salmon, beurre blanc ', note: '' }, suggestions, new Date('2026-12-10T15:00:00Z'));
    expect(confirmed).toEqual({
      allergens: { milk: 'removable', fish: 'contains' },
      checked: true,
      checkedAt: '2026-12-10T15:00:00.000Z',
      description: 'Salmon, beurre blanc',
      note: '',
      seen: ['milk', 'fish'],
    });
    const checked = { ...PLATE, matrix: confirmed };
    expect(matrixStatus(checked, ctx)).toBe('checked');

    // Furikake added on top: sesame is new.
    const withFurikake = { ...checked, lines: [...checked.lines, line('l4', 'Furikake')] };
    expect(newSuggestions(withFurikake, ctx).map((s) => s.allergen)).toEqual(['sesame']);
    expect(matrixStatus(withFurikake, ctx)).toBe('recheck');
  });

  test('a suggestion left off on purpose does not come back', () => {
    // "Butter" here is vegan butter: the chef unmarks milk and confirms.
    const suggestions = suggestAllergens(PLATE, ctx);
    const confirmed = confirmMatrix({ allergens: { fish: 'contains' }, checked: false, description: '', note: '' }, suggestions);
    expect(matrixStatus({ ...PLATE, matrix: confirmed }, ctx)).toBe('checked');
  });

  test('saved matrices are never trusted', () => {
    expect(cleanMatrix({ allergens: { milk: 'contains', mustard: 'contains', fish: 'yes' }, checked: 'true', description: 5, seen: ['milk', 'x'] })).toEqual({
      allergens: { milk: 'contains' },
      checked: false,
      description: '',
      note: '',
      seen: ['milk'],
    });
    expect(cleanMatrix(null)).toEqual({ allergens: {}, checked: false, description: '', note: '' });
    // Sub-recipes don't go on the matrix.
    expect(toRow({ ...BEURRE, matrix: { allergens: { milk: 'contains' }, checked: true, description: '', note: '' } }, 'v').matrix).toEqual({});
  });

  test('a tap steps through contains, can be left off, not in it', () => {
    expect(nextMark(undefined)).toBe('contains');
    expect(nextMark('contains')).toBe('removable');
    expect(nextMark('removable')).toBeUndefined();
  });
});

test.describe('The printed matrix', () => {
  test('checked dishes only, A to Z, and which were left off', () => {
    const checked = (id: string, name: string, allergens: Record<string, string>): Dish => ({
      ...PLATE,
      id,
      name,
      matrix: cleanMatrix({ allergens, checked: true, description: `${name} desc`, note: '' }),
    });
    const table = matrixTable([checked('a', 'Tuna crudo', { fish: 'contains', soy: 'contains' }), PLATE, BEURRE, checked('b', 'Burrata', { milk: 'contains', gluten: 'removable' })]);
    expect(table.rows.map((r) => r.name)).toEqual(['Burrata', 'Tuna crudo']);
    expect(table.unchecked).toEqual(['Seared salmon']);
    expect(marksText(table.rows[0].marks)).toBe('Contains: Milk. Can be left off: Gluten.');
    expect(marksText({})).toBe('None of the major allergens.');
    expect(matrixFileName('Zoto / St. Pete', new Date(2026, 11, 10))).toBe('Searwise food matrix - Zoto St. Pete - 2026-12-10');
  });
});
