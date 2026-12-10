/**
 * Invoice reading for kitchens: turns what the AI read off a food distributor invoice (Sysco,
 * US Foods, a produce house) into price-list lines you review before anything is saved.
 * Pure functions only, so every rule here is unit-tested. Ported from Shakewise's invoice.ts and
 * rewritten for food: packs like "4/5 LB" and "6/#10", catch weight, and non-food lines.
 * The AI call itself lives in src/lib/server/invoice-ai.ts.
 */
import { ALL_UNITS, convert, dimensionOf, formatMoney, UNIT_LABELS, type Unit } from './costing';
import { CATEGORIES, type Ingredient, type IngredientCategory, type IngredientInput } from './ingredients';

/** Biggest file the app sends (hosting accepts about 4.5 MB per request). */
export const MAX_INVOICE_BYTES = 4 * 1024 * 1024;
export const INVOICE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type InvoiceMediaType = (typeof INVOICE_TYPES)[number];

/** Fees, paper, chemicals, smallwares: on the invoice, but not an ingredient. */
export type LineCategory = IngredientCategory | 'non_food';

/** One product line, ready to review. `price` is for one pack of `pack_size` `pack_unit`. */
export interface InvoiceLine {
  id: string;
  name: string;
  category: LineCategory;
  /** The pack as printed, e.g. "4/5 LB" or "6/#10", so you can check what was read. */
  pack_text: string;
  pack_size: number | null;
  pack_unit: Unit | null;
  price: number | null;
  /** How many packs came in (for catch weight, how many pounds). */
  quantity: number | null;
  /** Priced by the pound with a weight that varies (most meat and fish). Saved as $/lb. */
  catch_weight: boolean;
  /** Anything that needs a look, in plain words. */
  note: string;
  /** Ticked for saving. Starts unticked for non-food, credits, free goods and lines missing a price or pack. */
  include: boolean;
  /**
   * The ingredient this line updates, when you chose in the review: an id, or null for
   * "a new ingredient". Undefined means Searwise decides (see findMatch).
   */
  matchId?: string | null;
}

export interface InvoiceRead {
  vendor: string;
  invoiceDate: string;
  lines: InvoiceLine[];
}

/** "$1,234.50" / "26.5" / 26.5 -> 26.5; anything else -> null. */
export function parseMoney(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** "LB", "lbs", "#", "OZ", "GAL", "CT", "EA", "L" ... -> one of the app's units, or null. */
export function parseUnit(v: unknown): Unit | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/\.$/, '');
  if ((ALL_UNITS as string[]).includes(t)) return t as Unit;
  const aliases: Record<string, Unit> = {
    '#': 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
    ounce: 'oz', ounces: 'oz',
    gram: 'g', grams: 'g', gm: 'g', kilo: 'kg', kilogram: 'kg', kilograms: 'kg',
    'fl oz': 'floz', 'fl. oz': 'floz', fz: 'floz',
    gallon: 'gal', gallons: 'gal', ga: 'gal', quart: 'qt', quarts: 'qt', cups: 'cup',
    milliliter: 'ml', millilitre: 'ml', milliliters: 'ml', millilitres: 'ml', milliters: 'ml', mls: 'ml',
    liter: 'L', litre: 'L', liters: 'L', litres: 'L', l: 'L', ltr: 'L', ltrs: 'L',
    ea: 'each', ct: 'each', count: 'each', pc: 'each', pcs: 'each', piece: 'each',
  };
  return aliases[t] ?? null;
}

const LINE_CATEGORIES: readonly string[] = [...CATEGORIES, 'non_food'];

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

/** A credit or return: -28, "-28.00", "($28.00)". */
function isNegativePrice(v: unknown): boolean {
  if (typeof v === 'number') return v < 0;
  return typeof v === 'string' && /^\s*(-\s*\$?\s*[\d,.]*\d|\(\s*\$?\s*[\d,.]*\d\s*\))\s*$/.test(v);
}

