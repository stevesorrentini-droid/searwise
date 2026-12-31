/**
 * Visitors from Instagram (the link in bio searwise.app/ig, a story link, Instagram's own browser)
 * open on a screen that matches the posts: a plate cost calculator that answers in 10 seconds, then a
 * free account to keep the kitchen's prices. Everyone else, and anyone who taps past it, gets the plain
 * app. (The kitchen side of Shakewise's Instagram screen.)
 *
 * The check runs as a tiny script before the first paint (ARRIVAL_SCRIPT, in the layout), so the page
 * never flashes the app first. It marks <html data-arrival="instagram">, and CSS does the rest.
 */

export const DISMISSED_KEY = 'searwise:arrival-seen';

/** In the address after signing in: ?error=… or #access_token=… / #error=…, or a switch from Shakewise (#handoff=…). */
const SIGN_IN_RETURN = /[?#&](access_token|error|error_code|handoff|code)=/;

/**
 * True for a visit that came from Instagram. A return from signing in (a sign-in link, or Google
 * sending the visitor back, with or without an error) is never one: that visitor is part-way through
 * signing in and needs to see the result, not the opening screen.
 */
export function fromInstagram(a: { search: string; referrer: string; userAgent: string; hash?: string }): boolean {
  if (SIGN_IN_RETURN.test(a.search) || SIGN_IN_RETURN.test(a.hash ?? '')) return false;
  const utm = new URLSearchParams(a.search).get('utm_source')?.toLowerCase() ?? '';
  if (utm === 'ig' || utm === 'instagram') return true;
  if (/(^|\.)instagram\.com$/i.test(hostOf(a.referrer))) return true;
  return /\bInstagram\b/.test(a.userAgent);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * The same check as fromInstagram, as plain JavaScript for an inline script (it runs before the app
 * loads). Kept tiny and dependency-free; tests/unit/arrival.spec.ts checks it against fromInstagram.
 */
export const ARRIVAL_SCRIPT = `(function(){try{
if(sessionStorage.getItem(${JSON.stringify(DISMISSED_KEY)}))return;
var s=${SIGN_IN_RETURN.toString()};if(s.test(location.search)||s.test(location.hash))return;
var u=(new URLSearchParams(location.search).get('utm_source')||'').toLowerCase();
var r='';try{r=new URL(document.referrer).hostname}catch(e){}
if(u==='ig'||u==='instagram'||/(^|\\.)instagram\\.com$/i.test(r)||/\\bInstagram\\b/.test(navigator.userAgent)){document.documentElement.setAttribute('data-arrival','instagram')}
}catch(e){}})();`;
