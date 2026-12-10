import Anthropic from '@anthropic-ai/sdk';
import type { InvoiceMediaType } from '../invoice';

/**
 * Reads a food distributor invoice (photo or PDF) with Claude and returns the raw lines.
 * Server only: needs ANTHROPIC_API_KEY (secret). INVOICE_AI_MODEL can switch models.
 * The result is cleaned by cleanInvoice() in src/lib/invoice.ts before anyone sees it.
 * Ported from Shakewise; the instructions are rewritten for kitchen products.
 */

export const DEFAULT_INVOICE_MODEL = 'claude-sonnet-5-5';

let client: Anthropic | null = null;
export function getAnthropic(): Anthropic | null {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  client ??= new Anthropic({ apiKey: key });
  return client;
}

export const SYSTEM = `You read food distributor invoices (Sysco, US Foods, Gordon Food Service, Restaurant Depot, produce and seafood houses) for a restaurant kitchen and copy out every product line.

Rules:
- One entry per product line. Skip subtotals, totals, taxes, deposits and page headers.
- name: the product as a cook would say it, in plain words (e.g. "Chicken breast, boneless skinless", "Romaine hearts", "Heavy cream 40%", "San Marzano tomatoes"). Leave out brand codes, item numbers (SUPC), pack sizes and abbreviations like "CHIX BRST B/S" (write "Chicken breast, boneless skinless").
- category: protein (beef, pork, poultry, lamb, eggs), seafood, produce (fruit, vegetables, herbs), dairy (milk, cream, butter, cheese), dry_goods (flour, rice, pasta, oil, canned, spices, sugar), bakery (bread, buns, pastry), beverage (coffee, juice, soda, syrups), other (any other food), or non_food (delivery and fuel fees, paper, to-go containers, gloves, chemicals, smallwares).
- pack_text: the pack and size exactly as printed, e.g. "4/5 LB", "6/#10", "1/40 LB", "24 CT", "2/1 GAL". Empty if none.
- pack_size and pack_unit: how much ONE case or pack contains in total, in a single unit. Multiply out pack counts: "4/5 LB" is 20 lb, "2/1 GAL" is 2 gal, "6/64 OZ" (liquid) is 384 floz, "12/32 OZ" (solid) is 384 oz, "24 CT" or "1/24 CT" is 24 each, a case of "15 DZ" eggs is 180 each. A #10 can is 1 each unless the weight is printed (then use oz). pack_unit is one of: oz, lb, g, kg, floz, cup, qt, gal, ml, L, each. Use floz for liquids measured in ounces.
- price: the price of ONE case or pack as described by pack_size, after any line discount, before tax. A plain number, no $ sign. If the line is priced per pound with a weight that varies (catch weight: most meat and fish; columns like "Wt", "Net Wt", "Price/LB"), set catch_weight true and price to the price per pound.
- catch_weight: true only for lines priced by the pound with a variable weight.
- quantity: how many cases or packs were shipped (for catch weight, the total pounds shipped), if shown.
- note: a few plain words when something is unclear (e.g. "price hard to read", "pack size not shown", "sub for ordered item"). Empty otherwise.
A credit or return keeps its minus sign in price.
Never invent a price or pack size you cannot see; use null and say so in note.`;

const nullable = (type: 'string' | 'number' | 'boolean') => ({ anyOf: [{ type }, { type: 'null' }] });

/**
 * The JSON Claude must return (structured outputs). Unknown values are null rather than guessed;
 * cleanInvoice() turns them into a line that needs a check.
 */
export const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    vendor: nullable('string'),
    invoice_date: nullable('string'),
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: {
            type: 'string',
            enum: ['protein', 'seafood', 'produce', 'dairy', 'dry_goods', 'bakery', 'beverage', 'other', 'non_food'],
          },
          pack_text: nullable('string'),
          pack_size: nullable('number'),
          pack_unit: {
            anyOf: [{ type: 'string', enum: ['oz', 'lb', 'g', 'kg', 'floz', 'cup', 'qt', 'gal', 'ml', 'L', 'each'] }, { type: 'null' }],
          },
          price: nullable('number'),
          catch_weight: { type: 'boolean' },
          quantity: nullable('number'),
          note: nullable('string'),
        },
        required: ['name', 'category', 'pack_text', 'pack_size', 'pack_unit', 'price', 'catch_weight', 'quantity', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['vendor', 'invoice_date', 'lines'],
  additionalProperties: false,
} as const;

type ReplyBlock = { type: string; text?: string };

/** Pulls the invoice JSON out of Claude's reply (the text block). Throws when there isn't any. */
export function invoiceFromResponse(message: { content: ReplyBlock[]; stop_reason?: string | null }): unknown {
  if (message.stop_reason === 'max_tokens') throw new Error('The invoice was too long to read in one go.');
  const text = message.content.find((b) => b.type === 'text' && b.text)?.text;
  if (!text) throw new Error('The invoice could not be read.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The invoice could not be read.');
  }
}

export async function readInvoiceWithAI(ai: Anthropic, file: { base64: string; mediaType: InvoiceMediaType }): Promise<unknown> {
  const source =
    file.mediaType === 'application/pdf'
      ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.base64 } } as const)
      : ({ type: 'image', source: { type: 'base64', media_type: file.mediaType, data: file.base64 } } as const);

  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { format: { type: 'json_schema', schema: INVOICE_SCHEMA } },
    messages: [{ role: 'user', content: [source, { type: 'text', text: 'Read this invoice.' }] }],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}
