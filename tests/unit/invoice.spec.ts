import { expect, test } from '@playwright/test';
import type { Ingredient } from '../../src/lib/ingredients';
import {
  cleanInvoice,
  cleanLine,
  findMatch,
  lineProblem,
  nameKey,
  parseUnit,
  priceChange,
  summaryText,
  toIngredientInput,
  unitPriceText,
} from '../../src/lib/invoice';
import { applyUpdates, priceRiseReport } from '../../src/lib/price-alerts';
import { SAMPLE_BEFORE, SAMPLE_DISHES, sampleRead } from '../../src/lib/sample-invoice';
import { INVOICE_SCHEMA, invoiceFromResponse } from '../../src/lib/server/invoice-ai';

// Invoice scanning, without the AI: what the reader returns is cleaned and matched by these rules.

const raw = (over: Record<string, unknown> = {}) => ({
  name: 'Chicken breast, boneless skinless',
  category: 'protein',
  pack_text: '4/10 LB',
  pack_size: 40,
  pack_unit: 'lb',
  price: 129.6,
  catch_weight: false,
  quantity: 2,
  note: null,
  ...over,
});
const line = (over: Record<string, unknown> = {}) => cleanLine(raw(over))!;

const chicken: Ingredient = { id: 'ch', name: 'Chicken breast, boneless skinless', category: 'protein', price: 115.6, pack_size: 40, pack_unit: 'lb', yield_pct: 0.92, par: 2 };
const romaine: Ingredient = { id: 'ro', name: 'Romaine', category: 'produce', price: 36.72, pack_size: 36, pack_unit: 'each', yield_pct: 0.85, par: null };

test.describe('reading a line', () => {
  test('a normal case line is ticked, priced per pack', () => {
    const l = line();
    expect(l).toMatchObject({ pack_size: 40, pack_unit: 'lb', price: 129.6, quantity: 2, include: true, note: '' });
    // $129.60 / 40 lb.
    expect(unitPriceText(l)).toBe('$3.24 / lb');
  });

  test('catch weight is saved as the price per lb, whatever the box weighed', () => {
    const l = line({ name: 'Salmon fillet', category: 'seafood', pack_text: '1/10 LB AVG', pack_size: 10, pack_unit: 'lb', price: 11.85, catch_weight: true, quantity: 18.4 });
    expect(l).toMatchObject({ pack_size: 1, pack_unit: 'lb', price: 11.85, quantity: 18.4, include: true });
    expect(l.note).toBe('Catch weight: saved as the price per lb.');
  });

  test('credits, free goods and non-food start unticked, with the reason', () => {
    expect(line({ price: -38.5 })).toMatchObject({ include: false, price: null, note: 'Credit or return. Not saved.' });
    expect(line({ price: '($38.50)' }).note).toBe('Credit or return. Not saved.');
    expect(line({ price: 0 })).toMatchObject({ include: false, note: 'No charge (free goods or a promo). Not saved.' });
    expect(line({ name: 'Fuel surcharge', category: 'non_food', pack_size: null, pack_unit: null, price: 4.95 })).toMatchObject({
      include: false,
      note: 'Not food (fees, paper, cleaning). Not saved.',
    });
  });

  test('a missing price or pack asks for it instead of guessing', () => {
    expect(line({ price: null, note: 'price hard to read' })).toMatchObject({ include: false, note: 'price hard to read Enter the price.' });
    expect(line({ pack_size: null }).note).toBe('Enter the pack size and unit (a case of 4/5 LB is 20 lb).');
    // A 5,000 lb pack is a misread, not an order.
    expect(line({ pack_size: 5000 })).toMatchObject({ pack_size: null, include: false });
  });

  test("the AI's shape is never trusted", () => {
    expect(cleanLine(null)).toBeNull();
    expect(cleanLine({ name: '   ' })).toBeNull();
    expect(line({ category: 'meat', pack_unit: 'bushel', price: '$1,234.50' })).toMatchObject({ category: 'other', pack_unit: null, price: 1234.5, include: false });
  });

  test('invoice units become app units', () => {
    expect(['LB', '#', 'lbs', 'OZ', 'GAL', 'CT', 'EA', 'L', 'fl oz', 'QT'].map(parseUnit)).toEqual(['lb', 'lb', 'lb', 'oz', 'gal', 'each', 'each', 'L', 'floz', 'qt']);
    expect(parseUnit('DZ')).toBeNull();
  });

  test('the same product twice: only the first is ticked', () => {
    const read = cleanInvoice({ vendor: ' US Foods ', invoice_date: '12/07/2026', lines: [raw(), raw({ name: 'CHICKEN BREAST, BONELESS SKINLESS 4/10 LB', price: 131 })] });
    expect(read.vendor).toBe('US Foods');
    expect(read.lines.map((l) => l.include)).toEqual([true, false]);
    expect(read.lines[1].note).toContain('Same product as line 1');
  });

  test('names compare without packs, case or apostrophes', () => {
    expect(nameKey("Hellmann's Mayo 4/1 GAL")).toBe(nameKey('hellmanns mayo'));
    expect(nameKey('Romaine Hearts 12/3 CT')).toBe('romaine hearts');
  });
});

