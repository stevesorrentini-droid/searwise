import { test, expect } from '@playwright/test';
import { isMissingCustomer } from '../../src/lib/server/stripe';

test('a saved Stripe customer that no longer exists is recognized', () => {
  // As the Stripe library throws it (seen live: a customer left over from an old test sandbox).
  expect(isMissingCustomer({ type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'customer' })).toBe(true);
  expect(isMissingCustomer({ raw: { code: 'resource_missing', param: 'customer' } })).toBe(true);
  expect(isMissingCustomer({ code: 'resource_missing', param: 'price' })).toBe(false);
  expect(isMissingCustomer({ code: 'card_declined' })).toBe(false);
  expect(isMissingCustomer(new Error('network'))).toBe(false);
  expect(isMissingCustomer(null)).toBe(false);
});
