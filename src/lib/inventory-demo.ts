/**
 * The Inventory demo (the kitchen side of Shakewise's demo bar): what a signed-out visitor counts
 * before being asked for an email. A small example walk-in, freezer and dry storage, and a spoken
 * count read right here in the browser (no AI, no account), so trying it costs nothing. Signed in,
 * the AI reads the count against the kitchen's own ingredients instead.
 */
import type { Unit } from './costing';
import type { IngredientCategory, StorageArea } from './ingredients';
import { normalize, type VoiceItem, type VoiceLine } from './voice-count';

export interface DemoItem extends VoiceItem {
  /** What a pack costs. */
  price: number;
}

const item = (id: string, name: string, category: IngredientCategory, area: StorageArea, packSize: number, packUnit: Unit, price: number): DemoItem => ({
  id: `demo-${id}`,
  name,
  category,
  area,
  packSize,
  packUnit,
  price,
});

/** Example ingredients at example prices, one of each kind of thing a kitchen counts. */
export const DEMO_ITEMS: DemoItem[] = [
  item('chicken', 'Chicken thighs, boneless', 'protein', 'walk_in', 40, 'lb', 96),
  item('salmon', 'Salmon fillet', 'protein', 'walk_in', 20, 'lb', 214),
  item('cream', 'Heavy cream', 'dairy', 'walk_in', 4, 'qt', 38),
  item('eggs', 'Eggs, large', 'dairy', 'walk_in', 180, 'each', 54),
  item('romaine', 'Romaine hearts', 'produce', 'walk_in', 24, 'each', 42),
  item('lemons', 'Lemons', 'produce', 'walk_in', 115, 'each', 40),
  item('fries', 'French fries', 'produce', 'freezer', 30, 'lb', 36),
  item('rice', 'Jasmine rice', 'dry_goods', 'dry', 25, 'lb', 24.5),
  item('flour', 'Flour, all-purpose', 'dry_goods', 'dry', 50, 'lb', 18),
  item('oil', 'Fryer oil', 'dry_goods', 'dry', 35, 'lb', 42),
];

/** What people say for each demo item, longest first so "chicken thighs" wins over "chicken". */
const ALIASES: Record<string, string[]> = {
  'demo-chicken': ['chicken thighs', 'chicken thigh', 'thighs', 'chicken'],
  'demo-salmon': ['salmon fillets', 'salmon fillet', 'salmon'],
  'demo-cream': ['heavy cream', 'cream'],
  'demo-eggs': ['eggs', 'egg'],
  'demo-romaine': ['romaine hearts', 'romaine', 'roman', 'lettuce'],
  'demo-lemons': ['lemons', 'lemon'],
  'demo-fries': ['french fries', 'fries', 'fry'],
  'demo-rice': ['jasmine rice', 'rice'],
  'demo-flour': ['all purpose flour', 'flour', 'flower'],
  'demo-oil': ['fryer oil', 'frier oil', 'oil'],
};

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, none: 0, no: 0, out: 0, nothing: 0,
  one: 1, won: 1, a: 1, an: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50,
};

/** Words for a whole pack, and for an open amount in a unit. */
const PACK_WORDS = new Set(['case', 'cases', 'pack', 'packs', 'bag', 'bags', 'box', 'boxes', 'flat', 'flats', 'jug', 'jugs', 'tub', 'tubs', 'sack', 'sacks']);
const UNIT_WORDS: Record<string, Unit> = {
  pound: 'lb', pounds: 'lb', lb: 'lb', lbs: 'lb',
  ounce: 'oz', ounces: 'oz', oz: 'oz',
  quart: 'qt', quarts: 'qt', qt: 'qt',
  gallon: 'gal', gallons: 'gal',
  each: 'each', heads: 'each', head: 'each', pieces: 'each',
  kilo: 'kg', kilos: 'kg', kg: 'kg',
};

