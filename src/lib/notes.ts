import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Mise: the chef's notepad. Talk (or type) and each thing said becomes a note, either something to
 * do ("order shallots", "call the fish guy") or an idea ("halibut special with brown butter").
 * Signed out, notes stay in this tab; signed in, they belong to the open venue
 * (supabase/007_food_notes.sql).
 */

export type NoteKind = 'todo' | 'idea';

export interface Note {
  id: string;
  text: string;
  kind: NoteKind;
  done: boolean;
  createdAt: string;
}

export const MAX_NOTE = 1000;
export const MAX_NOTES = 500;

/** Saying one of these starts a new note: "order shallots, next note, call Sysco". */
const NEXT_CUE = /\b(?:next note|new note|next one|another note|next item|new item)\b[\s,.:;!?-]*/gi;

/** A spoken or typed label at the start decides the kind, and is dropped from the text. */
const TODO_LABEL = /^(?:to[- ]?do|task|reminder|remind me to|remember to|don't forget to|dont forget to)\b[\s,.:;-]*/i;
const IDEA_LABEL = /^(?:idea|menu idea|dish idea|special idea|thought|note to self)\b[\s,.:;-]*/i;
const FILLER_START = /^(?:(?:and|also|so|okay|ok|um+|uh+|like|then|plus)\b[\s,.]*)+/i;

/** How a to-do usually starts in a kitchen. */
const TODO_START =
  /^(?:(?:i|we)\s+)?(?:need to|needs to|have to|has to|got to|gotta|must|should|make sure|order|reorder|call|text|email|buy|get|grab|pick up|prep|make|fix|clean|deep clean|check|ask|tell|book|schedule|send|pay|return|change|count|label|restock|sharpen|move|set up|reach out|follow up|update|print|post|train|hire|cancel|confirm|take out|thaw|pull|defrost|86|eighty[- ]six)\b/i;
const TODO_ANYWHERE = /\b(?:need to|needs to|have to|don't forget|dont forget|before (?:service|lunch|dinner|friday|the weekend)|by (?:tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|asap)\b/i;
const IDEA_START = /^(?:what if|maybe|try|trying|could|how about|i'm thinking|im thinking|thinking|special|a special|new dish|new special|for the menu)\b/i;

function tidy(text: string): string {
  const t = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,.;:!?-]+|[\s,;:-]+$/g, '')
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Running out of something is always a to-do. */
const STOCK = /\b(?:out of|ran out|running out|running low|low on|almost out|we're out|were out|86'?d|86ed|eighty[- ]?sixed|need more|needs more|short on)\b/i;
/** "Let's…", "we should…": a to-do if a kitchen task follows, otherwise an idea. */
const LETS = /^(?:let's|lets|let us|we should|we could|maybe we should|i want to|i'd like to|id like to)\s+/i;
const TASK_VERB =
  /^(?:order|reorder|call|text|email|buy|get|grab|pick up|prep|fix|clean|deep clean|check|ask|tell|book|schedule|send|pay|return|change|count|label|restock|sharpen|move|set up|reach out|follow up|update|print|post|train|hire|cancel|confirm|take out|thaw|pull|defrost)\b/i;
/** Words that make it about the food or the menu: an idea, unless it plainly says to do something. */
const IDEA_ANYWHERE = /\b(?:special|specials|menu|new dish|dish idea|recipe|pairing|plating|garnish|tasting|feature|flavor|flavour|twist|riff|seasonal|brunch|dessert|appetizer|app|side|sauce|idea)\b/i;

/** Is it something to do, or an idea? A guess the chef sees, and can flip with one tap, before saving. */
export function guessKind(text: string): NoteKind {
  const t = text.trim();
  if (IDEA_LABEL.test(t)) return 'idea';
  if (TODO_LABEL.test(t) || STOCK.test(t) || TODO_START.test(t)) return 'todo';
  if (IDEA_START.test(t)) return 'idea';
  const rest = t.replace(LETS, '');
  if (rest !== t) return TASK_VERB.test(rest) ? 'todo' : 'idea';
  if (IDEA_ANYWHERE.test(t)) return 'idea';
  if (TODO_ANYWHERE.test(t)) return 'todo';
  return 'idea';
}

/** One spoken or typed chunk -> the note's text and kind. */
export function readNote(chunk: string): { text: string; kind: NoteKind } | null {
  let t = chunk.trim().replace(FILLER_START, '');
  let kind: NoteKind | null = null;
  if (TODO_LABEL.test(t)) {
    kind = 'todo';
    t = t.replace(TODO_LABEL, '');
  } else if (IDEA_LABEL.test(t)) {
    kind = 'idea';
    t = t.replace(IDEA_LABEL, '');
  }
  t = t.replace(FILLER_START, '');
  const text = tidy(t).slice(0, MAX_NOTE);
  if (!text) return null;
  return { text, kind: kind ?? guessKind(text) };
}

/** What was said (or typed) -> separate notes: a new line or "next note" starts the next one. */
export function splitNotes(raw: string): { text: string; kind: NoteKind }[] {
  return raw
    .replace(NEXT_CUE, '\n')
    .split(/\n+/)
    .map(readNote)
    .filter((n): n is { text: string; kind: NoteKind } => n !== null);
}

/** Open to-dos first, then ideas, then what's done; newest first in each. */
export function sortNotes(notes: Note[]): Note[] {
  const rank = (n: Note) => (n.done ? 2 : n.kind === 'todo' ? 0 : 1);
  return [...notes].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
}

/** The open to-dos as a plain list, to paste into a text to the sous chef. */
export function todoText(notes: Note[]): string {
  return sortNotes(notes)
    .filter((n) => n.kind === 'todo' && !n.done)
    .map((n) => `- ${n.text}`)
    .join('\n');
}

export function cleanNotes(raw: unknown): Note[] {
  if (!Array.isArray(raw)) return [];
  const out: Note[] = [];
  for (const r of raw.slice(0, MAX_NOTES)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const text = typeof o.text === 'string' ? o.text.trim().slice(0, MAX_NOTE) : '';
    if (!text || typeof o.id !== 'string') continue;
    out.push({
      id: o.id,
      text,
      kind: o.kind === 'todo' ? 'todo' : 'idea',
      done: o.done === true,
      createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
    });
  }
  return out;
}

// ---------- Saved notes (signed in) ----------

const COLUMNS = 'id, body, kind, done, created_at';

function fromRow(row: Record<string, unknown>): Note {
  return {
    id: String(row.id),
    text: String(row.body ?? ''),
    kind: row.kind === 'todo' ? 'todo' : 'idea',
    done: row.done === true,
    createdAt: String(row.created_at ?? ''),
  };
}

export async function listNotes(db: SupabaseClient, venueId: string): Promise<Note[]> {
  const { data, error } = await db.from('food_notes').select(COLUMNS).eq('venue_id', venueId).order('created_at', { ascending: false }).limit(MAX_NOTES);
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

export async function insertNotes(db: SupabaseClient, venueId: string, notes: Note[]): Promise<Note[]> {
  if (!notes.length) return [];
  const { data, error } = await db
    .from('food_notes')
    .insert(notes.map((n) => ({ id: n.id, venue_id: venueId, body: n.text, kind: n.kind, done: n.done, created_at: n.createdAt })))
    .select(COLUMNS);
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

export async function updateNote(db: SupabaseClient, id: string, patch: Partial<Pick<Note, 'text' | 'kind' | 'done'>>): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.text !== undefined) row.body = patch.text.slice(0, MAX_NOTE);
  if (patch.kind !== undefined) row.kind = patch.kind;
  if (patch.done !== undefined) row.done = patch.done;
  const { error } = await db.from('food_notes').update(row).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteNotes(db: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await db.from('food_notes').delete().in('id', ids);
  if (error) throw new Error(error.message);
}
