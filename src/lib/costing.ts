/**
 * Searwise costing engine
 * -----------------------
 * Pure math, no screens. Every plate cost in the app comes from here,
 * and every function is covered by tests in tests/unit/costing.spec.ts.
 *
 * Same rules as Shakewise: money stays unrounded inside the engine and is
 * only rounded when shown (formatMoney / formatPct).
 *
 * Kitchen terms used here:
 * - AP (as purchased): what you buy, e.g. a 10 lb whole salmon.
 * - EP (edible portion): what's left after trim and cooking loss.
 * - Yield %: EP / AP. A 62% yield means 38% of what you paid for is lost.
 */

// ---------- Errors ----------

/** Thrown when an input can't be costed. The message is shown to the cook. */
export class CostingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CostingError';
  }
}

function assertNotNegative(value: number, message: string): void {
  if (!Number.isFinite(value) || value < 0) throw new CostingError(message);
}

function assertPositive(value: number, message: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new CostingError(message);
}

// ---------- Units ----------

export type WeightUnit = 'oz' | 'lb' | 'g' | 'kg';
export type VolumeUnit = 'tsp' | 'tbsp' | 'floz' | 'cup' | 'qt' | 'gal' | 'ml' | 'L';
export type CountUnit = 'each';
export type Unit = WeightUnit | VolumeUnit | CountUnit;

export const GRAMS_PER: Record<WeightUnit, number> = {
  oz: 28.349523125,
  lb: 453.59237,
  g: 1,
  kg: 1000,
};

export const ML_PER: Record<VolumeUnit, number> = {
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  floz: 29.5735295625,
  cup: 236.5882365,
  qt: 946.352946,
  gal: 3785.411784,
  ml: 1,
  L: 1000,
};

/** How each unit is labelled on screen. */
export const UNIT_LABELS: Record<Unit, string> = {
  oz: 'oz',
  lb: 'lb',
  g: 'g',
  kg: 'kg',
  tsp: 'tsp',
  tbsp: 'tbsp',
  floz: 'fl oz',
  cup: 'cup',
  qt: 'qt',
  gal: 'gal',
  ml: 'ml',
  L: 'L',
  each: 'each',
};

export const WEIGHT_UNITS = Object.keys(GRAMS_PER) as WeightUnit[];
export const VOLUME_UNITS = Object.keys(ML_PER) as VolumeUnit[];
export const ALL_UNITS: Unit[] = [...WEIGHT_UNITS, ...VOLUME_UNITS, 'each'];

export type Dimension = 'weight' | 'volume' | 'count';

export function dimensionOf(unit: Unit): Dimension {
  if (unit in GRAMS_PER) return 'weight';
  if (unit in ML_PER) return 'volume';
  return 'count';
}

/**
 * Converts a quantity between units of the same kind (weight to weight,
 * volume to volume). Weight to volume depends on the ingredient (a cup of
 * flour is not a cup of honey), so it is refused with a message that says why.
 */
export function convert(quantity: number, from: Unit, to: Unit): number {
  assertNotNegative(quantity, "Quantity can't be negative.");
  if (from === to) return quantity;
  const a = dimensionOf(from);
  const b = dimensionOf(to);
  if (a !== b) {
    throw new CostingError(
      `Can't turn ${UNIT_LABELS[from]} into ${UNIT_LABELS[to]}. Use a ${a} unit for both, or weigh it.`,
    );
  }
  if (a === 'weight') return (quantity * GRAMS_PER[from as WeightUnit]) / GRAMS_PER[to as WeightUnit];
  if (a === 'volume') return (quantity * ML_PER[from as VolumeUnit]) / ML_PER[to as VolumeUnit];
  return quantity;
}

// ---------- Yield and trim ----------

function assertYield(yieldPct: number): void {
  if (!Number.isFinite(yieldPct) || yieldPct <= 0 || yieldPct > 1) {
    throw new CostingError('Yield must be more than 0% and at most 100%.');
  }
}

/** Yield % as a fraction from a yield test: usable weight / purchased weight. */
export function yieldFromTest(asPurchased: number, usable: number): number {
  assertPositive(asPurchased, 'Purchased amount must be more than zero.');
  assertPositive(usable, 'Usable amount must be more than zero.');
  if (usable > asPurchased + 1e-9) {
    throw new CostingError("Usable amount can't be more than what you bought.");
  }
  return usable / asPurchased;
}

export interface YieldTest {
  asPurchased: number;
  trimLoss: number;
  cookingLoss: number;
}

/** Usable amount after trim and cooking loss, all in the same unit. */
export function usableAfterLoss({ asPurchased, trimLoss, cookingLoss }: YieldTest): number {
  assertPositive(asPurchased, 'Purchased amount must be more than zero.');
  assertNotNegative(trimLoss, "Trim loss can't be negative.");
  assertNotNegative(cookingLoss, "Cooking loss can't be negative.");
  const usable = asPurchased - trimLoss - cookingLoss;
  if (usable <= 1e-9) throw new CostingError('Trim and cooking loss use up everything you bought.');
  return usable;
}

