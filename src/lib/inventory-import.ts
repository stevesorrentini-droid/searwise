/**
 * Bringing in an old inventory: an Excel or CSV sheet, a Google Sheet, or a PDF or photo the AI
 * read. Every source becomes the same rows (RawRow), then lines to review (ImportLine), then a
 * plan: which lines are ingredients already on the price list, which are new, and the count lines
 * to save as a dated count. Pure functions, unit-tested; nothing here touches the database.
 */
import { convert, dimensionOf, type Unit } from './costing';
import {
  AREAS,
  CATEGORIES,
  MAX_NAME,
  type Ingredient,
  type IngredientCategory,
  type IngredientInput,
  type StorageArea,
} from './ingredients';
import type { CountLine } from './inventory';
import { nameKey, parseUnit } from './invoice';
import type { Grid } from './table-files';

/** One item as the file has it, before it's matched to the price list. */
export interface RawRow {
  name: string;
  /** How many were counted, in `unit`. */
  quantity: number | null;
  /** What was counted in, as written: "cs", "LB", "each", "bag". */
  unit: string;
  /** The pack as written: "4/5 LB", "40#", "24 CT". */
  pack: string;
  /** Already worked out (the AI does this), or null to work out from `pack`. */
  packSize?: number | null;
  packUnit?: Unit | null;
  /** Price of one `unit` (one case, one lb). */
  price: number | null;
  /** Line value: quantity × price. Used for the price when no price column is there. */
  total: number | null;
  area: string;
  category: string;
  par?: number | null;
  note?: string;
}

export interface ImportRead {
  /** The day the inventory was taken (YYYY-MM-DD), when the file says. */
  date: string | null;
  rows: RawRow[];
}

/** A line to review. `price` is for one `countUnit`. */
export interface ImportLine {
  id: string;
  name: string;
  category: IngredientCategory;
  area: StorageArea | null;
  quantity: number;
  /** Counted in packs (cases, bags) or in a unit (lb, each). */
  countUnit: 'pack' | Unit;
  /** One pack, when the file says ("4/5 LB" is 20 lb). */
  packSize: number | null;
  packUnit: Unit | null;
  price: number | null;
  par: number | null;
  include: boolean;
  /** Your choice in the review: an ingredient id, null for "a new item", undefined to let Searwise match. */
  matchId?: string | null;
  note: string;
}

// ---------- Numbers, units and packs ----------

/** "2", "2.5", "1,200", "$4.50", "1/2", "2 1/2" -> a number; anything else -> null. */
export function parseNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^\$\s*/, '').replace(/,/g, '').replace(/\s*\$$/, '');
  if (t === '' || t === '-' || t === '—') return null;
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[2]) > 0 && Number(mixed[3]) > 0 ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : null;
  const fraction = t.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) > 0 ? Number(fraction[1]) / Number(fraction[2]) : null;
  if (/^\(\s*\d+(\.\d+)?\s*\)$/.test(t)) return -Number(t.replace(/[()\s]/g, ''));
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  return Number(t);
}

/** Words for a pack you count whole: a case, a bag, a box. */
const PACK_WORDS = new Set([
  'cs', 'case', 'cases', 'cse', 'bx', 'box', 'boxes', 'bag', 'bags', 'bg', 'pk', 'pkg', 'pack', 'packs', 'package', 'ctn', 'carton',
  'cartons', 'sack', 'sacks', 'tub', 'tubs', 'bucket', 'pail', 'jar', 'jars', 'can', 'cans', 'btl', 'bottle', 'bottles', 'jug', 'jugs',
  'tray', 'trays', 'flat', 'bunch', 'bunches', 'bn', 'bu', 'head', 'heads', 'loaf', 'loaves', 'container', 'cont', 'unit', 'units',
]);

/** What a line was counted in: whole packs, or a unit like lb or each. Unknown words mean packs. */
export function countUnitOf(text: string): 'pack' | Unit {
  const t = text.trim().toLowerCase().replace(/\.$/, '');
  if (!t) return 'pack';
  if (PACK_WORDS.has(t)) return 'pack';
  if (t === 'dz' || t === 'doz' || t === 'dozen') return 'each';
  return parseUnit(t) ?? 'pack';
}

