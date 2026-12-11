import { test, expect } from '@playwright/test';
import { cleanNotes, guessKind, readNote, sortNotes, splitNotes, todoText, type Note } from '../../src/lib/notes';

test.describe('Mise: what was said becomes notes', () => {
  test('"next note" and new lines start a new note', () => {
    expect(splitNotes('order more shallots next note halibut special with brown butter and capers')).toEqual([
      { text: 'Order more shallots', kind: 'todo' },
      { text: 'Halibut special with brown butter and capers', kind: 'idea' },
    ]);
    expect(splitNotes('Call Sysco about the short ribs\nfix the lowboy door\n\n')).toEqual([
      { text: 'Call Sysco about the short ribs', kind: 'todo' },
      { text: 'Fix the lowboy door', kind: 'todo' },
    ]);
    expect(splitNotes('New note. Prep 4 qts of demi. New Note, maybe a duck fat potato side')).toEqual([
      { text: 'Prep 4 qts of demi.', kind: 'todo' },
      { text: 'Maybe a duck fat potato side', kind: 'idea' },
    ]);
  });

  test('nothing said, nothing saved', () => {
    expect(splitNotes('')).toEqual([]);
    expect(splitNotes('  um, next note, uh  ')).toEqual([]);
  });

  test('saying what it is decides, and the label is dropped', () => {
    expect(readNote('to do: label the walk-in')).toEqual({ text: 'Label the walk-in', kind: 'todo' });
    expect(readNote('remind me to call the landlord')).toEqual({ text: 'Call the landlord', kind: 'todo' });
    expect(readNote("don't forget to pay the produce invoice")).toEqual({ text: 'Pay the produce invoice', kind: 'todo' });
    expect(readNote('idea, order a smoker for the patio')).toEqual({ text: 'Order a smoker for the patio', kind: 'idea' });
    expect(readNote('and also um we need to 86 the risotto')).toEqual({ text: 'We need to 86 the risotto', kind: 'todo' });
  });

  test('kitchen to-dos vs ideas', () => {
    for (const t of ['Order lemons', 'Thaw the pork shoulder', 'Get the hood cleaned before Friday', 'The fryer oil needs to be changed', 'Sharpen knives', '86 the halibut']) {
      expect(guessKind(t), t).toBe('todo');
    }
    for (const t of ['Charred carrots with dukkah', 'What if we did a burger night', 'Try yuzu in the vinaigrette', 'Brunch on Sundays']) {
      expect(guessKind(t), t).toBe('idea');
    }
  });

  test('kitchen phrasing: running out is a to-do, menu talk is an idea', () => {
    for (const t of ["We're out of shallots", 'Low on heavy cream', 'Running low on fryer oil', 'The halibut is 86d', 'Need more quart containers', "Let's clean the hood vents", 'We should call the plumber']) {
      expect(guessKind(t), t).toBe('todo');
    }
    for (const t of ["Let's add Brussels sprouts", "Let's add brussels sprouts with hot honey to the menu", 'Pumpkin soup for the fall menu', 'Crab cake Benedict for brunch', 'We could do a tasting night', 'Hot honey on the fried chicken']) {
      expect(guessKind(t), t).toBe('idea');
    }
  });

  test('open to-dos first, then ideas, then done; newest first', () => {
    const n = (id: string, kind: Note['kind'], done: boolean, createdAt: string): Note => ({ id, text: id, kind, done, createdAt });
    const sorted = sortNotes([
      n('old idea', 'idea', false, '2026-12-01'),
      n('done todo', 'todo', true, '2026-12-09'),
      n('new todo', 'todo', false, '2026-12-08'),
      n('old todo', 'todo', false, '2026-12-02'),
      n('new idea', 'idea', false, '2026-12-07'),
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['new todo', 'old todo', 'new idea', 'old idea', 'done todo']);
    expect(todoText(sorted)).toBe('- new todo\n- old todo');
  });

  test('notes kept in the tab are checked before use', () => {
    expect(cleanNotes('nope')).toEqual([]);
    expect(cleanNotes([{ id: 'a', text: '  Order eggs ', kind: 'todo', done: true, createdAt: '2026-12-10' }, { id: 'b', text: '' }, { text: 'no id' }, null])).toEqual([
      { id: 'a', text: 'Order eggs', kind: 'todo', done: true, createdAt: '2026-12-10' },
    ]);
    expect(cleanNotes([{ id: 'c', text: 'x', kind: 'grocery' }])[0].kind).toBe('idea');
  });
});
