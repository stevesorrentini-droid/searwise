/**
 * Sales waiting for a count (ported from Shakewise's pending sales): a report uploaded before the
 * count that closes its period goes on the next count saved. Kept on this device, per venue.
 */
export interface PendingSales {
  sold: Record<string, number>;
  from: string;
  to: string;
  fileName: string;
}

const key = (venueId: string) => `searwise:pending-sales:${venueId}`;

export function loadPendingSales(venueId: string | null): PendingSales | null {
  if (!venueId) return null;
  try {
    const raw = window.localStorage.getItem(key(venueId));
    const p = raw ? (JSON.parse(raw) as PendingSales) : null;
    return p && p.sold && typeof p.sold === 'object' && Object.keys(p.sold).length ? p : null;
  } catch {
    return null;
  }
}

export function storePendingSales(venueId: string | null, pending: PendingSales | null): void {
  if (!venueId) return;
  try {
    if (pending) window.localStorage.setItem(key(venueId), JSON.stringify(pending));
    else window.localStorage.removeItem(key(venueId));
  } catch {
    // Storage blocked: kept while the page stays open.
  }
}
