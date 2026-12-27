import { expect, test } from '@playwright/test';
import type { Dish } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import { search } from '../../src/lib/search';

// Search everything: dishes, ingredients and tools, best match first.

const ing = (id: string, name: string) => ({ id, name, category: 'protein', price: 129.6, pack_size: 40, pack_unit: 'lb', yield_pct: 1, par: null, area: null }) as unknown as Ingredient;
const dish = (id: string, name: string, kind: 'dish' | 'sub' = 'dish'): Dish => ({ id, name, kind, lines: [], menuPrice: kind === 'dish' ? '24' : '', targetPct: '30' });
const data = { dishes: [dish('d1', 'Roast chicken'), dish('s1', 'Chicken stock', 'sub'), dish('d2', 'Crème brûlée')], ingredients: [ing('i1', 'Chicken breast'), ing('i2', 'Heavy cream')] };

test.describe('Search', () => {
  test('a name start beats a word inside a name; dishes, sub-recipes and ingredients all come up', () => {
    expect(search('chick', data).map((h) => [h.kind, h.label, h.detail])).toEqual([
      ['dish', 'Chicken stock', 'Sub-recipe'],
      ['ingredient', 'Chicken breast', 'Ingredient · $129.60 for 40 lb'],
      ['dish', 'Roast chicken', 'Dish · $24.00'],
    ]);
  });

  test('accents and case do not matter; tools come up by what they are for', () => {
    expect(search('creme', data)[0]).toMatchObject({ kind: 'dish', label: 'Crème brûlée' });
    expect(search('cooling', data)[0]).toMatchObject({ kind: 'tool', tab: 'temps', label: 'Temps' });
    expect(search('allergens', data)[0]).toMatchObject({ kind: 'tool', tab: 'matrix' });
    expect(search('day dots', data)[0]).toMatchObject({ kind: 'tool', tab: 'mise' });
    expect(search('   ', data)).toEqual([]);
    expect(search('zzz', data)).toEqual([]);
  });
});
