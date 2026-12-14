'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { track } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';
import {
  acceptInvite,
  previewInvite,
  readPendingInvite,
  ROLE_HELP,
  ROLE_LABELS,
  setPendingInvite,
  subscribePendingInvite,
  takeInviteFromUrl,
  type InviteRole,
} from '@/lib/team';
import type { VenueRole } from '@/lib/venues';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';
import { useVenue } from './VenueProvider';

/** Told across the page when someone has just joined a venue, so The Pass steps aside for it. */
export const VENUE_JOINED_EVENT = 'searwise:venue-joined';

type Preview = { venueName: string; role: InviteRole; expired: boolean } | 'none' | null;
type Joined = { venueId: string; venueName: string; role: VenueRole };

/**
 * An invite link (?join=…). Signed out: what it's for, and the sign-in right here. Signed in (or
 * once signed in): joins the venue, opens it, and says so. A bad or expired link says that instead.
 */
export default function JoinInvite() {
  const { enabled, session } = useAuth();
  const venues = useVenue();
  const pending = useSyncExternalStore(subscribePendingInvite, readPendingInvite, () => null);
  const [preview, setPreview] = useState<Preview>(null);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef<string | null>(null);
  const opened = useRef<string | null>(null);
  const signedIn = Boolean(session);

  // The link's token moves from the address bar into storage, so it survives the sign-in.
  useEffect(() => {
    if (takeInviteFromUrl()) track('team_invite_opened', { signed_in: signedIn });
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signed out: what the link is for (the venue's name and the role, nothing else).
  useEffect(() => {
    const db = getSupabase();
    if (!db || !pending || signedIn) return;
    let cancelled = false;
    previewInvite(db, pending)
      .then((p) => !cancelled && setPreview(p ?? 'none'))
      .catch(() => !cancelled && setPreview('none'));
    return () => {
      cancelled = true;
    };
  }, [pending, signedIn]);

  // Signed in: join, once per link.
  useEffect(() => {
    const db = getSupabase();
    if (!db || !pending || !signedIn || tried.current === pending) return;
    tried.current = pending;
    acceptInvite(db, pending)
      .then((j) => {
        setPendingInvite(null);
        setJoined(j);
        setError(null);
        track('team_joined', { role: j.role });
        venues.reload();
      })
      .catch((e: Error) => {
        // A bad or expired link won't work later either: don't keep it waiting.
        setPendingInvite(null);
        setError(e.message);
        track('team_join_failed', {});
      });
  }, [pending, signedIn, venues]);

  // Open the venue as soon as it's in the list.
  useEffect(() => {
    if (!joined || opened.current === joined.venueId) return;
    if (!venues.venues.some((v) => v.id === joined.venueId)) return;
    opened.current = joined.venueId;
    venues.open(joined.venueId);
    window.dispatchEvent(new Event(VENUE_JOINED_EVENT));
  }, [joined, venues]);

  if (!enabled) return null;

  if (error) {
    return (
      <Card testId="join-error">
        <p className="text-sm text-bad" role="alert">
          {error}
        </p>
        <Dismiss onClick={() => setError(null)} />
      </Card>
    );
  }

  if (joined) {
    const role = joined.role;
    return (
      <Card testId="join-done">
        <p className="text-sm text-good" role="status">
          {role === 'owner' ? `That's your own invite link for ${joined.venueName}.` : `You joined ${joined.venueName} as ${ROLE_LABELS[role]}.`}{' '}
          {role !== 'owner' && <span className="text-muted">{ROLE_HELP[role]}</span>}
        </p>
        <Dismiss onClick={() => setJoined(null)} />
      </Card>
    );
  }

  if (!pending || signedIn) return null;
  if (preview === null) return null;
  if (preview === 'none' || preview.expired) {
    return (
      <Card testId="join-invalid">
        <p className="text-sm text-bad">
          {preview === 'none' ? "This invite link isn't valid." : 'This invite link has expired.'} Ask whoever sent it for a new one.
        </p>
        <Dismiss onClick={() => setPendingInvite(null)} />
      </Card>
    );
  }
  return (
    <Card testId="join-invite">
      <div className="flex flex-col gap-3">
        <div>
          <span className="text-[11px] uppercase tracking-[0.2em] text-copper">You&apos;re invited</span>
          <h2 className="mt-1 font-serif text-3xl text-cream" data-testid="join-venue-name">
            Join {preview.venueName} as {ROLE_LABELS[preview.role]}
          </h2>
          <p className="mt-1 text-sm text-muted">{ROLE_HELP[preview.role]} Sign in with your email to join; you&apos;ll join as soon as you&apos;re signed in. It&apos;s free.</p>
        </div>
        <SignInForm from="team_invite" testIdPrefix="join-sign-in" />
        <button type="button" onClick={() => setPendingInvite(null)} className="self-start text-xs text-muted underline hover:text-cream" data-testid="join-not-now">
          Not now
        </button>
      </div>
    </Card>
  );
}

function Card({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <section className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-copper/60 bg-panel p-5" data-testid={testId}>
      {children}
    </section>
  );
}

function Dismiss({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-muted hover:text-cream" aria-label="Dismiss" data-testid="join-dismiss">
      ✕
    </button>
  );
}
