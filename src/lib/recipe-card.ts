/**
 * Recipe cards for the line: a dish or sub-recipe as amounts and ingredients, scaled to how many plates
 * or batches you're making, with its checked allergens and description. No costs or prices on it, so
 * it can go on the line or in the prep binder. The card is plain data so it's unit-tested; the PDF is
 * drawn from it in the browser when someone downloads. (Like Shakewise's staff spec sheets.)
 */
import { jsPDF } from 'jspdf';
import { ALLERGEN_LABELS, ALLERGENS, cleanMatrix } from './allergens';
import { UNIT_LABELS, type Unit } from './costing';
import { isSub, type Dish } from './dishes';
import { pdfText } from './export-files';

export interface RecipeCard {
  name: string;
  /** "Makes 3 gal (2 batches)", "For 10 plates", "Per plate". */
  yield: string;
  /** "8 oz Bone-in short rib", "140 oz (8.75 lb) Butter". */
  ingredients: string[];
  /** Checked allergens only, "Milk (can leave off)" for removable. */
  allergens: string[];
  /** The front-of-house description from the food matrix. */
  description: string;
  sub: boolean;
}

/** 2 decimals at most, no trailing zeros: 8.75, 140, 0.5. */
export function shortNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** When a scaled amount is big in a small unit, the bigger unit beside it: "140 oz (8.75 lb)". */
const BIGGER: Partial<Record<Unit, [number, Unit]>> = { oz: [16, 'lb'], g: [1000, 'kg'], floz: [32, 'qt'], ml: [1000, 'L'], tsp: [3, 'tbsp'], cup: [4, 'qt'] };

export function amountText(qty: string, unit: Unit, scale: number): string {
  const n = Number(qty.trim().replace(',', '.'));
  if (!qty.trim() || !Number.isFinite(n) || n <= 0) return '';
  const total = n * scale;
  const label = UNIT_LABELS[unit];
  const main = `${shortNumber(total)} ${label}`;
  const bigger = BIGGER[unit];
  if (bigger && total >= bigger[0] * 1.5) {
    const per = bigger[0];
    let to = bigger[1];
    let value = total / per;
    // Fluid ounces past 4 quarts read better in gallons.
    if (to === 'qt' && value >= 6) {
      value /= 4;
      to = 'gal';
    }
    return `${main} (${shortNumber(value)} ${UNIT_LABELS[to]})`;
  }
  return main;
}

export function recipeCard(dish: Dish, scale = 1): RecipeCard {
  const sub = isSub(dish);
  let yieldText: string;
  if (sub) {
    const makes = Number(String(dish.makesQty ?? '').replace(',', '.'));
    const unit = dish.makesUnit ? UNIT_LABELS[dish.makesUnit] : '';
    const batches = scale === 0.5 ? 'half batch' : `${shortNumber(scale)} batch${scale === 1 ? '' : 'es'}`;
    yieldText = makes > 0 ? `Makes ${shortNumber(makes * scale)} ${unit}`.trim() + (scale === 1 ? '' : ` (${batches})`) : scale === 1 ? 'One batch' : `${batches[0].toUpperCase()}${batches.slice(1)}`;
  } else {
    yieldText = scale === 1 ? 'Per plate' : `For ${shortNumber(scale)} plates`;
  }
  const matrix = cleanMatrix(dish.matrix);
  return {
    name: dish.name.trim() || (sub ? 'Untitled sub-recipe' : 'Untitled dish'),
    yield: yieldText,
    ingredients: dish.lines
      .filter((l) => l.name.trim())
      .map((l) => [amountText(l.qty, l.unit, scale), l.name.trim()].filter(Boolean).join(' ')),
    allergens:
      !sub && matrix.checked
        ? ALLERGENS.filter((a) => matrix.allergens[a]).map((a) => (matrix.allergens[a] === 'removable' ? `${ALLERGEN_LABELS[a]} (can leave off)` : ALLERGEN_LABELS[a]))
        : [],
    description: sub ? '' : matrix.description.trim(),
    sub,
  };
}

export function recipeFileName(cards: RecipeCard[], on: Date = new Date()): string {
  const day = `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
  if (cards.length !== 1) return `recipe-cards-${day}`;
  const slug = cards[0].name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'recipe'}-recipe-card-${day}`;
}

const INK: [number, number, number] = [30, 27, 22];
const MUTED: [number, number, number] = [110, 102, 90];
const COPPER: [number, number, number] = [184, 115, 51];
const RULE: [number, number, number] = [200, 192, 178];

/** The PDF: one card after another on letter pages, a card never split across pages. */
export function recipeCardsPdfBytes(cards: RecipeCard[], venue = ''): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const margin = 48;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  let y = margin;

  const measure = (card: RecipeCard) => {
    doc.setFontSize(10.5);
    const ingredientLines = card.ingredients.reduce((n, i) => n + (doc.splitTextToSize(pdfText(i), width - 14) as string[]).length, 0);
    doc.setFontSize(9.5);
    const extra = card.description ? (doc.splitTextToSize(pdfText(card.description), width) as string[]).length * 12 + 8 : 0;
    return 34 + 18 + ingredientLines * 15 + (card.allergens.length ? 22 : 0) + extra + 28;
  };

  cards.forEach((card, i) => {
    const height = measure(card);
    if (i > 0 && y + height > bottom) {
      doc.addPage();
      y = margin;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...COPPER);
    doc.text(pdfText(`${venue ? `${venue.toUpperCase()} - ` : ''}${card.sub ? 'PREP' : 'RECIPE'}`), margin, y);
    y += 22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    doc.text(pdfText(card.name), margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...MUTED);
    doc.text(pdfText(card.yield), margin + width, y, { align: 'right' });
    y += 18;
    doc.setTextColor(...INK);
    doc.setFontSize(10.5);
    for (const ingredient of card.ingredients) {
      const lines = doc.splitTextToSize(pdfText(ingredient), width - 14) as string[];
      doc.text('-', margin, y);
      doc.text(lines, margin + 12, y);
      y += lines.length * 15;
    }
    if (card.allergens.length) {
      y += 6;
      doc.setFontSize(9.5);
      doc.setTextColor(...COPPER);
      doc.text(pdfText(`Allergens: ${card.allergens.join(', ')}`), margin, y);
      y += 16;
    }
    if (card.description) {
      doc.setFontSize(9.5);
      doc.setTextColor(...MUTED);
      const lines = doc.splitTextToSize(pdfText(card.description), width) as string[];
      doc.text(lines, margin, y + 2);
      y += lines.length * 12 + 8;
    }
    y += 10;
    doc.setDrawColor(...RULE);
    doc.line(margin, y, margin + width, y);
    y += 24;
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('Recipe cards from Searwise - no costs on this page', margin, doc.internal.pageSize.getHeight() - margin / 2);
    doc.text(`Page ${p} of ${pages}`, margin + width, doc.internal.pageSize.getHeight() - margin / 2, { align: 'right' });
  }
  return doc.output('arraybuffer');
}