test.describe('matching your ingredients', () => {
  test('the same name updates it; the price change is per unit', () => {
    const l = line();
    expect(findMatch(l, [chicken])?.id).toBe('ch');
    // $2.89/lb -> $3.24/lb.
    expect(priceChange(l, chicken)).toBeCloseTo(3.24 / 2.89 - 1, 6);
  });

  test('a similar name only matches at a similar price', () => {
    // Romaine hearts at $1.08 each vs your Romaine at $1.02: +5.9%, same thing.
    const hearts = line({ name: 'Romaine hearts', category: 'produce', pack_size: 36, pack_unit: 'each', price: 38.88 });
    expect(findMatch(hearts, [romaine])?.id).toBe('ro');
    // At $2.00 each it's 96% more: probably a different product, so it's added new instead.
    const pricey = { ...hearts, price: 72 };
    expect(findMatch(pricey, [romaine])).toBeNull();
    // You can say it is yours, or that a match isn't.
    expect(findMatch({ ...pricey, matchId: 'ro' }, [romaine])?.id).toBe('ro');
    expect(findMatch({ ...hearts, matchId: null }, [romaine])).toBeNull();
  });

  test('a different pack unit of the same kind still compares (oz vs lb)', () => {
    // 6/2 LB written as 192 oz for $45.60 is $3.80/lb.
    const l = line({ pack_size: 192, pack_unit: 'oz', price: 45.6 });
    expect(priceChange(l, chicken)).toBeCloseTo(3.8 / 2.89 - 1, 6);
  });

  test('the same name bought another way is not overwritten, and says why', () => {
    // Your chicken is bought by weight; this line is by the piece. Dishes use it by the ounce.
    const l = line({ pack_size: 48, pack_unit: 'each', price: 96 });
    expect(findMatch(l, [chicken])).toBeNull();
    expect(lineProblem(l, [chicken])).toBe('Your Chicken breast, boneless skinless is bought by weight, this by count. Rename this line to add it separately.');
  });

  test('saving a match keeps your name, category, yield and par; a new one starts at 100% yield', () => {
    expect(toIngredientInput(line({ name: 'CHX BRST' }), chicken)).toEqual({ ...chicken, price: 129.6, pack_size: 40, pack_unit: 'lb' });
    expect(toIngredientInput(line({ name: 'Butter, unsalted', category: 'dairy', pack_size: 36, price: 118.8 }), null)).toEqual({
      name: 'Butter, unsalted',
      category: 'dairy',
      price: 118.8,
      pack_size: 36,
      pack_unit: 'lb',
      yield_pct: 1,
      par: null,
    });
  });

  test('the summary says what was saved', () => {
    expect(summaryText({ added: 2, updated: 1, failed: 0 })).toBe('Saved 3 to your ingredient list: 2 new, 1 price update.');
    expect(summaryText({ added: 0, updated: 4, failed: 1 })).toBe("Saved 4 to your ingredient list: 4 price updates. 1 couldn't be saved; fix them and save again.");
  });
});

