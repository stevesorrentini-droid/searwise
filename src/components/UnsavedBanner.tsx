'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import SignInForm from './SignInForm';
import { useKitchen } from './KitchenProvider';

/**
 * Signed out with ingredients or dishes made: they're only kept until the tab closes (Shakewise's
 * "Not saved yet" bar, for the kitchen). This says so, takes an email right here (no scrolling to the
 * top), and warns before the tab is closed. Signing in moves them into the account.
 */
export default function UnsavedBanner() {
  const { mode, ingredients, dishes } = useKitchen();
  const made = mode === 'guest' ? ingredients.length + dishes.length : 0;
  if (made === 0) return null;
  return <Banner ingredients={ingredients.length} dishes={dishes.length} />;
}

function Banner({ ingredients, dishes }: { ingredients: number; dishes: number }) {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const shown = useRef(false);

  // Start of the sign-up funnel: counted once per page.
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('unsaved_banner_shown', { ingredients, dishes });
  }, [ingredients, dishes]);

  // Closing or leaving the tab would lose them, so the browser asks first.
  // (Desktop browsers show their own "Leave site?" box; phones mostly don't.)
  useEffect(() => {
    if (sent) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // older browsers need this to show the box
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sent]);

  const parts = [
    ingredients ? `${ingredients} ingredient${ingredients === 1 ? '' : 's'}` : '',
    dishes ? `${dishes} dish${dishes === 1 ? '' : 'es'}` : '',
  ].filter(Boolean);
  const what = parts.join(' and ');
  const one = ingredients + dishes === 1;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-bad/40 px-3 py-3 text-sm" data-testid="unsaved-banner">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-bad">
          Not saved yet: your {what} {one ? 'is' : 'are'} only here until you close this tab. Sign in (free, no password) to save{' '}
          {one ? 'it' : 'them'}.
        </p>
        {!asking && (
          <button
            type="button"
            onClick={() => {
              setAsking(true);
              track('sign_in_opened', { from: 'unsaved_banner' });
            }}
            className="min-h-11 shrink-0 rounded-full bg-copper px-4 text-sm font-medium text-ink"
            data-testid="unsaved-sign-in"
          >
            Sign in to save
          </button>
        )}
      </div>
      {asking && (
        <SignInForm
          from="unsaved_banner"
          testIdPrefix="unsaved"
          autoFocus
          intro={<>Your email, and we&apos;ll send a link and a code that save your {what}.</>}
          sentNote="Keep this tab open: your work is saved as soon as you sign in."
          onSent={() => setSent(true)}
        />
      )}
    </div>
  );
}
