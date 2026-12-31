import { test, expect } from '@playwright/test';
import { ARRIVAL_SCRIPT, DISMISSED_KEY, fromInstagram } from '../../src/lib/arrival';

/** Visitors from Instagram open on the plate cost answer; everyone else on the app. */
const IG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

type Arrival = { search: string; referrer: string; userAgent: string; hash?: string };

const cases: [string, Arrival, boolean][] = [
  ['the link in bio', { search: '?utm_source=ig&utm_medium=social&utm_content=link_in_bio', referrer: '', userAgent: SAFARI }, true],
  ['utm_source=instagram', { search: '?utm_source=Instagram', referrer: '', userAgent: SAFARI }, true],
  ['a click from instagram.com', { search: '', referrer: 'https://l.instagram.com/?u=searwise', userAgent: SAFARI }, true],
  ["Instagram's own browser", { search: '?fbclid=abc', referrer: '', userAgent: IG_UA }, true],
  ['a typed address', { search: '', referrer: '', userAgent: SAFARI }, false],
  ['Google', { search: '', referrer: 'https://www.google.com/', userAgent: SAFARI }, false],
  ['a look-alike site', { search: '', referrer: 'https://notinstagram.com.evil.example/', userAgent: SAFARI }, false],
  ['another campaign', { search: '?utm_source=tiktok', referrer: '', userAgent: SAFARI }, false],
  ['back from a cancelled Google sign-in', { search: '?error=access_denied&utm_source=ig', referrer: '', userAgent: IG_UA }, false],
  ['back from Apple, signed in', { search: '', referrer: '', userAgent: IG_UA, hash: '#access_token=x&refresh_token=y' }, false],
];

/** Runs the inline script with a fake page and says what it marked. */
function runScript(a: Arrival, dismissed = false): string | null {
  let mark: string | null = null;
  const env = {
    sessionStorage: { getItem: (k: string) => (dismissed && k === DISMISSED_KEY ? '1' : null) },
    location: { search: a.search, hash: a.hash ?? '' },
    document: { referrer: a.referrer, documentElement: { setAttribute: (_k: string, v: string) => (mark = v) } },
    navigator: { userAgent: a.userAgent },
  };
  new Function('sessionStorage', 'location', 'document', 'navigator', ARRIVAL_SCRIPT)(env.sessionStorage, env.location, env.document, env.navigator);
  return mark;
}

test.describe('Where a visitor came from', () => {
  for (const [name, arrival, expected] of cases) {
    test(`${name}: ${expected ? 'the Instagram screen' : 'the calculator'}`, () => {
      expect(fromInstagram(arrival)).toBe(expected);
      // The script that runs before the page paints agrees with the tested function.
      expect(runScript(arrival)).toBe(expected ? 'instagram' : null);
    });
  }

  test('once tapped past, it stays the calculator for the rest of the visit', () => {
    expect(runScript(cases[0][1], true)).toBeNull();
  });
});

import { quickPlate } from '../../src/components/ArrivalHero';

test.describe('The quick plate answer', () => {
  test('the example plate: $85 for 10 lb of salmon at 62%, 6 oz, $2.30 for the rest, 30%', () => {
    const r = quickPlate('85', '10', 'lb', '62', '6', '2.30', '30')!;
    expect(r.portion).toBeCloseTo(5.141, 3);
    expect(r.plate).toBeCloseTo(7.441, 3);
    expect(r.charge).toBe(25);
  });
  test('a switch back from Shakewise is never the opening screen', () => {
    expect(fromInstagram({ search: '', referrer: '', userAgent: IG_UA, hash: '#handoff=abc&venue=x' })).toBe(false);
  });
  test('a number that makes no sense gives no answer', () => {
    expect(quickPlate('85', '10', 'lb', '120', '6', '', '30')).toBeNull();
    expect(quickPlate('85', '10', 'lb', '62', '6', '', '0')).toBeNull();
    expect(quickPlate('85', '', 'lb', '62', '6', '', '30')).toBeNull();
  });
});
