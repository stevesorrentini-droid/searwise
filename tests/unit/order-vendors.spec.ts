import { expect, test } from '@playwright/test';
import type { OrderLine } from '../../src/lib/inventory';
import { lastVendors, ordersByVendor } from '../../src/lib/order-vendors';

// The order list splits by who last delivered each item, so each rep gets their own message.

const order = (ingredientId: string, name: string) => ({ ingredientId, name, order: 1, packSize: 1, packUnit: 'lb', onHand: 0, par: 1, cost: 1, category: 'protein' }) as unknown as OrderLine;

test.describe('Orders by vendor', () => {
  test('each ingredient goes to its latest named vendor; blank vendors are skipped', () => {
    const vendors = lastVendors([
      { ingredientId: 'chicken', vendor: 'US Foods', receivedAt: '2026-11-01T12:00:00Z' },
      { ingredientId: 'chicken', vendor: ' Sysco  Tampa ', receivedAt: '2026-12-01T12:00:00Z' },
      { ingredientId: 'chicken', vendor: '', receivedAt: '2026-12-10T12:00:00Z' },
      { ingredientId: 'rice', vendor: 'US Foods', receivedAt: '2026-12-02T12:00:00Z' },
      { ingredientId: 'lemons', receivedAt: '2026-12-02T12:00:00Z' },
    ]);
    expect([...vendors]).toEqual([
      ['chicken', 'Sysco Tampa'],
      ['rice', 'US Foods'],
    ]);
  });

  test('groups A to Z, one vendor however it was spelled, and never-delivered items last', () => {
    const groups = ordersByVendor(
      [order('rice', 'Rice'), order('lemons', 'Lemons'), order('chicken', 'Chicken'), order('flour', 'Flour')],
      new Map([
        ['rice', 'US Foods'],
        ['chicken', 'Sysco'],
        ['flour', 'us  foods'],
      ]),
    );
    expect(groups.map((g) => [g.vendor, g.orders.map((o) => o.name)])).toEqual([
      ['Sysco', ['Chicken']],
      ['US Foods', ['Rice', 'Flour']],
      [null, ['Lemons']],
    ]);
  });

  test('with no vendors known it is one list, as before', () => {
    expect(ordersByVendor([order('a', 'A'), order('b', 'B')], new Map()).map((g) => g.vendor)).toEqual([null]);
    expect(ordersByVendor([], new Map())).toEqual([]);
  });
});
