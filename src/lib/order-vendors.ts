/**
 * Orders go to more than one rep: Sysco for the protein, US Foods for dry goods, the produce guy.
 * Each ingredient goes to the vendor that last delivered it (from scanned invoices), so the order list
 * splits into one message per rep. Anything never delivered on a scanned invoice is left on its own.
 */
import type { OrderLine } from './inventory';

const key = (vendor: string) => vendor.trim().replace(/\s+/g, ' ').toLowerCase();

/** Each ingredient's latest vendor, by the most recent delivery that named one. */
export function lastVendors(deliveries: { ingredientId: string; vendor?: string; receivedAt: string }[]): Map<string, string> {
  const latest = new Map<string, { vendor: string; at: string }>();
  for (const d of deliveries) {
    const vendor = (d.vendor ?? '').trim().replace(/\s+/g, ' ');
    if (!vendor) continue;
    const seen = latest.get(d.ingredientId);
    if (!seen || d.receivedAt > seen.at) latest.set(d.ingredientId, { vendor, at: d.receivedAt });
  }
  return new Map([...latest].map(([id, v]) => [id, v.vendor]));
}

export interface VendorOrder {
  /** Null: no scanned invoice has brought it in yet. */
  vendor: string | null;
  orders: OrderLine[];
}

/** The order list split by vendor, A to Z (spellings that differ only in case or spaces are one vendor), unknown last. */
export function ordersByVendor(orders: OrderLine[], vendors: Map<string, string>): VendorOrder[] {
  const groups = new Map<string, VendorOrder>();
  const none: OrderLine[] = [];
  for (const o of orders) {
    const vendor = vendors.get(o.ingredientId);
    if (!vendor) {
      none.push(o);
      continue;
    }
    const k = key(vendor);
    const group = groups.get(k) ?? { vendor, orders: [] };
    group.orders.push(o);
    groups.set(k, group);
  }
  const out = [...groups.values()].sort((a, b) => a.vendor!.localeCompare(b.vendor!));
  if (none.length) out.push({ vendor: null, orders: none });
  return out;
}
