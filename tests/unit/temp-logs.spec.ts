import { expect, test } from '@playwright/test';
import { coolingBatches, coolingStatus, inRange, parseTemp, readingProblem, tempReport, usualItems, type TempReading } from '../../src/lib/temp-logs';

// Temperature logs: FDA Food Code limits, and two-stage cooling (70°F in 2 h, 41°F in 6 h).

const r = (id: string, kind: TempReading['kind'], tempF: number, loggedAt: string, extra: Partial<TempReading> = {}): TempReading => ({
  id,
  kind,
  item: kind === 'cooling' ? 'Veal stock' : 'Walk-in',
  tempF,
  coolingId: kind === 'cooling' ? 'c1' : null,
  action: '',
  initials: 'SS',
  loggedAt,
  ...extra,
});

test.describe('Temperature logs', () => {
  test('the safe side of each kind', () => {
    expect([inRange('cooler', 41), inRange('cooler', 41.5), inRange('cold_hold', 38), inRange('receiving', 45)]).toEqual([true, false, true, false]);
    expect([inRange('freezer', 0), inRange('freezer', 3)]).toEqual([true, false]);
    expect([inRange('hot_hold', 135), inRange('hot_hold', 128)]).toEqual([true, false]);
  });

  test('typed temperatures', () => {
    expect([parseTemp('38'), parseTemp('-2'), parseTemp(' 71.5 °F'), parseTemp('abc'), parseTemp('900'), parseTemp('')]).toEqual([38, -2, 71.5, null, null, null]);
  });

  test('cooling: on track, done in time, or missed at either stage', () => {
    const start = r('c1', 'cooling', 165, '2026-12-24T12:00:00Z');
    // 1 hour in at 120°F: still has until 2:00 to reach 70.
    expect(coolingStatus([start, r('b', 'cooling', 120, '2026-12-24T13:00:00Z')], new Date('2026-12-24T13:05:00Z'))).toMatchObject({
      status: 'cooling',
      next: { to: 70, by: '2026-12-24T14:00:00.000Z' },
    });
    // 70°F by 1:50, now needs 41 by 6:00.
    const stage2 = [start, r('b', 'cooling', 68, '2026-12-24T13:50:00Z')];
    expect(coolingStatus(stage2, new Date('2026-12-24T15:00:00Z'))).toMatchObject({ status: 'cooling', next: { to: 41, by: '2026-12-24T18:00:00.000Z' } });
    expect(coolingStatus([...stage2, r('c', 'cooling', 40, '2026-12-24T17:30:00Z')], new Date('2026-12-24T17:31:00Z')).status).toBe('done');
    // Missed stage one: 75°F at 2:10.
    expect(coolingStatus([start, r('b', 'cooling', 75, '2026-12-24T14:10:00Z')], new Date('2026-12-24T14:11:00Z'))).toMatchObject({ status: 'missed', missed: 'Not at 70°F within 2 hours' });
    // Nobody checked by 2 hours.
    expect(coolingStatus([start], new Date('2026-12-24T14:01:00Z')).status).toBe('missed');
    // Missed stage two.
    expect(coolingStatus(stage2, new Date('2026-12-24T18:01:00Z'))).toMatchObject({ status: 'missed', missed: 'Not at 41°F within 6 hours' });
  });

  test('problems are flagged on the reading, the usual units come first, and the report says it all', () => {
    const readings = [
      r('1', 'cooler', 38, '2026-12-24T09:00:00Z'),
      r('2', 'cooler', 45, '2026-12-24T15:00:00Z', { action: 'Moved food to reach-in, called repair' }),
      r('3', 'freezer', -2, '2026-12-24T09:00:00Z', { item: 'Walk-in freezer' }),
      r('4', 'cooler', 39, '2026-12-23T09:00:00Z', { item: 'Reach-in 1' }),
      r('c1', 'cooling', 160, '2026-12-24T10:00:00Z'),
      r('c2', 'cooling', 80, '2026-12-24T12:30:00Z', { action: 'Reheated to 165 and iced' }),
    ];
    const now = new Date('2026-12-24T16:00:00Z');
    const batches = new Map(coolingBatches(readings, now).map((b) => [b.id, b]));
    expect(readings.map((x) => readingProblem(x, batches))).toEqual(['', 'Should be 41°F or below', '', '', '', 'Not at 70°F within 2 hours']);
    expect(usualItems(readings, 'cooler')).toEqual(['Walk-in', 'Reach-in 1']);

    const report = tempReport(readings, { venue: 'Harbor & Vine', days: 7, now });
    expect(report.fileName).toBe('temperature-log-2026-12-24');
    expect(report.summary).toEqual([
      ['Readings', '4'],
      ['Cooling batches', '1'],
      ['Out of range or missed', '2'],
    ]);
    expect(report.sections[0].rows[0]).toEqual([expect.any(String), 'Cooler', 'Walk-in', '45°F', 'NO', 'Moved food to reach-in, called repair', 'SS']);
    expect(report.sections[1].rows[0]).toEqual([expect.any(String), 'Veal stock', expect.stringContaining('160°F'), 'Not at 70°F within 2 hours: Reheated to 165 and iced']);
  });
});
