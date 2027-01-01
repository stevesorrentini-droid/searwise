'use client';

import Link from 'next/link';
import { useState } from 'react';
import { track } from '@/lib/analytics';
import { FREE_FEATURES, PRICES, PRO_PLAN_FEATURES, PRO_PRICE, PRO_TRIAL_DAYS } from '@/lib/billing';
import { accountsConfigured } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';

/**
 * Free and Pro, side by side, one click from the calculator (Shakewise's pricing cards, for the
 * kitchen). Free starts right here (no account); Pro starts the free trial: a code by email for
 * someone signed out, the Upgrade button at the top for someone signed in (it knows their venue and
 * whether the trial is still theirs).
 */
export default function PricingSection({ place = 'home', heading = 'h2' }: { place?: 'home' | 'pricing_page'; heading?: 'h1' | 'h2' }) {
  const { session } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const Heading = heading;
  // Plan names sit one level under the section heading, so the outline never skips a level.
  const PlanHeading = heading === 'h1' ? 'h2' : 'h3';

  function startFree() {
    track('pricing_cta_clicked', { plan: 'free', signed_in: Boolean(session), place });
  }

  function startPro() {
    track('pricing_cta_clicked', { plan: 'pro', signed_in: Boolean(session), place });
    if (session) {
      // The Upgrade button at the top starts checkout for the open venue.
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSigningIn(true);
  }

  return (
    <section id="pricing" className="flex scroll-mt-6 flex-col gap-5" aria-labelledby="pricing-heading" data-testid="pricing">
      <div className="flex flex-col gap-2">
        <Heading id="pricing-heading" className="font-serif text-4xl text-cream">
          Pricing
        </Heading>
        <p className="max-w-2xl text-muted">
          Costing is free for good. Pro is for the kitchen that counts inventory and wants to know where the food goes.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-6" data-testid="pricing-free">
          <div>
            <PlanHeading className="text-lg text-cream">Free</PlanHeading>
            <p className="mt-1 font-serif text-4xl text-cream">$0</p>
          </div>
          <ul className="flex flex-col gap-2 text-sm text-muted">
            {FREE_FEATURES.map((f) => (
              <li key={f}>{f}</li>
            ))}
            <li>No account needed to cost a plate. A free account saves your ingredients and dishes.</li>
          </ul>
          <Link
            href={place === 'home' ? '#top' : '/'}
            onClick={startFree}
            className="mt-auto inline-flex min-h-11 items-center justify-center rounded-full border border-copper px-6 text-center font-medium text-copper hover:bg-copper/10"
            data-testid="pricing-free-cta"
          >
            Start free, no account needed
          </Link>
        </div>

        <div className="flex flex-col gap-4 rounded-2xl border-2 border-copper bg-panel p-6" data-testid="pricing-pro">
          <div>
            <PlanHeading className="flex items-center gap-2 text-lg text-cream">
              Searwise Pro
              <span className="rounded-full bg-copper px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-ink">{PRO_TRIAL_DAYS} days free</span>
            </PlanHeading>
            <p className="mt-1 font-serif text-4xl text-cream" data-testid="pricing-pro-price">
              {PRO_PRICE}
              <span className="text-lg text-muted">/month per venue</span>
            </p>
          </div>
          <ul className="flex flex-col gap-2 text-sm text-muted">
            <li className="text-cream">Everything in Free, plus:</li>
            {PRO_PLAN_FEATURES.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            {PRO_TRIAL_DAYS}-day free trial, cancel anytime. A card is needed to start it, and nothing is charged before the trial ends. Billed
            monthly, no contract, no setup fee. With Shakewise Pro for the bar, both are {PRICES.bundle.label}.
          </p>
          {accountsConfigured &&
            (signingIn && !session ? (
              <SignInForm
                from="pricing"
                testIdPrefix="pricing"
                autoFocus
                intro={<>Start with a free account: we email you a code, no password. Then start the trial from the Upgrade button.</>}
              />
            ) : (
              <button
                type="button"
                onClick={startPro}
                className="mt-auto min-h-11 rounded-full bg-copper px-6 font-medium text-ink"
                data-testid="pricing-pro-cta"
              >
                Start your {PRO_TRIAL_DAYS}-day free trial
              </button>
            ))}
        </div>
      </div>

      <p className="text-sm text-muted" data-testid="not-for">
        Built for single-venue restaurants and kitchens. If you run a multi-venue group with a central kitchen, this probably isn&apos;t your
        tool.
      </p>
    </section>
  );
}
