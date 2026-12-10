/**
 * The email sign-in link lands on the site as
 *   /#access_token=…&refresh_token=…&expires_at=…        (it worked)
 *   /#error=access_denied&error_code=otp_expired&…       (expired or already used)
 *   /#handoff=…&venue=…                                   (switching here from Shakewise; see app-switch.ts)
 * We read it ourselves (instead of letting Supabase do it) so the address can be cleaned
 * with history.replaceState. Supabase clears it with `location.hash = ''`, which adds a new
 * history entry and leaves the tokens one Back press away on a shared computer.
 */
import { HANDOFF_FAILED_MESSAGE, HANDOFF_TOKEN, UUID } from './app-switch';

export type SignInLink =
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | { kind: 'handoff'; tokenHash: string; venueId: string | null }
  | { kind: 'error'; message: string };

export const EXPIRED_LINK_MESSAGE = 'That sign-in link has expired or was already used. Enter your email for a new one.';
export const BROKEN_LINK_MESSAGE = "That sign-in didn't work. Try again, or enter your email for a link.";

export function parseSignInLink(hash: string): SignInLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const handoff = params.get('handoff');
  if (handoff !== null) {
    if (!HANDOFF_TOKEN.test(handoff)) return { kind: 'error', message: HANDOFF_FAILED_MESSAGE };
    const venue = params.get('venue');
    return { kind: 'handoff', tokenHash: handoff, venueId: venue && UUID.test(venue) ? venue : null };
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) return { kind: 'session', accessToken, refreshToken };
  if (params.get('error') || params.get('error_code')) {
    const code = params.get('error_code') ?? '';
    const description = params.get('error_description') ?? '';
    const expired = code === 'otp_expired' || /expired|invalid/i.test(description);
    return { kind: 'error', message: expired ? EXPIRED_LINK_MESSAGE : BROKEN_LINK_MESSAGE };
  }
  return null;
}

const STASH_KEY = 'searwise:sign-in-link';

/** True when an address's #fragment is a sign-in link (tokens, a switch pass, or a link error). */
export function isSignInHash(hash: string): boolean {
  return /(^|[#&])(access_token|refresh_token|error_code|handoff)=/.test(hash);
}

/**
 * Runs first thing, before analytics starts: moves a sign-in link out of the address bar into
 * this tab's session storage, so the tokens are never recorded with the page address.
 * The Supabase client picks it up from there (takeStashedSignInHash).
 */
export function stashSignInLinkFromUrl(): void {
  if (typeof window === 'undefined') return;
  // Google or Apple can come back with the error in the query (?error=access_denied&error_description=…).
  const queryError = signInErrorFromQuery(window.location.search);
  if (!isSignInHash(window.location.hash) && !queryError) return;
  try {
    window.sessionStorage.setItem(STASH_KEY, isSignInHash(window.location.hash) ? window.location.hash : `#${queryError?.hash}`);
  } catch {
    return; // no storage (private mode quirks): leave the link where it is for Supabase to read
  }
  const search = queryError ? queryError.rest : window.location.search;
  window.history.replaceState(window.history.state, '', window.location.pathname + search);
}

/** A sign-in error in the query string: the error part as a #fragment, and the rest of the query. */
export function signInErrorFromQuery(search: string): { hash: string; rest: string } | null {
  const params = new URLSearchParams(search);
  if (!params.get('error') || !(params.get('error_code') || params.get('error_description'))) return null;
  const errorParams = new URLSearchParams();
  for (const k of ['error', 'error_code', 'error_description']) {
    const v = params.get(k);
    if (v) errorParams.set(k, v);
    params.delete(k);
  }
  const rest = params.toString();
  return { hash: errorParams.toString(), rest: rest ? `?${rest}` : '' };
}

/** The sign-in link moved aside by stashSignInLinkFromUrl, once. */
export function takeStashedSignInHash(): string {
  try {
    const hash = window.sessionStorage.getItem(STASH_KEY) ?? '';
    window.sessionStorage.removeItem(STASH_KEY);
    return hash;
  } catch {
    return '';
  }
}

/** Removes sign-in tokens from any address-like text (for analytics). */
export function scrubSignInTokens(text: string): string {
  if (!/access_token|refresh_token|provider_token|handoff/.test(text)) return text;
  return text
    .replace(/#[^\s]*?(access_token|refresh_token|provider_token|handoff)=[^\s]*/g, '')
    .replace(/((?:access_token|refresh_token|provider_token|handoff)=)[^&#\s]*/g, '$1[removed]');
}

/** Scrubs every text value in an analytics event's properties (and $set / $set_once). */
export function scrubEventProperties<T extends Record<string, unknown> | undefined>(props: T): T {
  if (!props) return props;
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'string') (props as Record<string, unknown>)[k] = scrubSignInTokens(v);
    else if (v && typeof v === 'object' && !Array.isArray(v) && (k === '$set' || k === '$set_once')) {
      scrubEventProperties(v as Record<string, unknown>);
    }
  }
  return props;
}

/**
 * Apps like Instagram open links in their own browser. A sign-in link tapped in the Mail app then
 * opens in Safari or Chrome instead, and this browser stays signed out, so the code is the way in.
 */
export function inAppBrowserName(userAgent: string): string | null {
  if (/Instagram/i.test(userAgent)) return 'Instagram';
  if (/Barcelona/.test(userAgent)) return 'Threads';
  if (/FBAN\/Messenger|MessengerForiOS|FB_IAB\/MESSENGER/i.test(userAgent)) return 'Messenger';
  if (/FBAN|FBAV|FB_IAB/.test(userAgent)) return 'Facebook';
  if (/musical_ly|TikTok|BytedanceWebview/i.test(userAgent)) return 'TikTok';
  if (/Snapchat/i.test(userAgent)) return 'Snapchat';
  if (/LinkedInApp/i.test(userAgent)) return 'LinkedIn';
  if (/\bLine\//.test(userAgent)) return 'LINE';
  return null;
}
