/**
 * Shift handoff: what the closing manager leaves for the next one. What was 86'd, what's running
 * low, what's left to do, and a note (supabase shift_handoffs, shared by Shakewise and Searwise on
 * the same venues; `app` says which). Never edited: a handoff is a record of what was said.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type HandoffApp = 'shakewise' | 'searwise';

export interface Handoff {
  id: string;
  eightySix: string;
  runningLow: string;
  leftToDo: string;
  note: string;
  initials: string;
  createdAt: string;
  userId: string | null;
}

export type NewHandoff = Pick<Handoff, 'eightySix' | 'runningLow' | 'leftToDo' | 'note' | 'initials'>;

export const HANDOFF_LIMITS = { list: 1000, note: 2000, initials: 12 };

/** "Salmon, oysters" or one per line: the items, trimmed, blanks dropped. */
export function itemsOf(text: string): string[] {
  return text
    .split(/\n|,/)
    .map((s) => s.trim().replace(/^[-•*]\s*/, ''))
    .filter(Boolean);
}

export function isEmpty(h: Pick<NewHandoff, 'eightySix' | 'runningLow' | 'leftToDo' | 'note'>): boolean {
  return ![h.eightySix, h.runningLow, h.leftToDo, h.note].some((s) => s.trim());
}

/** The handoff as a plain message, for copying into a group chat. */
export function handoffText(h: Handoff, venue?: string): string {
  const when = new Date(h.createdAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const parts = [`Shift handoff${venue ? ` for ${venue}` : ''}, ${when}${h.initials ? ` (${h.initials})` : ''}`];
  const list = (label: string, text: string) => {
    const items = itemsOf(text);
    if (items.length) parts.push(`${label}:\n${items.map((i) => `- ${i}`).join('\n')}`);
  };
  list("86'd", h.eightySix);
  list('Running low', h.runningLow);
  list('Left to do', h.leftToDo);
  if (h.note.trim()) parts.push(h.note.trim());
  return parts.join('\n\n');
}

function fromRow(r: Record<string, unknown>): Handoff {
  return {
    id: String(r.id),
    eightySix: String(r.eighty_six ?? ''),
    runningLow: String(r.running_low ?? ''),
    leftToDo: String(r.left_to_do ?? ''),
    note: String(r.note ?? ''),
    initials: String(r.initials ?? ''),
    createdAt: String(r.created_at),
    userId: r.user_id ? String(r.user_id) : null,
  };
}

/** The venue's latest handoffs for this app, newest first. */
export async function listHandoffs(db: SupabaseClient, venueId: string, app: HandoffApp, limit = 10): Promise<Handoff[]> {
  const { data, error } = await db
    .from('shift_handoffs')
    .select('id, eighty_six, running_low, left_to_do, note, initials, created_at, user_id')
    .eq('venue_id', venueId)
    .eq('app', app)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

export async function postHandoff(db: SupabaseClient, venueId: string, userId: string, app: HandoffApp, h: NewHandoff): Promise<Handoff> {
  const { data, error } = await db
    .from('shift_handoffs')
    .insert({
      venue_id: venueId,
      user_id: userId,
      app,
      eighty_six: h.eightySix.trim().slice(0, HANDOFF_LIMITS.list),
      running_low: h.runningLow.trim().slice(0, HANDOFF_LIMITS.list),
      left_to_do: h.leftToDo.trim().slice(0, HANDOFF_LIMITS.list),
      note: h.note.trim().slice(0, HANDOFF_LIMITS.note),
      initials: h.initials.trim().slice(0, HANDOFF_LIMITS.initials),
    })
    .select('id, eighty_six, running_low, left_to_do, note, initials, created_at, user_id')
    .single();
  if (error) throw new Error(error.message);
  return fromRow(data as Record<string, unknown>);
}

export async function deleteHandoff(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('shift_handoffs').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
