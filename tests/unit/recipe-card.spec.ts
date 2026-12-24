import { expect, test } from '@playwright/test';
import type { Dish, DishLine } from '../../src/lib/dishes';
import { amountText, recipeCard, recipeCardsPdfBytes, recipeFileName, shortNumber } from '../../src/lib/recipe-card';

// Recipe cards for the line: amounts scaled to what you're making, allergens, description, no costs.

const line = (id: string, name: string, qty: string, unit: DishLine['unit']): DishLine => ({ id, name, price: '4.50', packSize: '1', packUnit: 'lb', yieldPct: '100', qty, unit });
const shortRib: Dish = {
  id: 'd1',
  name: 'Braised short rib',
  kind: 'dish',
  lines: [line('a', 'Bone-in short rib', '14', 'oz'), line('b', 'Butter', '1', 'oz'), line('c', 'Heavy cream', '2', 'floz'), line('d', '', '3', 'oz')],
  menuPrice: '38',
  targetPct: '30',
  matrix: { allergens: { milk: 'contains', eggs: 'removable' }, checked: true, description: 'Red-wine braised, potato purée', note: '' },
};
const marinara: Dish = { id: 's1', name: 'Marinara', kind: 'sub', lines: [line('t', 'San Marzano tomatoes', '2', 'each'), line('g', 'Garlic', '1.5', 'oz')], menuPrice: '', targetPct: '30', makesQty: '1.5', makesUnit: 'gal' };

test.describe('Recipe card', () => {
  test('a dish per plate: amounts, checked allergens (removable said so), description; blank lines dropped', () => {
    expect(recipeCard(shortRib)).toEqual({
      name: 'Braised short rib',
      yield: 'Per plate',
      ingredients: ['14 oz Bone-in short rib', '1 oz Butter', '2 fl oz Heavy cream'],
      allergens: ['Milk', 'Eggs (can leave off)'],
      description: 'Red-wine braised, potato purée',
      sub: false,
    });
  });

  test('scaled to 10 plates: amounts times 10, with the bigger unit beside big ones', () => {
    const card = recipeCard(shortRib, 10);
    expect(card.yield).toBe('For 10 plates');
    expect(card.ingredients).toEqual(['140 oz (8.75 lb) Bone-in short rib', '10 oz Butter', '20 fl oz Heavy cream']);
  });

  test('a sub-recipe: what a batch makes, doubled or halved', () => {
    expect(recipeCard(marinara).yield).toBe('Makes 1.5 gal');
    expect(recipeCard(marinara, 2)).toMatchObject({ yield: 'Makes 3 gal (2 batches)', ingredients: ['4 each San Marzano tomatoes', '3 oz Garlic'], allergens: [], sub: true });
    expect(recipeCard(marinara, 0.5).yield).toBe('Makes 0.75 gal (half batch)');
  });

  test('unchecked allergens are not printed', () => {
    expect(recipeCard({ ...shortRib, matrix: { ...shortRib.matrix!, checked: false } }).allergens).toEqual([]);
  });

  test('amounts: decimals, bigger units, gallons for lots of fluid ounces, blanks stay blank', () => {
    expect(amountText('1,5', 'oz', 1)).toBe('1.5 oz');
    expect(amountText('2', 'g', 1000)).toBe('2000 g (2 kg)');
    expect(amountText('8', 'floz', 30)).toBe('240 fl oz (1.88 gal)');
    expect(amountText('16', 'oz', 1)).toBe('16 oz');
    expect(amountText('', 'oz', 5)).toBe('');
    expect(shortNumber(1 / 3)).toBe('0.33');
  });

  test('the PDF has the cards and no prices; file names', () => {
    const pdf = Buffer.from(recipeCardsPdfBytes([recipeCard(shortRib, 10), recipeCard(marinara)], 'Harbor & Vine')).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    // PDF strings escape their own parentheses: "(8.75 lb)" is written "\\(8.75 lb\\)".
    const esc = (t: string) => t.replace(/[()]/g, (c) => `\\${c}`);
    for (const text of ['Braised short rib', 'For 10 plates', '140 oz (8.75 lb) Bone-in short rib', 'Allergens: Milk, Eggs (can leave off)', 'Marinara', 'Makes 1.5 gal']) expect(pdf).toContain(`(${esc(text)}`);
    expect(pdf).not.toContain('$');
    expect(pdf).not.toContain('4.50');
    expect(recipeFileName([recipeCard(shortRib)], new Date(2026, 11, 24))).toBe('braised-short-rib-recipe-card-2026-12-24');
    expect(recipeFileName([recipeCard(shortRib), recipeCard(marinara)], new Date(2026, 11, 24))).toBe('recipe-cards-2026-12-24');
  });
});
