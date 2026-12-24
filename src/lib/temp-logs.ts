/**
 * Temperature and cooling logs: the readings a kitchen keeps for itself and the health inspector.
 * Coolers, cold holding and deliveries at 41°F or below, freezers at 0°F or below, hot holding at
 * 135°F or above (FDA Food Code). Cooling is two stages from 135°F: to 70°F within 2 hours, then
 * to 41°F within 6 hours in all. A reading out of range carries what was done about it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { col, type Report } from './export-report';

export type TempKind = 'cooler' | 'freezer' | 'hot_hold' | 'cold_hold' | 'receiving' | 'cooling';
export type CheckKind = Exclude<TempKind, 'cooling'>;

export const CHECK_KINDS: { key: CheckKind; label: string; example: string }[] = [
  { key: 'cooler', label: 'Cooler', example: 'Walk-in cooler' },
  { key: 'freezer', label: 'Freezer', example: 'Walk-in freezer' },
  { key: 'cold_hold', label: 'Cold holding', example: 'Salad station' },
  { key: 'hot_hold', label: 'Hot holding', example: 'Soup well' },
  { key: 'receiving', label: 'Receiving', example: 'Chicken (Sysco)' },
];
export const kindLabel = (k: TempKind) => (k === 'cooling' ? 'Cooling' : (CHECK_KINDS.find((c) => c.key === k)?.label ?? k));

/** The safe side of each kind: at or below `max`, or at or above `min`. */
const LIMITS: Record<CheckKind, { max?: number; min?: number }> = {
  cooler: { max: 41 },
  cold_hold: { max: 41 },
  receiving: { max: 41 },
  freezer: { max: 0 },
  hot_hold: { min: 135 },
};
export const limitText = (k: CheckKind) => {
  const l = LIMITS[k];
  return l.max !== undefined ? `${l.max}°F or below` : `${l.min}°F or above`;
};
export function inRange(kind: CheckKind, tempF: number): boolean {
  const l = LIMITS[kind];
  return (l.max === undefined || tempF <= l.max) && (l.min === undefined || tempF >= l.min);
}

export interface TempReading {
  id: string;
  kind: TempKind;
  item: string;
  tempF: number;
  /** Cooling only: the batch's first reading's id. */
  coolingId: string | null;
  action: string;
  initials: string;
  loggedAt: string;
  userId?: string | null;
}

/** "38°F", "-2°F", "71.5°F". */
export const tempText = (f: number) => `${Math.round(f * 10) / 10}°F`;

/** Typed temperatures: "38", "-2", "71.5", " 40 °F". Null when it isn't one. */
export function parseTemp(text: string): number | null {
  const m = text.replace(/°|f/gi, '').trim().match(/^-?\d+(\.\d+)?$/);
  if (!m) return null;
  const n = Number(m[0]);
  return n >= -60 && n <= 500 ? n : null;
}

const HOUR = 60 * 60 * 1000;
export const COOL_STAGE_1 = { hours: 2, to: 70 };
export const COOL_STAGE_2 = { hours: 6, to: 41 };

export interface CoolingBatch {
  id: string;
  item: string;
  readings: TempReading[];
  startedAt: string;
  status: 'cooling' | 'done' | 'missed';
  /** What it has to reach next and by when, while cooling. */
  next: { to: number; by: string } | null;
  /** Why it missed, when it did. */
  missed: string;
}

/** A cooling batch's state from its readings (oldest first), as of `now`. */
export function coolingStatus(readings: TempReading[], now: Date = new Date()): CoolingBatch {
  const sorted = [...readings].sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  const start = sorted[0];
  const t0 = Date.parse(start.loggedAt);
  const by1 = t0 + COOL_STAGE_1.hours * HOUR;
  const by2 = t0 + COOL_STAGE_2.hours * HOUR;
  const at = (r: TempReading) => Date.parse(r.loggedAt);
  const base = { id: start.coolingId ?? start.id, item: start.item, readings: sorted, startedAt: start.loggedAt };
  const reached70 = sorted.find((r) => r.tempF <= COOL_STAGE_1.to && at(r) <= by1);
  if (!reached70) {
    if (now.getTime() > by1 || sorted.some((r) => at(r) > by1)) {
      return { ...base, status: 'missed', next: null, missed: `Not at ${COOL_STAGE_1.to}°F within ${COOL_STAGE_1.hours} hours` };
    }
    return { ...base, status: 'cooling', next: { to: COOL_STAGE_1.to, by: new Date(by1).toISOString() }, missed: '' };
  }
  const reached41 = sorted.find((r) => r.tempF <= COOL_STAGE_2.to && at(r) <= by2);
  if (reached41) return { ...base, status: 'done', next: null, missed: '' };
  if (now.getTime() > by2 || sorted.some((r) => at(r) > by2)) {
    return { ...base, status: 'missed', next: null, missed: `Not at ${COOL_STAGE_2.to}°F within ${COOL_STAGE_2.hours} hours` };
  }
  return { ...base, status: 'cooling', next: { to: COOL_STAGE_2.to, by: new Date(by2).toISOString() }, missed: '' };
}

