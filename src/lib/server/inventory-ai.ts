import type Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_INVOICE_MODEL } from './invoice-ai';

/**
 * Reads an old kitchen inventory (a PDF, a photo of a count sheet, or a spreadsheet Searwise
 * couldn't map on its own, sent as CSV text) with Claude and returns the raw rows. Server only.
 * The result is cleaned by cleanAiRead() in src/lib/inventory-import.ts before anyone sees it,
 * and the chef checks every line before anything is saved.
 */

export const INVENTORY_SYSTEM = `You read a restaurant kitchen's inventory count (a printed or exported count sheet, a spreadsheet, or a photo of a clipboard) and copy out every item that was counted.

Rules:
- One entry per item row. Skip headers, section titles, subtotals, totals, signatures and page numbers.
- name: the item as written, in plain words (expand obvious abbreviations: "CHIX BRST" -> "Chicken breast"). Leave out item codes.
- category: protein (beef, pork, poultry, lamb, eggs), seafood, produce, dairy (milk, cream, butter, cheese), dry_goods (flour, rice, pasta, oil, canned, spices, sugar), bakery, beverage, other (any other food), or non_food (paper, chemicals, smallwares, to-go supplies).
- area: where it is kept, from a column or the section it sits under: walk_in (walk-in, cooler), freezer, reach_in (reach-ins, line, lowboys), dry (dry storage, pantry), bar, other. null if the sheet doesn't say.
- quantity: the amount counted (on hand / ending count), as a number. Use the current or ending count, never last period's count, par or order amount. Fractions like "1/2" become 0.5. null if blank.
- count_unit: what the quantity is in, as written: "cs", "case", "lb", "ea", "bag", "gal". Empty if not shown.
- pack_text: the pack as written, e.g. "4/5 LB", "40#", "6/#10", "24 CT". Empty if none.
- pack_size and pack_unit: how much ONE case or pack holds in total, in one unit ("4/5 LB" is 20 lb, "6/#10" is 6 each, "24 CT" is 24 each). pack_unit is one of oz, lb, g, kg, floz, cup, qt, gal, ml, L, each. null when not shown.
- unit_price: the price of ONE count_unit (one case, one lb), as a plain number. null if not shown.
- total: the line's extended value, if shown.
- par: the par level, if a column shows it.
- note: a few plain words when something is unclear ("count hard to read", "two counts written"). Empty otherwise.
- inventory_date: the date the inventory was taken, as YYYY-MM-DD, if shown anywhere.
Never invent a number you cannot see; use null.`;

const nullable = (type: 'string' | 'number') => ({ anyOf: [{ type }, { type: 'null' }] });

export const INVENTORY_SCHEMA = {
  type: 'object',
  properties: {
    inventory_date: nullable('string'),
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: { type: 'string', enum: ['protein', 'seafood', 'produce', 'dairy', 'dry_goods', 'bakery', 'beverage', 'other', 'non_food'] },
          area: { anyOf: [{ type: 'string', enum: ['walk_in', 'freezer', 'reach_in', 'dry', 'bar', 'other'] }, { type: 'null' }] },
          quantity: nullable('number'),
          count_unit: { type: 'string' },
          pack_text: { type: 'string' },
          pack_size: nullable('number'),
          pack_unit: { anyOf: [{ type: 'string', enum: ['oz', 'lb', 'g', 'kg', 'floz', 'cup', 'qt', 'gal', 'ml', 'L', 'each'] }, { type: 'null' }] },
          unit_price: nullable('number'),
          total: nullable('number'),
          par: nullable('number'),
          note: { type: 'string' },
        },
        required: ['name', 'category', 'area', 'quantity', 'count_unit', 'pack_text', 'pack_size', 'pack_unit', 'unit_price', 'total', 'par', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['inventory_date', 'rows'],
  additionalProperties: false,
} as const;

export type InventorySource =
  | { kind: 'file'; base64: string; mediaType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' }
  | { kind: 'text'; text: string; fileName: string };

export async function readInventoryWithAI(ai: Anthropic, source: InventorySource): Promise<unknown> {
  const content =
    source.kind === 'text'
      ? [{ type: 'text' as const, text: `Read this inventory. It was exported from a spreadsheet named "${source.fileName.slice(0, 100)}" as CSV:\n\n${source.text}` }]
      : [
          source.mediaType === 'application/pdf'
            ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: source.base64 } } as const)
            : ({ type: 'image', source: { type: 'base64', media_type: source.mediaType, data: source.base64 } } as const),
          { type: 'text' as const, text: 'Read this inventory.' },
        ];
  // A full walk-in can be a few hundred rows, so the reply is streamed (long replies must be).
  const message = await ai.messages
    .stream({
      model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
      max_tokens: 32000,
      system: INVENTORY_SYSTEM,
      output_config: { format: { type: 'json_schema', schema: INVENTORY_SCHEMA } },
      messages: [{ role: 'user', content }],
    })
    .finalMessage();
  if (message.stop_reason === 'max_tokens') throw new Error('The inventory was too long to read in one go.');
  const text = (message.content as { type: string; text?: string }[]).find((b) => b.type === 'text' && b.text)?.text;
  if (!text) throw new Error('The inventory could not be read.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The inventory could not be read.');
  }
}
