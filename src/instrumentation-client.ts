import { HEYCATCH_KEY, HEYCATCH_ON } from './lib/heycatch-key';
import { stashSignInLinkFromUrl } from './lib/sign-in-link';

// Runs once in the browser before the page becomes interactive.
// Take a sign-in link's tokens out of the address bar first, so nothing (analytics later,
// or a shared screen) ever records them. The Supabase client picks them up from session storage.
stashSignInLinkFromUrl();

// HeyCatch analytics: where visitors come from (its short links like searwise.app/i) and what they
// do. Only with Searwise's own project key (lib/heycatch-key.ts); loaded after the sign-in link is
// out of the address bar, so it never sees the tokens.
if (HEYCATCH_ON) {
  void import('@heycatch/sdk').then(({ analytics }) =>
    analytics.init({ projectKey: HEYCATCH_KEY, install: { framework: 'nextjs', frameworkVersion: '16', agent: 'claude-code' } }),
  );
}