/** A dozen counts as 12 each. */
function dozenFactor(text: string): number {
  return /^(dz|doz|dozen)\.?$/i.test(text.trim()) ? 12 : 1;
}

/**
 * One pack from how it's written: "4/5 LB" is 20 lb, "6/#10" is 6 each, "40#" is 40 lb,
 * "24 CT" is 24 each, "15 DZ" is 180 each, "2/1 GAL" is 2 gal. Null when it can't tell.
 */
export function parsePack(text: string): { size: number; unit: Unit } | null {
  let t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  // "Bottle (750 Milliliters)": the size is in the brackets.
  const inner = t.match(/\((\d[^)]*)\)/)?.[1];
  if (inner) t = inner.trim();
  // 6/#10 (cans): six of them.
  const cans = t.match(/^(\d+(?:\.\d+)?)\s*\/\s*#\s*\d+\s*(?:cans?)?$/);
  if (cans) return { size: Number(cans[1]), unit: 'each' };
  const split = t.match(/^(\d+(?:\.\d+)?)\s*(?:\/|x)\s*(\d+(?:\.\d+)?)\s*(#|[a-z. ]+)?$/);
  const single = t.match(/^(\d+(?:\.\d+)?)\s*(#|[a-z. ]+)$/);
  let count = 1;
  let size: number;
  let unitText: string;
  if (split) {
    count = Number(split[1]);
    size = Number(split[2]);
    unitText = split[3] ?? 'each';
  } else if (single) {
    size = Number(single[1]);
    unitText = single[2];
  } else return null;
  unitText = unitText.trim().replace(/\.$/, '');
  if (/^(dz|doz|dozen)$/.test(unitText)) return { size: count * size * 12, unit: 'each' };
  const unit = parseUnit(unitText);
  if (!unit) return null;
  const total = count * size;
  return total > 0 && total <= 100000 ? { size: Math.round(total * 1000) / 1000, unit } : null;
}

// ---------- Areas and categories from words ----------

const AREA_WORDS: [RegExp, StorageArea][] = [
  [/walk ?-?in|cooler|fridge|refrig|reefer/, 'walk_in'],
  [/freez|frozen/, 'freezer'],
  [/reach ?-?in|line|lowboy|low boy|station|prep/, 'reach_in'],
  [/dry|pantry|shelf|shelving|storeroom|store room|grocery/, 'dry'],
  [/\bbar\b|liquor|beverage station/, 'bar'],
];

/** "Walk-In Cooler", "FREEZER", "walk_in" -> a storage area; anything else -> null. */
export function areaOf(text: string): StorageArea | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if ((AREAS as string[]).includes(t)) return t as StorageArea;
  for (const [re, area] of AREA_WORDS) if (re.test(t)) return area;
  return null;
}

const CATEGORY_WORDS: [RegExp, IngredientCategory][] = [
  [/seafood|fish|shellfish|shrimp/, 'seafood'],
  [/meat|protein|poultry|chicken|beef|pork|lamb|veal|butcher/, 'protein'],
  [/produce|vegetable|veg\b|fruit|herb|lemon|lime|orange|onion|shallot|garlic|potato|tomato|lettuce|romaine|greens|spinach|kale|carrot|celery|pepper|mushroom|avocado|apple|berr|parsley|cilantro|basil|ginger|cucumber|squash|zucchini|cabbage|scallion/, 'produce'],
  [/dairy|cheese|milk|egg|cream|butter|yogurt/, 'dairy'],
  [/dry|grocery|groceries|canned|spice|pantry|baking|\boil\b|pasta|grain|staple|rice|flour|sugar|salt|beans|lentil|vinegar|sauce|stock|broth|panko|breadcrumb|cornmeal|oats|honey|syrup/, 'dry_goods'],
  [/bakery|bread|pastry/, 'bakery'],
  [/beverage|drink|coffee|\btea\b|juice|soda|n\/a bev|liquor|spirit|wine|beer|sake|vodka|\bgin\b|\brum\b|tequila|whisk|bourbon|scotch|mezcal|vermouth|liqueur|cordial|bitters|cider|soju|aperitif|amaro/, 'beverage'],
];

/** "Meat & Poultry", "PRODUCE", "dry_goods" -> a category; anything else -> null. */
export function categoryOf(text: string): IngredientCategory | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if ((CATEGORIES as string[]).includes(t)) return t as IngredientCategory;
  for (const [re, category] of CATEGORY_WORDS) if (re.test(t)) return category;
  return null;
}

// ---------- Dates ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return date.toISOString().slice(0, 10);
}

/** The first date in some text: 2026-11-30, 11/30/2026, 11-30-26, Nov 30, 2026, 30 November 2026. */
export function findDate(text: string): string | null {
  const t = text.toLowerCase();
  let m = t.match(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (m) return iso(Number(m[3]), Number(m[1]), Number(m[2]));
  m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m) return iso(Number(m[3]), MONTHS.indexOf(m[1]) + 1, Number(m[2]));
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})\b/);
  if (m) return iso(Number(m[3]), MONTHS.indexOf(m[2]) + 1, Number(m[1]));
  return null;
}