let counter = 0;
const lineId = () => `line-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Most a pack can be (a 2,000 lb tote is not a kitchen order; it's a misread). */
const MAX_PACK = 2000;

/**
 * Cleans one line from the AI. Never trusts its shape: wrong types become empty, and every
 * reason a line can't be saved as-is is written into its note.
 */
export function cleanLine(raw: unknown): InvoiceLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = text(r.name, 120);
  if (!name) return null;

  const category = LINE_CATEGORIES.includes(r.category as string) ? (r.category as LineCategory) : 'other';
  const catchWeight = r.catch_weight === true;
  let price = parseMoney(r.price);
  let packSize = parseMoney(r.pack_size);
  let packUnit = parseUnit(r.pack_unit);
  const rawQuantity = parseMoney(r.quantity);
  const quantity = rawQuantity !== null && rawQuantity > 0 && rawQuantity <= 100000 ? rawQuantity : null;
  // Our own notes go after the AI's. Each one explains why a line needs a look.
  const notes = [text(r.note, 200)];
  let skip = false;

  if (category === 'non_food') {
    notes.push('Not food (fees, paper, cleaning). Not saved.');
    skip = true;
  }
  if (isNegativePrice(r.price)) {
    price = null;
    notes.push('Credit or return. Not saved.');
    skip = true;
  } else if (price === 0) {
    // Free goods show as $0.00; saving that would make every dish using it look free.
    price = null;
    notes.push('No charge (free goods or a promo). Not saved.');
    skip = true;
  }

  if (catchWeight) {
    // Meat and fish priced by the pound: save the per-pound price, whatever the box weighed.
    packSize = 1;
    packUnit = 'lb';
    notes.push('Catch weight: saved as the price per lb.');
  }
  if (packSize !== null && (packSize <= 0 || packSize > MAX_PACK)) packSize = null;

  if (!skip) {
    if (price === null) notes.push('Enter the price.');
    if (packSize === null || packUnit === null) notes.push('Enter the pack size and unit (a case of 4/5 LB is 20 lb).');
  }

  const line: InvoiceLine = {
    id: lineId(),
    name,
    category,
    pack_text: text(r.pack_text, 40),
    pack_size: packSize === null ? null : Math.round(packSize * 1000) / 1000,
    pack_unit: packUnit,
    price,
    quantity,
    catch_weight: catchWeight,
    note: notes.filter(Boolean).join(' '),
    include: false,
  };
  line.include = !skip && price !== null && packSize !== null && packUnit !== null;
  return line;
}

/** The whole read: vendor, date and every usable line. */
export function cleanInvoice(raw: unknown): InvoiceRead {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const lines = Array.isArray(r.lines) ? r.lines.map(cleanLine).filter((l): l is InvoiceLine => l !== null) : [];
  // The same product twice (a split case, two price breaks): tick only the first, or the second
  // save would overwrite the first.
  const first = new Map<string, number>();
  lines.forEach((line, i) => {
    if (!line.include) return;
    const key = nameKey(line.name);
    const earlier = first.get(key);
    if (earlier === undefined) {
      first.set(key, i);
      return;
    }
    line.include = false;
    line.note = [line.note, `Same product as line ${earlier + 1}; only one is saved. Tick this one instead to use its price.`]
      .filter(Boolean)
      .join(' ');
  });
  return { vendor: text(r.vendor, 120), invoiceDate: text(r.invoice_date, 40), lines };
}

/**
 * "Chicken Breast, Boneless 4/10 LB" and "chicken breast boneless" compare equal, and so do
 * "Hellmann's" and "Hellmanns" (the AI adds or drops apostrophes between reads).
 */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`´]/g, '')
    .replace(/\b\d+(\.\d+)?\s*\/\s*#?\d+(\.\d+)?\s*(lbs|lb|oz|ct|ea|dz|gal|qt|kg|ml|g|l|#)?\b/g, ' ')
    .replace(/\b\d+(\.\d+)?\s*(lbs|lb|oz|ct|ea|ml|l|gal|qt|kg|g)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Price per one `unit` of what this line or ingredient buys, or null when it can't be worked out. */
export function pricePer(item: { price: number | null; pack_size: number | null; pack_unit: Unit | null }, unit: Unit): number | null {
  if (item.price === null || item.pack_size === null || item.pack_unit === null || item.pack_size <= 0) return null;
  if (dimensionOf(item.pack_unit) !== dimensionOf(unit)) return null;
  return item.price / convert(item.pack_size, item.pack_unit, unit);
}

export interface MatchCandidate {
  item: Ingredient;
  /** Same name. Otherwise one name contains the other ("Romaine" in "Romaine hearts"). */
  exact: boolean;
}

/**
 * The saved ingredient this line looks like: the same (or a contained) name, bought the same way
 * (by weight, by volume or by count), so dishes using it keep working after the update.
 */
export function matchCandidate(line: InvoiceLine, items: Ingredient[]): MatchCandidate | null {
  if (line.category === 'non_food') return null;
  const key = nameKey(line.name);
  const sameWay = items.filter((i) => line.pack_unit === null || dimensionOf(i.pack_unit) === dimensionOf(line.pack_unit));
  const exact = sameWay.find((i) => nameKey(i.name) === key);
  if (exact) return { item: exact, exact: true };
  const similar = sameWay.find((i) => {
    const k = nameKey(i.name);
    return k.length >= 4 && (key.includes(k) || k.includes(key));
  });
  return similar ? { item: similar, exact: false } : null;
}

/** A saved ingredient with this exact name, but bought another way (by count, say, not weight). */
export function nameClash(line: InvoiceLine, items: Ingredient[]): Ingredient | null {
  if (line.pack_unit === null) return null;
  const key = nameKey(line.name);
  return items.find((i) => nameKey(i.name) === key && dimensionOf(i.pack_unit) !== dimensionOf(line.pack_unit!)) ?? null;
}

/** How much the price per unit moved, as a fraction (+0.12 = 12% more), or null. */
export function priceChange(line: InvoiceLine, item: Ingredient): number | null {
  const now = pricePer(line, item.pack_unit);
  const before = item.price / item.pack_size;
  if (now === null || !(before > 0)) return null;
  return now / before - 1;
}

/** A similar name is only trusted when the price moved less than this. */
const SIMILAR_NAME_MAX_CHANGE = 0.25;

/**
 * The saved ingredient this line updates. Your choice in the review wins. Otherwise: the same
 * name, or a similar name at a similar price. "Chicken thighs" at $2.10/lb is not your
 * "Chicken breast" at $3.40/lb; "Romaine hearts" at $1.05/lb is your "Romaine" at $0.98/lb.
 */
export function findMatch(line: InvoiceLine, items: Ingredient[]): Ingredient | null {
  if (line.category === 'non_food') return null;
  if (line.matchId !== undefined) return line.matchId === null ? null : (items.find((i) => i.id === line.matchId) ?? null);
  const candidate = matchCandidate(line, items);
  if (!candidate) return null;
  if (candidate.exact) return candidate.item;
  const change = priceChange(line, candidate.item);
  return change !== null && Math.abs(change) <= SIMILAR_NAME_MAX_CHANGE ? candidate.item : null;
}

/** Why a ticked line can't be saved, or null when it can. */
export function lineProblem(line: InvoiceLine, items: Ingredient[]): string | null {
  if (line.category === 'non_food') return 'Pick a food category, or untick it.';
  if (line.price === null) return 'Enter the price.';
  if (line.pack_size === null || line.pack_unit === null) return 'Enter the pack size and unit.';
  if (!findMatch(line, items)) {
    const clash = nameClash(line, items);
    if (clash) {
      return `Your ${clash.name} is bought by ${dimensionOf(clash.pack_unit)}, this by ${dimensionOf(line.pack_unit)}. Rename this line to add it separately.`;
    }
  }
  return null;
}

/**
 * What gets saved. A match keeps its id, name, category, yield and par (only the price and pack
 * change); a new line becomes a new ingredient at 100% yield, to set on the Ingredients tab.
 */
export function toIngredientInput(line: InvoiceLine, match: Ingredient | null): IngredientInput {
  const pack = { price: line.price ?? -1, pack_size: line.pack_size ?? 0, pack_unit: (line.pack_unit ?? 'lb') as Unit };
  if (match) return { ...match, ...pack };
  return {
    name: line.name,
    category: line.category === 'non_food' ? 'other' : line.category,
    ...pack,
    yield_pct: 1,
    par: null,
  };
}

/** "$3.24 / lb" for a line or ingredient, in its own pack unit. */
export function unitPriceText(item: { price: number | null; pack_size: number | null; pack_unit: Unit | null }): string {
  if (item.pack_unit === null) return '—';
  const per = pricePer(item, item.pack_unit);
  return per === null ? '—' : `${formatMoney(per)} / ${UNIT_LABELS[item.pack_unit]}`;
}

export interface SaveSummary {
  added: number;
  updated: number;
  failed: number;
}

export function summaryText(s: SaveSummary): string {
  const parts = [];
  if (s.added) parts.push(`${s.added} new`);
  if (s.updated) parts.push(`${s.updated} price update${s.updated === 1 ? '' : 's'}`);
  const saved = s.added + s.updated;
  const head = `Saved ${saved} to your ingredient list${parts.length ? `: ${parts.join(', ')}` : ''}.`;
  return s.failed ? `${head} ${s.failed} couldn't be saved; fix them and save again.` : head;
}