// ---------- Purchased items ----------

/** Something you buy: $85 for a 10 lb salmon that yields 62%. */
export interface PurchasedItem {
  price: number;
  packSize: number;
  packUnit: Unit;
  /** Fraction usable after trim and cooking. 1 = no loss. */
  yieldPct?: number;
}

/** Cost of one usable unit (in useUnit) of a purchased item, after yield. */
export function costPerUsableUnit(item: PurchasedItem, useUnit: Unit): number {
  assertNotNegative(item.price, "Price can't be negative.");
  assertPositive(item.packSize, 'Pack size must be more than zero.');
  const yieldPct = item.yieldPct ?? 1;
  assertYield(yieldPct);
  const usable = convert(item.packSize, item.packUnit, useUnit) * yieldPct;
  return item.price / usable;
}

// ---------- Recipes and sub-recipes ----------

export type LineSource = { kind: 'item'; item: PurchasedItem } | { kind: 'recipe'; recipeId: string };

/** One line of a recipe: 6 oz of salmon, or 2 fl oz of beurre blanc (a sub-recipe). */
export interface RecipeLine {
  name: string;
  quantity: number;
  unit: Unit;
  source: LineSource;
}

/**
 * A recipe. `makes` is what the whole batch yields (e.g. 16 fl oz of sauce),
 * which is what lets it be used inside other recipes. `portions` is how many
 * plates the batch serves (1 for a single plated dish).
 */
export interface Recipe {
  id: string;
  name: string;
  lines: RecipeLine[];
  makes?: { quantity: number; unit: Unit };
  portions?: number;
}

export type RecipeBook = Record<string, Recipe>;

function findRecipe(book: RecipeBook, id: string): Recipe {
  const recipe = book[id];
  if (!recipe) throw new CostingError(`Sub-recipe "${id}" isn't in your recipes.`);
  return recipe;
}

/** Cost of one recipe line. */
export function lineCost(line: RecipeLine, book: RecipeBook = {}, path: string[] = []): number {
  assertNotNegative(line.quantity, `${line.name}: quantity can't be negative.`);
  if (line.source.kind === 'item') {
    return line.quantity * costPerUsableUnit(line.source.item, line.unit);
  }
  const sub = findRecipe(book, line.source.recipeId);
  return line.quantity * subRecipeCostPerUnit(sub, line.unit, book, path);
}

/** Total cost of a whole recipe batch. Sub-recipes may nest; a loop is refused. */
export function recipeCost(recipe: Recipe, book: RecipeBook = {}, path: string[] = []): number {
  if (path.includes(recipe.id)) {
    throw new CostingError(`${recipe.name} uses itself through ${[...path, recipe.id].join(' → ')}.`);
  }
  if (recipe.lines.length === 0) throw new CostingError(`${recipe.name}: add at least one ingredient.`);
  const nextPath = [...path, recipe.id];
  return recipe.lines.reduce((total, line) => total + lineCost(line, book, nextPath), 0);
}

/** Cost of one unit of a sub-recipe, e.g. per fl oz of sauce. */
export function subRecipeCostPerUnit(
  recipe: Recipe,
  unit: Unit,
  book: RecipeBook = {},
  path: string[] = [],
): number {
  if (!recipe.makes) {
    throw new CostingError(`${recipe.name}: set how much the batch makes to use it in other dishes.`);
  }
  assertPositive(recipe.makes.quantity, `${recipe.name}: batch size must be more than zero.`);
  return recipeCost(recipe, book, path) / convert(recipe.makes.quantity, recipe.makes.unit, unit);
}

/** Cost of one plate from a recipe that serves several. */
export function costPerPortion(recipe: Recipe, book: RecipeBook = {}): number {
  const portions = recipe.portions ?? 1;
  assertPositive(portions, `${recipe.name}: portions must be more than zero.`);
  return recipeCost(recipe, book) / portions;
}

// ---------- Pricing ----------

/** Starting target food cost %. Editable on screen. */
export const DEFAULT_TARGET = 0.3;

export type TargetStatus = 'On target' | 'Over target';

/** Food cost % as a fraction: 0.233 means 23.3%. */
export function foodCostPct(cost: number, menuPrice: number): number {
  assertNotNegative(cost, "Cost can't be negative.");
  assertPositive(menuPrice, 'Menu price must be more than zero.');
  return cost / menuPrice;
}

export function targetStatus(pct: number, target: number): TargetStatus {
  return pct <= target + 1e-9 ? 'On target' : 'Over target';
}

