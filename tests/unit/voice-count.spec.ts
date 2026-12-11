import { test, expect } from '@playwright/test';
import { amountLabel, cleanVoiceRead, itemsForPrompt, normalize, voiceTotals, type VoiceItem } from '../../src/lib/voice-count';

const CHICKEN: VoiceItem = { id: 'c1', name: 'Chicken thighs', category: 'protein', area: 'walk_in', packSize: 40, packUnit: 'lb' };
const CREAM: VoiceItem = { id: 'c2', name: 'Heavy cream', category: 'dairy', area: 'walk_in', packSize: 2, packUnit: 'qt' };
const EGGS: VoiceItem = { id: 'c3', name: 'Eggs', category: 'protein', area: null, packSize: 180, packUnit: 'each' };
const ITEMS = [CHICKEN, CREAM, EGGS];

test.describe('Voice count (kitchen)', () => {
  test('half a case goes into the open pack, in the pack’s unit', () => {
    expect(normalize(CHICKEN, 2.5, 0)).toEqual({ full: 2, loose: 20, unconverted: false });
    expect(normalize(CHICKEN, 0.5, 0)).toEqual({ full: 0, loose: 20, unconverted: false });
  });

  test('an open amount of a whole pack or more moves to full', () => {
    expect(normalize(CHICKEN, 1, 50)).toEqual({ full: 2, loose: 10, unconverted: false });
  });

  test('an open amount said in another unit is converted', () => {
    // A quart and a half of a 2 qt pack, said in fluid ounces (48 fl oz = 1.5 qt).
    expect(normalize(CREAM, 2, 48, 'floz')).toEqual({ full: 2, loose: 1.5, unconverted: false });
    // 8 oz of a 40 lb case = 0.5 lb.
    expect(normalize(CHICKEN, 0, 8, 'oz')).toEqual({ full: 0, loose: 0.5, unconverted: false });
  });

  test('an open amount that can’t be converted is left out, and says so', () => {
    const [line] = cleanVoiceRead({ lines: [{ heard: 'eggs one case and five pounds', match: 'c3', full: 1, loose: 5, loose_unit: 'lb', note: '' }] }, ITEMS);
    expect(line).toMatchObject({ itemId: 'c3', full: 1, loose: 0 });
    expect(line.note).toContain("couldn't be counted in each");
  });

  test('the reply is checked: unknown ids are not on the list, empty lines are dropped', () => {
    const lines = cleanVoiceRead(
      {
        lines: [
          { heard: 'chicken thighs three cases ten pounds', match: 'c1', full: 3, loose: 10, loose_unit: 'lb', note: '' },
          { heard: 'saffron a little', match: 'made-up', full: 0, loose: 1, loose_unit: 'oz', note: '' },
          { heard: '', match: 'c2', full: 1, loose: 0, loose_unit: null, note: '' },
          { heard: 'eggs a case and a dozen', match: 'c3', full: 1, loose: 12, loose_unit: 'each', note: '' },
        ],
      },
      ITEMS,
    );
    expect(lines.map((l) => [l.itemId, l.full, l.loose])).toEqual([
      ['c1', 3, 10],
      [null, 0, 1],
      ['c3', 1, 12],
    ]);
  });

  test('the same item said twice is added up', () => {
    const lines = cleanVoiceRead(
      {
        lines: [
          { heard: 'thighs walk-in two cases thirty pounds', match: 'c1', full: 2, loose: 30, loose_unit: 'lb', note: '' },
          { heard: 'thighs on the line fifteen pounds', match: 'c1', full: 0, loose: 15, loose_unit: 'lb', note: '' },
        ],
      },
      ITEMS,
    );
    expect(voiceTotals(lines, ITEMS)).toEqual([{ itemId: 'c1', full: 3, loose: 5, times: 2 }]);
  });

  test('amounts read the way a cook says them', () => {
    expect(amountLabel(CHICKEN, 3, 10)).toBe('3 packs + 10 lb');
    expect(amountLabel(CHICKEN, 1, 0)).toBe('1 pack');
    expect(amountLabel(CHICKEN, 0, 12.5)).toBe('12.5 lb');
    expect(amountLabel(CHICKEN, 0, 0)).toBe('none');
  });

  test('the list sent to the reader has each pack', () => {
    expect(itemsForPrompt([CHICKEN, EGGS])).toBe('c1 | Chicken thighs | Meat and poultry | Walk-in cooler | pack: 40 lb\nc3 | Eggs | Meat and poultry | pack: 180 each');
  });
});
