import type { SupabaseClient } from '@supabase/supabase-js';
import { billingLive, codeGivesPro, venueBilling, type SubRow } from '../billing';
import type { VenueRole } from '../venues';

function venueIdOf(venueId: unknown): string | null {
  return typeof venueId === 'string' && /^[0-9a-f-]{36}$/i.test(venueId) ? venueId : null;
}

/**
 * The venue a request names, and this person's role in it: they own it, or they were invited in
 * (Shakewise's 019_team_access.sql). Null if it's neither. `db` is the server's client (secret
 * key), so this check is what keeps people to their venues.
 */
export async function venueAccess(db: SupabaseClient, userId: string, venueId: unknown): Promise<{ id: string; role: VenueRole } | null> {
  const id = venueIdOf(venueId);
  if (!id) return null;
  const own = await db.from('venues').select('id').eq('user_id', userId).eq('id', id).limit(1);
  if (own.data?.length) return { id, role: 'owner' };
  const member = await db.from('venue_members').select('role').eq('venue_id', id).eq('user_id', userId).limit(1);
  const role = (member.data?.[0] as { role?: string } | undefined)?.role;
  return role === 'manager' || role === 'staff' ? { id, role } : null;
}

/** The venue a request names, if this person owns it. (Billing: the owner pays for a venue.) */
export async function ownVenue(db: SupabaseClient, userId: string, venueId: unknown): Promise<string | null> {
  const access = await venueAccess(db, userId, venueId);
  return access?.role === 'owner' ? access.id : null;
}

/** The venue a request names, if this person owns it or is on its team. */
export async function teamVenue(db: SupabaseClient, userId: string, venueId: unknown): Promise<string | null> {
  return (await venueAccess(db, userId, venueId))?.id ?? null;
}

/**
 * Can this venue use Searwise Pro right now? Always during the beta. After that: the venue has a
 * live Searwise or both-apps subscription (whoever on its team pays for it), or its owner or this
 * person has an unexpired Pro code. A failed lookup says yes: a database hiccup must never lock
 * out someone who is paying.
 */
export async function hasSearwisePro(db: SupabaseClient, userId: string, venueId: string | null): Promise<boolean> {
  if (!billingLive()) return true;
  let owner: string | null = null;
  if (venueId) {
    const venue = await db.from('venues').select('user_id').eq('id', venueId).limit(1);
    owner = (venue.data?.[0] as { user_id?: string } | undefined)?.user_id ?? null;
  }
  const people = owner && owner !== userId ? [userId, owner] : [userId];
  const code = await db.from('pro_codes').select('pro_until').in('redeemed_by', people);
  if (!code.error && (code.data ?? []).some((r) => codeGivesPro(r as { pro_until?: string | null }))) return true;
  if (!venueId) return false;
  const { data, error } = await db.from('subscriptions').select('*').eq('venue_id', venueId);
  if (error) return true;
  return venueBilling((data ?? []) as SubRow[], venueId).searwise !== null;
}

export const PRO_ONLY = {
  invoices: 'Invoice scanning is part of Searwise Pro. Upgrade to scan invoices.',
  inventory: 'Inventory is part of Searwise Pro. Upgrade to count and upload inventories.',
};