/** Every cooling batch in the readings, newest first. */
export function coolingBatches(readings: TempReading[], now: Date = new Date()): CoolingBatch[] {
  const groups = new Map<string, TempReading[]>();
  for (const r of readings) {
    if (r.kind !== 'cooling' || !r.coolingId) continue;
    groups.set(r.coolingId, [...(groups.get(r.coolingId) ?? []), r]);
  }
  return [...groups.values()].map((g) => coolingStatus(g, now)).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Whether a reading is a problem: out of range, or a cooling batch that missed. */
export function readingProblem(r: TempReading, batches: Map<string, CoolingBatch>): string {
  if (r.kind === 'cooling') {
    const b = r.coolingId ? batches.get(r.coolingId) : undefined;
    return b?.status === 'missed' && b.readings[b.readings.length - 1].id === r.id ? b.missed : '';
  }
  return inRange(r.kind, r.tempF) ? '' : `Should be ${limitText(r.kind)}`;
}

/** Units and items logged before for a kind, most used first, for one-tap logging. */
export function usualItems(readings: TempReading[], kind: CheckKind, max = 8): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const r of readings) {
    if (r.kind !== kind) continue;
    const key = r.item.toLowerCase();
    const seen = counts.get(key);
    counts.set(key, { name: seen?.name ?? r.item, n: (seen?.n ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, max).map((c) => c.name);
}

// The database

const COLUMNS = 'id, kind, item, temp_f, cooling_id, action, initials, logged_at, user_id';

function fromRow(r: Record<string, unknown>): TempReading {
  return {
    id: String(r.id),
    kind: String(r.kind) as TempKind,
    item: String(r.item ?? ''),
    tempF: Number(r.temp_f),
    coolingId: r.cooling_id ? String(r.cooling_id) : null,
    action: String(r.action ?? ''),
    initials: String(r.initials ?? ''),
    loggedAt: String(r.logged_at),
    userId: r.user_id ? String(r.user_id) : null,
  };
}

/** The last `days` days of readings, newest first. */
export async function listTemps(db: SupabaseClient, venueId: string, days = 30): Promise<TempReading[]> {
  const since = new Date(Date.now() - days * 24 * HOUR).toISOString();
  const { data, error } = await db.from('food_temp_logs').select(COLUMNS).eq('venue_id', venueId).gte('logged_at', since).order('logged_at', { ascending: false }).limit(3000);
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

export async function logTemp(db: SupabaseClient, venueId: string, userId: string, r: Omit<TempReading, 'userId'>): Promise<void> {
  const { error } = await db.from('food_temp_logs').insert({
    id: r.id,
    venue_id: venueId,
    user_id: userId,
    kind: r.kind,
    item: r.item.trim().slice(0, 80),
    temp_f: Math.round(r.tempF * 10) / 10,
    cooling_id: r.kind === 'cooling' ? r.coolingId : null,
    action: r.action.trim().slice(0, 200),
    initials: r.initials.trim().slice(0, 12),
    logged_at: r.loggedAt,
  });
  if (error) throw new Error(error.message);
}

export async function deleteTemp(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('food_temp_logs').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// The printout for the inspector

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function tempReport(readings: TempReading[], opts: { venue: string; days: number; now?: Date }): Report {
  const now = opts.now ?? new Date();
  const batches = coolingBatches(readings, now);
  const byId = new Map(batches.map((b) => [b.id, b]));
  const checks = readings.filter((r) => r.kind !== 'cooling').sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));
  const problems = checks.filter((r) => readingProblem(r, byId)).length + batches.filter((b) => b.status === 'missed').length;
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return {
    brand: 'Searwise',
    site: 'searwise.app',
    title: 'Temperature log',
    subtitle: `${opts.venue || 'Kitchen'} · last ${opts.days} days`,
    fileName: `temperature-log-${day}`,
    summary: [
      ['Readings', String(checks.length)],
      ['Cooling batches', String(batches.length)],
      ['Out of range or missed', String(problems)],
    ],
    sections: [
      {
        title: 'Checks',
        note: 'Coolers, cold holding and receiving 41°F or below; freezers 0°F or below; hot holding 135°F or above.',
        columns: [col('When', 'text', 16), col('What', 'text', 14), col('Item', 'text', 22), col('Temp', 'text', 8), col('OK', 'text', 6), col('Action taken', 'text', 30), col('By', 'text', 6)],
        rows: checks.map((r) => [when(r.loggedAt), kindLabel(r.kind), r.item, tempText(r.tempF), inRange(r.kind as CheckKind, r.tempF) ? 'Yes' : 'NO', r.action, r.initials]),
        empty: 'No checks logged in this period.',
      },
      {
        title: 'Cooling',
        note: 'From 135°F: to 70°F within 2 hours, then to 41°F within 6 hours in all.',
        columns: [col('Started', 'text', 16), col('Item', 'text', 22), col('Readings', 'text', 40), col('Result', 'text', 24)],
        rows: batches.map((b) => [
          when(b.startedAt),
          b.item,
          b.readings.map((r) => `${tempText(r.tempF)} ${new Date(r.loggedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${r.initials ? ` ${r.initials}` : ''}`).join(', '),
          b.status === 'done' ? 'Cooled in time' : b.status === 'missed' ? `${b.missed}${b.readings.some((r) => r.action) ? `: ${b.readings.map((r) => r.action).filter(Boolean).join('; ')}` : ''}` : 'Still cooling',
        ]),
        empty: 'No cooling logged in this period.',
      },
    ],
  };
}
