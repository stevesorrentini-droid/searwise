/**
 * Today: what needs the kitchen's attention at the start of a shift, from what's already in Searwise.
 * Cooling batches on the clock, units not temped yet today, what to prep, what's below par at the
 * last count, prices that jumped on the last invoice, and a count that's getting old. Each item
 * says where to go to deal with it. Plain data so it's unit-tested; the card draws it.
 */
import { formatMoney } from './costing';
import type { Dish } from './dishes';
import type { Ingredient } from './ingredients';
import { orderList, type FoodCount, type PrepCountLine } from './inventory';
import type { TabId } from './nav';
import { formatBatches, prepList } from './prep';
import { RISE_THRESHOLD } from './price-alerts';
import { coolingBatches, type TempReading } from './temp-logs';
import type { UploadRecord } from './upload-history';

export type TodayTone = 'urgent' | 'todo' | 'info';

export interface TodayItem {
  id: string;
  tone: TodayTone;
  title: string;
  detail: string;
  tab: TabId;
}

export interface TodayInput {
  now: Date;
  dishes: Dish[];
  ingredients: Ingredient[];
  /** The newest count, or null with none yet. */
  lastCount: FoodCount | null;
  /** The newest count's prep (same count), for the prep list. */
  lastPrep: PrepCountLine[] | null;
  /** The last 7 days or so of temperature readings; null when not loaded. */
  temps: TempReading[] | null;
  /** Invoices and sales reports, any order. */
  uploads: UploadRecord[];
}

const DAY = 24 * 60 * 60 * 1000;
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const listOf = (names: string[], max = 3) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Cooling batches still on the clock, and ones that missed and need a decision. */
function coolingItems(temps: TempReading[], now: Date): TodayItem[] {
  return coolingBatches(temps, now)
    .filter((b) => b.status === 'cooling' || (b.status === 'missed' && now.getTime() - Date.parse(b.readings[b.readings.length - 1].loggedAt) < 12 * 60 * 60 * 1000 && !b.readings.some((r) => r.action)))
    .map((b): TodayItem => {
      if (b.status === 'missed') return { id: `cool-${b.id}`, tone: 'urgent', title: `${b.item} missed its cooling time`, detail: `${b.missed}. Reheat to 165°F or throw it out, and log what was done.`, tab: 'temps' };
      const left = Math.round((Date.parse(b.next!.by) - now.getTime()) / 60000);
      return {
        id: `cool-${b.id}`,
        tone: left <= 30 ? 'urgent' : 'todo',
        title: `${b.item}: to ${b.next!.to}°F by ${time(b.next!.by)}`,
        detail: left <= 0 ? 'Check it now.' : `${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${left} min`} left. Log a check on Temps.`,
        tab: 'temps',
      };
    });
}

/** Coolers, freezers and holding units logged in the past week but not yet today. */
function unloggedUnits(temps: TempReading[], now: Date): TodayItem[] {
  const week = temps.filter((r) => r.kind !== 'cooling' && r.kind !== 'receiving' && now.getTime() - Date.parse(r.loggedAt) < 7 * DAY);
  const today = new Set(week.filter((r) => sameDay(new Date(r.loggedAt), now)).map((r) => `${r.kind}:${r.item.toLowerCase()}`));
  const due = new Map<string, string>();
  for (const r of week) {
    const key = `${r.kind}:${r.item.toLowerCase()}`;
    if (!today.has(key) && !due.has(key)) due.set(key, r.item);
  }
  if (!due.size) return [];
  const names = [...due.values()].sort((a, b) => a.localeCompare(b));
  return [{ id: 'temps-due', tone: 'todo', title: `Not temped yet today: ${listOf(names)}`, detail: `Units logged this week that have no reading today.`, tab: 'temps' }];
}

/** Prices on the newest invoice (last 14 days) at least 3% above the previous invoice's price for the same item. */
export function priceJumps(uploads: UploadRecord[], now: Date): { name: string; was: number; now: number }[] {
  const invoices = uploads.filter((u) => u.kind === 'invoice').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = invoices[0];
  if (!latest || now.getTime() - Date.parse(latest.createdAt) > 14 * DAY) return [];
  const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
  const out: { name: string; was: number; now: number }[] = [];
  for (const line of latest.lines) {
    if (line.price === null || line.price <= 0) continue;
    const before = invoices.slice(1).flatMap((u) => u.lines).find((l) => key(l.name) === key(line.name) && l.price !== null && l.price > 0);
    if (before && line.price >= before.price! * (1 + RISE_THRESHOLD)) out.push({ name: line.name, was: before.price!, now: line.price });
  }
  return out.sort((a, b) => b.now / b.was - a.now / a.was);
}

export function todayItems(input: TodayInput): TodayItem[] {
  const { now } = input;
  const items: TodayItem[] = [];
  if (input.temps) items.push(...coolingItems(input.temps, now), ...unloggedUnits(input.temps, now));

  const prep = prepList(input.dishes, input.lastPrep);
  if (prep.length) {
    items.push({
      id: 'prep',
      tone: 'todo',
      title: `Prep: ${listOf(prep.map((p) => `${p.name} ${formatBatches(p.make)}`))}`,
      detail: input.lastPrep ? 'Par less what the last count found. Add it to the Mise to-dos.' : 'From your pars; no prep counted yet.',
      tab: 'mise',
    });
  }

  if (input.lastCount) {
    const order = orderList(input.lastCount.lines, new Map(input.ingredients.map((i) => [i.id, i.par])));
    if (order.length) {
      const cost = order.reduce((s, o) => s + o.cost, 0);
      items.push({
        id: 'order',
        tone: 'todo',
        title: `${order.length} item${order.length === 1 ? '' : 's'} below par: ${listOf(order.map((o) => o.name))}`,
        detail: `At the ${shortDate(input.lastCount.countedAt)} count, about ${formatMoney(cost)} to order. Open the count to send the order.`,
        tab: 'inventory',
      });
    }
  }

  const jumps = priceJumps(input.uploads, now);
  if (jumps.length) {
    const top = jumps[0];
    items.push({
      id: 'prices',
      tone: 'info',
      title: `Price up on the last invoice: ${listOf(jumps.map((j) => j.name))}`,
      detail: `${top.name} ${formatMoney(top.was)} → ${formatMoney(top.now)} (+${Math.round((top.now / top.was - 1) * 100)}%). Check the dishes it's in on Menu check-up.`,
      tab: 'menu',
    });
  }

  const age = input.lastCount ? Math.floor((now.getTime() - Date.parse(input.lastCount.countedAt)) / DAY) : null;
  if (age === null) items.push({ id: 'count', tone: 'info', title: 'No inventory count yet', detail: 'Count the walk-in, freezer and dry storage to get an order list and your food cost.', tab: 'inventory' });
  else if (age >= 7) items.push({ id: 'count', tone: 'info', title: `Last count was ${age} days ago`, detail: 'A weekly count keeps the order list and food cost honest.', tab: 'inventory' });

  const rank: Record<TodayTone, number> = { urgent: 0, todo: 1, info: 2 };
  return items.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

