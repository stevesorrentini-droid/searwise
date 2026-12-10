import { expect, test } from '@playwright/test';
import { HANDOFF_FAILED_MESSAGE, handoffUrl, SISTER } from '../../src/lib/app-switch';
import { isSignInHash, parseSignInLink, scrubSignInTokens } from '../../src/lib/sign-in-link';

// Switching from Shakewise: the one-time pass arrives in the address's #fragment.

const PASS = 'a3f9c2'.repeat(9) + 'ab'; // 56 hex characters, like Supabase's hashed token
const VENUE = '99999999-9999-4999-8999-999999999999';

test('a pass with a venue is read as a switch', () => {
  expect(parseSignInLink(`#handoff=${PASS}&venue=${VENUE}`)).toEqual({ kind: 'handoff', tokenHash: PASS, venueId: VENUE });
  expect(isSignInHash(`#handoff=${PASS}`)).toBe(true);
});

test('a venue that is not an id is dropped; a broken pass says to sign in instead', () => {
  expect(parseSignInLink(`#handoff=${PASS}&venue=../../admin`)).toEqual({ kind: 'handoff', tokenHash: PASS, venueId: null });
  expect(parseSignInLink('#handoff=<script>')).toEqual({ kind: 'error', message: HANDOFF_FAILED_MESSAGE });
  expect(parseSignInLink('#handoff=')).toEqual({ kind: 'error', message: HANDOFF_FAILED_MESSAGE });
});

test('the switch address goes only to the sister app, and the pass never reaches analytics', () => {
  expect(SISTER.url).toBe('https://www.shakewise.app');
  expect(handoffUrl(SISTER.url, PASS, VENUE)).toBe(`https://www.shakewise.app/#handoff=${PASS}&venue=${VENUE}`);
  expect(handoffUrl(SISTER.url, PASS, 'not-a-venue')).toBe(`https://www.shakewise.app/#handoff=${PASS}`);
  expect(scrubSignInTokens(`https://searwise.app/#handoff=${PASS}&venue=${VENUE}`)).toBe('https://searwise.app/');
  expect(scrubSignInTokens(`handoff=${PASS}`)).toBe('handoff=[removed]');
});
