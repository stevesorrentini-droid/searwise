import { expect, test } from '@playwright/test';
import { formatMoney } from '../../src/lib/costing';
import { context, dishCost, lineCost, linkLine, linkSubRecipe, subRecipeUnitCost, toRow, type Dish, type DishLine } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import { checkMenu } from '../../src/lib/menu-check';

// Sub-recipes and the menu check-up. Every expected value is worked out by hand in the comments.

const butter: Ingredient = { id: 'butter', name: 'Butter', category: 'dairy', price: 4.8, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null };
const cream: Ingredient = { id: 'cream', name: 'Heavy cream', category: 'dairy', price: 6, pack_size: 32, pack_unit: 'floz', yield_pct: 1, par: null };

const blank: DishLine = { id: '', name: '', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '', unit: 'oz' };
const typed = (id: string, price: string, packSize: string, packUnit: DishLine['packUnit'], qty: string, unit: DishLine['unit']): DishLine => ({
  ...blank,
  id,
  name: id,
  price,
  packSize,
  packUnit,
  qty,
  unit,
});
const uses = (id: string, sub: Dish, qty: string): DishLine => ({ ...linkSubRecipe({ ...blank, id, qty }, sub), qty });

// Beurre blanc: 16 oz butter ($4.80) + 16 fl oz cream ($3.00) = $7.80 a batch, makes 32 fl oz = $0.24375 per fl oz.
const beurreBlanc: Dish = {
  id: 'bb',
  name: 'Beurre blanc',
  kind: 'sub',
  lines: [
    { ...linkLine({ ...blank, id: 'l1' }, butter), qty: '16', unit: 'oz' },
    { ...linkLine({ ...blank, id: 'l2' }, cream), qty: '16', unit: 'floz' },
  ],
  menuPrice: '',
  targetPct: '30',
  makesQty: '32',
  makesUnit: 'floz',
};

// Halibut: 6 oz at $30/lb ($11.25) + 2 fl oz beurre blanc ($0.4875) = $11.7375.
const halibut: Dish = {
  id: 'hal',
  name: 'Halibut',
  kind: 'dish',
  lines: [typed('fish', '30', '1', 'lb', '6', 'oz'), uses('sauce', beurreBlanc, '2')],
  menuPrice: '36',
  targetPct: '30',
};

const ctx = (ingredients = [butter, cream], dishes: Dish[] = [beurreBlanc, halibut]) => context(ingredients, dishes);

test.describe('sub-recipes', () => {
  test('a batch costs per unit of what it makes', () => {
    expect(subRecipeUnitCost(beurreBlanc, 'floz', ctx())).toBeCloseTo(0.24375, 6);
    // 32 fl oz is 4 cups, so a cup is $1.95.
    expect(formatMoney(subRecipeUnitCost(beurreBlanc, 'cup', ctx()))).toBe('$1.95');
  });

  test('a dish line using a sub-recipe costs the portion used', () => {
    const r = lineCost(halibut.lines[1], ctx());
    expect(r.cost).toBeCloseTo(0.4875, 6);
    expect(r.sub?.id).toBe('bb');
    expect(formatMoney(dishCost(halibut.lines, ctx(), [halibut.id]).total!)).toBe('$11.74');
  });

  test('butter going up reprices the sauce and every plate using it', () => {
    // Butter at $6.40: $9.40 a batch, $0.29375 per fl oz, so 2 fl oz is $0.5875 and the plate is $11.8375.
    const pricier = ctx([{ ...butter, price: 6.4 }, cream]);
    expect(formatMoney(dishCost(halibut.lines, pricier, [halibut.id]).total!)).toBe('$11.84');
  });

  test('sub-recipes can use other sub-recipes', () => {
    // Sauce base: 16 fl oz beurre blanc ($3.90) + 16 fl oz cream ($3.00) = $6.90 for 32 fl oz, $0.215625 per fl oz.
    const base: Dish = {
      id: 'base',
      name: 'Sauce base',
      kind: 'sub',
      lines: [uses('a', beurreBlanc, '16'), { ...linkLine({ ...blank, id: 'b' }, cream), qty: '16', unit: 'floz' }],
      menuPrice: '',
      targetPct: '30',
      makesQty: '32',
      makesUnit: 'floz',
    };
    const plate = [uses('p', base, '4')];
    expect(formatMoney(dishCost(plate, ctx(undefined, [beurreBlanc, base])).total!)).toBe('$0.86');
  });

  test('a sub-recipe that ends up using itself is caught, not looped forever', () => {
    const a: Dish = { ...beurreBlanc, id: 'a', name: 'Sauce A', lines: [] };
    const b: Dish = { ...beurreBlanc, id: 'b', name: 'Sauce B', lines: [uses('x', a, '1')] };
    a.lines = [uses('y', b, '1')];
    const r = lineCost(uses('z', a, '1'), ctx(undefined, [a, b]));
    expect(r.cost).toBeNull();
    expect(r.error).toContain('ends up using itself');
  });

  test('a deleted sub-recipe says so', () => {
    const r = lineCost({ ...uses('z', beurreBlanc, '2'), name: 'Beurre blanc' }, ctx(undefined, []));
    expect(r.cost).toBeNull();
    expect(r.error).toBe('Beurre blanc was deleted. Pick it again or remove this line.');
  });

  test('a sub-recipe without a batch size asks for one', () => {
    const noMakes = { ...beurreBlanc, makesQty: '' };
    const r = lineCost(uses('z', noMakes, '2'), ctx(undefined, [noMakes]));
    expect(r.error).toBe('Beurre blanc: set how much one batch makes.');
  });

  test('a sauce made by volume cannot be used by weight', () => {
    const r = lineCost({ ...uses('z', beurreBlanc, '2'), unit: 'oz' }, ctx());
    expect(r.cost).toBeNull();
    expect(r.error).toBeTruthy();
  });

  test('saving a sub-recipe keeps its batch size and drops menu fields', () => {
    expect(toRow({ ...beurreBlanc, menuPrice: '12', sold: '4' }, 'v')).toMatchObject({
      kind: 'sub',
      makes_qty: 32,
      makes_unit: 'floz',
      menu_price: null,
      target_pct: null,
      sold: null,
    });
    expect(toRow({ ...halibut, makesQty: '10', sold: '12' }, 'v')).toMatchObject({ kind: 'dish', makes_qty: null, makes_unit: null, sold: 12 });
  });
});

