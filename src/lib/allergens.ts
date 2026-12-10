/**
 * The food matrix: which of the major food allergens each dish has, for the front of house.
 *
 * Searwise suggests allergens from the names of a dish's ingredients and sub-recipes (butter is
 * milk, panko is wheat, furikake is sesame), and the chef confirms them. Only what the chef has
 * confirmed goes on the printed matrix. A suggestion is a starting point, never the answer: a
 * name can't show what's in a store-bought sauce, or what shares a fryer.
 *
 * The nine are the US major food allergens (FDA, FASTER Act 2021); gluten is added because servers
 * are asked about it all the time, and it is wider than wheat (barley, rye, malt, beer).
 * Pure functions, unit-tested.
 */
import type { CostContext, Dish } from './dishes';

export type Allergen = 'milk' | 'eggs' | 'fish' | 'shellfish' | 'tree_nuts' | 'peanuts' | 'wheat' | 'soy' | 'sesame' | 'gluten';

export const ALLERGENS: Allergen[] = ['milk', 'eggs', 'fish', 'shellfish', 'tree_nuts', 'peanuts', 'wheat', 'soy', 'sesame', 'gluten'];

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  milk: 'Milk',
  eggs: 'Eggs',
  fish: 'Fish',
  shellfish: 'Shellfish',
  tree_nuts: 'Tree nuts',
  peanuts: 'Peanuts',
  wheat: 'Wheat',
  soy: 'Soy',
  sesame: 'Sesame',
  gluten: 'Gluten',
};

/** What each one covers, in a few words, for the matrix's key. */
export const ALLERGEN_HINTS: Record<Allergen, string> = {
  milk: 'butter, cream, cheese, yogurt',
  eggs: 'mayo, aioli, custard, egg wash',
  fish: 'incl. fish sauce, anchovy, dashi',
  shellfish: 'shrimp, crab, lobster (crustaceans)',
  tree_nuts: 'almond, walnut, pecan, pesto',
  peanuts: 'peanut, peanut oil, satay',
  wheat: 'flour, bread, pasta, soy sauce',
  soy: 'soy sauce, tofu, miso, edamame',
  sesame: 'sesame oil, tahini, furikake',
  gluten: 'wheat, barley, rye, malt, beer',
};

/** Contains it, or contains it but the kitchen can leave it off on request. */
export type AllergenMark = 'contains' | 'removable';

export interface DishMatrix {
  allergens: Partial<Record<Allergen, AllergenMark>>;
  /** The chef went through this dish's allergens. Only checked dishes are printed. */
  checked: boolean;
  /** When it was checked (ISO), shown on the printout. */
  checkedAt?: string;
  /** How a server describes the dish ("Pan-seared salmon, asparagus, lemon beurre blanc"). */
  description: string;
  /** For the front of house: "Ask for it without croutons to make it gluten-free". */
  note: string;
  /**
   * What Searwise suggested when the chef checked it. A suggestion left unmarked on purpose (the
   * "butter" is vegan) doesn't come back as new; a new ingredient's allergen does.
   */
  seen?: Allergen[];
}

export const EMPTY_MATRIX: DishMatrix = { allergens: {}, checked: false, description: '', note: '' };
export const MAX_DESCRIPTION = 300;
export const MAX_NOTE = 300;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** A dish's saved matrix, never trusted: unknown allergens and marks are dropped. */
export function cleanMatrix(raw: unknown): DishMatrix {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_MATRIX, allergens: {} };
  const r = raw as Record<string, unknown>;
  const allergens: Partial<Record<Allergen, AllergenMark>> = {};
  if (r.allergens && typeof r.allergens === 'object') {
    for (const [k, v] of Object.entries(r.allergens as Record<string, unknown>)) {
      if ((ALLERGENS as string[]).includes(k) && (v === 'contains' || v === 'removable')) allergens[k as Allergen] = v;
    }
  }
  const checkedAt = typeof r.checkedAt === 'string' && !Number.isNaN(Date.parse(r.checkedAt)) ? r.checkedAt : undefined;
  const seen = Array.isArray(r.seen) ? (r.seen.filter((a) => (ALLERGENS as unknown[]).includes(a)) as Allergen[]) : undefined;
  return {
    allergens,
    checked: r.checked === true,
    ...(checkedAt ? { checkedAt } : {}),
    description: str(r.description, MAX_DESCRIPTION),
    note: str(r.note, MAX_NOTE),
    ...(seen ? { seen } : {}),
  };
}

