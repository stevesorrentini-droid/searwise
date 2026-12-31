import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseSignInLink, takeStashedSignInHash, type SignInLink } from './sign-in-link';

/**
 * Supabase: accounts, venues, and each venue's ingredients and dishes.
 * Searwise shares Shakewise's Supabase project, so one login works in both apps.
 * The URL and publishable key are public; row-level security in the database
 * (supabase/001_food_ingredients_and_dishes.sql) makes sure each account only sees its own rows.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Accounts are set up on this deployment: known on the server too, so sign-up buttons can be in the page's HTML. */
export const accountsConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;
let signInLink: SignInLink | null = null;

/** The email sign-in link this page was opened with, if any. Returned once. */
export function takeSignInLink(): SignInLink | null {
  const link = signInLink;
  signInLink = null;
  return link;
}

/** The browser's Supabase client, or null when accounts aren't configured (the free calculators still work). */
export function getSupabase(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (!url || !key) {
    if (process.env.NODE_ENV === 'development') {
      console.error(
        new Error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are needed for accounts. Add them to .env.local.'),
      );
    }
    return null;
  }
  if (client) return client;
  // Take the sign-in link out of the address bar before anything else, replacing the history
  // entry so Back can't bring the tokens back (see sign-in-link.ts).
  // (Usually it was already moved aside before analytics started: see instrumentation-client.ts.)
  signInLink = parseSignInLink(window.location.hash);
  if (signInLink) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  else signInLink = parseSignInLink(takeStashedSignInHash());
  client = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      // "implicit" lets an email sign-in link work even when it opens in a different
      // browser than the one that asked for it (common on phones: mail app vs Safari).
      flowType: 'implicit',
    },
  });
  return client;
}
