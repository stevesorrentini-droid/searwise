/**
 * Switching to Shakewise (the bar app) already signed in. Both apps share one Supabase project, but
 * each site keeps its own sign-in, so the switch carries a one-time pass: this app's server asks
 * Supabase for a single-use sign-in token for whoever is signed in, and sends them to Shakewise
 * with it in the address's #fragment (never sent to a server, and cleared on arrival). Shakewise
 * trades it for its own, separate session. Passing the existing session instead would share one
 * refresh token between two sites, which Supabase treats as theft and signs both out.
 * Shakewise has the same file pointing back here.
 */

/** The other app. Fixed: the switch never sends anyone to an address taken from the request. */
export const SISTER = {
  name: 'Shakewise',
  url: (process.env.NEXT_PUBLIC_SHAKEWISE_URL || 'https://www.shakewise.app').replace(/\/+$/, ''),
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Supabase's hashed token: hex today; letters, digits, - and _ allowed in case that changes. */
export const HANDOFF_TOKEN = /^[A-Za-z0-9_-]{16,200}$/;

export const HANDOFF_FAILED_MESSAGE =
  "Switching apps didn't sign you in here (the switch was already used or is too old). Sign in with your email to carry on.";

/** Where the switch lands: the other app, with the pass and (if valid) the venue to open. */
export function handoffUrl(base: string, tokenHash: string, venueId: string | null): string {
  const params = new URLSearchParams({ handoff: tokenHash });
  if (venueId && UUID.test(venueId)) params.set('venue', venueId);
  return `${base}/#${params.toString()}`;
}

/**
 * Opens Shakewise, signed in when possible: asks this app's server for a one-time pass (for
 * `venueId`, if given) and goes there. If the pass can't be made, or the answer isn't Shakewise's
 * own address, Shakewise opens plain and asks to sign in. Browser only.
 */
export async function openSister(accessToken: string | null, venueId: string | null): Promise<void> {
  let url = SISTER.url;
  if (accessToken) {
    try {
      const res = await fetch('/api/switch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ venueId }),
      });
      const body = (await res.json().catch(() => null)) as { url?: string } | null;
      // Only ever the sister app's own address.
      if (res.ok && body?.url?.startsWith(`${SISTER.url}/#handoff=`)) url = body.url;
    } catch {
      // Network trouble: open Shakewise anyway; it will ask you to sign in.
    }
  }
  window.location.assign(url);
}
