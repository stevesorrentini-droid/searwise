/**
 * Counting prep: sub-recipes (sauces, stocks, dressings, doughs) as lines on the count sheet,
 * counted like packs (whole batches plus tenths of the open one), valued at what a batch costs
 * to make. The ingredients inside count as still on hand, so prepping ahead doesn't look like
 * food went missing. Ported from Shakewise's batches on the count. Pure functions only.
 */
import { UNIT_LABELS } from './costing';
import { context, dishCost, isSub, type Dish } from './dishes';
import type { Ingredient } from './ingredients';
import { expectedUsage, prepOnHand, type PrepCountLine } from './inventory';
import { parseAmount } from './parse';

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Every sub-recipe that can be counted (one with what a batch makes), blank, A to Z. What one
 * batch holds and costs comes from the recipe and the price list today.
 */
export function countablePrep(dishes: Dish[], ingredients: Ingredient[]): PrepCountLine[] {
  const ctx = context(ingredients, dishes);
  return dishes
    .filter(isSub)
    .flatMap((d): PrepCountLine[] => {
      const makes = parseAmount(d.makesQty ?? '');
      if (makes === null || makes <= 0) return [];
      // One batch "sold" once is exactly what goes into one batch, through any sub-recipes inside.
      const parts = [...expectedUsage([{ dishId: d.id, name: d.name, sold: 1 }], dishes, ingredients)]
        .filter(([, packs]) => packs > 0)
        .map(([ingredientId, packs]) => ({ ingredientId, packs }));
      return [
        {
          dishId: d.id,
          name: d.name.trim() || 'Untitled sub-recipe',
          makes: `${makes} ${UNIT_LABELS[d.makesUnit ?? 'floz']}`,
          cost: cents(dishCost(d.lines, ctx).total ?? 0),
          full: 0,
          partial: 0,
          parts,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Keeps only what a prep line should hold, so an odd stored row never breaks the screen. */
export function cleanPrepLine(raw: unknown): PrepCountLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.dishId !== 'string' || typeof r.name !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
  const parts = Array.isArray(r.parts)
    ? r.parts
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).ingredientId === 'string')
        .map((p) => ({ ingredientId: p.ingredientId as string, packs: Math.max(0, num(p.packs)) }))
        .slice(0, 80)
    : [];
  return {
    dishId: r.dishId.slice(0, 80),
    name: r.name.slice(0, 140),
    makes: typeof r.makes === 'string' ? r.makes.slice(0, 40) : '',
    cost: Math.max(0, num(r.cost)),
    full: Math.max(0, Math.floor(num(r.full))),
    partial: Math.min(Math.max(0, Math.round(num(r.partial) * 10) / 10), 0.9),
    parts,
  };
}

export const cleanPrep = (raw: unknown): PrepCountLine[] =>
  Array.isArray(raw) ? raw.map(cleanPrepLine).filter((p): p is PrepCountLine => p !== null).slice(0, 300) : [];

/**
 * A count in progress picked up again: prep made since keeps a line, and amounts already typed
 * stay on the sub-recipes still there.
 */
export function resumePrep(saved: PrepCountLine[] = [], fresh: PrepCountLine[]): PrepCountLine[] {
  const typed = new Map(saved.map((p) => [p.dishId, p]));
  return fresh.map((p) => {
    const t = typed.get(p.dishId);
    return t ? { ...p, full: t.full, partial: t.partial } : p;
  });
}

/** For the count sheet and reports: "2.5 batches", "1 batch". */
export function formatBatches(n: number): string {
  const shown = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return `${shown} batch${Math.abs(n) === 1 ? '' : 'es'}`;
}

export interface PrepToMake {
  dishId: string;
  name: string;
  par: number;
  /** On hand at the last count; null when there's no count yet. */
  have: number | null;
  /** Batches to make, rounded up to the half batch. */
  make: number;
}

/**
 * The prep list: every sub-recipe with a par, less what the last count found, rounded up to the
 * half batch. A sub-recipe not on the last count had none (counts keep only what's on hand). With no
 * count yet, the whole par is to make. A to Z; only what needs making.
 */
export function prepList(dishes: Dish[], lastCount: PrepCountLine[] | null): PrepToMake[] {
  const onHand = new Map((lastCount ?? []).map((p) => [p.dishId, prepOnHand(p)]));
  return dishes
    .filter(isSub)
    .flatMap((d): PrepToMake[] => {
      const par = parseAmount(d.prepPar ?? '');
      if (par === null || par <= 0) return [];
      const have = lastCount ? (onHand.get(d.id) ?? 0) : null;
      const gap = Math.round((par - (have ?? 0)) * 100) / 100;
      const make = Math.ceil(gap * 2) / 2;
      return make > 0 ? [{ dishId: d.id, name: d.name.trim() || 'Untitled sub-recipe', par, have, make }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "Make 2 batches Marinara" for the Mise to-dos. */
export const prepTodo = (p: Pick<PrepToMake, 'name' | 'make'>) => `Make ${formatBatches(p.make)} ${p.name}`;