test.describe('what the invoice changed (the sample)', () => {
  test('the sample reads as a real scan would', () => {
    const read = sampleRead();
    expect(read.lines).toHaveLength(9);
    expect(read.lines.filter((l) => l.include).map((l) => l.name)).toEqual([
      'Chicken breast, boneless skinless',
      'Salmon fillet, skin-on',
      'Romaine hearts',
      'Heavy cream 40%',
      'Jasmine rice',
      'Butter, unsalted',
      'Lemons',
    ]);
    expect(read.lines.filter((l) => l.include && findMatch(l, SAMPLE_BEFORE))).toHaveLength(5);
  });

  test('price rises and the dishes they push over target', () => {
    const saved = sampleRead()
      .lines.filter((l) => l.include)
      .map((l, n) => {
        const m = findMatch(l, SAMPLE_BEFORE);
        return { ...toIngredientInput(l, m), id: m?.id ?? `new-${n}` } as Ingredient;
      });
    const report = priceRiseReport(SAMPLE_BEFORE, applyUpdates(SAMPLE_BEFORE, saved), SAMPLE_DISHES);
    // Salmon $10.50 -> $11.85 (+12.9%), chicken $2.89 -> $3.24 (+12.1%), rice $0.92 -> $0.98 (+6.5%),
    // romaine $1.02 -> $1.08 (+5.9%). Cream $0.1375 -> $0.1406 per fl oz is +2.3%: noise, left out.
    expect(report.rises.map((r) => [r.name, Math.round(r.change * 1000) / 10])).toEqual([
      ['Salmon fillet, skin-on', 12.9],
      ['Chicken breast, boneless skinless', 12.1],
      ['Jasmine rice', 6.5],
      ['Romaine hearts', 5.9],
    ]);
    // Caesar: $4.78 -> $5.00 on $16 is 29.9% -> 31.2%, now over; at 30% it needs $16.66, so $16.75.
    // Salmon plate: $5.98 -> $6.50 on $28 is 21.3% -> 23.2%, still on target.
    expect(report.dishes).toHaveLength(2);
    expect(report.dishes[0]).toMatchObject({ name: 'Grilled chicken Caesar', nowOver: true, suggested: 16.75 });
    expect(report.dishes[0].beforePct).toBeCloseTo(4.784375 / 16, 6);
    expect(report.dishes[0].afterPct).toBeCloseTo(4.9975 / 16, 6);
    expect(report.dishes[1]).toMatchObject({ name: 'Seared salmon', nowOver: false });
    expect(report.dishes[1].afterPct).toBeCloseTo(6.5 / 28, 6);
  });
});

test.describe('the AI reply', () => {
  test('the JSON is pulled out, and a cut-off reply is refused', () => {
    expect(invoiceFromResponse({ content: [{ type: 'text', text: '{"vendor":"Sysco","invoice_date":null,"lines":[]}' }] })).toEqual({
      vendor: 'Sysco',
      invoice_date: null,
      lines: [],
    });
    expect(() => invoiceFromResponse({ content: [], stop_reason: 'max_tokens' })).toThrow('too long');
    expect(() => invoiceFromResponse({ content: [{ type: 'text', text: 'not json' }] })).toThrow('could not be read');
  });

  test('the schema asks for every field the cleaner reads', () => {
    const fields = INVOICE_SCHEMA.properties.lines.items.required;
    for (const f of ['name', 'category', 'pack_size', 'pack_unit', 'price', 'catch_weight', 'quantity']) expect(fields).toContain(f);
    expect(Object.keys(line())).toEqual(expect.arrayContaining(['pack_text', 'catch_weight']));
  });
});
