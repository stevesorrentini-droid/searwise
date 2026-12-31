import { test, expect } from '@playwright/test';
import { DEMO_ITEMS, demoValue, readDemoCount } from '../../src/lib/inventory-demo';

// The demo kitchen's spoken count, read in the browser with no AI.

const pick = (lines: ReturnType<typeof readDemoCount>) => lines.map((l) => [l.itemId, l.full, l.loose]);

test.describe('Reading a spoken count for the demo kitchen', () => {
  test('items and amounts as a cook says them', () => {
    const lines = readDemoCount('Chicken thighs, three cases and ten pounds. Heavy cream two. Romaine, half a case. Eggs, one case and a dozen.');
    expect(pick(lines)).toEqual([
      ['demo-chicken', 3, 10],
      ['demo-cream', 2, 0],
      ['demo-romaine', 0, 12],
      ['demo-eggs', 1, 12],
    ]);
  });

  test('digits, a unit said in another unit, and the amount before the item', () => {
    const lines = readDemoCount('salmon 1 case 8 lb; 2 bags of rice; fries 45 pounds; lemons 30');
    expect(pick(lines)).toEqual([
      ['demo-salmon', 1, 8],
      ['demo-rice', 2, 0],
      ['demo-fries', 1, 15],
      ['demo-lemons', 30, 0],
    ]);
  });

  test('an open amount in ounces of a pound pack is turned into pounds', () => {
    const [l] = readDemoCount('flour, one sack and 8 ounces');
    expect([l.itemId, l.full, l.loose]).toEqual(['demo-flour', 1, 0.5]);
  });

  test('nothing it knows, nothing read', () => {
    expect(readDemoCount('hello there')).toEqual([]);
  });

  test('a count line is worth its packs at the pack price', () => {
    const chicken = DEMO_ITEMS.find((i) => i.id === 'demo-chicken')!;
    expect(demoValue(chicken, 1, 10)).toBe(120);
  });
});
