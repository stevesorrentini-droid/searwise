import type { SupabaseClient } from '@supabase/supabase-js';
import type { CountLine, PrepCountLine, SaleLine } from './inventory';
import { cleanPrep } from './prep';

/**
 * A kitchen count in progress (autosave, ported from Shakewise): kept on this device as it's typed,
 * and in the account (food_count_drafts, 009_food_count_drafts.sql), one per person per venue, so
 * it survives a closed tab or a switch to another phone. It's never a real count until Save count,
 * so it never shows in the counts list, food cost % or reports.
 */
export interface CountDraft {
  /** The day counted (yyyy-mm-dd). */
  date: string;
  note: string;
  lines: CountLine[];
  sales: SaleLine[];
  /** Sub-recipes counted so far (missing on drafts from before prep could be counted). */
  prep?: PrepCountLine[];
  /** There was a count before this one (so Received and plates sold apply). */
  hasPrevious: boolean;
  /** When it was last changed (ms), so this device's copy and the account's can be told apart. */
  changedAt?: number;
}

/** Where a count in progress stands in the account, for the line under the sheet. */
export type AutosaveState = { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'offline' } | { kind: 'idle' };

export function autosaveText(state: AutosaveState): string {
  switch (state.kind) {
    case 'saving':
      return 'Saving to your account…';
    case 'saved':
      return `Saved to your account at ${new Date(state.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`;
    case 'offline':
      return "Couldn't reach your account, so it's kept on this phone for now and saves when you're back online.";
    default:
      return 'Saves to your account as you go.';
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** A draft as stored: only what a count in progress holds, so an odd row never breaks the sheet. */
export function cleanDraft(raw: unknown): CountDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.date !== 'string' || !Array.isArray(d.lines)) return null;
  const lines: CountLine[] = d.lines
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object' && typeof (l as Record<string, unknown>).ingredientId === 'string')
    .map((l) => ({
      ingredientId: String(l.ingredientId),
      name: str(l.name),
      category: str(l.category) as CountLine['category'],
      area: typeof l.area === 'string' ? (l.area as CountLine['area']) : null,
      packSize: num(l.packSize) || 1,
      packUnit: str(l.packUnit) as CountLine['packUnit'],
      price: num(l.price),
      full: num(l.full),
      loose: num(l.loose),
      received: num(l.received),
    }));
  if (!lines.length) return null;
  const sales: SaleLine[] = Array.isArray(d.sales)
    ? d.sales
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as Record<string, unknown>).dishId === 'string')
        .map((s) => ({ dishId: String(s.dishId), name: str(s.name), sold: num(s.sold) }))
    : [];
  return {
    date: d.date,
    note: str(d.note).slice(0, 500),
    lines,
    sales,
    ...(Array.isArray(d.prep) ? { prep: cleanPrep(d.prep) } : {}),
    hasPrevious: d.hasPrevious === true,
    ...(typeof d.changedAt === 'number' ? { changedAt: d.changedAt } : {}),
  };
}

/** Has anything been typed in? An untouched sheet isn't worth offering back. */
export function draftHasWork(d: CountDraft | null): boolean {
  return Boolean(
    d && (d.lines.some((l) => l.full > 0 || l.loose > 0) || (d.prep ?? []).some((p) => p.full > 0 || p.partial > 0) || d.sales.some((s) => s.sold > 0) || d.note.trim()),
  );
}

/** How many items have a number in them. */
export function draftCounted(d: CountDraft): number {
  return d.lines.filter((l) => l.full > 0 || l.loose > 0).length;
}

/** The newer of two drafts of the same count (this device's and the account's). */
export function newerDraft(local: CountDraft | null, saved: CountDraft | null): CountDraft | null {
  if (!saved) return local;
  if (!local) return saved;
  return (saved.changedAt ?? 0) > (local.changedAt ?? 0) ? saved : local;
}

/**
 * A draft picked up again: its numbers on today's ingredient list. Ingredients added since appear
 * (uncounted); ones removed since drop off; prices and pack sizes are today's.
 */
export function resumeLines(draft: CountDraft, fresh: CountLine[]): CountLine[] {
  const typed = new Map(draft.lines.map((l) => [l.ingredientId, l]));
  return fresh.map((l) => {
    const was = typed.get(l.ingredientId);
    return was ? { ...l, full: was.full, loose: was.loose, received: was.received } : l;
  });
}

// ---------- This device ----------

const localKey = (userId: string, venueId: string) => `searwise:count-draft:${userId}:${venueId}`;

export function loadLocalDraft(userId: string, venueId: string): CountDraft | null {
  try {
    const raw = window.localStorage.getItem(localKey(userId, venueId));
    return raw ? cleanDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeLocalDraft(userId: string, venueId: string, draft: CountDraft | null): void {
  try {
    if (draft) window.localStorage.setItem(localKey(userId, venueId), JSON.stringify(draft));
    else window.localStorage.removeItem(localKey(userId, venueId));
  } catch {
    // Storage blocked: the account copy still saves.
  }
}

// ---------- The account ----------

export async function loadAccountDraft(db: SupabaseClient, userId: string, venueId: string): Promise<CountDraft | null> {
  const { data, error } = await db.from('food_count_drafts').select('draft').eq('user_id', userId).eq('venue_id', venueId).maybeSingle();
  if (error) throw new Error(error.message);
  return cleanDraft((data as { draft?: unknown } | null)?.draft);
}

export async function saveAccountDraft(db: SupabaseClient, userId: string, venueId: string, draft: CountDraft): Promise<void> {
  const { error } = await db
    .from('food_count_drafts')
    .upsert({ user_id: userId, venue_id: venueId, draft, updated_at: new Date().toISOString() }, { onConflict: 'user_id,venue_id' });
  if (error) throw new Error(error.message);
}

export async function deleteAccountDraft(db: SupabaseClient, userId: string, venueId: string): Promise<void> {
  const { error } = await db.from('food_count_drafts').delete().eq('user_id', userId).eq('venue_id', venueId);
  if (error) throw new Error(error.message);
}
