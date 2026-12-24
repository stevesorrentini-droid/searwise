/**
 * The order list as a plain-text message for a rep: grouped by category, one line per ingredient with
 * how many packs to order. No prices or on-hand amounts: those are the kitchen's business, not the
 * vendor's. (Ported from Shakewise.)
 */
import { UNIT_LABELS } from './costing';
import { CATEGORIES, CATEGORY_LABELS } from './ingredients';
import type { OrderLine } from './inventory';

const packs = (o: OrderLine) => `${o.order} × ${o.packSize} ${UNIT_LABELS[o.packUnit]}`;

export function orderMessage(orders: OrderLine[], opts: { venue?: string; date?: Date } = {}): string {
  const day = (opts.date ?? new Date()).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const venue = opts.venue?.trim();
  const lines: string[] = [`Order${venue ? ` for ${venue}` : ''}, ${day}`];
  for (const category of CATEGORIES) {
    const group = orders.filter((o) => o.category === category).sort((a, b) => a.name.localeCompare(b.name));
    if (!group.length) continue;
    lines.push('', CATEGORY_LABELS[category]);
    for (const o of group) lines.push(`- ${o.name}: ${packs(o)}`);
  }
  lines.push('', 'Thank you!');
  return lines.join('\n');
}

/** A mailto: link with the order in the body, for sending from a laptop's mail app. */
export function orderMailto(message: string, venue?: string): string {
  const subject = `Order${venue?.trim() ? ` for ${venue.trim()}` : ''}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}
