'use client';

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { track } from '@/lib/analytics';
import { applyBillingPreviewParam, billingTurnedOn, codeGivesPro, planFor, venueBilling, type Plan, type SubRow, type VenueBilling } from '@/lib/billing';
import { getSupabase } from '@/lib/supabase';
import { sharedVenuePlan } from '@/lib/team';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';

type Loaded = { key: string; rows: SubRow[]; codeUntil: string | null; failed: boolean; sharedPro?: boolean };

export interface PlanState {
  /** 'beta' (everything free), 'pro', 'free', 'loading', or null signed out. */
  plan: Plan | 'loading' | null;
  billing: VenueBilling;
  /** Pro from a code, until this time. */
  codeUntil: string | null;
  /** The free trial is once per person, across both apps. */
  trial: boolean;
  /** Couldn't check: features stay open (the server still checks). */
  failed: boolean;
  /** A venue you were invited into: its name. It uses its owner's plan, and only the owner changes it. */
  sharedVenue: string | null;
  /** The shared venue is on its owner's Searwise Pro (not just your own code). */
  sharedPro: boolean;
  /** Opens Stripe (checkout or billing page), or adds Searwise to Shakewise Pro. */
  act: (action: 'searwise' | 'bundle' | 'add' | 'portal') => Promise<void>;
  busy: boolean;
  message: { tone: 'good' | 'bad' | 'muted'; text: string } | null;
}

const EMPTY: VenueBilling = { searwise: null, shakewiseOnly: null, searwiseOnly: null, hadAny: false };
const PlanContext = createContext<PlanState | null>(null);

export function usePlan(): PlanState {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error('usePlan must be used inside PlanProvider');
  return ctx;
}

const noSubscription = () => () => {};

function checkoutResult(): 'success' | 'cancelled' | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('checkout');
  return v === 'success' || v === 'cancelled' ? v : null;
}

/**
 * The open venue's Searwise plan, loaded once for the whole page: the header badge and the Pro
 * features read it from here. Right after paying, it keeps checking for a few seconds until
 * Stripe's confirmation arrives through the webhook.
 */
export function PlanProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const openVenue = useVenue().venue;
  const venueId = openVenue?.id ?? null;
  // A venue you were invited into uses its owner's plan, which only the database can tell you.
  const shared = Boolean(openVenue && openVenue.role !== 'owner');
  const userId = session?.user.id ?? null;
  const token = session?.access_token ?? null;
  const key = userId && venueId ? `${userId}:${venueId}` : null;
  const billingOn = useSyncExternalStore(
    noSubscription,
    () => {
      applyBillingPreviewParam(window.location.search);
      return billingTurnedOn();
    },
    () => false,
  );
  const [returned] = useState(checkoutResult);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<PlanState['message']>(() =>
    returned === 'success'
      ? { tone: 'muted', text: 'Payment received. Switching Pro on…' }
      : returned === 'cancelled'
        ? { tone: 'muted', text: "Checkout cancelled. You weren't charged." }
        : null,
  );
  const [reloads, setReloads] = useState(0);

  // Take ?checkout= off the address bar, so a refresh doesn't repeat the message.
  useEffect(() => {
    if (!returned) return;
    track('checkout_returned', { result: returned });
    const url = new URL(window.location.href);
    url.searchParams.delete('checkout');
    window.history.replaceState(null, '', url);
  }, [returned]);

  useEffect(() => {
    const db = getSupabase();
    // Loaded during the beta too: anyone can pay early, and their plan shows.
    if (!db || !userId || !key) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = returned === 'success' ? 8 : 1;
    async function load() {
      if (shared) {
        const [plan, codes] = await Promise.all([
          sharedVenuePlan(db!, venueId!).then(
            (p) => ({ pro: p === 'pro', failed: false }),
            // A failed check never locks anyone out: the database still guards saving.
            () => ({ pro: true, failed: true }),
          ),
          db!.from('pro_codes').select('pro_until').eq('redeemed_by', userId!),
        ]);
        if (cancelled) return;
        const code = ((codes.data ?? []) as { pro_until?: string | null }[]).find((r) => codeGivesPro(r));
        setLoaded({ key: key!, rows: [], codeUntil: code?.pro_until ?? null, failed: plan.failed, sharedPro: plan.pro });
        return;
      }
      // select('*') keeps working while a new column is being added.
      const [subs, codes] = await Promise.all([db!.from('subscriptions').select('*').eq('user_id', userId!), db!.from('pro_codes').select('pro_until').eq('redeemed_by', userId!)]);
      if (cancelled) return;
      const rows = (subs.data ?? []) as SubRow[];
      const code = ((codes.data ?? []) as { pro_until?: string | null }[]).find((r) => codeGivesPro(r));
      setLoaded({ key: key!, rows, codeUntil: code?.pro_until ?? null, failed: Boolean(subs.error) });
      tries -= 1;
      const pro = Boolean(venueBilling(rows, venueId).searwise);
      if (!pro && tries > 0 && !subs.error) timer = setTimeout(load, 2000);
      else if (returned === 'success') {
        setMessage(
          pro
            ? { tone: 'good', text: "You're on Searwise Pro. Invoice scanning and inventory are open." }
            : { tone: 'muted', text: 'Payment received. Pro can take a minute to switch on. Refresh shortly.' },
        );
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [billingOn, userId, venueId, key, returned, reloads, shared]);

  const act = useCallback(
    async (action: 'searwise' | 'bundle' | 'add' | 'portal') => {
      if (!token) return;
      setBusy(true);
      setMessage(null);
      const endpoint = action === 'portal' ? '/api/billing/portal' : action === 'add' ? '/api/billing/bundle' : '/api/billing/checkout';
      track(action === 'portal' ? 'billing_portal_opened' : 'upgrade_clicked', { product: action });
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ product: action, venueId }),
        });
        const body = (await res.json().catch(() => ({}))) as { url?: string; ok?: boolean; error?: string };
        if (!res.ok) throw new Error(body.error ?? 'Something went wrong. Try again.');
        if (body.url) return window.location.assign(body.url);
        // Added to Shakewise Pro: no checkout, the plan changes in place.
        setMessage({ tone: 'good', text: 'Done: Searwise and Shakewise are on one plan now.' });
        setReloads((n) => n + 1);
        setBusy(false);
      } catch (e) {
        setMessage({ tone: 'bad', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
        setBusy(false);
      }
    },
    [token, venueId],
  );

  const current = loaded && loaded.key === key ? loaded : null;
  const billing = current ? venueBilling(current.rows, venueId) : EMPTY;
  let plan: PlanState['plan'];
  if (!userId) plan = null;
  else if (!billingOn) plan = 'beta';
  else if (!current) plan = 'loading';
  else if (current.failed) plan = 'pro';
  else if (shared) plan = current.sharedPro || current.codeUntil ? 'pro' : 'free';
  else plan = planFor(true, billing, Boolean(current.codeUntil));

  const value: PlanState = {
    plan,
    billing,
    codeUntil: current?.codeUntil ?? null,
    trial: Boolean(current && !current.failed && !billing.hadAny),
    failed: Boolean(current?.failed),
    sharedVenue: shared ? (openVenue?.name ?? null) : null,
    sharedPro: Boolean(shared && current?.sharedPro),
    act,
    busy,
    message,
  };
  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}
