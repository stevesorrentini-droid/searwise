'use client';

import { useSyncExternalStore } from 'react';
import { markVenuePicked, subscribeOpenVenue, venuePicked } from '@/lib/venues';
import { useAuth } from './AuthProvider';
import Calculator from './Calculator';
import ThePass from './ThePass';
import { useVenue } from './VenueProvider';

/**
 * The Pass or the kitchen. Signed in with more than one venue, a new tab starts on The Pass until
 * a venue is picked; with one venue (or as a guest) it goes straight to the kitchen.
 */
export default function Workspace() {
  const { session } = useAuth();
  const { status, venues, open } = useVenue();
  // On the server nothing is picked yet; the kitchen renders first and The Pass takes over if due.
  const picked = useSyncExternalStore(subscribeOpenVenue, venuePicked, () => true);

  if (session && !picked && status === 'loading') {
    return (
      <p className="text-sm text-muted" role="status" data-testid="venues-loading">
        Loading your venues…
      </p>
    );
  }
  if (session && !picked && status === 'ready' && venues.length > 1) {
    return (
      <ThePass
        onOpen={(id) => {
          open(id);
          markVenuePicked(true);
        }}
      />
    );
  }
  return <Calculator />;
}
