import { expect, test } from '@playwright/test';
import { toRow, type Dish } from '../../src/lib/dishes';
import type { PrepCountLine } from '../../src/lib/inventory';
import { prepList, prepTodo } from '../../src/lib/prep';

// The prep list: par less what the last count found, rounded up to the half batch.

const sub = (id: string, name: string, prepPar?: string): Dish => ({ id, name, kind: 'sub', lines: [], menuPrice: '', targetPct: '30', makesQty: '1', makesUnit: 'gal', ...(prepPar ? { prepPar } : {}) });
const counted = (dishId: string, full: number, partial: number): PrepCountLine => ({ dishId, name: dishId, makes: '1 gal', cost: 10, full, partial, parts: [] });

const dishes: Dish[] = [
  sub('m', 'Marinara', '2.5'),
  sub('a', 'Aioli', '2'),
  sub('s', 'Veal stock', '4'),
  sub('n', 'No par'),
  { id: 'd', name: 'Short rib', kind: 'dish', lines: [], menuPrice: '38', targetPct: '30' },
];

test.describe('Prep list', () => {
  test('par less what was counted, half batches rounded up, A to Z, only what needs making', () => {
    // Marinara: 2.5 − 0.7 = 1.8 → 2. Aioli: 2 − 2 = nothing. Veal stock wasn't on the count: none, so 4.
    const list = prepList(dishes, [counted('m', 0, 0.7), counted('a', 2, 0)]);
    expect(list).toEqual([
      { dishId: 'm', name: 'Marinara', par: 2.5, have: 0.7, make: 2 },
      { dishId: 's', name: 'Veal stock', par: 4, have: 0, make: 4 },
    ]);
    expect(prepList(dishes, [counted('m', 1, 0.2)]).find((p) => p.dishId === 'm')?.make).toBe(1.5);
    expect(prepTodo(list[0])).toBe('Make 2 batches Marinara');
    expect(prepTodo({ name: 'Aioli', make: 0.5 })).toBe('Make 0.5 batches Aioli');
  });

  test('with no count yet the whole par is to make', () => {
    expect(prepList(dishes, null).map((p) => [p.name, p.make, p.have])).toEqual([
      ['Aioli', 2, null],
      ['Marinara', 2.5, null],
      ['Veal stock', 4, null],
    ]);
  });

  test('the par is saved on sub-recipes only, and kept sane', () => {
    expect(toRow(sub('m', 'Marinara', '2.5'), 'v').prep_par).toBe(2.5);
    expect(toRow(sub('m', 'Marinara', ''), 'v').prep_par).toBeNull();
    expect(toRow(sub('m', 'Marinara', '5000'), 'v').prep_par).toBeNull();
    expect(toRow({ ...dishes[4], prepPar: '3' }, 'v').prep_par).toBeNull();
  });
});
