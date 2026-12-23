import { expect, test } from '@playwright/test';
import { cleanCourse, context, toRow, type Dish, type DishLine } from '../../src/lib/dishes';
import { checkMenu, isOnList, listCounts, MENU_LISTS } from '../../src/lib/menu-check';

// Menu lists: every dish is on the full menu; a course puts it on Starters, Mains, Sides or Desserts;
// a signature tick also puts it on Signature dishes. Sub-recipes are on none of them.

const line = (id: string, price: string): DishLine => ({
  id,
  name: id,
  price,
  packSize: '1',
  packUnit: 'each',
  yieldPct: '100',
  qty: '1',
  unit: 'each',
});
const dish = (id: string, cost: string, price: string, extra: Partial<Dish> = {}): Dish => ({
  id,
  name: id,
  kind: 'dish',
  lines: [line(`${id}-l`, cost)],
  menuPrice: price,
  targetPct: '30',
  ...extra,
});

// Costs and prices chosen so each food cost % is easy to check by hand.
const burrata = dish('Burrata', '4', '16', { course: 'starter' }); // 25%
const shortRib = dish('Short rib', '14', '38', { course: 'main', signature: true }); // 36.8%, over 30%
const halibut = dish('Halibut', '12', '42', { course: 'main' }); // 28.6%
const fries = dish('Truffle fries', '2', '9', { course: 'side', signature: true }); // 22.2%
const budino = dish('Budino', '3', '12', { course: 'dessert' }); // 25%
const special = dish('Chef special', '10', '30'); // no course: full menu only
const sauce: Dish = { ...dish('Demi-glace', '20', ''), kind: 'sub', makesQty: '32', makesUnit: 'floz', course: 'main', signature: true };
const all = [burrata, shortRib, halibut, fries, budino, special, sauce];
const ctx = context([], all);

test.describe('Menu lists', () => {
  test('the six lists, in order', () => {
    expect(MENU_LISTS.map((m) => m.label)).toEqual(['Full menu', 'Signature dishes', 'Starters', 'Mains', 'Sides', 'Desserts']);
  });

  test('each list counts its dishes; a signature main is on both; sub-recipes are on none', () => {
    expect(listCounts(all)).toEqual({ full: 6, signature: 2, starter: 1, main: 2, side: 1, dessert: 1 });
    expect(isOnList(shortRib, 'signature')).toBe(true);
    expect(isOnList(shortRib, 'main')).toBe(true);
    expect(isOnList(special, 'full')).toBe(true);
    expect(MENU_LISTS.filter((m) => isOnList(special, m.key)).map((m) => m.key)).toEqual(['full']);
    expect(MENU_LISTS.some((m) => isOnList(sauce, m.key))).toBe(false);
  });

  test('the check-up for one list only looks at that list', () => {
    const mains = checkMenu(all, ctx, 'main');
    expect(mains.rows.map((r) => r.dish.name)).toEqual(['Short rib', 'Halibut']);
    expect(mains.over).toBe(1);
    // Average of 14/38 and 12/42.
    expect(mains.menuPct).toBeCloseTo((14 / 38 + 12 / 42) / 2, 6);
    // Short rib at 30% is $46.67, rounded up to the next quarter: $46.75; adds $8.75 a plate.
    expect(mains.repriceGain).toBeCloseTo(8.75, 6);

    const signature = checkMenu(all, ctx, 'signature');
    expect(signature.rows.map((r) => r.dish.name)).toEqual(['Short rib', 'Truffle fries']);

    expect(checkMenu(all, ctx).rows).toHaveLength(6);
    expect(checkMenu(all, ctx, 'dessert').rows.map((r) => r.dish.name)).toEqual(['Budino']);
  });

  test('Stars and Dogs are worked out within the list', () => {
    const sold = all.map((d) => ({ ...d, sold: d.id === 'Short rib' ? '120' : d.id === 'Halibut' ? '40' : '60' }));
    const mains = checkMenu(sold, context([], sold), 'main');
    // Two mains: short rib sells more (120 vs 40) and has the lower margin ($24 vs $30).
    expect(mains.rows.find((r) => r.dish.name === 'Short rib')!.group).toBe('Plowhorse');
    expect(mains.rows.find((r) => r.dish.name === 'Halibut')!.group).toBe('Puzzle');
  });

  test('course and signature are saved for dishes, never for sub-recipes, and bad values are dropped', () => {
    expect(toRow(shortRib, 'v')).toMatchObject({ course: 'main', signature: true });
    expect(toRow(special, 'v')).toMatchObject({ course: null, signature: false });
    expect(toRow(sauce, 'v')).toMatchObject({ course: null, signature: false });
    expect(toRow({ ...special, course: 'brunch' as never }, 'v')).toMatchObject({ course: null });
    expect(cleanCourse('dessert')).toBe('dessert');
    expect(cleanCourse('Dessert')).toBeNull();
  });
});