export function matrixOf(dish: Pick<Dish, 'matrix'>): DishMatrix {
  return cleanMatrix(dish.matrix);
}

// ---------- Suggestions from names ----------

/**
 * Words that mean an allergen, as whole words in a lowercase name. Order doesn't matter: a name
 * can carry several ("Caesar dressing" is fish, eggs and milk).
 */
const WORDS: Record<Allergen, string[]> = {
  milk: [
    'milk', 'cream', 'butter', 'buttermilk', 'cheese', 'parmesan', 'parmigiano', 'pecorino', 'mozzarella', 'burrata', 'ricotta', 'mascarpone',
    'cheddar', 'gruyere', 'gruyère', 'gouda', 'brie', 'feta', 'chevre', 'chèvre', 'gorgonzola', 'manchego', 'provolone', 'cotija', 'queso',
    'paneer', 'halloumi', 'creme fraiche', 'crème fraîche', 'yogurt', 'yoghurt', 'ghee', 'whey', 'casein', 'half and half', 'gelato',
    'custard', 'bechamel', 'béchamel', 'alfredo', 'ranch', 'tzatziki', 'labneh', 'caesar', 'pesto', 'hollandaise', 'bearnaise', 'béarnaise',
    'brioche', 'beurre blanc', 'beurre', 'stracciatella', 'kefir', 'white chocolate', 'milk chocolate', 'cheesecake',
  ],
  eggs: [
    'egg', 'eggs', 'yolk', 'yolks', 'mayo', 'mayonnaise', 'aioli', 'kewpie', 'meringue', 'hollandaise', 'bearnaise', 'béarnaise', 'custard',
    'tamago', 'tamagoyaki', 'brioche', 'challah', 'caesar', 'frittata', 'quiche', 'eggnog', 'tempura', 'carbonara', 'remoulade', 'tartar sauce',
    'egg noodle', 'egg wash', 'spicy mayo',
  ],
  fish: [
    'fish', 'salmon', 'tuna', 'cod', 'halibut', 'haddock', 'pollock', 'anchovy', 'anchovies', 'sardine', 'sardines', 'trout', 'bass', 'snapper',
    'grouper', 'mahi', 'swordfish', 'tilapia', 'catfish', 'mackerel', 'branzino', 'flounder', 'sole', 'monkfish', 'hamachi', 'yellowtail',
    'kampachi', 'maguro', 'toro', 'saba', 'madai', 'eel', 'unagi', 'roe', 'caviar', 'ikura', 'tobiko', 'masago', 'bonito', 'katsuobushi',
    'dashi', 'fish sauce', 'nam pla', 'worcestershire', 'caesar', 'kani', 'imitation crab', 'surimi', 'colatura', 'bottarga', 'furikake',
  ],
  shellfish: [
    'shellfish', 'shrimp', 'prawn', 'prawns', 'crab', 'lobster', 'crawfish', 'crayfish', 'langoustine', 'langostino', 'scampi', 'krill', 'ebi',
    'amaebi', 'shrimp paste', 'xo sauce',
  ],
  tree_nuts: [
    'almond', 'almonds', 'walnut', 'walnuts', 'pecan', 'pecans', 'cashew', 'cashews', 'pistachio', 'pistachios', 'hazelnut', 'hazelnuts',
    'filbert', 'macadamia', 'pine nut', 'pine nuts', 'pignoli', 'brazil nut', 'chestnut', 'chestnuts', 'praline', 'marzipan', 'frangipane',
    'nutella', 'gianduja', 'pesto', 'romesco', 'mixed nuts', 'nuts', 'orgeat', 'amaretto', 'dukkah',
  ],
  peanuts: ['peanut', 'peanuts', 'groundnut', 'satay', 'mixed nuts'],
  wheat: [
    'wheat', 'flour', 'bread', 'breads', 'bun', 'buns', 'brioche', 'baguette', 'sourdough', 'ciabatta', 'focaccia', 'pita', 'naan', 'tortilla',
    'tortillas', 'pasta', 'spaghetti', 'linguine', 'fettuccine', 'penne', 'rigatoni', 'orecchiette', 'pappardelle', 'tagliatelle', 'gnocchi',
    'ravioli', 'lasagna', 'noodle', 'noodles', 'udon', 'ramen', 'soba', 'panko', 'breadcrumb', 'breadcrumbs', 'crouton', 'croutons', 'couscous',
    'semolina', 'farro', 'bulgur', 'seitan', 'cracker', 'crackers', 'pastry', 'phyllo', 'filo', 'pie crust', 'dumpling', 'dumplings', 'wonton',
    'gyoza', 'tempura', 'batter', 'cake', 'cookie', 'cookies', 'biscuit', 'biscuits', 'soy sauce', 'shoyu', 'teriyaki', 'hoisin', 'eel sauce',
    'unagi sauce', 'roux', 'croissant', 'bagel', 'english muffin', 'pancake', 'waffle', 'crepe', 'crêpe', 'spelt', 'kamut', 'durum', 'kani',
    'imitation crab', 'beer batter', 'cheesecake', 'carbonara', 'bechamel', 'béchamel',
  ],
  soy: [
    'soy', 'soya', 'soybean', 'soybeans', 'tofu', 'edamame', 'miso', 'tamari', 'shoyu', 'soy sauce', 'tempeh', 'natto', 'teriyaki', 'ponzu',
    'hoisin', 'eel sauce', 'unagi sauce', 'yuba', 'soy lecithin', 'gochujang', 'black bean sauce', 'doenjang',
  ],
  sesame: ['sesame', 'tahini', 'hummus', 'benne', 'furikake', "za'atar", 'zaatar', 'gomasio', 'gomashio', 'halva', 'halvah', 'everything seasoning', 'dukkah'],
  gluten: [
    'gluten', 'barley', 'rye', 'malt', 'beer', 'ale', 'lager', 'spelt', 'farro', 'seitan', 'kamut', 'triticale', 'bulgur', 'couscous', 'durum',
  ],
};

