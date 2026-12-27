import { expect, test } from '@playwright/test';
import type { Dish } from '../../src/lib/dishes';
import type { Ingredient } from '../../src/lib/ingredients';
import type { CountLine, FoodCount } from '../../src/lib/inventory';
import type { TempReading } from '../../src/lib/temp-logs';
import { priceJumps, todayItems, type TodayInput } from '../../src/lib/today';
import type { UploadRecord } from '../../src/lib/upload-history';

// Today: what needs the kitchen's attention this shift, most urgent first, each with where to go.

const now = new Date('2026-12-27T15:00:00Z');
const reading = (id: string, kind: TempReading['kind'], item: string, tempF: number, loggedAt: string, coolingId: string | null = null): TempReading => ({
  id,
  kind,
  item,
  tempF,
  coolingId,
  action: '',
  initials: 'SS',
  loggedAt,
});
const ingredient = (id: string, name: string, par: number | null) => ({ id, name, category: 'protein', price: 40, packSize: 10, packUnit: 'lb', yieldPct: 100, par, area: null }) as unknown as Ingredient;
const line = (ingredientId: string, name: string, full: number): CountLine => ({ ingredientId, name, category: 'protein', price: 40, packSize: 10, packUnit: 'lb', full, loose: 0 }) as unknown as CountLine;
const count = (countedAt: string, lines: CountLine[]): FoodCount => ({ id: 'c1', countedAt, note: '', lines, sales: [], prep: [] });
const invoice = (id: string, createdAt: string, lines: [string, number][]): UploadRecord => ({
  id,
  kind: 'invoice',
  docDate: createdAt.slice(0, 10),
  invoiceDate: null,
  dateFrom: null,
  vendor: 'Sysco',
  fileName: 'x.pdf',
  total: 0,
  quantity: 0,
  lines: lines.map(([name, price]) => ({ name, quantity: 1, price, amount: price })),
  createdAt,
  userId: null,
  source: 'upload',
});
const marinara: Dish = { id: 'm', name: 'Marinara', kind: 'sub', lines: [], menuPrice: '', targetPct: '30', makesQty: '1', makesUnit: 'gal', prepPar: '2' };

const empty: TodayInput = { now, dishes: [], ingredients: [], lastCount: null, lastPrep: null, temps: [], uploads: [] };

test.describe('Today', () => {
  test('with nothing yet, it only suggests a first count', () => {
    expect(todayItems(empty).map((i) => [i.id, i.tab])).toEqual([['count', 'inventory']]);
  });

  test('a full shift: cooling due soon first, then temps not taken, prep, below par, price jump, count age', () => {
    const items = todayItems({
      now,
      dishes: [marinara],
      ingredients: [ingredient('chk', 'Chicken breast', 3), ingredient('rice', 'Rice', 1)],
      lastCount: count('2026-12-18T22:00:00Z', [line('chk', 'Chicken breast', 1), line('rice', 'Rice', 2)]),
      lastPrep: [],
      temps: [
        // Stock started at 13:20: due at 70°F by 15:20, 20 minutes from now.
        reading('s1', 'cooling', 'Veal stock', 165, '2026-12-27T13:20:00Z', 's1'),
        reading('w1', 'cooler', 'Walk-in cooler', 38, '2026-12-26T14:00:00Z'),
        reading('f1', 'freezer', 'Walk-in freezer', -2, '2026-12-27T13:00:00Z'),
      ],
      uploads: [invoice('a', '2026-12-10T12:00:00Z', [['Chicken breast', 98]]), invoice('b', '2026-12-24T12:00:00Z', [['Chicken breast', 112], ['Rice', 30]])],
    });
    expect(items.map((i) => [i.id, i.tone, i.tab])).toEqual([
      ['cool-s1', 'urgent', 'temps'],
      ['temps-due', 'todo', 'temps'],
      ['prep', 'todo', 'mise'],
      ['order', 'todo', 'inventory'],
      ['prices', 'info', 'menu'],
      ['count', 'info', 'inventory'],
    ]);
    expect(items[0].detail).toBe('20 min left. Log a check on Temps.');
    expect(items[1].title).toBe('Not temped yet today: Walk-in cooler');
    expect(items[2].title).toBe('Prep: Marinara 2 batches');
    expect(items[3].title).toBe('1 item below par: Chicken breast');
    expect(items[4].detail).toContain('$98.00 → $112.00 (+14%)');
    expect(items[5].title).toBe('Last count was 8 days ago');
  });

  test('a cooling batch that missed, with nothing done yet, is urgent; once an action is logged it drops off', () => {
    const missed = [reading('c1', 'cooling', 'Chili', 160, '2026-12-27T11:00:00Z', 'c1')];
    expect(todayItems({ ...empty, lastCount: count('2026-12-26T22:00:00Z', []), temps: missed })[0]).toMatchObject({ tone: 'urgent', title: 'Chili missed its cooling time' });
    const handled = [...missed, { ...reading('c2', 'cooling', 'Chili', 120, '2026-12-27T13:30:00Z', 'c1'), action: 'Thrown out' }];
    expect(todayItems({ ...empty, lastCount: count('2026-12-26T22:00:00Z', []), temps: handled })).toEqual([]);
  });

  test('price jumps: only the newest invoice in the last two weeks, 3% or more, biggest first', () => {
    const uploads = [invoice('a', '2026-12-01T12:00:00Z', [['Butter', 50], ['Lemons', 20], ['Salt', 10]]), invoice('b', '2026-12-20T12:00:00Z', [['butter ', 60], ['Lemons', 20.4], ['Salt', 11]])];
    expect(priceJumps(uploads, now)).toEqual([
      { name: 'butter ', was: 50, now: 60 },
      { name: 'Salt', was: 10, now: 11 },
    ]);
    expect(priceJumps(uploads, new Date('2027-01-20T12:00:00Z'))).toEqual([]);
  });
});
