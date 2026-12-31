'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase, takeSignInLink } from '@/lib/supabase';
import { EXPIRED_LINK_MESSAGE } from '@/lib/sign-in-link';
import { HANDOFF_FAILED_MESSAGE } from '@/lib/app-switch';
import { markVenuePicked, setOpenVenueId } from '@/lib/venues';
import { HEYCATCH_ON } from '@/lib/heycatch-key';
import { applySignInPreviewParam, type SignInProvider } from '@/lib/sign-in-providers';
import { track, type SignInSource } from '@/lib/analytics';

/** Work to finish before signing out (e.g. a dish edit still waiting to save). */
type BeforeSignOut = () => Promise<void>;

interface AuthState {
  /** False when Supabase isn't configured: account features are hidden. */
  enabled: boolean;
  session: Session | null;
  email: string | null;
  /** Why the email link this page was opened with didn't sign you in, if it didn't. */
  linkError: string | null;
  /** True right after the email link signed this browser in, to say so on the page. */
  linkSignedIn: boolean;
  dismissLinkSignedIn: () => void;
  sendSignInLink: (email: string, from: SignInSource) => Promise<void>;
  /**
   * Signs in with the code from the email, in this tab. Works when the link would open in a
   * different browser (the Gmail app's own browser, another device), where this tab's work can't follow.
   */
  verifyCode: (email: string, code: string, from: SignInSource) => Promise<void>;
  /** Off to Google or Apple, and back here signed in. */
  signInWithProvider: (provider: SignInProvider, from: SignInSource) => Promise<void>;
  signOut: () => Promise<void>;
  /** Run `task` before signing out. Returns a function that removes it. */
  beforeSignOut: (task: BeforeSignOut) => () => void;
  /** Whether the sign-in form is open. Any screen can open it ("Sign in to save"). */
  signInOpen: boolean;
  openSignIn: (from: SignInSource) => void;
}

const AuthContext = createContext<AuthState>({
  enabled: false,
  session: null,
  email: null,
  linkError: null,
  linkSignedIn: false,
  dismissLinkSignedIn: () => {},
  sendSignInLink: async () => {},
  verifyCode: async () => {},
  signInWithProvider: async () => {},
  signOut: async () => {},
  beforeSignOut: () => () => {},
  signInOpen: false,
  openSignIn: () => {},
});

/** What a wrong, old or overused code means, in plain words. */
export function codeErrorMessage(message: string): string {
  if (/expired|invalid/i.test(message)) return 'That code is wrong or has expired. Check the newest email, or send a new link.';
  if (/rate|too many|security purposes/i.test(message)) return 'Too many tries. Wait a minute, then try again.';
  return message;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSignedIn, setLinkSignedIn] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const tasks = useRef(new Set<BeforeSignOut>());

  useEffect(() => {
    // ?signin=google tries the Google button in this browser before it's on for everyone.
    applySignInPreviewParam(window.location.search);
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    let signedInUser: string | null | undefined;
    const { data } = db.auth.onAuthStateChange((event, next) => {
      setSession(next);
      const user = next?.user.id ?? null;
      // A real sign-in: SIGNED_IN for a different user than before (not a tab coming back into view).
      if (event === 'SIGNED_IN' && user && signedInUser !== undefined && user !== signedInUser) track('signed_in', {});
      // HeyCatch (when on): who this is, once per change of account (not on every token refresh).
      // Signed out: forget them, so the next person on this browser starts anonymous.
      if (HEYCATCH_ON && user !== signedInUser && (next || signedInUser)) {
        const who = next?.user;
        void import('@heycatch/sdk').then(({ analytics }) => {
          if (user && who) {
            const name = who.user_metadata?.full_name ?? who.user_metadata?.name;
            analytics.setIdentity(user, { email: who.email, ...(name ? { name } : {}) }, { signup_date: who.created_at });
          } else analytics.resetIdentity();
        });
      }
      signedInUser = user;
    });

    (async () => {
      const link = takeSignInLink();
      if (link?.kind === 'session') {
        const { error } = await db.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
        // No `cancelled` check: in development React runs this twice, and the link is taken once.
        if (error) setLinkError(EXPIRED_LINK_MESSAGE);
        else setLinkSignedIn(true);
      } else if (link?.kind === 'handoff') {
        // Arrived from Shakewise: trade the one-time pass for this site's own session, and open
        // the venue that was open there (ignored later if it isn't one of yours).
        const { error } = await db.auth.verifyOtp({ token_hash: link.tokenHash, type: 'magiclink' });
        if (error) setLinkError(HANDOFF_FAILED_MESSAGE);
        else {
          if (link.venueId) {
            // Picked already in Shakewise: go straight to its kitchen, not The Pass.
            setOpenVenueId(link.venueId);
            markVenuePicked(true);
          }
          track('app_switch_arrived', {});
        }
      } else if (link?.kind === 'error') {
        setLinkError(link.message);
      }
      const { data: current } = await db.auth.getSession();
      if (cancelled) return;
      setEnabled(true);
      setSession(current.session);
    })();

    // A tab that was hidden or asleep in the back/forward cache can miss a sign-out made in
    // another tab. Check again when it's shown, so it never keeps showing someone's prices.
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      void db.auth.getSession().then(({ data: current }) => {
        if (!cancelled && !current.session) setSession(null);
      });
    };
    const onPageShow = (e: PageTransitionEvent) => e.persisted && recheck();
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  const beforeSignOut = useCallback((task: BeforeSignOut) => {
    tasks.current.add(task);
    return () => void tasks.current.delete(task);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      enabled,
      session,
      email: session?.user.email ?? null,
      linkError,
      linkSignedIn,
      dismissLinkSignedIn: () => setLinkSignedIn(false),
      async sendSignInLink(email: string, from: SignInSource) {
        const db = getSupabase();
        if (!db) throw new Error('Accounts are not available right now.');
        const { error } = await db.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw new Error(error.message);
        setLinkError(null);
        track('sign_in_link_requested', { from });
      },
      async verifyCode(email: string, code: string, from: SignInSource) {
        const db = getSupabase();
        if (!db) throw new Error('Accounts are not available right now.');
        const token = code.replace(/\D/g, '');
        if (token.length < 6) throw new Error('Enter the whole code from the email.');
        const { error } = await db.auth.verifyOtp({ email: email.trim(), token, type: 'email' });
        if (error) throw new Error(codeErrorMessage(error.message));
        setLinkError(null);
        setSignInOpen(false);
        track('sign_in_code_used', { from });
      },
      async signInWithProvider(provider: SignInProvider, from: SignInSource) {
        const db = getSupabase();
        if (!db) throw new Error('Accounts are not available right now.');
        track('sign_in_provider_clicked', { provider, from });
        // Comes back to this page with the session in the address (read like the email link).
        const { error } = await db.auth.signInWithOAuth({
          provider,
          options: { redirectTo: window.location.origin + window.location.pathname },
        });
        if (error) throw new Error(`${provider === 'google' ? 'Google' : 'Apple'} sign-in isn't available right now. Use your email instead.`);
      },
      async signOut() {
        // Save anything still waiting first, while we're still allowed to.
        await Promise.allSettled([...tasks.current].map((task) => task()));
        // "local": sign out of this browser only. The default ("global") would also sign you
        // out on your phone and every other device the next time they refresh.
        await getSupabase()?.auth.signOut({ scope: 'local' });
      },
      beforeSignOut,
      signInOpen,
      openSignIn(from: SignInSource) {
        track('sign_in_opened', { from });
        setSignInOpen(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    }),
    [enabled, session, linkError, linkSignedIn, beforeSignOut, signInOpen],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
