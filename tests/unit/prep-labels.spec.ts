import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { labelsFileName, labelsPdfBytes, prepLabels } from '../../src/lib/prep-labels';

// Prep labels: what it is, made, use by (with the day-dot day), who made it; 30 to an Avery 5160 sheet.

const made = new Date(2026, 11, 24); // Thursday

test.describe('Prep labels', () => {
  test('one label per copy, use-by counted from the day made, with its weekday', () => {
    const labels = prepLabels(
      [
        { name: ' Marinara ', copies: 2, useWithinDays: 3 },
        { name: 'Pickled  onions', copies: 1, useWithinDays: 7 },
        { name: '', copies: 4, useWithinDays: 3 },
        { name: 'Aioli', copies: 0, useWithinDays: 2 },
      ],
      { made, by: ' SS ' },
    );
    expect(labels).toEqual([
      { name: 'Marinara', made: 'Thu 12/24', useBy: 'Sun 12/27', useByDay: 0, by: 'SS' },
      { name: 'Marinara', made: 'Thu 12/24', useBy: 'Sun 12/27', useByDay: 0, by: 'SS' },
      { name: 'Pickled onions', made: 'Thu 12/24', useBy: 'Thu 12/31', useByDay: 4, by: 'SS' },
    ]);
  });

  test('crosses the new year, and keeps counts and days sane', () => {
    expect(prepLabels([{ name: 'Stock', copies: 1, useWithinDays: 10 }], { made })[0].useBy).toBe('Sun 1/3');
    expect(prepLabels([{ name: 'Stock', copies: 5000, useWithinDays: 500 }], { made })).toHaveLength(90);
    expect(prepLabels([{ name: 'Stock', copies: 1, useWithinDays: 500 }], { made })[0].useBy).toBe('Sat 1/23');
  });

  test('the PDF: a page per 30 labels, starting partway down a used sheet', () => {
    const labels = prepLabels([{ name: 'Marinara', copies: 30, useWithinDays: 3 }], { made, by: 'SS' });
    const pdf = (start: number) => Buffer.from(labelsPdfBytes(labels, start)).toString('latin1');
    const pages = (s: string) => (s.match(/\/Type \/Page\b/g) ?? []).length;
    expect(pdf(1).startsWith('%PDF')).toBe(true);
    expect(pages(pdf(1))).toBe(1);
    // 29 labels already peeled off: one goes on the last spot, the rest on a new sheet.
    expect(pages(pdf(30))).toBe(2);
    expect(pdf(1)).toContain('(Use by Sun 12/27)');
    expect(pdf(1)).toContain('(SUN)');
    expect(labelsFileName(made)).toBe('prep-labels-2026-12-24');
    writeFileSync('/tmp/labels.pdf', Buffer.from(labelsPdfBytes(prepLabels([{ name: 'Marinara', copies: 2, useWithinDays: 3 }, { name: 'Chipotle aioli with roasted garlic', copies: 2, useWithinDays: 5 }, { name: 'Veal stock', copies: 2, useWithinDays: 4 }], { made, by: 'SS' }), 1)));
  });
});
