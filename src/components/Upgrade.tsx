'use client';

import { useState, type ReactNode } from 'react';
import { BETA_ENDS_SHORT, BUNDLE_EXTRA, buyLabel, planEndsAt, PRICES, PRO_FEATURES, TRIAL_NOTE, trialEndsAt } from '@/lib/billing';
import { usePlan } from './PlanProvider';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function Message() {
  const { message } = usePlan();
  if (!message) return null;
  return (
    <p className={'text-sm ' + (message.tone === 'good' ? 'text-good' : message.tone === 'bad' ? 'text-bad' : 'text-muted')} role="status" data-testid="billing-message">
      {message.text}
    </p>
  );
}

function Terms() {
  return (
    <p className="text-xs text-muted">
      By starting Pro you agree to the{' '}
      <a href="/terms" className="underline hover:text-cream">
        Terms
      </a>
      . Cancel anytime with Manage billing.
    </p>
  );
}

/**
 * How to get Searwise Pro for this venue. A venue on Shakewise Pro adds Searwise to the same
 * subscription (the bundle) instead of starting a second one.
 */
export function UpgradeOptions() {
  const { billing, trial, act, busy, sharedVenue } = usePlan();
  // A venue you were invited into: its owner pays, for the whole team.
  if (sharedVenue) {
    return (
      <p className="text-sm text-muted" data-testid="shared-plan-note">
        {sharedVenue}&apos;s owner can upgrade it to Searwise Pro for the whole team.
      </p>
    );
  }
  if (billing.shakewiseOnly) {
    return (
      <div className="flex flex-col gap-2" data-testid="upgrade-options">
        <p className="text-sm text-cream">
          This venue has Shakewise Pro. Add Searwise for ${BUNDLE_EXTRA} more a month: both apps for {PRICES.bundle.label}, on the plan you already have.
        </p>
        <button type="button" onClick={() => void act('add')} disabled={busy} className="min-h-11 self-start rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="upgrade-add">
          {busy ? 'Adding…' : `Add Searwise · ${PRICES.bundle.label}`}
        </button>
        <Terms />
        <Message />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-testid="upgrade-options">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => void act('searwise')} disabled={busy} className="min-h-11 rounded-md bg-copper px-4 py-2 text-sm font-medium text-ink disabled:opacity-60" data-testid="upgrade-searwise">
          {busy ? 'Opening checkout…' : buyLabel('searwise', trial)}
        </button>
        <button type="button" onClick={() => void act('bundle')} disabled={busy} className="min-h-11 rounded-md border border-copper/60 px-4 py-2 text-sm text-cream hover:bg-copper/10 disabled:opacity-60" data-testid="upgrade-bundle">
          {buyLabel('bundle', trial)}
          <span className="block text-xs text-muted">Searwise for the kitchen and Shakewise for the bar</span>
        </button>
      </div>
      {trial && (
        <p className="text-xs text-muted" data-testid="trial-note">
          {TRIAL_NOTE}
        </p>
      )}
      <Terms />
      <Message />
    </div>
  );
}

/**
 * A Pro feature (invoice scanning, inventory): open during the beta and on Pro, otherwise what it
 * does and how to get it. Signed out, the feature shows its own sign-in message.
 */
export function ProGate({ feature, children }: { feature: string; children: ReactNode }) {
  const { plan } = usePlan();
  if (plan !== 'free') return <>{children}</>;
  return (
    <section aria-label={`${feature} is part of Searwise Pro`} className="flex flex-col gap-4 rounded-xl border border-copper/40 bg-copper/5 p-5" data-testid="pro-gate">
      <div>
        <h2 className="font-serif text-2xl text-cream">{feature} is part of Searwise Pro</h2>
        <p className="text-sm text-muted">Searwise Pro adds {PRO_FEATURES.join(', and ').toLowerCase()}. Costing, yield tests, the menu check-up and the food matrix stay free.</p>
      </div>
      <UpgradeOptions />
    </section>
  );
}

