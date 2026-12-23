import { expect, test } from '@playwright/test';
import { cleanDraft } from '../../src/lib/count-drafts';
import type { Dish, DishLine } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import { countValue, inPrep, lineFor, prepOnHand, usageBetween, type FoodCount } from '../../src/lib/inventory';
import { inventoryReport } from '../../src/lib/inventory-export';
import { cleanPrepLine, countablePrep, formatBatches, resumePrep } from '../../src/lib/prep';

// Prep on the count: sub-recipes counted in batches, worth what a batch costs to make, and the
// ingredients in them still on hand. Worked out by hand in the comments.

const ing = (id: string, name: string, over: Partial<Ingredient>): Ingredient => ({
  id, name, category: 'other', price: 0, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null, area: null, ...over,
});
// $118.80 for 36 lb: $3.30 a lb.
const butter = ing('bu', 'Butter', { category: 'dairy', price: 118.8, pack_size: 36, area: 'walk_in' });
// $36 for 6 × #10 cans of 6.5 lb = 39 lb: about $0.92 a lb.
const tomatoes = ing('to', 'Crushed tomatoes', { category: 'dry_goods', price: 36, pack_size: 39, area: 'dry' });
const INGREDIENTS = [butter, tomatoes];

const linked = (i: Ingredient, qty: string, unit: DishLine['unit']): DishLine => ({
  id: `${i.id}-${qty}`, name: i.name, price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty, unit, ingredientId: i.id,
});
/** 1 lb of butter (and $1 of shallots, typed in) makes 32 fl oz: $4.30 a batch. */
const beurreBlanc: Dish = {
  id: 'bb', name: 'Beurre blanc', kind: 'sub', menuPrice: '', targetPct: '30', makesQty: '32', makesUnit: 'floz',
  lines: [linked(butter, '16', 'oz'), { id: 'sh', name: 'Shallots', price: '1', packSize: '1', packUnit: 'each', yieldPct: '100', qty: '1', unit: 'each' }],
};
/** 13 lb of tomatoes (a third of a case, $12) makes 1.5 gal. */
const marinara: Dish = { id: 'mr', name: 'Marinara', kind: 'sub', menuPrice: '', targetPct: '30', makesQty: '1.5', makesUnit: 'gal', lines: [linked(tomatoes, '13', 'lb')] };
/** A vodka sauce made from marinara: 1 gal of it is two-thirds of a batch, so 8⅔ lb of tomatoes. */
const vodkaSauce: Dish = {
  id: 'vs', name: 'Vodka sauce', kind: 'sub', menuPrice: '', targetPct: '30', makesQty: '1', makesUnit: 'gal',
  lines: [{ id: 'm', name: 'Marinara', price: '', packSize: '', packUnit: 'lb', yieldPct: '100', qty: '1', unit: 'gal', recipeId: 'mr' }],
};
const plate: Dish = { id: 'pl', name: 'Rigatoni', kind: 'dish', menuPrice: '22', targetPct: '30', lines: [linked(tomatoes, '4', 'oz')] };
const noYield: Dish = { ...marinara, id: 'ny', name: 'Stock (no yield yet)', makesQty: '' };
const DISHES = [beurreBlanc, marinara, vodkaSauce, plate, noYield];

test.describe('prep that can be counted', () => {
  test('sub-recipes with what a batch makes, A to Z; plates and ones with no yield are left out', () => {
    expect(countablePrep(DISHES, INGREDIENTS).map((p) => p.name)).toEqual(['Beurre blanc', 'Marinara', 'Vodka sauce']);
  });

  test('a batch: what it makes, what it costs, and the packs inside it', () => {
    const [bb, mr] = countablePrep(DISHES, INGREDIENTS);
    expect(bb).toMatchObject({ dishId: 'bb', makes: '32 fl oz', cost: 4.3, full: 0, partial: 0 });
    // 1 lb of a 36 lb case.
    expect(bb.parts).toEqual([{ ingredientId: 'bu', packs: expect.closeTo(1 / 36, 5) }]);
    expect(mr.cost).toBe(12);
    expect(mr.parts[0].packs).toBeCloseTo(1 / 3, 5);
  });

  test('a sub-recipe made from another counts the ingredients inside that one', () => {
    const vs = countablePrep(DISHES, INGREDIENTS).find((p) => p.dishId === 'vs')!;
    // 1 gal of marinara is 2/3 of a 1.5 gal batch: 2/3 × 1/3 case = 2/9 of a case of tomatoes.
    expect(vs.parts).toEqual([{ ingredientId: 'to', packs: expect.closeTo(2 / 9, 5) }]);
    expect(vs.cost).toBe(8);
  });
});