test.describe('menu check-up', () => {
  // Steak: 8 oz at $20/lb = $10.00, priced $40 = 25%, on target.
  const steak: Dish = { id: 'st', name: 'Steak frites', kind: 'dish', lines: [typed('s', '20', '1', 'lb', '8', 'oz')], menuPrice: '40', targetPct: '30' };
  // Salad: costed but no menu price yet. 4 oz at $8/lb = $2.00, so $6.75 at 30% ($6.67 rounded up).
  const salad: Dish = { id: 'sa', name: 'Little gem salad', kind: 'dish', lines: [typed('g', '8', '1', 'lb', '4', 'oz')], menuPrice: '', targetPct: '30' };

  test('lists dishes only, worst food cost first, with the fix for anything over', () => {
    const dishes = [beurreBlanc, steak, salad, halibut];
    const check = checkMenu(dishes, ctx(undefined, dishes));
    expect(check.rows.map((r) => r.dish.name)).toEqual(['Halibut', 'Steak frites', 'Little gem salad']);
    expect(check.complete).toBe(2);
    expect(check.over).toBe(1);

    const [hal, st, sa] = check.rows;
    // $11.7375 / $36 = 32.6%. At 30% it needs $39.125, rounded up to $39.25.
    expect(hal.pct).toBeCloseTo(11.7375 / 36, 6);
    expect(hal.status).toBe('Over target');
    expect(hal.suggested).toBe(39.25);
    expect(st.status).toBe('On target');
    expect(sa.pct).toBeNull();
    expect(sa.suggested).toBe(6.75);

    // No sales entered: a plain average of the two priced dishes. Repricing halibut adds $3.25.
    expect(check.weighted).toBe(false);
    expect(check.menuPct).toBeCloseTo((11.7375 / 36 + 0.25) / 2, 6);
    expect(check.repriceGain).toBeCloseTo(3.25, 6);
    expect(hal.group).toBeNull();
  });

  test('plates sold turn on menu engineering groups', () => {
    // Steak sells 90 of 100 at a $30 margin: a Star. Halibut sells 10 at a $24.26 margin: a Dog.
    const dishes = [beurreBlanc, { ...steak, sold: '90' }, { ...halibut, sold: '10' }, salad];
    const check = checkMenu(dishes, ctx(undefined, dishes));
    expect(check.weighted).toBe(true);
    const byName = Object.fromEntries(check.rows.map((r) => [r.dish.name, r]));
    expect(byName['Steak frites'].group).toBe('Star');
    expect(byName['Halibut'].group).toBe('Dog');
    expect(byName['Halibut'].advice).toContain('Rework it');
    expect(byName['Little gem salad'].group).toBeNull();
    // Weighted by sales: total cost over total revenue across plates sold.
    expect(check.menuPct).toBeCloseTo((90 * 10 + 10 * 11.7375) / (90 * 40 + 10 * 36), 4);
  });

  test('a broken line shows why the dish has no cost', () => {
    const broken: Dish = { ...halibut, id: 'br', name: 'Broken', lines: [{ ...uses('z', beurreBlanc, '2'), name: 'Beurre blanc' }] };
    const check = checkMenu([broken], ctx(undefined, [broken]));
    expect(check.rows[0].cost).toBeNull();
    expect(check.rows[0].costProblem).toContain('was deleted');
  });
});
