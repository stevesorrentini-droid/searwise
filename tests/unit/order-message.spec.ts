import { expect, test } from '@playwright/test';
import type { OrderLine } from '../../src/lib/inventory';
import { orderMailto, orderMessage } from '../../src/lib/order-message';

// The order list as a message for a rep: by category, packs of each, and no prices.

const o = (name: string, category: OrderLine['category'], order: number, packSize: number, packUnit: OrderLine['packUnit']): OrderLine => ({
  ingredientId: name,
  name,
  category,
  onHand: 0.2,
  par: order + 1,
  order,
  packSize,
  packUnit,
  cost: 99,
});
const orders = [o('Jasmine rice', 'dry_goods', 2, 25, 'lb'), o('Chicken thighs', 'protein', 2, 40, 'lb'), o('Butter', 'dairy', 1, 36, 'lb'), o('Lemons', 'produce', 1, 115, 'each')];

test.describe('Order message', () => {
  test('grouped by category in the app order, A to Z, packs of each, with the venue and day; no prices', () => {
    const text = orderMessage(orders, { venue: 'Harbor & Vine', date: new Date(2026, 11, 24) });
    expect(text.split('\n')[0]).toBe('Order for Harbor & Vine, Thu, Dec 24');
    expect(text).toContain('- Chicken thighs: 2 × 40 lb');
    expect(text).toContain('- Lemons: 1 × 115 each');
    expect(text.trim().endsWith('Thank you!')).toBe(true);
    expect(text).not.toContain('$');
    expect(text).not.toContain('99');
  });

  test('email link: subject with the venue, the order in the body', () => {
    const href = orderMailto('Order\n- Butter: 1 × 36 lb', 'Harbor & Vine');
    expect(href.startsWith('mailto:?subject=Order%20for%20Harbor%20%26%20Vine&body=')).toBe(true);
    expect(decodeURIComponent(href.split('body=')[1])).toBe('Order\n- Butter: 1 × 36 lb');
  });
});
