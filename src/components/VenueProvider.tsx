'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getSupabase } from '@/lib/supabase';
import { addVenue, chooseVenue, listVenues, markVenuePicked, openVenueId, setOpenVenueId, subscribeOpenVenue, type Venue } from '@/lib/venues';
import { useAuth } from './AuthProvider';

export interface VenueState {
  /** signed-out: no venues (guests keep ingredients and dishes in the tab). */
  status: 'signed-out' | 'loading' | 'ready' | 'error';
  venues: Venue[];
  /** The venue open now. */
  venue: Venue | null;
  error: string | null;
  open: (id: string) => void;
  add: (name: string) => Promise<Venue>;
}

const VenueContext = createContext<VenueState>({
  status: 'signed-out',
  venues: [],
  venue: null,
  error: null,
  open: () => {},
  add: () => Promise.reject(new Error('Sign in first.')),
});

export function useVenue(): VenueState {
  return useContext(VenueContext);
}

/** The signed-in account's venues (shared with Shakewise), and which one is open in this browser. */
export function VenueProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; venues: Venue[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remembered = useSyncExternalStore(subscribeOpenVenue, openVenueId, () => null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !userId) return;
    let cancelled = false;
    (async () => {
      try {
        let venues = await listVenues(db);
        // Shakewise makes a venue for every new account; this covers one made before that.
        if (venues.length === 0) venues = [await addVenue(db, 'My venue')];
        if (!cancelled) {
          setLoaded({ userId, venues });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your venues.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const venues = useMemo(() => (loaded && loaded.userId === userId ? loaded.venues : []), [loaded, userId]);
  const venueId = chooseVenue(venues, remembered);

  // Opening a venue (on The Pass or from the venue list) counts as picking it for this tab.
  const open = useCallback((id: string) => {
    setOpenVenueId(id);
    markVenuePicked(true);
  }, []);

  const add = useCallback(async (name: string) => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const venue = await addVenue(db, name);
    setLoaded((prev) => (prev ? { ...prev, venues: [...prev.venues, venue] } : prev));
    setOpenVenueId(venue.id);
    markVenuePicked(true);
    return venue;
  }, []);

  const value = useMemo<VenueState>(
    () => ({
      status: !userId ? 'signed-out' : error && venues.length === 0 ? 'error' : venues.length ? 'ready' : 'loading',
      venues,
      venue: venues.find((v) => v.id === venueId) ?? null,
      error,
      open,
      add,
    }),
    [userId, error, venues, venueId, open, add],
  );
  return <VenueContext.Provider value={value}>{children}</VenueContext.Provider>;
}
