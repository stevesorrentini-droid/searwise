/**
 * Search everything: one box for any dish, sub-recipe or ingredient, and the tools by what they're
 * for ("temps", "labels", "allergens"). Plain data so it's unit-tested; the box draws it.
 */
import { formatMoney, UNIT_LABELS } from './costing';
import { isSub, type Dish } from './dishes';
import type { Ingredient } from './ingredients';
import type { TabId } from './nav';

export type SearchHit =
  | { kind: 'dish'; id: string; label: string; detail: string }
  | { kind: 'ingredient'; id: string; label: string; detail: string }
  | { kind: 'tool'; tab: TabId; label: string; detail: string };

/** The tools, with the words a cook might type for each. */
export const TOOLS: { tab: TabId; label: string; detail: string; words: string[] }[] = [
  { tab: 'plate', label: 'Plate cost', detail: 'Cost a dish or sub-recipe, price it to your target', words: ['plate', 'dish', 'recipe', 'cost', 'price', 'sub-recipe', 'batch', 'recipe card'] },
  { tab: 'mise', label: 'Mise', detail: 'Notes and to-dos, prep list, prep labels', words: ['mise', 'notes', 'to do', 'todo', 'prep', 'prep list', 'labels', 'day dots', 'voice'] },
  { tab: 'ingredients', label: 'Ingredients', detail: 'Your price list, pars, scan an invoice', words: ['ingredients', 'price list', 'par', 'invoice', 'scan', 'vendor', 'upload'] },
  { tab: 'menu', label: 'Menu check-up', detail: 'Every dish against its target food cost', words: ['menu', 'check-up', 'food cost', 'over target', 'engineering', 'stars'] },
  { tab: 'matrix', label: 'Food matrix', detail: 'Allergens for the front of house', words: ['allergen', 'allergens', 'matrix', 'gluten', 'nuts', 'dairy', 'description'] },
  { tab: 'inventory', label: 'Inventory', detail: 'Count, order list, sales, waste', words: ['inventory', 'count', 'order', 'order list', 'waste', 'sales', 'variance', 'shrink'] },
  { tab: 'yield', label: 'Yield test', detail: 'Real cost after trim and cooking loss', words: ['yield', 'trim', 'butcher', 'loss', 'portion'] },
  { tab: 'temps', label: 'Temps', detail: 'Temperature and cooling log', words: ['temps', 'temp', 'temperature', 'cooler', 'freezer', 'cooling', 'haccp', 'inspector', 'thermometer'] },
];

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

/** 0 the whole name, 1 the start of the name, 2 the start of a word, 3 anywhere; null for no match. */
function rank(text: string, q: string): number | null {
  const t = norm(text);
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s(),/-]+/).some((w) => w.startsWith(q))) return 2;
  return t.includes(q) ? 3 : null;
}

export function search(query: string, data: { dishes: Dish[]; ingredients: Ingredient[] }, max = 8): SearchHit[] {
  const q = norm(query);
  if (!q) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const t of TOOLS) {
    const best = Math.min(...[t.label, ...t.words].map((w) => rank(w, q) ?? 9));
    if (best < 9) scored.push({ hit: { kind: 'tool', tab: t.tab, label: t.label, detail: t.detail }, score: best + 0.5 });
  }
  for (const d of data.dishes) {
    const r = rank(d.name, q);
    if (r === null || !d.name.trim()) continue;
    scored.push({ hit: { kind: 'dish', id: d.id, label: d.name.trim(), detail: isSub(d) ? 'Sub-recipe' : d.menuPrice ? `Dish · ${formatMoney(Number(d.menuPrice))}` : 'Dish' }, score: r });
  }
  for (const i of data.ingredients) {
    const r = rank(i.name, q);
    if (r === null) continue;
    scored.push({ hit: { kind: 'ingredient', id: i.id, label: i.name, detail: `Ingredient · ${formatMoney(i.price)} for ${i.pack_size} ${UNIT_LABELS[i.pack_unit]}` }, score: r + 0.2 });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.hit.label.localeCompare(b.hit.label))
    .slice(0, max)
    .map((s) => s.hit);
}
