/**
 * Venues, shared with Shakewise: one login can run several places, and each venue keeps its own
 * bottles (Shakewise) and ingredients and dishes (Searwise). The venues table lives in Shakewise's
 * migrations (014_venues.sql).
 *
 * Searwise can list venues (your own, then ones you were invited into), open one and add one. It deliberately can't rename or delete them:
 * deleting a venue also deletes its bar data in Shakewise, so that stays on Shakewise's The Pass.
 * It also never writes last_view, which Shakewise's The Pass reads.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** Your place in a venue: you own it, or you were invited in as a Manager or Staff (Shakewise's 019_team_access.sql). */
export type VenueRole = 'owner' | 'manager' | 'staff';

export interface Venue {
  id: string;
  name: string;
  /** The owner's account. */
  user_id: string;
  /** You in this venue. */
  role: VenueRole;
  created_at: string;
}

const OPEN_KEY = 'searwise:venue';
/** Set once a venue is picked on The Pass in this tab, so it isn't asked again until the tab closes. */
const PICKED_KEY = 'searwise:venue-picked';
const COLUMNS = 'id, user_id, name, created_at';
export const MAX_VENUE_NAME = 80;

let open: string | null = null;
const listeners = new Set<() => void>();

/** The venue open in this browser (remembered between visits). */
export function openVenueId(): string | null {
  if (open) return open;
  try {
    open = window.localStorage.getItem(OPEN_KEY);
  } catch {
    // Storage blocked: the first venue is used.
  }
  return open;
}

export function setOpenVenueId(id: string | null): void {
  open = id;
  try {
    if (id) window.localStorage.setItem(OPEN_KEY, id);
    else window.localStorage.removeItem(OPEN_KEY);
  } catch {
    // Storage blocked: remembered until the page closes.
  }
  listeners.forEach((l) => l());
}

/** Whether a venue has been picked in this tab (on The Pass, or by arriving from Shakewise). */
export function venuePicked(): boolean {
  try {
    return window.sessionStorage.getItem(PICKED_KEY) === '1';
  } catch {
    return true; // Storage blocked: never trap anyone on The Pass.
  }
}

export function markVenuePicked(picked: boolean): void {
  try {
    if (picked) window.sessionStorage.setItem(PICKED_KEY, '1');
    else window.sessionStorage.removeItem(PICKED_KEY);
  } catch {
    // Storage blocked: The Pass shows once per page load at most.
  }
  listeners.forEach((l) => l());
}

export function subscribeOpenVenue(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The venue to open: the one remembered here if it's still yours, else the first. */
export function chooseVenue(venues: Pick<Venue, 'id'>[], remembered: string | null): string | null {
  return venues.find((v) => v.id === remembered)?.id ?? venues[0]?.id ?? null;
}

export function cleanVenueName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_VENUE_NAME);
}

type VenueRow = Omit<Venue, 'role'>;

/** Each venue with your role in it, your own venues first (oldest first), then the ones you joined. */
export function withRoles(rows: VenueRow[], userId: string, memberships: { venue_id: string; role: string }[]): Venue[] {
  const roleOf = new Map(memberships.map((m) => [m.venue_id, m.role]));
  const venues = rows
    .map((v): Venue | null => {
      if (v.user_id === userId) return { ...v, role: 'owner' };
      const role = roleOf.get(v.id);
      return role === 'manager' || role === 'staff' ? { ...v, role } : null;
    })
    .filter((v): v is Venue => v !== null);
  return [...venues.filter((v) => v.role === 'owner'), ...venues.filter((v) => v.role !== 'owner')];
}

/** Every venue you own or were invited into. */
export async function listVenues(db: SupabaseClient, userId: string): Promise<Venue[]> {
  const [venues, members] = await Promise.all([
    db.from('venues').select(COLUMNS).order('created_at').order('id'),
    db.from('venue_members').select('venue_id, role').eq('user_id', userId),
  ]);
  if (venues.error) throw new Error(venues.error.message);
  return withRoles((venues.data ?? []) as VenueRow[], userId, members.error ? [] : ((members.data ?? []) as { venue_id: string; role: string }[]));
}

/** Can you change ingredients, dishes and prices here? Owners and Managers can; Staff can't. */
export function canEditVenue(venue: Pick<Venue, 'role'> | null | undefined): boolean {
  return !venue || venue.role !== 'staff';
}

export async function addVenue(db: SupabaseClient, name: string): Promise<Venue> {
  const clean = cleanVenueName(name);
  if (!clean) throw new Error('Give the venue a name.');
  const { data, error } = await db.from('venues').insert({ name: clean }).select(COLUMNS).single();
  if (error) throw new Error(error.message);
  return { ...(data as VenueRow), role: 'owner' };
}
