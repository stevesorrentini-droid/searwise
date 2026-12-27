'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { deleteHandoff, handoffText, isEmpty, itemsOf, listHandoffs, postHandoff, type Handoff } from '@/lib/handoff';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import { useCanEdit, useVenue } from './VenueProvider';
import { inputClass } from './ui';

const APP = 'searwise';
const SEEN_KEY = `${APP}:handoff-seen`;
const BY_KEY = `${APP}:label-by`;
/** A handoff older than this is no longer "from last shift". */
const FRESH_MS = 36 * 60 * 60 * 1000;

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Fine without it.
  }
}

const EMPTY = { eightySix: '', runningLow: '', leftToDo: '', note: '' };

/**
 * Shift handoff, at the top: the last shift's note (86'd, running low, left to do) until you tap Got
 * it, and Write handoff for the next shift. Kept with the venue; signed in only.
 */
export default function HandoffCard() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const canEdit = useCanEdit();
  const venueId = session ? (venue?.id ?? null) : null;
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<{ venueId: string; latest: Handoff | null; seen: string; now: number } | null>(null);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [initials, setInitials] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId) return;
    let cancelled = false;
    listHandoffs(db, venueId, APP, 1)
      .then((list) => !cancelled && setLoaded({ venueId, latest: list[0] ?? null, seen: read(SEEN_KEY), now: Date.now() }))
      .catch(() => !cancelled && setLoaded({ venueId, latest: null, seen: '', now: Date.now() }));
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  if (!venueId || !userId || !loaded || loaded.venueId !== venueId) return null;
  const latest = loaded.latest;
  const fresh = latest && loaded.now - Date.parse(latest.createdAt) < FRESH_MS;
  const showLatest = latest && fresh && loaded.seen !== latest.id && latest.userId !== userId;

  function startWriting() {
    setWriting(true);
    setMessage('');
    if (!initials) setInitials(read(BY_KEY));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (isEmpty(draft)) return setError("Add what was 86'd, what's running low, what's left to do, or a note.");
    const db = getSupabase();
    if (!db || !venueId || !userId) return;
    setSaving(true);
    setError('');
    try {
      const saved = await postHandoff(db, venueId, userId, APP, { ...draft, initials });
      write(BY_KEY, initials.trim());
      setLoaded((l) => (l ? { ...l, latest: saved } : l));
      setDraft(EMPTY);
      setWriting(false);
      setMessage('Saved. The next shift sees it first.');
      track('handoff_written', { lines: itemsOf(draft.eightySix).length + itemsOf(draft.runningLow).length + itemsOf(draft.leftToDo).length });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the handoff. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function gotIt() {
    if (!latest) return;
    write(SEEN_KEY, latest.id);
    setLoaded((l) => (l ? { ...l, seen: latest.id } : l));
    track('handoff_seen', {});
  }

  async function copy() {
    if (!latest) return;
    try {
      await navigator.clipboard.writeText(handoffText(latest, venue?.name));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: nothing to do.
    }
  }

  async function remove() {
    const db = getSupabase();
    if (!db || !latest) return;
    await deleteHandoff(db, latest.id);
    setLoaded((l) => (l ? { ...l, latest: null } : l));
  }

  const section = (label: string, text: string, testId: string, tone = 'text-cream') => {
    const items = itemsOf(text);
    return items.length ? (
      <div data-testid={testId}>
        <span className="text-xs uppercase tracking-wider text-muted">{label}</span>
        <ul className={'mt-0.5 flex flex-wrap gap-1.5 text-sm ' + tone}>
          {items.map((i, n) => (
            <li key={n} className="rounded-md border border-line px-2 py-0.5">
              {i}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  };

  return (
    <section className={'flex flex-col gap-3 rounded-xl border bg-panel p-4 ' + (showLatest ? 'border-copper/60' : 'border-line')} aria-label="Shift handoff" data-testid="handoff">
      {showLatest && latest ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-serif text-2xl text-cream">From last shift</h2>
            <span className="text-sm text-muted" data-testid="handoff-from">
              {when(latest.createdAt)}
              {latest.initials ? ` · ${latest.initials}` : ''}
            </span>
          </div>
          {section("86'd", latest.eightySix, 'handoff-86', 'text-bad')}
          {section('Running low', latest.runningLow, 'handoff-low')}
          {section('Left to do', latest.leftToDo, 'handoff-todo')}
          {latest.note.trim() && (
            <p className="whitespace-pre-line text-sm text-cream" data-testid="handoff-note">
              {latest.note.trim()}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={gotIt} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink" data-testid="handoff-got-it">
              Got it
            </button>
            <button type="button" onClick={() => void copy()} className="min-h-11 rounded-md border border-line px-3 text-sm text-cream hover:border-copper" data-testid="handoff-copy">
              {copied ? 'Copied' : 'Copy'}
            </button>
            {(canEdit || latest.userId === userId) && (
              <button type="button" onClick={() => void remove()} className="min-h-11 px-2 text-sm text-muted underline" data-testid="handoff-remove">
                Remove
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted" data-testid="handoff-status">
            {message ||
              (latest && fresh
                ? `Last handoff ${when(latest.createdAt)}${latest.initials ? ` by ${latest.initials}` : ''}.`
                : 'End of shift? Leave the next one a handoff.')}
          </p>
          {!writing && (
            <button type="button" onClick={startWriting} className="min-h-11 rounded-md border border-copper/60 px-3 text-sm text-copper hover:bg-copper/10" data-testid="handoff-write">
              Write handoff
            </button>
          )}
        </div>
      )}
      {showLatest && !writing && (
        <button type="button" onClick={startWriting} className="min-h-10 self-start text-sm text-muted underline" data-testid="handoff-write">
          Write your own handoff
        </button>
      )}
      {writing && (
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3 border-t border-line pt-3" data-testid="handoff-form">
          <p className="text-xs text-muted">One per line, or separate with commas. The next shift sees it when they open Searwise.</p>
          {(
            [
              ['eightySix', "86'd", 'Short rib, oysters'],
              ['runningLow', 'Running low', 'Heavy cream, fryer oil'],
              ['leftToDo', 'Left to do', 'Pull chicken for brunch'],
            ] as const
          ).map(([key, label, placeholder]) => (
            <label key={key} className="flex flex-col gap-1 text-xs text-muted">
              {label}
              <textarea
                className={inputClass + ' min-h-16 py-2'}
                rows={2}
                maxLength={1000}
                placeholder={placeholder}
                value={draft[key]}
                onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                data-testid={`handoff-${key}`}
              />
            </label>
          ))}
          <label className="flex flex-col gap-1 text-xs text-muted">
            Note
            <textarea className={inputClass + ' min-h-16 py-2'} rows={2} maxLength={2000} placeholder="Walk-in door sticks, maintenance called" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} data-testid="handoff-note-input" />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex w-28 flex-col gap-1 text-xs text-muted">
              Your initials
              <input className={inputClass} maxLength={12} value={initials} onChange={(e) => setInitials(e.target.value)} data-testid="handoff-initials" />
            </label>
            <button type="submit" disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="handoff-save">
              {saving ? 'Saving…' : 'Save handoff'}
            </button>
            <button type="button" onClick={() => setWriting(false)} className="min-h-11 px-2 text-sm text-muted underline" data-testid="handoff-cancel">
              Cancel
            </button>
          </div>
          {error && (
            <p className="text-sm text-bad" role="alert" data-testid="handoff-error">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
