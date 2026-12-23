/**
 * A saved count as a report, for Excel, PDF and Google Sheets (export-files.ts writes the files).
 * One builder makes every table, so the three downloads always agree, and the report has the same
 * shape as Shakewise's, so a bar count and a kitchen count can go into one file (combined-report.ts).
 * Pure functions, unit-tested.
 */
import { UNIT_LABELS } from './costing';
import { CATEGORY_LABELS } from './ingredients';
import { byArea, countValue, expectedUsage, lineValue, onHand, orderList, prepOnHand, prepValue, summarizeVariance, usageBetween, variance, type FoodCount } from './inventory';
import type { Dish } from './dishes';
import { dishPrice } from './food-cost';
import { entriesBetween, wasteAmountText, wasteBetween, wasteReasonLabel, wasteValue, type WasteEntry } from './waste';
import type { Ingredient } from './ingredients';
import type { InventoryTotals } from './combined-report';
import { col, longDate, pct, round, usd, type Report, type ReportCell, type ReportRow, type ReportSection } from './export-report';

/** "Dec 1, 2026" in the browser's own time zone. */
export function countDateText(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** YYYY-MM-DD in the browser's own time zone, for file names. */
export function countDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Searwise count - Test Kitchen - 2026-12-01" (letters, digits, spaces and . _ - only). */
export function exportFileName(count: FoodCount, venueName: string): string {
  const venue = venueName.normalize('NFKD').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return ['Searwise count', venue, countDay(count.countedAt)].filter(Boolean).join(' - ');
}


export type { InventoryTotals };

export function inventoryTotals(count: FoodCount, previous: FoodCount | null, ingredients: Ingredient[], dishes: Dish[], waste: WasteEntry[] = []): InventoryTotals {
  const orders = orderList(count.lines, new Map(ingredients.map((i) => [i.id, i.par])));
  const withSales = count.sales.some((s) => s.sold > 0);
  const totals: InventoryTotals = {
    countedAt: count.countedAt,
    previousAt: previous?.countedAt ?? null,
    onHand: round(countValue(count.lines, count.prep).total, 2),
    toOrder: round(orders.reduce((s, o) => s + o.cost, 0), 2),
    orderItems: orders.length,
    used: null,
    explained: null,
    unaccounted: null,
  };
  if (previous) {
    const summary = summarizeVariance(usageBetween(previous, count), expectedUsage(count.sales, dishes, ingredients), wasteBetween(waste, previous.countedAt, count.countedAt));
    totals.used = round(summary.usedValue, 2);
    if (withSales) {
      totals.explained = round(summary.expectedValue, 2);
      totals.unaccounted = round(summary.gapValue, 2);
    }
  }
  return totals;
}

/** Everything in one count: the count by area, value, order list, and (with an earlier count) usage, variance and plates sold. */
export function inventoryReport(
  count: FoodCount,
  previous: FoodCount | null,
  ingredients: Ingredient[],
  dishes: Dish[],
  venue = '',
  /** The venue's waste log; what was logged in this count's period is taken out of the gap. */
  waste: WasteEntry[] = [],
): Report {
  const value = countValue(count.lines, count.prep);
  const shelfValue = value.total - value.prep;
  const prep = (count.prep ?? []).filter((p) => prepOnHand(p) > 0);
  const parById = new Map(ingredients.map((i) => [i.id, i.par]));
  const orders = orderList(count.lines, parById);
  const orderTotal = orders.reduce((s, o) => s + o.cost, 0);
  const totals = inventoryTotals(count, previous, ingredients, dishes, waste);
  const priceById = new Map(count.lines.map((l) => [l.ingredientId, l.price]));
  const pack = (size: number, unit: keyof typeof UNIT_LABELS) => `${round(size, 3)} ${UNIT_LABELS[unit]}`;

  const sections: ReportSection[] = [
    {
      title: 'Count',
      note: 'Full packs are unopened cases, bags or boxes; Open is what is left in the open one. On hand is in the pack’s unit.',
      columns: [
        col('Item', 'text', 28),
        col('Category', 'text', 16),
        col('Pack', 'text', 11),
        col('Full packs', 'units', 10),
        col('Open', 'units', 8),
        col('On hand', 'units', 9),
        col('Unit', 'text', 6),
        col('Price per pack', 'money', 13),
        col('Value', 'money', 11),
        col('Par (packs)', 'units', 10),
        col('Received (packs)', 'units', 14),
      ],
      rows: byArea(count.lines).flatMap(({ label, lines }): ReportRow[] => [
        { heading: label },
        ...lines.map((l): ReportCell[] => [
          l.name,
          CATEGORY_LABELS[l.category] ?? 'Other',
          pack(l.packSize, l.packUnit),
          round(l.full),
          round(l.loose),
          round(onHand(l) * l.packSize),
          UNIT_LABELS[l.packUnit],
          round(l.price, 2),
          round(lineValue(l), 2),
          parById.get(l.ingredientId) ?? null,
          l.received || null,
        ]),
        // Each area's own $ total, so a page of the walk-in ends with what it's worth.
        { subtotal: [`${label} total`, null, null, null, null, null, null, null, round(lines.reduce((sum, l) => sum + lineValue(l), 0), 2), null, null] },
      ]),
      total: ['Total', null, null, null, null, null, null, null, round(shelfValue, 2), null, null],
      empty: 'Nothing was counted.',
    },
    ...(prep.length
      ? [
          {
            title: 'Prep',
            note: 'Sauces, stocks and other sub-recipes, in whole batches plus tenths, at what a batch costs to make.',
            columns: [
              col('Sub-recipe', 'text', 28),
              col('Makes', 'text', 12),
              col('Full', 'count', 7),
              col('Open', 'units', 7),
              col('On hand (batches)', 'units', 15),
              col('Cost per batch', 'money', 13),
              col('Value', 'money', 11),
            ],
            rows: prep.map((p): ReportCell[] => [p.name, p.makes || null, p.full, round(p.partial, 1), prepOnHand(p), p.cost || null, round(prepValue(p), 2)]),
            total: ['Total', null, null, null, null, null, round(value.prep, 2)],
          } satisfies ReportSection,
        ]
      : []),
    {
      title: 'Value by category',
      columns: [col('Category', 'text', 20), col('Items', 'count', 8), col('Value', 'money', 14)],
      rows: [
        ...value.byCategory.map((c): ReportCell[] => [c.label, count.lines.filter((l) => (CATEGORY_LABELS[l.category] ?? 'Other') === c.label).length, round(c.value, 2)]),
        ...(prep.length ? [['Prep', prep.length, round(value.prep, 2)] as ReportCell[]] : []),
      ],
      total: ['Total', count.lines.length + prep.length, round(value.total, 2)],
    },
    {
      title: 'Order list',
      note: orders.length ? 'Whole packs to get back to par, at current prices.' : undefined,
      columns: [col('Item', 'text', 28), col('Pack', 'text', 11), col('On hand (packs)', 'units', 14), col('Par', 'units', 7), col('Order', 'count', 7), col('Est. cost', 'money', 12)],
      rows: orders.map((o) => [o.name, pack(o.packSize, o.packUnit), round(o.onHand, 2), o.par, o.order, round(o.cost, 2)]),
      total: orders.length ? ['Total', null, null, null, null, round(orderTotal, 2)] : undefined,
      empty: [...parById.values()].some((p) => p) ? 'Everything is at or above par.' : 'No pars set yet. Set them on the Ingredients tab.',
    },
  ];

  const summary: [string, string][] = [
    ['Count date', longDate(count.countedAt)],
    ['On hand', usd(value.total)],
    ['Items counted', String(count.lines.length)],
    ...(prep.length ? [['Prep', `${prep.length} on hand, ${usd(value.prep)}`] as [string, string]] : []),
    ['Order list', orders.length ? `${orders.length} items, about ${usd(orderTotal)}` : 'Nothing below par'],
  ];
  if (count.note) summary.splice(1, 0, ['Note', count.note]);

  if (previous) {
    const usage = usageBetween(previous, count);
    const expected = expectedUsage(count.sales, dishes, ingredients);
    const withSales = count.sales.some((s) => s.sold > 0);
    const usageById = new Map(usage.map((u) => [u.ingredientId, u]));
    const periodWaste = entriesBetween(waste, previous.countedAt, count.countedAt);
    const gaps = variance(usage, expected, wasteBetween(periodWaste, previous.countedAt, count.countedAt)).filter(
      (v) => v.used !== 0 || v.expected !== 0 || v.wasted !== 0,
    );
    const hasWaste = periodWaste.length > 0;
    // Waste columns only when something was logged in the period.
    const w = <T,>(cells: T[]): T[] => (hasWaste ? cells : []);
    const amount = (packs: number, size: number) => round(packs * size);
    sections.push({
      title: 'Usage and variance',
      note: `Since ${longDate(previous.countedAt)}. Used = last count + received − this count, in each item’s unit${
        usage.some((u) => u.startInPrep > 0 || u.endInPrep > 0) ? ' (what was in counted prep is in Start and End)' : ''
      }. ${
        withSales
          ? `A positive gap is product that went out without a sale${hasWaste ? ' or a logged waste' : ''} (unlogged waste, heavy portions, comps, theft).`
          : `No plates sold were entered, so all use${hasWaste ? ' but logged waste' : ''} shows as a gap.`
      }`,
      columns: [
        col('Item', 'text', 28),
        col('Unit', 'text', 6),
        col('Start', 'units', 9),
        col('Received', 'units', 9),
        col('End', 'units', 9),
        col('Used', 'units', 9),
        col('Sales explain', 'units', 12),
        ...w([col('Waste', 'units', 8)]),
        col('Gap', 'units', 9),
        col('Used $', 'money', 11),
        col('Sales explain $', 'money', 14),
        ...w([col('Waste $', 'money', 10)]),
        col('Gap $', 'money', 11),
        col('Gap %', 'percent', 8),
      ],
      rows: gaps.map((g) => {
        const u = usageById.get(g.ingredientId)!;
        return [
          g.name,
          UNIT_LABELS[g.packUnit],
          amount(u.start, g.packSize),
          amount(u.received, g.packSize),
          amount(u.end, g.packSize),
          amount(g.used, g.packSize),
          amount(g.expected, g.packSize),
          ...w<ReportCell>([amount(g.wasted, g.packSize)]),
          amount(g.gap, g.packSize),
          round(g.used * (priceById.get(g.ingredientId) ?? 0), 2),
          round(g.expected * (priceById.get(g.ingredientId) ?? 0), 2),
          ...w<ReportCell>([round(g.wasted * (priceById.get(g.ingredientId) ?? 0), 2)]),
          round(g.gapValue, 2),
          g.gapPct,
        ];
      }),
      total: [
        'Total',
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        ...w<ReportCell>([null]),
        round(gaps.reduce((s, g) => s + g.used * (priceById.get(g.ingredientId) ?? 0), 0), 2),
        round(gaps.reduce((s, g) => s + g.expected * (priceById.get(g.ingredientId) ?? 0), 0), 2),
        ...w<ReportCell>([round(gaps.reduce((s, g) => s + g.wasted * (priceById.get(g.ingredientId) ?? 0), 0), 2)]),
        round(gaps.reduce((s, g) => s + g.gapValue, 0), 2),
        null,
      ],
      empty: 'Nothing was used between the two counts.',
    });
    if (hasWaste) {
      const ingById = new Map(ingredients.map((i) => [i.id, i]));
      sections.push({
        title: 'Waste log',
        note: 'Logged on the Waste log between the two counts, at each item’s cost when logged. Taken out of the gap above.',
        columns: [col('Date', 'text', 14), col('Item', 'text', 28), col('Amount', 'text', 14), col('Reason', 'text', 18), col('Note', 'text', 28), col('Cost $', 'money', 11)],
        rows: [...periodWaste]
          .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
          .map((e) => [longDate(e.loggedAt), e.name, wasteAmountText(e.amount, ingById.get(e.ingredientId)), wasteReasonLabel(e.reason), e.note || null, wasteValue(e)]),
        total: ['Total', null, null, null, null, round(periodWaste.reduce((sum, e) => sum + wasteValue(e), 0), 2)],
      });
    }
    const dishById = new Map(dishes.map((d) => [d.id, d]));
    const sold = count.sales
      .filter((s) => s.sold > 0)
      .map((s) => {
        const price = dishPrice(dishById.get(s.dishId)) || null;
        return { ...s, price, value: price === null ? null : round(s.sold * price, 2) };
      });
    const salesValue = sold.reduce((sum, s) => sum + (s.value ?? 0), 0);
    sections.push({
      title: 'Plates sold',
      note: withSales
        ? sold.some((s) => s.price === null)
          ? 'Dishes with no menu price show no $ (add one on Plate cost).'
          : undefined
        : 'No plates sold were entered for this count.',
      columns: [col('Dish', 'text', 30), col('Sold', 'count', 8), col('Price each', 'money', 11), col('Sales $', 'money', 12)],
      rows: sold.map((s) => [s.name || 'Untitled dish', s.sold, s.price, s.value]),
      total: sold.length ? ['Total', sold.reduce((sum, s) => sum + s.sold, 0), null, round(salesValue, 2)] : undefined,
    });

    summary.push(['Used since last count', usd(totals.used ?? 0)]);
    if (hasWaste) summary.push(['Waste logged', usd(round(periodWaste.reduce((sum, e) => sum + wasteValue(e), 0), 2))]);
    if (totals.explained !== null && totals.unaccounted !== null) {
      summary.push(
        ['Sales explain', usd(totals.explained)],
        ['Unaccounted', `${usd(totals.unaccounted)}${(totals.used ?? 0) > 0 ? ` (${pct(Math.max(0, totals.unaccounted) / (totals.used as number))} of use)` : ''}`],
      );
    }
    // What the plates sold brought in, and food cost: used over sales.
    if (salesValue > 0) {
      summary.push(['Sales', usd(salesValue)]);
      if ((totals.used ?? 0) > 0) summary.push(['Food cost', pct((totals.used as number) / salesValue)]);
    }
  }

  return {
    brand: 'Searwise',
    site: 'searwise.app',
    title: 'Kitchen inventory',
    subtitle: [venue, longDate(count.countedAt)].filter(Boolean).join(' · '),
    fileName: exportFileName(count, venue),
    summary,
    sections,
  };
}