/** The plan in the header: the beta, Pro (with Manage billing), or Upgrade. Signed in only. */
export function PlanBadge() {
  const { plan, billing, codeUntil, act, busy, sharedVenue, sharedPro } = usePlan();
  const [open, setOpen] = useState(false);
  if (!plan || plan === 'loading') return <Message />;
  // A venue you were invited into: its owner's plan, and its owner's to change.
  if (sharedVenue && plan !== 'beta') {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <span
          className={'rounded-full px-3 py-1 text-xs ' + (plan === 'pro' ? 'bg-copper font-medium text-ink' : 'border border-line text-muted')}
          data-testid="plan-badge"
        >
          {sharedPro ? `Pro · on ${sharedVenue}'s plan` : plan === 'pro' && codeUntil ? `Pro · free until ${day(codeUntil)}` : 'Free plan'}
        </span>
        {!sharedPro && (
          <p className="max-w-xs text-xs text-muted sm:text-right" data-testid="shared-plan-note">
            {sharedVenue}&apos;s owner can upgrade it to Pro for the whole team.
          </p>
        )}
      </div>
    );
  }
  // During the beta Pro is free for everyone, and anyone can start paying early to keep it after.
  // After it, Pro from a code (or a beta pass) works the same way, until the code runs out.
  const codeFree = plan === 'pro' && codeUntil ? day(codeUntil) : null;
  if ((plan === 'beta' || codeFree) && !billing.searwise) {
    return (
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full border border-copper/50 px-3 py-1 text-xs text-copper" data-testid="plan-badge">
            {codeFree ? `Pro · free until ${codeFree}` : `Pro · free during the beta, until ${BETA_ENDS_SHORT}`}
          </span>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="min-h-11 text-sm text-copper underline"
            data-testid="start-pro"
          >
            {open ? 'Hide plans' : billing.shakewiseOnly ? 'Add Searwise to your plan' : 'Start Pro now'}
          </button>
        </div>
        {open && (
          <div className="w-full max-w-md rounded-xl border border-copper/40 bg-copper/5 p-4 text-left" data-testid="start-pro-panel">
            <p className="mb-3 text-sm text-muted">
              {codeFree ? `Your Pro is free until ${codeFree}.` : `Pro is free for everyone until ${BETA_ENDS_SHORT}.`} Start your plan now to keep invoice scanning and inventory after that.
            </p>
            <UpgradeOptions />
          </div>
        )}
        {!open && <Message />}
      </div>
    );
  }
  // On a paid plan (also during the beta): show it, with Manage billing.
  if (plan === 'pro' || plan === 'beta') {
    const sub = billing.searwise;
    const ends = sub ? planEndsAt(sub) : null;
    const trialEnd = sub && !ends ? trialEndsAt(sub) : null;
    const label = !sub && codeUntil ? `Pro · free with your code until ${day(codeUntil)}` : ends ? `Pro · ends ${day(ends)}` : trialEnd ? `Pro · free trial until ${day(trialEnd)}` : sub?.product === 'bundle' ? 'Pro · with Shakewise' : 'Pro';
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full bg-copper px-3 py-1 text-xs font-medium text-ink" data-testid="plan-badge">
            {label}
          </span>
          {billing.searwiseOnly && (
            <button type="button" disabled={busy} onClick={() => void act('add')} className="min-h-11 text-sm text-copper underline disabled:opacity-60" data-testid="add-shakewise">
              Add Shakewise · {PRICES.bundle.label} for both
            </button>
          )}
          {sub && (
            <button type="button" disabled={busy} onClick={() => void act('portal')} className="min-h-11 text-sm text-copper underline disabled:opacity-60" data-testid="manage-billing">
              {busy ? 'Opening…' : 'Manage billing'}
            </button>
          )}
        </div>
        <Message />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <span className="rounded-full border border-line px-3 py-1 text-xs text-muted" data-testid="plan-badge">
        Free plan · Pro adds invoice scanning and inventory
      </span>
      <Message />
    </div>
  );
}