test.describe('prep on a count', () => {
  const prep = countablePrep(DISHES, INGREDIENTS);
  const withPrep = (amounts: Record<string, [number, number]>) =>
    prep.map((p) => (amounts[p.dishId] ? { ...p, full: amounts[p.dishId][0], partial: amounts[p.dishId][1] } : p));

  test('counted like a pack: full batches plus tenths of the open one', () => {
    expect(prepOnHand({ full: 2, partial: 0.5 })).toBe(2.5);
    expect(prepOnHand({ full: -1, partial: 3 })).toBe(0.9);
    expect(formatBatches(2.5)).toBe('2.5 batches');
    expect(formatBatches(1)).toBe('1 batch');
  });

  test('worth what it costs to make, and part of what the count is worth', () => {
    const value = countValue([{ ...lineFor(butter), full: 1 }], withPrep({ mr: [3, 0], bb: [0, 0.5] }));
    // 3 × $12 + 0.5 × $4.30
    expect(value.prep).toBeCloseTo(38.15, 2);
    expect(value.total).toBeCloseTo(118.8 + 38.15, 2);
  });

  test('a pot of marinara made since the last count has not "used" its tomatoes', () => {
    const before: FoodCount = { id: 'a', countedAt: '2026-12-01T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(tomatoes), full: 2, loose: 0 }] };
    const shelf = [{ ...lineFor(tomatoes), full: 1, loose: 0 }];
    // A case was opened for 3 batches of marinara: a whole case went in, and it's all still in the walk-in.
    const now: FoodCount = { id: 'b', countedAt: '2026-12-08T22:00:00Z', note: '', sales: [], lines: shelf, prep: withPrep({ mr: [3, 0] }) };
    expect(inPrep(now.prep).get('to')).toBe(1);
    expect(usageBetween(before, { ...now, prep: [] })[0].used).toBe(1);
    expect(usageBetween(before, now)[0]).toMatchObject({ start: 2, end: 2, used: 0, startInPrep: 0, endInPrep: 1 });
  });

  test('prep used up since the last count is used', () => {
    const before: FoodCount = { id: 'a', countedAt: '2026-12-01T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(tomatoes), full: 1, loose: 0 }], prep: withPrep({ mr: [3, 0] }) };
    const now: FoodCount = { id: 'b', countedAt: '2026-12-08T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(tomatoes), full: 1, loose: 0 }] };
    expect(usageBetween(before, now)[0]).toMatchObject({ start: 2, end: 1, used: 1 });
  });

  test('picked up again: what was typed stays, new prep appears', () => {
    const resumed = resumePrep([{ ...prep[1], full: 2, partial: 0.3 }], prep);
    expect(resumed.map((p) => [p.dishId, p.full, p.partial])).toEqual([
      ['bb', 0, 0],
      ['mr', 2, 0.3],
      ['vs', 0, 0],
    ]);
    expect(cleanDraft({ date: '2026-12-08', lines: [lineFor(butter)], sales: [], prep: [{ ...prep[0], full: 1 }, 'junk'] })?.prep).toHaveLength(1);
  });

  test('a stored line is checked: junk dropped, numbers kept in range', () => {
    expect(cleanPrepLine(null)).toBeNull();
    expect(cleanPrepLine({ dishId: 'x' })).toBeNull();
    expect(cleanPrepLine({ dishId: 'x', name: 'Stock', makes: '2 gal', cost: '3', full: 2.7, partial: 1.5, parts: [{ ingredientId: 'to', packs: -1 }, {}] })).toEqual({
      dishId: 'x', name: 'Stock', makes: '2 gal', cost: 3, full: 2, partial: 0.9, parts: [{ ingredientId: 'to', packs: 0 }],
    });
  });

  test('in the download: a Prep section, its value in the total, and prep noted on usage', () => {
    const before: FoodCount = { id: 'a', countedAt: '2026-12-01T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(tomatoes), full: 2, loose: 0 }] };
    const now: FoodCount = { id: 'b', countedAt: '2026-12-08T22:00:00Z', note: '', sales: [], lines: [{ ...lineFor(tomatoes), full: 1, loose: 0 }], prep: withPrep({ mr: [3, 0] }) };
    const report = inventoryReport(now, before, INGREDIENTS, DISHES);
    const section = report.sections.find((s) => s.title === 'Prep')!;
    expect(section.rows[0]).toEqual(['Marinara', '1.5 gal', 3, 0, 3, 12, 36]);
    // The Count section is the shelf; Value by category adds the prep.
    expect(report.sections[0].total?.[8]).toBe(36);
    const byCategory = report.sections.find((s) => s.title === 'Value by category')!;
    expect(byCategory.total?.[2]).toBe(72);
    expect(report.sections.find((s) => s.title === 'Usage and variance')?.note).toContain('counted prep');
    // No prep counted: as before.
    expect(inventoryReport({ ...now, prep: [] }, before, INGREDIENTS, DISHES).sections.map((s) => s.title)).not.toContain('Prep');
  });
});
