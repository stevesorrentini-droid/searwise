/**
 * A built-in sample: what a scan of a Sysco-style invoice gives a demo kitchen. Lets anyone see
 * invoice scanning work (matching, price rises, dishes pushed over target) before signing in,
 * without spending AI time. Nothing from the sample is ever saved.
 */
import type { Dish, DishLine } from './dishes';
import type { Ingredient } from './ingredients';
import { cleanInvoice, type InvoiceRead } from './invoice';

/** The demo kitchen's price list before this invoice. All at 100% yield to keep the sums plain. */
export const SAMPLE_BEFORE: Ingredient[] = [
  { id: 'sample-chicken', name: 'Chicken breast, boneless skinless', category: 'protein', price: 115.6, pack_size: 40, pack_unit: 'lb', yield_pct: 1, par: null },
  { id: 'sample-salmon', name: 'Salmon fillet, skin-on', category: 'seafood', price: 10.5, pack_size: 1, pack_unit: 'lb', yield_pct: 1, par: null },
  { id: 'sample-romaine', name: 'Romaine hearts', category: 'produce', price: 36.72, pack_size: 36, pack_unit: 'each', yield_pct: 1, par: null },
  { id: 'sample-cream', name: 'Heavy cream 40%', category: 'dairy', price: 52.8, pack_size: 384, pack_unit: 'floz', yield_pct: 1, par: null },
  { id: 'sample-rice', name: 'Jasmine rice', category: 'dry_goods', price: 23, pack_size: 25, pack_unit: 'lb', yield_pct: 1, par: null },
];

const linked = (id: string, ingredientId: string, qty: string, unit: DishLine['unit']): DishLine => {
  const ing = SAMPLE_BEFORE.find((i) => i.id === ingredientId)!;
  return { id, name: ing.name, price: String(ing.price), packSize: String(ing.pack_size), packUnit: ing.pack_unit, yieldPct: '100', qty, unit, ingredientId };
};
const typed = (id: string, name: string, cost: string): DishLine => ({
  id, name, price: cost, packSize: '1', packUnit: 'each', yieldPct: '100', qty: '1', unit: 'each',
});

/**
 * Grilled chicken Caesar: 7 oz chicken ($1.26) + a romaine heart ($1.02) + $2.50 of the rest = $4.78
 * on a $16 plate, 29.9%. After the invoice: $1.42 + $1.08 + $2.50 = $5.00, 31.2%, over target.
 * Seared salmon: 6 oz salmon ($3.94) + 5 oz rice ($0.29) + $1.75 of the rest = $5.98 on $28, 21.3%;
 * after: $4.44 + $0.31 + $1.75 = $6.50, 23.2%.
 */
export const SAMPLE_DISHES: Dish[] = [
  {
    id: 'sample-caesar',
    name: 'Grilled chicken Caesar',
    kind: 'dish',
    lines: [linked('c1', 'sample-chicken', '7', 'oz'), linked('c2', 'sample-romaine', '1', 'each'), typed('c3', 'Parmesan, croutons, dressing', '2.50')],
    menuPrice: '16',
    targetPct: '30',
  },
  {
    id: 'sample-salmon-plate',
    name: 'Seared salmon',
    kind: 'dish',
    lines: [linked('s1', 'sample-salmon', '6', 'oz'), linked('s2', 'sample-rice', '5', 'oz'), typed('s3', 'Vegetables and sauce', '1.75')],
    menuPrice: '28',
    targetPct: '30',
  },
];

/** What the AI would read off the sample invoice, before cleaning. */
const SAMPLE_RAW = {
  vendor: 'Sysco (sample)',
  invoice_date: '12/07/2026',
  lines: [
    { name: 'Chicken breast, boneless skinless', category: 'protein', pack_text: '4/10 LB', pack_size: 40, pack_unit: 'lb', price: 129.6, catch_weight: false, quantity: 2, note: null },
    { name: 'Salmon fillet, skin-on', category: 'seafood', pack_text: '1/10 LB AVG', pack_size: null, pack_unit: null, price: 11.85, catch_weight: true, quantity: 18.4, note: null },
    { name: 'Romaine hearts', category: 'produce', pack_text: '12/3 CT', pack_size: 36, pack_unit: 'each', price: 38.88, catch_weight: false, quantity: 1, note: null },
    { name: 'Heavy cream 40%', category: 'dairy', pack_text: '12/32 OZ', pack_size: 384, pack_unit: 'floz', price: 54, catch_weight: false, quantity: 1, note: null },
    { name: 'Jasmine rice', category: 'dry_goods', pack_text: '1/25 LB', pack_size: 25, pack_unit: 'lb', price: 24.5, catch_weight: false, quantity: 2, note: null },
    { name: 'Butter, unsalted', category: 'dairy', pack_text: '36/1 LB', pack_size: 36, pack_unit: 'lb', price: 118.8, catch_weight: false, quantity: 1, note: null },
    { name: 'Lemons', category: 'produce', pack_text: '1/115 CT', pack_size: 115, pack_unit: 'each', price: 42, catch_weight: false, quantity: 1, note: null },
    { name: 'Chicken thighs, boneless', category: 'protein', pack_text: '4/10 LB', pack_size: 40, pack_unit: 'lb', price: -38.5, catch_weight: false, quantity: 1, note: 'returned' },
    { name: 'Fuel surcharge', category: 'non_food', pack_text: '', pack_size: null, pack_unit: null, price: 4.95, catch_weight: false, quantity: 1, note: null },
  ],
};

export function sampleRead(): InvoiceRead {
  return cleanInvoice(SAMPLE_RAW);
}
