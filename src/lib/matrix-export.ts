/**
 * The food matrix as a table for print and PDF: only dishes the kitchen has checked, in menu
 * order (A to Z), with a mark per allergen. Pure, unit-tested; the PDF is drawn in matrix-pdf.ts.
 */
import { ALLERGEN_LABELS, ALLERGENS, matrixOf, type Allergen, type AllergenMark } from './allergens';
import { isSub, type Dish } from './dishes';

export interface MatrixRow {
  id: string;
  name: string;
  description: string;
  note: string;
  marks: Partial<Record<Allergen, AllergenMark>>;
}

export interface MatrixTable {
  rows: MatrixRow[];
  /** Dishes left off because nobody has checked them yet. */
  unchecked: string[];
}

/** "●" contains, "○" can be left off on request, "" not in it. */
export function markSymbol(mark: AllergenMark | undefined): string {
  return mark === 'contains' ? '●' : mark === 'removable' ? '○' : '';
}

export function matrixTable(dishes: Dish[]): MatrixTable {
  const menu = dishes.filter((d) => !isSub(d)).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const rows: MatrixRow[] = [];
  const unchecked: string[] = [];
  for (const d of menu) {
    const m = matrixOf(d);
    if (!m.checked) {
      unchecked.push(d.name || 'Untitled dish');
      continue;
    }
    rows.push({ id: d.id, name: d.name || 'Untitled dish', description: m.description, note: m.note, marks: m.allergens });
  }
  return { rows, unchecked };
}

/** The allergens some printed dish has, so the print can skip empty columns if asked. */
export function usedAllergens(table: MatrixTable): Allergen[] {
  return ALLERGENS.filter((a) => table.rows.some((r) => r.marks[a]));
}

/** "Contains: Milk, Wheat. Can be left off: Sesame." for one dish, for a screen reader or a note. */
export function marksText(marks: Partial<Record<Allergen, AllergenMark>>): string {
  const has = ALLERGENS.filter((a) => marks[a] === 'contains').map((a) => ALLERGEN_LABELS[a]);
  const off = ALLERGENS.filter((a) => marks[a] === 'removable').map((a) => ALLERGEN_LABELS[a]);
  if (!has.length && !off.length) return 'None of the major allergens.';
  return [has.length ? `Contains: ${has.join(', ')}.` : '', off.length ? `Can be left off: ${off.join(', ')}.` : ''].filter(Boolean).join(' ');
}

/** "Searwise food matrix - Zoto - 2026-12-10" (letters, digits, spaces and . _ - only). */
export function matrixFileName(venueName: string, now = new Date()): string {
  const venue = venueName.normalize('NFKD').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const dayText = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return ['Searwise food matrix', venue, dayText].filter(Boolean).join(' - ');
}

export const MATRIX_FOOTER =
  'Checked by the kitchen from the recipes. Always tell the kitchen about every allergy: recipes, suppliers and shared fryers and surfaces can change what is in a dish.';
