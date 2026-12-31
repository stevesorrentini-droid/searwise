'use client';

import type { ReactNode } from 'react';
import { track } from '@/lib/analytics';
import { PRO_PRICE } from '@/lib/billing';
import { useAuth } from './AuthProvider';

/** Marketing for visitors: shown until someone is signed in (in the page's HTML either way). */
export function SignedOutOnly({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  return session ? null : <>{children}</>;
}

/** The two hero buttons on the homepage: try it now, or see what Pro costs. */
export default function HeroCtas() {
  const { session } = useAuth();
  if (session) return null;
  return (
    <div className="flex flex-wrap gap-3" data-testid="hero-ctas">
      <a
        href="#calculator"
        onClick={() => track('hero_cta_clicked', { cta: 'start_free', place: 'header' })}
        className="inline-flex min-h-11 items-center rounded-full bg-copper px-6 font-medium text-ink"
        data-testid="hero-start-free"
      >
        Start free, no account needed
      </a>
      <a
        href="#pricing"
        onClick={() => track('hero_cta_clicked', { cta: 'see_pro', place: 'header' })}
        className="inline-flex min-h-11 items-center rounded-full border border-copper px-6 font-medium text-copper hover:bg-copper/10"
        data-testid="hero-see-pro"
      >
        See Pro, {PRO_PRICE}/month
      </a>
    </div>
  );
}