/** A word that says the whole item is free of it ("gluten-free bread", "vegan butter"). */
const FREE_OF: Partial<Record<Allergen, RegExp>> = {
  milk: /dairy[ -]?free|non[ -]?dairy|\bvegan\b/,
  eggs: /egg[ -]?free|\bvegan\b/,
  tree_nuts: /nut[ -]?free/,
  wheat: /gluten[ -]?free|\bgf\b|wheat[ -]?free/,
  gluten: /gluten[ -]?free|\bgf\b/,
  fish: /fish[ -]?free/,
};

/** Phrases that look like an allergen but aren't one (eggplant needs no rule: words are whole). */
const LOOKALIKE: Partial<Record<Allergen, RegExp>> = {
  milk: /\b(coconut|oat|almond|soy|soya|rice|cashew|hemp|pea|macadamia) (milk|cream)\b|\b(peanut|almond|cashew|apple|cocoa|shea|nut|seed|sunflower) butter\b|cream of tartar/g,
  tree_nuts: /water chestnuts?/g,
  wheat: /\b(rice|corn|almond|coconut|chickpea|tapioca|potato|buckwheat) flour\b|cornflour|corn tortillas?|rice noodles?|glass noodles?|rice paper|rice cakes?|\btamari\b/g,
  gluten: /ginger ale/g,
  shellfish: /crab ?apples?/g,
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PATTERNS = Object.fromEntries(
  ALLERGENS.map((a) => [a, new RegExp(`(^|[^\\p{L}])(${WORDS[a].map(escape).join('|')})(?=$|[^\\p{L}])`, 'u')]),
) as Record<Allergen, RegExp>;

/** The allergens a single name suggests: "Panko breadcrumbs" -> wheat, gluten. */
export function allergensInName(name: string): Allergen[] {
  const t = name.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const found = new Set<Allergen>();
  for (const a of ALLERGENS) {
    if (FREE_OF[a]?.test(t)) continue;
    // A look-alike is taken out first, so another word can still count ("almond milk" isn't
    // milk, but "almond milk and cream" is).
    const rest = LOOKALIKE[a] ? t.replace(LOOKALIKE[a]!, ' ') : t;
    if (PATTERNS[a].test(rest)) found.add(a);
  }
  // Wheat always means gluten.
  if (found.has('wheat')) found.add('gluten');
  return [...found];
}

/**
 * Every name a dish is made from: its lines (by the price-list name when linked), and each
 * sub-recipe's name and lines, all the way down. A sub-recipe that uses itself is read once.
 */
export function namesIn(dish: Pick<Dish, 'lines'>, ctx: CostContext, seen = new Set<string>()): { name: string; via: string | null }[] {
  const out: { name: string; via: string | null }[] = [];
  for (const line of dish.lines) {
    if (line.recipeId) {
      const sub = ctx.dishes.get(line.recipeId);
      if (!sub || seen.has(sub.id)) {
        if (line.name) out.push({ name: line.name, via: null });
        continue;
      }
      out.push({ name: sub.name || line.name, via: null });
      for (const n of namesIn(sub, ctx, new Set([...seen, sub.id]))) out.push({ name: n.name, via: n.via ?? sub.name });
      continue;
    }
    const linked = line.ingredientId ? ctx.ingredients.get(line.ingredientId) : undefined;
    const name = linked?.name ?? line.name;
    if (name.trim()) out.push({ name: name.trim(), via: null });
  }
  return out;
}

export interface Suggestion {
  allergen: Allergen;
  /** The names that suggest it: "Parmesan", "Butter (in Beurre blanc)". */
  from: string[];
}

/**
 * What a dish suggests, in matrix order, with where each one comes from: its own name first
 * ("Seared salmon" is fish even before the salmon is on the plate's list), then its ingredients.
 */
export function suggestAllergens(dish: Pick<Dish, 'lines' | 'name'>, ctx: CostContext): Suggestion[] {
  const from = new Map<Allergen, string[]>();
  const sources = [...(dish.name.trim() ? [{ name: dish.name.trim(), via: null, own: true }] : []), ...namesIn(dish, ctx).map((n) => ({ ...n, own: false }))];
  for (const { name, via, own } of sources) {
    for (const a of allergensInName(name)) {
      const label = own ? `${name} (the dish name)` : via ? `${name} (in ${via})` : name;
      const list = from.get(a) ?? [];
      if (!list.includes(label)) list.push(label);
      from.set(a, list);
    }
  }
  return ALLERGENS.filter((a) => from.has(a)).map((a) => ({ allergen: a, from: from.get(a)! }));
}

/** The chef's starting point: everything suggested, marked as contains. */
export function suggestedMarks(suggestions: Suggestion[]): Partial<Record<Allergen, AllergenMark>> {
  return Object.fromEntries(suggestions.map((s) => [s.allergen, 'contains' as const]));
}

/**
 * Suggestions the chef hasn't accounted for since checking: an ingredient added later (furikake
 * on the salmon) suggests sesame, but sesame isn't marked. Empty when nothing new turned up.
 */
export function newSuggestions(dish: Pick<Dish, 'lines' | 'name' | 'matrix'>, ctx: CostContext): Suggestion[] {
  const m = matrixOf(dish);
  if (!m.checked) return [];
  const accounted = new Set<string>([...Object.keys(m.allergens), ...(m.seen ?? [])]);
  return suggestAllergens(dish, ctx).filter((s) => !accounted.has(s.allergen));
}

/** Next mark when a matrix cell is tapped: none -> contains -> can be removed -> none. */
export function nextMark(mark: AllergenMark | undefined): AllergenMark | undefined {
  return mark === undefined ? 'contains' : mark === 'contains' ? 'removable' : undefined;
}

/** The matrix status of a dish: checked, checked but new suggestions, or not checked yet. */
export function matrixStatus(dish: Dish, ctx: CostContext): 'checked' | 'recheck' | 'unchecked' {
  const m = matrixOf(dish);
  if (!m.checked) return 'unchecked';
  return newSuggestions(dish, ctx).length ? 'recheck' : 'checked';
}

/** The chef's confirmed matrix for a dish, stamped now, remembering what was suggested at the time. */
export function confirmMatrix(m: DishMatrix, suggestions: Suggestion[], now = new Date()): DishMatrix {
  return {
    allergens: Object.fromEntries(ALLERGENS.filter((a) => m.allergens[a]).map((a) => [a, m.allergens[a]!])),
    checked: true,
    checkedAt: now.toISOString(),
    description: m.description.trim().slice(0, MAX_DESCRIPTION),
    note: m.note.trim().slice(0, MAX_NOTE),
    seen: suggestions.map((s) => s.allergen),
  };
}
