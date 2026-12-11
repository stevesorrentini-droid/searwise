/**
 * One file for a venue that uses both apps: the bar's count (Shakewise) and the kitchen's count
 * (Searwise), side by side. An Overview first (on hand, to order, used, unaccounted: bar,
 * kitchen and total), then every bar table, then every kitchen table, each under its own name.
 * The same file is in both apps, so the download is the same from either one.
 * Pure functions, unit-tested.
 */
import { col, longDate, round, usd, type Report, type ReportCell, type ReportSection } from './export-report';

/** The headline numbers of one count, for putting a bar and a kitchen count side by side. */
export interface InventoryTotals {
  countedAt: string;
  /** The count before it, when there is one (usage and variance need it). */
  previousAt: string | null;
  onHand: number;
  toOrder: number;
  orderItems: number;
  /** Since the previous count (null for a first count). */
  used: number | null;
  /** What sales explain (null when no sales were entered, or for a first count). */
  explained: number | null;
  unaccounted: number | null;
}

/** One app's part: its own report and its headline numbers. */
export interface ReportPart {
  report: Report;
  totals: InventoryTotals;
}

/** "Test Kitchen" made safe for a file name (letters, digits, spaces and . _ - only). */
function safeName(s: string): string {
  return s.normalize('NFKD').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function day(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The later of the two count dates (the file is named for it). */
function later(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

const sum = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : round(a + b, 2));

function prefixed(prefix: string, sections: ReportSection[]): ReportSection[] {
  return sections.map((s) => ({ ...s, title: `${prefix} · ${s.title}` }));
}

/** The bar's and the kitchen's counts in one report. */
export function combineReports(bar: ReportPart, kitchen: ReportPart, venue = ''): Report {
  const b = bar.totals;
  const k = kitchen.totals;
  const row = (label: string, x: number | null, y: number | null): ReportCell[] => [label, x, y, sum(x, y)];
  const overview: ReportSection = {
    title: 'Overview',
    note: `Bar counted ${longDate(b.countedAt)}; kitchen counted ${longDate(k.countedAt)}. Used and unaccounted are since each one's previous count.`,
    columns: [col('', 'text', 24), col('Bar', 'money', 14), col('Kitchen', 'money', 14), col('Total', 'money', 14)],
    rows: [
      row('On hand', b.onHand, k.onHand),
      row('To order (to par)', b.toOrder, k.toOrder),
      row('Used since last count', b.used, k.used),
      row('Sales explain', b.explained, k.explained),
      row('Unaccounted', b.unaccounted, k.unaccounted),
    ],
  };

  const summary: [string, string][] = [
    ['Bar count', longDate(b.countedAt)],
    ['Kitchen count', longDate(k.countedAt)],
    ['On hand', `${usd(b.onHand + k.onHand)} (bar ${usd(b.onHand)}, kitchen ${usd(k.onHand)})`],
    [
      'Order list',
      b.orderItems + k.orderItems > 0
        ? `${b.orderItems + k.orderItems} items, about ${usd(b.toOrder + k.toOrder)} (bar ${usd(b.toOrder)}, kitchen ${usd(k.toOrder)})`
        : 'Nothing below par',
    ],
  ];
  if (b.used !== null || k.used !== null) {
    summary.push(['Used since last count', [b.used !== null ? `bar ${usd(b.used)}` : 'bar: first count', k.used !== null ? `kitchen ${usd(k.used)}` : 'kitchen: first count'].join(', ')]);
  }
  if (b.unaccounted !== null || k.unaccounted !== null) {
    const both = sum(b.unaccounted, k.unaccounted);
    const barText = b.unaccounted !== null ? `bar ${usd(b.unaccounted)}` : 'bar: no sales entered';
    const kitchenText = k.unaccounted !== null ? `kitchen ${usd(k.unaccounted)}` : 'kitchen: no sales entered';
    summary.push(['Unaccounted', both !== null ? `${usd(both)} (${barText}, ${kitchenText})` : `${barText}, ${kitchenText}`]);
  }

  const when = later(b.countedAt, k.countedAt);
  return {
    brand: 'Shakewise + Searwise',
    site: 'shakewise.app · searwise.app',
    title: 'Bar and kitchen inventory',
    subtitle: [venue, longDate(when)].filter(Boolean).join(' · '),
    fileName: ['Bar and kitchen inventory', safeName(venue), day(when)].filter(Boolean).join(' - '),
    summary,
    sections: [overview, ...prefixed('Bar', bar.report.sections), ...prefixed('Kitchen', kitchen.report.sections)],
  };
}

/**
 * The other app's count to put with this one: the one counted closest in time to it (most venues
 * count the bar and the kitchen the same night). Null when the other app has none.
 */
export function closestCount<T extends { countedAt: string }>(counts: T[], near: string): T | null {
  const at = Date.parse(near);
  let best: T | null = null;
  for (const c of counts) {
    if (!best || Math.abs(Date.parse(c.countedAt) - at) < Math.abs(Date.parse(best.countedAt) - at)) best = c;
  }
  return best;
}