/**
 * The last day of a month named with its year, the way inventory tabs and files are named:
 * "INV OCT 25", "Inventory_MAR26", "November 2026". Null when there's none, or it's in the future.
 */
export function monthEnd(text: string): string | null {
  const m = text.toLowerCase().replace(/_/g, ' ').match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s_'-]*(\d{4}|\d{2})(?!\d)/);
  if (!m) return null;
  let y = Number(m[2]);
  if (y < 100) y += 2000;
  const month = MONTHS.indexOf(m[1]);
  if (y < 2000 || y > 2100) return null;
  const last = new Date(Date.UTC(y, month + 1, 0));
  if (last.getTime() > Date.now()) return null;
  return last.toISOString().slice(0, 10);
}

// ---------- Columns ----------

export type Column = 'name' | 'quantity' | 'unit' | 'pack' | 'price' | 'total' | 'area' | 'category' | 'par';

const IGNORED =
  /\b(code|sku|supc|upc|id|vendor ?#|item ?#|item ?no|item number|prev|previous|last|prior|begin|beginning|start|srt|opening|variance|diff|difference|usage|used|order|ordered|received|rcvd|purchases?|week of|over|under|retail|pricing|margin|mark ?up)\b|#$|%/;
/** The count you want: what was physically counted. */
const QTY_ACTUAL = /\b(actual|physical|counted|hand count)\b/;
/** The count at the end of the period (eom: end of month), when there's no "actual" column. */
const QTY_END = /\b(eom|end of month|ending|end|closing)\b/;
const QTY = /\b(qty|quantity|count|on hand|onhand|inventory|inv|units|amount|amt|cases|ct)\b/;

/**
 * Which column a header is, and for counts how sure (3: what was counted, 2: end of period,
 * 1: any count). Null for something to leave alone: codes, last week's count, usage, costs in %.
 */
export function classifyHeader(header: string): { column: Column; rank: number } | null {
  const h = header.trim().toLowerCase().replace(/[_.:()\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h) return null;
  const as = (column: Column, rank = 0) => ({ column, rank });
  if (/\bpar\b/.test(h)) return as('par');
  if (IGNORED.test(h)) return null;
  if (/\$/.test(h) && /\bamount\b/.test(h)) return as('total');
  if (/\b(counted in|count unit|counting unit)\b/.test(h)) return as('unit');
  if (QTY_ACTUAL.test(h)) return as('quantity', 3);
  if (QTY_END.test(h)) return as('quantity', 2);
  if (/\b(total|extended|ext|value|subtotal)\b/.test(h) && !/\b(qty|quantity|count|units|ct)\b/.test(h)) return as('total');
  if (/\b(price|cost|rate)\b|\$ ?\//.test(h)) return as('price');
  if (/\b(uom|u ?\/ ?m|unit of measure|count unit|inventory unit|inv unit|counted in|unit)\b/.test(h)) return as('unit');
  if (QTY.test(h)) return as('quantity', 1);
  if (/\b(pack|pk|size|pack size|case size|packaging)\b/.test(h)) return as('pack');
  if (/\b(location|area|storage|shelf|section|where|zone|room)\b/.test(h)) return as('area');
  if (/\b(category|cat|type|group|class|department|dept|family)\b/.test(h)) return as('category');
  if (/\b(item|description|desc|product|ingredient|name|article|goods)\b/.test(h)) return as('name');
  return null;
}

/** Which column a header is, or null when it's something to leave alone. */
export function columnOf(header: string): Column | null {
  return classifyHeader(header)?.column ?? null;
}

export interface Mapping {
  headerRow: number;
  columns: Partial<Record<Column, number>>;
  /** A second count column, used when the first is blank on a row ("ACTUAL" blank, "EOM" filled). */
  fallbackQuantity?: number;
  /** The header text of each column (two header rows joined). */
  headers: string[];
  /** Every column headed like a category ("BEV CAT" and "CAT"): the one whose words are categories wins. */
  categoryColumns: number[];
}

/** A header row's text, joined with the row above when that row is a group header ("EOM" over "TOTAL"). */
function headerTexts(grid: Grid, r: number, joinAbove: boolean): string[] {
  const row = grid[r] ?? [];
  if (!joinAbove) return row.map((c) => c ?? '');
  const above = grid[r - 1] ?? [];
  const width = Math.max(row.length, above.length);
  return Array.from({ length: width }, (_, c) => [above[c] ?? '', row[c] ?? ''].map((t) => t.trim()).filter(Boolean).join(' '));
}

/** A row of short labels in several columns: a group header, not a title. */
function isGroupHeader(row: string[] | undefined): boolean {
  const cells = (row ?? []).filter((c) => c && c.trim());
  return cells.length >= 2 && cells.every((c) => c.trim().length <= 20);
}

/**
 * The header row (one of the first 25) with an item name and a count column. Two-row headers
 * ("EOM" over "TOTAL") are read together. The best count column is used: what was actually
 * counted, then the end of period, then any count.
 */
export function findHeader(grid: Grid): Mapping | null {
  let best: Mapping | null = null;
  let bestScore = 0;
  for (let r = 0; r < Math.min(grid.length, 25); r++) {
    for (const joinAbove of r > 0 && isGroupHeader(grid[r - 1]) ? [false, true] : [false]) {
      const headers = headerTexts(grid, r, joinAbove);
      const columns: Partial<Record<Column, number>> = {};
      const counts: { col: number; rank: number }[] = [];
      const categoryColumns: number[] = [];
      headers.forEach((cell, c) => {
        const found = classifyHeader(cell);
        if (!found) return;
        if (found.column === 'quantity') counts.push({ col: c, rank: found.rank });
        else if (found.column === 'category') categoryColumns.push(c);
        if (found.column !== 'quantity' && columns[found.column] === undefined) columns[found.column] = c;
      });
      // Best count first; for the same kind, the one furthest left.
      counts.sort((a, b) => b.rank - a.rank || a.col - b.col);
      if (counts[0]) columns.quantity = counts[0].col;
      if (columns.name === undefined || columns.quantity === undefined) continue;
      const score = Object.keys(columns).length * 10 + counts[0].rank;
      if (score > bestScore) {
        best = { headerRow: r, columns, fallbackQuantity: counts[1]?.col, headers, categoryColumns };
        bestScore = score;
      }
    }
  }
  return best;
}

const TOTAL_ROW = /^(grand )?(sub ?)?totals?\b|^(inventory|category|section|area) total/i;

/**
 * A sheet to rows, using its header. A row with only a name is a section ("WALK-IN",
 * "Produce"): it sets the area or category of the rows under it. Total rows are left out.
 * Null when no header with an item and a count column is found (then the AI reads it).
 */
export function rowsFromGrid(grid: Grid, fileName = '', sheetName = ''): ImportRead | null {
  const mapping = findHeader(grid);
  if (!mapping) return null;
  const { headerRow, fallbackQuantity, headers } = mapping;
  const columns = { ...mapping.columns };
  if (mapping.categoryColumns.length > 1) {
    // Of two category columns ("BEV CAT" with codes, "CAT" with SAKE, WINE), the one with words we know.
    const sample = grid.slice(headerRow + 1, headerRow + 201);
    const hits = (c: number) => sample.filter((row) => categoryOf(row[c] ?? '') !== null).length;
    columns.category = mapping.categoryColumns.reduce((best, c) => (hits(c) > hits(best) ? c : best), mapping.categoryColumns[0]);
  }
  const cell = (row: string[], col: Column) => (columns[col] === undefined ? '' : (row[columns[col]!] ?? '').trim());

  const above = grid.slice(0, headerRow).map((r) => r.join(' ')).join(' ');
  const file = fileName.replace(/[_]/g, ' ');
  const date = findDate(above) ?? findDate(sheetName) ?? monthEnd(sheetName) ?? findDate(file) ?? monthEnd(file);

  let sectionArea = '';
  let sectionCategory = '';
  const rows: RawRow[] = [];
  for (const row of grid.slice(headerRow + 1)) {
    const name = cell(row, 'name').replace(/\s+/g, ' ');
    const others = row.filter((v, i) => i !== columns.name && (v ?? '').trim() !== '');
    if (!name) {
      // A section name sometimes sits in the first column, left of the item column.
      const label = (row[0] ?? '').trim();
      if (label && others.length === 1 && others[0].trim() === label && (areaOf(label) || categoryOf(label))) {
        if (areaOf(label)) sectionArea = label;
        else sectionCategory = label;
      }
      continue;
    }
    if (TOTAL_ROW.test(name)) continue;
    const qtyText = cell(row, 'quantity');
    if (others.length === 0 && (areaOf(name) || categoryOf(name))) {
      if (areaOf(name)) sectionArea = name;
      else sectionCategory = name;
      continue;
    }
    if (others.length === 0) continue;

    // "2 cs" in the count column: the number, and the unit when there's no unit column.
    let quantity = parseNumber(qtyText);
    let note = '';
    if (!qtyText && fallbackQuantity !== undefined && parseNumber(row[fallbackQuantity] ?? '') !== null) {
      quantity = parseNumber(row[fallbackQuantity]);
      note = `${headers[columns.quantity!] || 'Count'} is blank, so the count is from ${headers[fallbackQuantity] || 'the next count column'}.`;
    }
    let unit = cell(row, 'unit');
    if (quantity === null && qtyText) {
      const m = qtyText.match(/^(\d+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+)\s*([a-z#. ]+)$/i);
      if (m) {
        quantity = parseNumber(m[1]);
        if (!unit) unit = m[2].trim();
      }
    }
    rows.push({
      name: name.slice(0, MAX_NAME),
      quantity,
      unit,
      pack: cell(row, 'pack'),
      price: parseNumber(cell(row, 'price')),
      total: parseNumber(cell(row, 'total')),
      area: cell(row, 'area') || sectionArea,
      category: cell(row, 'category') || sectionCategory,
      par: parseNumber(cell(row, 'par')),
      note,
    });
  }
  return { date, rows };
}

export interface SheetChoice {
  name: string;
  read: ImportRead;
}

/**
 * The sheets of a workbook that have an inventory on them, for the chef to pick from. Sheets
 * named after areas ("Walk-in", "Freezer") place their rows there, and are also offered together
 * as "All areas" (first, as the default). Otherwise the sheet with the most items is the default.
 */
export function sheetChoices(sheets: { name: string; rows: Grid }[], fileName = ''): { choices: SheetChoice[]; pick: number } {
  const choices: SheetChoice[] = sheets.flatMap((s) => {
    const read = rowsFromGrid(s.rows, fileName, s.name);
    if (!read || read.rows.length === 0) return [];
    const area = areaOf(s.name) ? s.name : '';
    return [{ name: s.name, read: { ...read, rows: read.rows.map((r) => ({ ...r, area: r.area || area })) } }];
  });
  const areaSheets = choices.filter((c) => areaOf(c.name));
  if (areaSheets.length >= 2) {
    const all = { name: 'All areas', read: { date: areaSheets.find((c) => c.read.date)?.read.date ?? null, rows: areaSheets.flatMap((c) => c.read.rows) } };
    return { choices: [all, ...choices], pick: 0 };
  }
  let pick = 0;
  choices.forEach((c, i) => {
    if (c.read.rows.length > choices[pick].read.rows.length) pick = i;
  });
  return { choices, pick };
}

/** The sheet Searwise would pick on its own, or null when no sheet has an inventory it can map. */
export function bestSheet(sheets: { name: string; rows: Grid }[], fileName = ''): ImportRead | null {
  const { choices, pick } = sheetChoices(sheets, fileName);
  return choices[pick]?.read ?? null;
}

// ---------- Rows from the AI ----------

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** What the AI read, never trusted: wrong types become empty, and the rows are capped. */
export function cleanAiRead(raw: unknown): ImportRead {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, 2000).flatMap((x): RawRow[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const name = text(o.name, MAX_NAME);
    if (!name || o.category === 'non_food') return [];
    const packSize = parseNumber(o.pack_size);
    return [
      {
        name,
        quantity: parseNumber(o.quantity),
        unit: text(o.count_unit, 20),
        pack: text(o.pack_text, 40),
        packSize: packSize !== null && packSize > 0 && packSize <= 100000 ? packSize : null,
        packUnit: parseUnit(o.pack_unit),
        price: parseNumber(o.unit_price),
        total: parseNumber(o.total),
        area: text(o.area, 40),
        category: text(o.category, 40),
        par: parseNumber(o.par),
        note: text(o.note, 200),
      },
    ];
  });
  return { date: findDate(text(r.inventory_date, 40)), rows };
}

// ---------- Lines to review ----------

let counter = 0;
const lineId = () => `import-${Date.now().toString(36)}-${(counter++).toString(36)}`;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** A row as a line to review, with every reason it needs a look written in its note. */
export function lineFromRow(row: RawRow): ImportLine {
  const notes = row.note ? [row.note] : [];
  let countUnit = countUnitOf(row.unit);
  let quantity = row.quantity;
  let price = row.price;
  const dozen = dozenFactor(row.unit);
  if (quantity !== null) quantity *= dozen;
  if (price !== null && dozen !== 1) price /= dozen;

  let pack = row.packSize && row.packUnit ? { size: row.packSize, unit: row.packUnit } : parsePack(row.pack);

  if (quantity === null) {
    notes.push(row.quantity === null && row.unit === '' ? 'No count: saved as 0.' : 'Count not readable: saved as 0.');
    quantity = 0;
  }
  if (quantity < 0) {
    notes.push("A count can't be below zero: saved as 0.");
    quantity = 0;
  }
  if (price === null && row.total !== null && quantity > 0) price = row.total / quantity;
  if (price !== null && price < 0) price = null;
  if (price !== null) price = Math.round(price * 10000) / 10000;

  // Counted in packs we know nothing about, but the pack is a plain unit ("1 LB"): count in that unit.
  if (countUnit === 'pack' && pack && pack.size === 1) {
    countUnit = pack.unit;
    pack = null;
  }

  const par = row.par !== null && row.par !== undefined && row.par >= 0 && row.par <= 100000 ? row.par : null;
  return {
    id: lineId(),
    name: row.name,
    category: categoryOf(row.category) ?? categoryOf(row.name) ?? 'other',
    area: areaOf(row.area),
    quantity: round6(quantity),
    countUnit,
    packSize: pack?.size ?? null,
    packUnit: pack?.unit ?? null,
    price,
    par,
    include: true,
    note: notes.join(' '),
  };
}

export function linesFromRead(read: ImportRead): ImportLine[] {
  return read.rows.map(lineFromRow);
}

// ---------- Matching to the price list ----------

/** The ingredient with the same name (case, apostrophes and pack sizes ignored), or null. */
export function exactMatch(line: Pick<ImportLine, 'name'>, items: Ingredient[]): Ingredient | null {
  const key = nameKey(line.name);
  return items.find((i) => nameKey(i.name) === key) ?? null;
}

/** An ingredient whose name is inside this one or the other way round ("Romaine" / "Romaine hearts"). */
export function similarMatch(line: Pick<ImportLine, 'name'>, items: Ingredient[]): Ingredient | null {
  const key = nameKey(line.name);
  if (exactMatch(line, items)) return null;
  return (
    items.find((i) => {
      const k = nameKey(i.name);
      return k.length >= 4 && key.length >= 4 && (key.includes(k) || k.includes(key));
    }) ?? null
  );
}

/** The ingredient this line counts: your choice, else the same name. Similar names are only suggested. */
export function matchOf(line: ImportLine, items: Ingredient[]): Ingredient | null {
  if (line.matchId !== undefined) return line.matchId === null ? null : (items.find((i) => i.id === line.matchId) ?? null);
  return exactMatch(line, items);
}

/** How much was counted, in `item`'s pack unit, or an error in words. */
function amountIn(line: ImportLine, item: Pick<Ingredient, 'name' | 'pack_size' | 'pack_unit'>): number | string {
  if (line.countUnit === 'pack') {
    if (line.packSize && line.packUnit) {
      if (dimensionOf(line.packUnit) !== dimensionOf(item.pack_unit)) {
        return `This pack is ${line.packSize} ${line.packUnit}, but your ${item.name} is bought by ${dimensionOf(item.pack_unit)}. Pick another item or add it as new.`;
      }
      return line.quantity * convert(line.packSize, line.packUnit, item.pack_unit);
    }
    return line.quantity * item.pack_size;
  }
  if (dimensionOf(line.countUnit) !== dimensionOf(item.pack_unit)) {
    return `Counted by ${dimensionOf(line.countUnit)}, but your ${item.name} is bought by ${dimensionOf(item.pack_unit)}. Pick another item or add it as new.`;
  }
  return convert(line.quantity, line.countUnit, item.pack_unit);
}

/** The line's price for one of `item`'s packs, or null when the file has none or it can't be converted. */
function packPriceFor(line: ImportLine, item: Pick<Ingredient, 'pack_size' | 'pack_unit'>): number | null {
  if (line.price === null) return null;
  // Price per one of what was counted, as a price per one of the item's unit.
  let perUnit: number | null = null;
  if (line.countUnit === 'pack') {
    if (line.packSize && line.packUnit) {
      if (dimensionOf(line.packUnit) !== dimensionOf(item.pack_unit)) return null;
      perUnit = line.price / convert(line.packSize, line.packUnit, item.pack_unit);
    } else return line.price;
  } else {
    if (dimensionOf(line.countUnit) !== dimensionOf(item.pack_unit)) return null;
    perUnit = line.price / convert(1, line.countUnit, item.pack_unit);
  }
  return perUnit * item.pack_size;
}

/** A new price-list item for a line nobody matched: bought the way it was counted. */
export function newItemFor(line: ImportLine): IngredientInput {
  let pack: { size: number; unit: Unit };
  let price: number;
  if (line.countUnit === 'pack') {
    pack = line.packSize && line.packUnit ? { size: line.packSize, unit: line.packUnit } : { size: 1, unit: 'each' };
    price = line.price ?? 0;
  } else if (line.packSize && line.packUnit && dimensionOf(line.packUnit) === dimensionOf(line.countUnit)) {
    // Counted in lb, bought in 40 lb cases.
    pack = { size: line.packSize, unit: line.packUnit };
    price = line.price === null ? 0 : (line.price / convert(1, line.countUnit, line.packUnit)) * line.packSize;
  } else {
    pack = { size: 1, unit: line.countUnit };
    price = line.price ?? 0;
  }
  return {
    name: line.name.trim(),
    category: line.category,
    price: Math.round(price * 100) / 100,
    pack_size: pack.size,
    pack_unit: pack.unit,
    yield_pct: 1,
    par: line.par,
    area: line.area,
  };
}

/** What saving a line does, in words for the review. */
export function lineOutcome(line: ImportLine, items: Ingredient[]): { kind: 'match'; item: Ingredient } | { kind: 'new'; input: IngredientInput } {
  const item = matchOf(line, items);
  return item ? { kind: 'match', item } : { kind: 'new', input: newItemFor(line) };
}

// ---------- The plan ----------

export interface PlanTarget {
  /** An ingredient already on the price list, or a new one to add first. */
  existing: Ingredient | null;
  input: IngredientInput | null;
  /** Stable key for a new item (so two rows of "Butter" make one item). */
  key: string;
  /** Total counted, in the item's pack unit. */
  amount: number;
  /** Price of one pack that day: from the file when it has one, else the price list's. */
  packPrice: number;
  area: StorageArea | null;
  lineIds: string[];
}

export interface ImportPlan {
  targets: PlanTarget[];
  /** Why a ticked line can't be saved, by line id. */
  problems: Record<string, string>;
  newItems: number;
  matched: number;
}

/**
 * What saving the ticked lines will do. The same item on two rows (butter in the walk-in and on
 * the line) is added up into one count line. Prices on the price list are left as they are: an
 * old inventory's prices go into that count only.
 */
export function planImport(lines: ImportLine[], items: Ingredient[]): ImportPlan {
  const problems: Record<string, string> = {};
  const byKey = new Map<string, PlanTarget>();
  for (const line of lines) {
    if (!line.include) continue;
    if (!line.name.trim()) {
      problems[line.id] = 'Give the item a name, or untick it.';
      continue;
    }
    if (line.name.trim().length > MAX_NAME) {
      problems[line.id] = `Name is too long (${MAX_NAME} characters max).`;
      continue;
    }
    const item = matchOf(line, items);
    if (item) {
      const amount = amountIn(line, item);
      if (typeof amount === 'string') {
        problems[line.id] = amount;
        continue;
      }
      const key = `id:${item.id}`;
      const target = byKey.get(key);
      const packPrice = packPriceFor(line, item);
      if (target) {
        target.amount += amount;
        target.lineIds.push(line.id);
        target.area ??= line.area;
      } else {
        byKey.set(key, { existing: item, input: null, key, amount, packPrice: packPrice ?? item.price, area: line.area ?? item.area ?? null, lineIds: [line.id] });
      }
      continue;
    }
    const input = newItemFor(line);
    const key = `new:${nameKey(input.name)}`;
    const target = byKey.get(key);
    if (target && target.input) {
      const amount = amountIn(line, { name: target.input.name, pack_size: target.input.pack_size, pack_unit: target.input.pack_unit });
      if (typeof amount === 'string') {
        problems[line.id] = `Another "${target.input.name}" line is counted a different way. Rename one of them.`;
        continue;
      }
      target.amount += amount;
      target.lineIds.push(line.id);
      target.area ??= line.area;
      if (!(target.input.price > 0) && input.price > 0) {
        target.input = { ...target.input, price: input.price };
        target.packPrice = input.price;
      }
      continue;
    }
    const amount = amountIn(line, { name: input.name, pack_size: input.pack_size, pack_unit: input.pack_unit });
    if (typeof amount === 'string') {
      problems[line.id] = amount;
      continue;
    }
    byKey.set(key, { existing: null, input, key, amount, packPrice: input.price, area: line.area, lineIds: [line.id] });
  }
  const targets = [...byKey.values()].map((t) => ({ ...t, amount: round6(t.amount), packPrice: Math.round(t.packPrice * 100) / 100 }));
  return {
    targets,
    problems,
    newItems: targets.filter((t) => !t.existing).length,
    matched: targets.filter((t) => t.existing).length,
  };
}

/**
 * The count's lines, once new items are saved: `saved` gives each target's ingredient by key.
 * Each amount is split into full packs and the open one ("2 cases + 12 lb").
 */
export function countLinesFor(targets: PlanTarget[], saved: Map<string, Ingredient>): CountLine[] {
  return targets.flatMap((t) => {
    const item = t.existing ?? saved.get(t.key);
    if (!item) return [];
    const packs = item.pack_size > 0 ? t.amount / item.pack_size : 0;
    const full = Math.floor(packs + 1e-9);
    const loose = round6(Math.max(0, t.amount - full * item.pack_size));
    return [
      {
        ingredientId: item.id,
        name: item.name,
        category: item.category,
        area: t.area ?? item.area ?? null,
        packSize: item.pack_size,
        packUnit: item.pack_unit,
        price: t.packPrice,
        full,
        loose: loose < 1e-6 ? 0 : loose,
        received: 0,
      },
    ];
  });
}

/** "Imported from Walk-in Nov.xlsx" (a count's note is 500 characters at most). */
export function importNote(source: string): string {
  return `Imported from ${source}`.slice(0, 500);
}

/** Biggest file read in the browser: 10 MB of spreadsheet is far more than any inventory. */
export const MAX_SHEET_BYTES = 10 * 1024 * 1024;
/** Biggest CSV text sent to the AI (long ones are read in parts, side by side: lib/read-parts.ts). */
export const MAX_AI_TEXT = 1_000_000;

/** A Google Sheets link to its file id and tab, or null when it isn't one. */
export function parseSheetsLink(link: string): { id: string; gid: string | null } | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const id = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/)?.[1];
  if (!id) return null;
  const gid = (url.hash.match(/gid=(\d+)/) ?? url.search.match(/gid=(\d+)/))?.[1] ?? null;
  return { id, gid };
}

/** Where Google serves a shared sheet's tab as CSV. */
export function sheetsCsvUrl(sheet: { id: string; gid: string | null }): string {
  return `https://docs.google.com/spreadsheets/d/${sheet.id}/export?format=csv${sheet.gid ? `&gid=${sheet.gid}` : ''}`;
}
