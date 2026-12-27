import { expect, test } from '@playwright/test';
import { handoffText, isEmpty, itemsOf, type Handoff } from '../../src/lib/handoff';

// Shift handoff: lists from what was typed, and the handoff as a plain message for a group chat.

test.describe('Shift handoff', () => {
  test('items: one per line or comma-separated, bullets and blanks dropped', () => {
    expect(itemsOf('Short rib, oysters\n- Heavy cream\n\n• Fryer oil ,')).toEqual(['Short rib', 'oysters', 'Heavy cream', 'Fryer oil']);
    expect(isEmpty({ eightySix: ' ', runningLow: '', leftToDo: '\n', note: '' })).toBe(true);
    expect(isEmpty({ eightySix: '', runningLow: '', leftToDo: '', note: 'Door sticks' })).toBe(false);
  });

  test('as a message: venue, when, who, then each list and the note', () => {
    const h: Handoff = { id: 'h1', eightySix: 'Short rib, oysters', runningLow: '', leftToDo: 'Pull chicken', note: 'Walk-in door sticks.', initials: 'SS', createdAt: '2026-12-27T04:40:00Z', userId: null };
    const text = handoffText(h, 'Harbor & Vine');
    expect(text).toMatch(/^Shift handoff for Harbor & Vine, .+ \(SS\)\n\n86'd:\n- Short rib\n- oysters\n\nLeft to do:\n- Pull chicken\n\nWalk-in door sticks\.$/);
    expect(text).not.toContain('Running low');
  });
});
