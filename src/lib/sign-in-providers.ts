/**
 * One-tap sign-in with Google or Apple, beside the email link and code.
 *
 * - Off until set up: NEXT_PUBLIC_AUTH_PROVIDERS="google,apple" (after each provider is configured in
 *   Supabase), or ?signin=google,apple in one browser to try it first (?signin=off undoes it).
 * - Google refuses to sign anyone in inside an app's own browser (Instagram, Facebook, TikTok…): it
 *   shows "Error 403: disallowed_useragent". So there the Google button is left out and the page
 *   says how to get to Safari or Chrome; Apple and the email code still work.
 */

export type SignInProvider = 'google' | 'apple';

export const PROVIDER_LABEL: Record<SignInProvider, string> = { google: 'Continue with Google', apple: 'Continue with Apple' };

const PREVIEW_KEY = 'searwise:signin-preview';

/** "google, apple" → ['google', 'apple'] (anything else is ignored; each once, in that order). */
export function parseProviders(value: string | null | undefined): SignInProvider[] {
  const asked = (value ?? '').toLowerCase().split(/[\s,]+/);
  return (['google', 'apple'] as const).filter((p) => asked.includes(p));
}

/** The providers turned on for everyone, or for this browser's preview. */
export function enabledProviders(): SignInProvider[] {
  const everyone = parseProviders(process.env.NEXT_PUBLIC_AUTH_PROVIDERS);
  if (everyone.length > 0) return everyone;
  try {
    return typeof window === 'undefined' ? [] : parseProviders(window.localStorage.getItem(PREVIEW_KEY));
  } catch {
    return [];
  }
}

/** Applies ?signin=google,apple / ?signin=off from the address bar, if present. */
export function applySignInPreviewParam(search: string): void {
  const value = new URLSearchParams(search).get('signin');
  if (value === null) return;
  try {
    if (value === 'off') window.localStorage.removeItem(PREVIEW_KEY);
    else if (parseProviders(value).length > 0) window.localStorage.setItem(PREVIEW_KEY, parseProviders(value).join(','));
  } catch {
    // Storage blocked: the preview just stays off.
  }
}

/** Which buttons to show here: no Google inside an app's own browser, where Google refuses. */
export function providersHere(enabled: SignInProvider[], inAppBrowser: string | null): SignInProvider[] {
  return inAppBrowser ? enabled.filter((p) => p !== 'google') : enabled;
}

/** The same list as a string, so it can be compared without re-rendering (see useSyncExternalStore). */
export function providersKey(userAgent: string, inApp: (ua: string) => string | null): string {
  return providersHere(enabledProviders(), inApp(userAgent)).join(',');
}
