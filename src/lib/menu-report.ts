/**
 * Menu check-up as a report (Shakewise's menu download, for the kitchen): every dish on the list
 * shown, worst food cost % first, with its plate cost, menu price, food cost %, target, the price that
 * fixes it and plates sold, ending in totals. For export-files (Excel or PDF).
 */
import { listLabel, type MenuCheck, type MenuList } from './menu-check';
import type { Report } from './export-report';

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const money = (n: number) => `$${n.toFixed(2)}`;

export function menuReport(check: MenuCheck, list: MenuList, venueName: string, now = new Date()): Report {
  const stamp = now.toISOString().slice(0, 10);
  const day = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const name = list === 'full' ? 'Full menu' : listLabel(list);
  const rows = check.rows.map((r) => [
    r.dish.name,
    r.cost,
    r.price,
    r.pct,
    r.target,
    r.status === 'Over target' ? r.suggested : null,
    r.sold,
    r.costProblem ?? (r.price === null ? 'No menu price yet' : r.status ?? ''),
  ]);
  const sold = check.rows.reduce((s, r) => s + (r.sold ?? 0), 0);
  const costed = check.rows.filter((r) => r.cost !== null);
  return {
    brand: 'Searwise',
    site: 'searwise.app',
    title: `Menu check-up · ${name}`,
    subtitle: `${venueName ? `${venueName} · ` : ''}${day}`,
    fileName: `Searwise menu check-up - ${name} - ${stamp}`,
    summary: [
      ['Dishes', String(check.rows.length)],
      ['Over target', String(check.over)],
      [check.weighted ? 'Menu food cost (by sales)' : 'Menu food cost (average)', check.menuPct === null ? '—' : pct(check.menuPct)],
      ['Repricing adds, per plate', check.over ? money(check.repriceGain) : '—'],
    ],
    sections: [
      {
        title: name.slice(0, 31),
        note: 'Worst food cost % first. "Charge" is the lowest price that hits the target, rounded up to the next 25 cents.',
        columns: [
          { header: 'Dish', kind: 'text', width: 30 },
          { header: 'Plate cost', kind: 'money', width: 12 },
          { header: 'Menu price', kind: 'money', width: 12 },
          { header: 'Food cost', kind: 'percent', width: 11 },
          { header: 'Target', kind: 'percent', width: 9 },
          { header: 'Charge', kind: 'money', width: 10 },
          { header: 'Plates sold', kind: 'count', width: 11 },
          { header: 'Note', kind: 'text', width: 26 },
        ],
        rows,
        total: [
          `Total (${check.rows.length} dishes)`,
          costed.length ? Math.round(costed.reduce((s, r) => s + (r.cost ?? 0), 0) * 100) / 100 : null,
          null,
          check.menuPct,
          null,
          null,
          sold || null,
          '',
        ],
        empty: 'No dishes on this list yet.',
      },
    ],
  };
}
