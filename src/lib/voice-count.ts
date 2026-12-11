/**
 * Count by voice, for kitchens: the cook walks the walk-in and says the count out loud ("chicken
 * thighs, three cases and ten pounds. Heavy cream two. Romaine, half a case"), the phone turns it
 * into text, and the AI matches each item to the venue's ingredients. Nothing changes on the count
 * until the cook reviews the list and taps Fill in. Ported from Shakewise's voice count; amounts are
 * full packs plus the open pack in the pack's own unit (lb, oz, each…), as on the count sheet.
 *
 * Pure functions only, so they're easy to unit-test.
 */
import { convert, UNIT_LABELS, type Unit } from './costing';
import { AREA_LABELS, CATEGORY_LABELS, type IngredientCategory, type StorageArea } from './ingredients';

/** An ingredient, as the voice reader needs it. */
export interface VoiceItem {
  id: string;
  name: string;
  category: IngredientCategory;
  area: StorageArea | null;
  packSize: number;
  packUnit: Unit;
}

/** One thing heard: an ingredient and how much. Several lines can be the same item (walk-in + line). */
export interface VoiceLine {
  id: string;
  /** The words as heard, so a wrong match is easy to spot. */
  heard: string;
  /** The ingredient, or null when it isn't on the list (or the reader wasn't sure). */
  itemId: string | null;
  /** Unopened packs (cases, bags, boxes). */
  full: number;
  /** The open pack, in the pack's own unit (12 lb of a 40 lb case). */
  loose: number;
  note: string;
}

/** What goes onto the count for one ingredient: every line for it, added up. */
export interface VoiceTotal {
  itemId: string;
  full: number;
  loose: number;
  /** How many times it was said (more than once = counted in two places and added up). */
  times: number;
}

export const MAX_TRANSCRIPT = 20_000;
/** Voice reads per account per day. Logged apart from invoice and inventory reads. */
export const DAILY_VOICE_LIMIT = 40;
export const VOICE_LOG_PREFIX = 'voice:';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;

/**
 * An amount the reader heard, in the count's terms: whole packs plus the open one in the pack's unit.
 * "2.5 cases" puts half a pack in the open one; an open amount said in another unit ("8 ounces" of
 * a pound pack) is converted; a whole pack or more in the open one moves to full.
 * An open amount in a unit that can't be converted (pounds of a pack counted in each) is left out,
 * and the line says so.
 */
export function normalize(
  item: Pick<VoiceItem, 'packSize' | 'packUnit'>,
  full: number,
  loose: number,
  looseUnit: Unit | 'pack' | null = null,
): { full: number; loose: number; unconverted: boolean } {
  let f = num(full);
  let l = num(loose);
  let unconverted = false;
  const size = item.packSize > 0 ? item.packSize : 0;
  if (looseUnit === 'pack') {
    f += l;
    l = 0;
  } else if (looseUnit && looseUnit !== item.packUnit && l > 0) {
    try {
      l = convert(l, looseUnit, item.packUnit);
    } catch {
      l = 0;
      unconverted = true;
    }
  }
  const fraction = f - Math.floor(f);
  f = Math.floor(f);
  if (size > 0) {
    l += fraction * size;
    const extra = Math.floor(round(l / size, 6));
    f += extra;
    l -= extra * size;
  } else if (fraction > 0) {
    // No pack size to measure the open one by: keep the fraction as part of a pack.
    f += fraction;
  }
  return { full: Math.min(round(f), 99999), loose: round(Math.max(0, l)), unconverted };
}

const UNITS = Object.keys(UNIT_LABELS) as Unit[];

/**
 * The AI's reply, checked: every item must be on the list (anything else becomes "not on your list"),
 * amounts are whole packs plus the open one, and lines with nothing heard are dropped.
 */
export function cleanVoiceRead(raw: unknown, items: VoiceItem[]): VoiceLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const r = raw && typeof raw === 'object' ? (raw as { lines?: unknown }) : {};
  const lines = Array.isArray(r.lines) ? r.lines : [];
  const out: VoiceLine[] = [];
  lines.slice(0, 1000).forEach((l, i) => {
    const line = l && typeof l === 'object' ? (l as Record<string, unknown>) : {};
    const heard = text(line.heard, 160);
    if (!heard) return;
    const item = typeof line.match === 'string' ? byId.get(line.match) : undefined;
    const unit = line.loose_unit === 'pack' ? 'pack' : UNITS.includes(line.loose_unit as Unit) ? (line.loose_unit as Unit) : null;
    const amounts = normalize(item ?? { packSize: 0, packUnit: 'each' }, num(line.full), num(line.loose), item ? unit : null);
    const note = [text(line.note, 160), amounts.unconverted ? `the open amount was in ${unit} and couldn't be counted in ${item ? UNIT_LABELS[item.packUnit] : 'packs'}` : '']
      .filter(Boolean)
      .join('; ');
    out.push({ id: `v${i}`, heard, itemId: item?.id ?? null, full: amounts.full, loose: amounts.loose, note });
  });
  return out;
}

/** Every matched line added up per ingredient, in the order first heard. */
export function voiceTotals(lines: VoiceLine[], items: VoiceItem[]): VoiceTotal[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const totals = new Map<string, VoiceTotal>();
  for (const l of lines) {
    const item = l.itemId ? byId.get(l.itemId) : undefined;
    if (!item) continue;
    const t = totals.get(item.id) ?? { itemId: item.id, full: 0, loose: 0, times: 0 };
    const sum = normalize(item, t.full + l.full, t.loose + l.loose);
    totals.set(item.id, { itemId: item.id, full: sum.full, loose: sum.loose, times: t.times + 1 });
  }
  return [...totals.values()];
}

/** "3 packs + 10 lb", "12 lb", "none": how an amount is shown in the review. */
export function amountLabel(item: Pick<VoiceItem, 'packUnit'> | null, full: number, loose: number): string {
  if (full === 0 && loose === 0) return 'none';
  const fullText = `${round(full, 2)} pack${full === 1 ? '' : 's'}`;
  if (loose === 0) return fullText;
  const looseText = `${round(loose, 2)} ${item ? UNIT_LABELS[item.packUnit] : 'open'}`;
  return full === 0 ? looseText : `${fullText} + ${looseText}`;
}

/** "id | Chicken thighs | Protein | Walk-in | pack: 40 lb", one per line, for the AI. */
export function itemsForPrompt(items: VoiceItem[]): string {
  return items
    .map((i) =>
      [i.id, i.name, CATEGORY_LABELS[i.category] ?? '', i.area ? AREA_LABELS[i.area] : '', `pack: ${round(i.packSize, 3)} ${UNIT_LABELS[i.packUnit]}`]
        .filter(Boolean)
        .join(' | '),
    )
    .join('\n');
}