export function isValidTarget(target: number): boolean {
  return Number.isFinite(target) && target >= 0.01 - 1e-9 && target <= 0.99 + 1e-9;
}

/**
 * Lowest menu price that hits the target, rounded UP to the next step
 * (25 cents by default) so the dish never lands over target.
 */
export function suggestedPrice(cost: number, target: number, roundTo = 0.25): number {
  assertNotNegative(cost, "Cost can't be negative.");
  if (!isValidTarget(target)) throw new CostingError('Target must be between 1% and 99%.');
  assertPositive(roundTo, 'Rounding step must be more than zero.');
  const steps = Math.ceil(Number((cost / target / roundTo).toFixed(6)));
  return Number((steps * roundTo).toFixed(2));
}

export interface PriceCheck {
  cost: number;
  pct: number | null;
  status: TargetStatus | null;
  suggested: number;
}

export function priceCheck(cost: number, target: number, menuPrice?: number): PriceCheck {
  const suggested = suggestedPrice(cost, target);
  if (menuPrice === undefined) return { cost, pct: null, status: null, suggested };
  const pct = foodCostPct(cost, menuPrice);
  return { cost, pct, status: targetStatus(pct, target), suggested };
}

// ---------- Menu check-up and menu engineering ----------

export type MenuClass = 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog';

export interface MenuItem {
  name: string;
  cost: number;
  price: number;
  /** Plates sold in the period being checked. */
  sold: number;
}

export interface MenuItemResult extends MenuItem {
  margin: number;
  pct: number;
  status: TargetStatus;
  mixShare: number;
  popular: boolean;
  highMargin: boolean;
  class: MenuClass;
}

export interface MenuResult {
  items: MenuItemResult[];
  /** Whole-menu food cost %, weighted by what sold. */
  menuPct: number;
  /** Average margin per plate sold. */
  averageMargin: number;
  /** An item counts as popular at or above this share of plates sold (70% of an even share). */
  popularityLine: number;
}

/**
 * Classic menu engineering (Kasavana and Smith):
 * - Popular: sold at least 70% of an even share of plates.
 * - High margin: margin per plate at or above the menu's average margin per plate sold.
 * Star = popular + high margin, Plowhorse = popular + low margin,
 * Puzzle = unpopular + high margin, Dog = unpopular + low margin.
 */
export function analyzeMenu(items: MenuItem[], target = DEFAULT_TARGET): MenuResult {
  if (items.length === 0) throw new CostingError('Add at least one dish.');
  for (const item of items) {
    assertNotNegative(item.cost, `${item.name}: cost can't be negative.`);
    assertPositive(item.price, `${item.name}: menu price must be more than zero.`);
    assertNotNegative(item.sold, `${item.name}: plates sold can't be negative.`);
  }
  const totalSold = items.reduce((t, i) => t + i.sold, 0);
  if (totalSold <= 0) throw new CostingError('Enter how many plates sold for at least one dish.');

  const totalMargin = items.reduce((t, i) => t + (i.price - i.cost) * i.sold, 0);
  const totalCost = items.reduce((t, i) => t + i.cost * i.sold, 0);
  const totalSales = items.reduce((t, i) => t + i.price * i.sold, 0);
  const averageMargin = totalMargin / totalSold;
  const popularityLine = 0.7 / items.length;

  const results = items.map((item): MenuItemResult => {
    const margin = item.price - item.cost;
    const pct = item.cost / item.price;
    const mixShare = item.sold / totalSold;
    const popular = mixShare >= popularityLine - 1e-9;
    const highMargin = margin >= averageMargin - 1e-9;
    const cls: MenuClass = popular ? (highMargin ? 'Star' : 'Plowhorse') : highMargin ? 'Puzzle' : 'Dog';
    return {
      ...item,
      margin,
      pct,
      status: targetStatus(pct, target),
      mixShare,
      popular,
      highMargin,
      class: cls,
    };
  });

  return { items: results, menuPct: totalCost / totalSales, averageMargin, popularityLine };
}

/** What to do about each menu engineering group. */
export const MENU_ADVICE: Record<MenuClass, string> = {
  Star: 'Keep it as is and feature it.',
  Plowhorse: 'Popular but thin: trim the portion, swap a costly ingredient, or raise the price a little.',
  Puzzle: 'Profitable but slow: move it up the menu, rename it, or have servers recommend it.',
  Dog: 'Rework it or take it off the menu.',
};

// ---------- Display ----------

export function formatMoney(value: number): string {
  const cents = Math.round(value * 100);
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cents < 0 ? `−$${text}` : `$${text}`;
}

export function formatPct(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

/** 3.25 -> "3.25", 6 -> "6", 6.2 -> "6.2" (for quantities, not money). */
export function formatQty(value: number): string {
  return Number(value.toFixed(2)).toString();
}