/** A pause between things said: a full stop, comma or semicolon (not a decimal point). */
const BREAK = '|';

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/-/g, ' ')
    .replace(/[.,;:!?](?!\d)/g, ` ${BREAK} `)
    .replace(/[^a-z0-9.|\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** One amount phrase ("three cases and ten pounds", "half a case", "two", "12 eggs") for one item. */
function amountOf(phrase: string[]): { full: number; loose: number; looseUnit: Unit | 'pack' | null } | null {
  let full = 0;
  let loose = 0;
  let looseUnit: Unit | 'pack' | null = null;
  let pending: number | null = null;
  let any = false;
  const take = (n: number) => {
    pending = (pending ?? 0) + n;
    any = true;
  };
  for (let i = 0; i < phrase.length; i++) {
    const w = phrase[i];
    if (w === 'half') {
      take(0.5);
      if (phrase[i + 1] === 'a' || phrase[i + 1] === 'an') i++;
      continue;
    }
    if (w === 'quarter') {
      take(0.25);
      if (phrase[i + 1] === 'a' || phrase[i + 1] === 'an') i++;
      continue;
    }
    const digits = Number(w.replace(/\.$/, ''));
    if (w !== '' && Number.isFinite(digits) && /\d/.test(w)) {
      take(digits);
      continue;
    }
    if (w in NUMBER_WORDS) {
      // "a dozen", "one case and a half": a/an only count before a unit or "dozen".
      if ((w === 'a' || w === 'an') && phrase[i + 1] === 'half') {
        take(0.5);
        i++;
        continue;
      }
      if ((w === 'a' || w === 'an') && phrase[i + 1] === 'dozen') continue;
      take(NUMBER_WORDS[w]);
      continue;
    }
    if (PACK_WORDS.has(w)) {
      full += pending ?? 1;
      pending = null;
      any = true;
      continue;
    }
    if (w in UNIT_WORDS) {
      loose += pending ?? 1;
      looseUnit = UNIT_WORDS[w];
      pending = null;
      any = true;
      continue;
    }
  }
  if (!any) return null;
  // A bare number with no unit: whole packs if it's the first thing said, else the open amount.
  if (pending !== null) {
    if (full === 0 && loose === 0) full = pending;
    else if (loose === 0) loose = pending;
  }
  return { full, loose, looseUnit };
}

/**
 * A spoken count read here in the browser, for the demo kitchen: each item said, then how much.
 * Anything it can't place is shown as not on the list, as the real (AI) reader does.
 */
export function readDemoCount(transcript: string, items: DemoItem[] = DEMO_ITEMS): VoiceLine[] {
  const w = words(transcript);
  const aliases = items
    .flatMap((i) => (ALIASES[i.id] ?? [i.name.toLowerCase()]).map((a) => ({ id: i.id, parts: words(a) })))
    .sort((a, b) => b.parts.length - a.parts.length);
  // Where each item is named.
  const hits: { id: string; start: number; end: number }[] = [];
  for (let i = 0; i < w.length; i++) {
    const hit = aliases.find((a) => a.parts.every((p, k) => w[i + k] === p));
    if (!hit) continue;
    // "eggs": a unit-like name after an amount ("12 eggs") is the item said after its amount.
    hits.push({ id: hit.id, start: i, end: i + hit.parts.length });
    i += hit.parts.length - 1;
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: VoiceLine[] = [];
  hits.forEach((h, n) => {
    const next = hits[n + 1]?.start ?? w.length;
    // What's said after the item, up to the next pause ("Chicken thighs, three cases and ten pounds.").
    let from = h.end;
    while (w[from] === BREAK) from++;
    let to = from;
    while (to < next && w[to] !== BREAK) to++;
    let phrase = w.slice(from, to);
    let heard = w.slice(h.start, to);
    // Or an amount said before it, since the last pause ("12 eggs", "2 bags of rice").
    if (!amountOf(phrase)) {
      let start = h.start;
      const floor = n > 0 ? hits[n - 1].end : 0;
      while (start > floor && w[start - 1] !== BREAK) start--;
      const before = w.slice(start, h.start).filter((x) => x !== 'of');
      if (amountOf(before)) {
        phrase = before;
        heard = w.slice(start, h.end);
      }
    }
    const amount = amountOf(phrase);
    if (!amount) return;
    const it = byId.get(h.id)!;
    const looseUnit = amount.looseUnit ?? (amount.loose > 0 ? it.packUnit : null);
    const norm = normalize(it, amount.full, amount.loose, looseUnit);
    out.push({
      id: `d${n}`,
      heard: heard.filter((x) => x !== BREAK).join(' '),
      itemId: it.id,
      full: norm.full,
      loose: norm.loose,
      note: norm.unconverted ? `the open amount couldn't be counted in ${it.packUnit}` : '',
    });
  });
  return out;
}

/** A demo count line's value: full packs plus the open share, at the pack price. */
export function demoValue(i: DemoItem, full: number, loose: number): number {
  const packs = full + (i.packSize > 0 ? loose / i.packSize : 0);
  return Math.round(packs * i.price * 100) / 100;
}
