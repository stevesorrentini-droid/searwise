import { expect, test } from '@playwright/test';
import type { Ingredient } from '../../src/lib/ingredients';
import { printableCount, printableCountPdfBytes, printableFileName } from '../../src/lib/printable-count';

// A blank count sheet to print: area by area like the count screen, A to Z, then prep. No costs.

const ing = (id: string, name: string, category: Ingredient['category'], pack_size: number, pack_unit: Ingredient['pack_unit'], area: Ingredient['area'], par: number | null = null): Ingredient => ({
  id,
  name,
  category,
  price: 50,
  pack_size,
  pack_unit,
  yield_pct: 1,
  par,
  area,
});
const ingredients = [
  ing('b', 'Butter', 'dairy', 36, 'lb', 'walk_in', 2),
  ing('c', 'Chicken thighs', 'protein', 40, 'lb', 'walk_in'),
  ing('r', 'Jasmine rice', 'dry_goods', 25, 'lb', 'dry', 1),
  ing('f', 'Fries', 'other', 6, 'each', 'freezer'),
  ing('l', 'Lemons', 'produce', 115, 'each', null),
];
const prep = [{ name: 'Marinara', makes: '1.5 gal' }, { name: 'Beurre blanc', makes: '32 fl oz' }];

test.describe('Printable count sheet', () => {
  test('areas in walking order, A to Z, unplaced ingredients after them, prep last, empty areas left off', () => {
    const sheet = printableCount(ingredients, prep, 'Legacy Hotel');
    expect(sheet.sections.map((s) => s.heading)).toEqual(['Walk-in cooler', 'Freezer', 'Dry storage', 'Not placed yet', 'Prep']);
    expect(sheet.sections[0].rows.map((r) => r.name)).toEqual(['Butter', 'Chicken thighs']);
    expect(sheet.sections[4].rows.map((r) => r.name)).toEqual(['Beurre blanc', 'Marinara']);
    expect(sheet.rows).toBe(7);
  });

  test('each row: pack and category, the open pack in its own unit, par only when set; prep in tenths of a batch', () => {
    const sheet = printableCount(ingredients, prep);
    expect(sheet.sections[0].rows[0]).toEqual({ name: 'Butter', detail: '36 lb pack · Dairy and eggs', open: 'lb', par: '2' });
    expect(sheet.sections[1].rows[0]).toEqual({ name: 'Fries', detail: '6 each pack · Other', open: 'each', par: '' });
    expect(sheet.sections[4].rows[1]).toEqual({ name: 'Marinara', detail: 'Makes 1.5 gal', open: 'tenths', par: '' });
  });

  test('the PDF has every ingredient, the prep and the blanks to fill in, and no costs', () => {
    const pdf = Buffer.from(printableCountPdfBytes(printableCount(ingredients, prep, 'Legacy Hotel'), new Date('2026-12-23T12:00:00'))).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    for (const text of ['Legacy Hotel count', 'Walk-in cooler', 'Chicken thighs', 'Marinara', 'Counted by', 'Notes', 'Page 1 of 1']) expect(pdf).toContain(`(${text}`);
    expect(pdf).not.toContain('$50');
  });

  test('file name: the venue and the day', () => {
    expect(printableFileName(printableCount([], [], 'Legacy Hotel'), new Date(2026, 11, 23))).toBe('legacy-hotel-count-sheet-2026-12-23');
    expect(printableFileName(printableCount([], []), new Date(2026, 0, 5))).toBe('count-sheet-2026-01-05');
  });
});
