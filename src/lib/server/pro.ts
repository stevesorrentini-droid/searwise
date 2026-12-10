import type { SupabaseClient } from '@supabase/supabase-js';
import { billingLive, codeGivesPro, venueBilling, type SubRow } from '../billing';

/** Which venue a request is for: the one it names, if it's this person's; else null. */
export async function ownVenue(db: SupabaseClient, userId: string, venueId: unknown): Promise<string | null> {
  if (typeof venueId !== 'string' || !/^[0-9a-f-]{36}$/i.test(venueId)) return null;
  const { data } = await db.from('venues').select('id').eq('user_id', userId).eq('id', venueId).limit(1);
  return (data?.[0] as { id?: string } | undefined)?.id ?? null;
}

/**
 * Can this venue use Searwise Pro right now? Always during the beta. After that: a live Searwise
 * or bundle subscription for the venue, or an unexpired Pro code on the account. A failed lookup
 * says yes: a database hiccup must never lock out someone who is paying.
 */
export async function hasSearwisePro(db: SupabaseClient, userId: string, venueId: string | null): Promise<boolean> {
  if (!billingLive()) return true;
  const code = await db.from('pro_codes').select('pro_until').eq('redeemed_by', userId);
  if (!code.error && (code.data ?? []).some((r) => codeGivesPro(r as { pro_until?: string | null }))) return true;
  if (!venueId) return false;
  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', userId).eq('venue_id', venueId);
  if (error) return true;
  return venueBilling((data ?? []) as SubRow[], venueId).searwise !== null;
}

export const PRO_ONLY = {
  invoices: 'Invoice scanning is part of Searwise Pro. Upgrade to scan invoices.',
  inventory: 'Inventory is part of Searwise Pro. Upgrade to count and upload inventories.',
};
