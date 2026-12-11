'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';
import {
  cleanNotes,
  deleteNotes,
  insertNotes,
  listNotes,
  MAX_NOTE,
  MAX_NOTES,
  sortNotes,
  splitNotes,
  todoText,
  updateNote,
  type Note,
  type NoteKind,
} from '@/lib/notes';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';

/** The browser's speech-to-text, where it has one (Chrome and Safari; not Firefox). Same as Shakewise's count by voice. */
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type RecognitionClass = new () => Recognition;

function speechRecognition(): RecognitionClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscription = () => () => {};
const GUEST_NOTES = 'searwise:guest-notes';

function readGuest(): Note[] {
  try {
    return cleanNotes(JSON.parse(window.sessionStorage.getItem(GUEST_NOTES) ?? '[]'));
  } catch {
    return [];
  }
}

function writeGuest(notes: Note[]): void {
  try {
    if (notes.length) window.sessionStorage.setItem(GUEST_NOTES, JSON.stringify(notes));
    else window.sessionStorage.removeItem(GUEST_NOTES);
  } catch {
    // Storage blocked: kept until the page closes.
  }
}

type Filter = 'all' | NoteKind;
type Loaded = { key: string; notes: Note[]; error?: string };

/**
 * Mise: the chef's notepad. Tap the mic and talk ("order shallots, next note, halibut special with
 * brown butter"); each thing said becomes a note, sorted into to-dos and ideas. Free.
 */
export default function MiseView() {
  const { session, enabled, openSignIn } = useAuth();
  const { venue } = useVenue();
  const venueId = session ? (venue?.id ?? null) : null;
  const key = venueId ?? (session ? 'waiting' : 'guest');

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloads, setReloads] = useState(0);
  const [draft, setDraft] = useState('');
  const draftRef = useRef('');
  const [interim, setInterimState] = useState('');
  const interimRef = useRef('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const canListen = useSyncExternalStore(noSubscription, () => speechRecognition() !== null, () => false);
  const listen = useRef<{ r: Recognition; base: string; startedAt: number; heardAny: boolean } | null>(null);
  const wantListening = useRef(false);
  /** A dropped session that hasn't let go of the mic yet. Phones refuse a new one until it has. */
  const releasing = useRef<Promise<void> | null>(null);

  // The box's words, also kept in refs so a listening session always builds on the latest.
  function putDraft(v: string) {
    draftRef.current = v;
    setDraft(v);
  }
  function setInterim(v: string) {
    interimRef.current = v;
    setInterimState(v);
  }

  // Load: the tab's own notes when signed out; the venue's when signed in (moving any made as a guest).
  useEffect(() => {
    let cancelled = false;
    if (key === 'waiting') return;
    if (key === 'guest') {
      const notes = readGuest();
      queueMicrotask(() => !cancelled && setLoaded({ key, notes }));
      return () => {
        cancelled = true;
      };
    }
    const db = getSupabase();
    if (!db) return;
    (async () => {
      try {
        const guest = readGuest();
        if (guest.length) {
          await insertNotes(db, key, guest);
          writeGuest([]);
        }
        const notes = await listNotes(db, key);
        if (!cancelled) setLoaded({ key, notes });
      } catch (e) {
        if (!cancelled) setLoaded({ key, notes: [], error: e instanceof Error ? e.message : 'Try again.' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, reloads]);

  const notes = useMemo(() => (loaded?.key === key ? loaded.notes : []), [loaded, key]);
  const ready = loaded?.key === key;

  useEffect(() => {
    return () => {
      const s = listen.current;
      listen.current = null;
      wantListening.current = false;
      try {
        s?.r.abort?.();
      } catch {
        // Already stopped.
      }
    };
  }, []);

  /** Changes the list on screen, then saves it (to the tab, or to the venue). A failed save reloads. */
  const change = useCallback(
    async (next: Note[], save: () => Promise<void>) => {
      setError('');
      setLoaded({ key, notes: next });
      if (key === 'guest') {
        writeGuest(next);
        return;
      }
      try {
        await save();
      } catch {
        setError("Couldn't save that. Check your connection and try again.");
        setReloads((r) => r + 1);
      }
    },
    [key],
  );

  /** Words from this listening session, added after what was in the box when it started. */
  function joined(base: string, said: string): string {
    if (!said) return base;
    return base ? `${base}${/\s$/.test(base) ? '' : ' '}${said}` : said;
  }

  /**
   * Starts one listening session. Every handler checks it's still the current session, so a
   * stopped one that reports late (phones do) can't restart the mic or write into the box.
   * Each session rebuilds its words from all its results: Chrome and Safari report them differently.
   */
  function begin(base: string, restarts: number): boolean {
    const SR = speechRecognition();
    if (!SR) return false;
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || 'en-US';
    const s = { r, base, startedAt: Date.now(), heardAny: false };
    r.onresult = (e) => {
      if (listen.current !== s) return;
      let finals = '';
      let pending = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const t = (res[0]?.transcript ?? '').trim();
        if (!t) continue;
        if (res.isFinal) finals += (finals ? ' ' : '') + t;
        else pending += (pending ? ' ' : '') + t;
      }
      s.heardAny = true;
      putDraft(joined(s.base, finals));
      setInterim(pending);
    };
    r.onerror = (e) => {
      if (listen.current !== s) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wantListening.current = false;
        setMicError('The microphone is blocked for this site. Allow it in your browser settings, or tap the mic on your keyboard and talk into the box.');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        setMicError("Listening stopped. Tap the mic again, or use your keyboard's mic in the box.");
      }
    };
    r.onend = () => {
      if (listen.current !== s) return;
      // Keep the last words heard, even if they never became final.
      putDraft(joined(draftRef.current, interimRef.current));
      setInterim('');
      listen.current = null;
      // Phones stop listening after a pause: carry on in a new session until the chef taps stop,
      // unless the mic keeps ending at once (then say so instead of trying forever).
      const quick = !s.heardAny && Date.now() - s.startedAt < 1500;
      const next = quick ? restarts + 1 : 0;
      if (wantListening.current && next < 3 && begin(draftRef.current, next)) return;
      if (wantListening.current && next >= 3) setMicError("The mic keeps stopping. Tap it again, or use your keyboard's mic in the box.");
      wantListening.current = false;
      setListening(false);
    };
    listen.current = s;
    try {
      r.start();
      return true;
    } catch {
      listen.current = null;
      return false;
    }
  }

  /** Drops the current session at once (saving, typing, leaving): nothing more from it lands. */
  function abandon() {
    const s = listen.current;
    listen.current = null;
    wantListening.current = false;
    if (s) {
      s.r.onresult = null;
      s.r.onerror = null;
      const released = new Promise<void>((resolve) => {
        s.r.onend = () => resolve();
        // Some browsers never say; don't wait forever.
        window.setTimeout(resolve, 1500);
      });
      const tracked: Promise<void> = released.then(() => {
        if (releasing.current === tracked) releasing.current = null;
      });
      releasing.current = tracked;
      try {
        if (s.r.abort) s.r.abort();
        else s.r.stop();
      } catch {
        // Already stopped.
      }
    }
    setInterim('');
    setListening(false);
  }

  async function startListening() {
    abandon();
    setMicError('');
    wantListening.current = true;
    setListening(true);
    // Wait for the last session to let go of the mic, or this one gets refused.
    if (releasing.current) await releasing.current;
    if (!wantListening.current) return;
    if (begin(draftRef.current, 0)) {
      track('mise_listening', {});
    } else {
      wantListening.current = false;
      setListening(false);
      setMicError("Couldn't start listening. Use your keyboard's mic in the box instead.");
    }
  }

  /** The chef taps stop: the last words still arrive, then the session ends. */
  function stopListening() {
    wantListening.current = false;
    setListening(false);
    try {
      listen.current?.r.stop();
    } catch {
      abandon();
    }
  }

  async function save() {
    const said = `${draftRef.current} ${interimRef.current}`.trim();
    abandon();
    const parts = splitNotes(said);
    if (!parts.length) return;
    if (notes.length + parts.length > MAX_NOTES) {
      setError(`That's more than ${MAX_NOTES} notes. Clear the done ones first.`);
      return;
    }
    const now = Date.now();
    // A few milliseconds apart, so they stay in the order they were said.
    const fresh: Note[] = parts.map((p, i) => ({
      id: crypto.randomUUID(),
      text: p.text,
      kind: p.kind,
      done: false,
      createdAt: new Date(now + (parts.length - i)).toISOString(),
    }));
    putDraft('');
    setInterim('');
    track('mise_saved', { notes: fresh.length, todos: fresh.filter((n) => n.kind === 'todo').length, signed_in: key !== 'guest' });
    await change([...fresh, ...notes], async () => {
      await insertNotes(getSupabase()!, key, fresh);
    });
  }

  function patch(id: string, p: Partial<Pick<Note, 'text' | 'kind' | 'done'>>) {
    return change(
      notes.map((n) => (n.id === id ? { ...n, ...p } : n)),
      () => updateNote(getSupabase()!, id, p),
    );
  }

  function remove(ids: string[]) {
    const gone = new Set(ids);
    return change(
      notes.filter((n) => !gone.has(n.id)),
      () => deleteNotes(getSupabase()!, ids),
    );
  }

  async function copyTodos() {
    const text = todoText(notes);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy here. Select the list and copy it by hand.");
    }
  }

  const sorted = sortNotes(notes);
  const shown = sorted.filter((n) => filter === 'all' || n.kind === filter);
  const openTodos = notes.filter((n) => n.kind === 'todo' && !n.done).length;
  const ideas = notes.filter((n) => n.kind === 'idea').length;
  const doneIds = notes.filter((n) => n.done).map((n) => n.id);
  const heard = draft + (interim ? `${draft ? ' ' : ''}${interim}` : '');
  const canSave = heard.trim().length > 0;

  return (
    <section className="flex flex-col gap-5" data-testid="mise">
      <header className="flex flex-col gap-1">
        <h2 className="font-serif text-3xl text-cream">Mise</h2>
        <p className="text-sm text-muted">
          Your kitchen notepad. Tap the mic and talk: orders, things to fix, ideas for specials. Say &ldquo;next note&rdquo; to start a new one.
        </p>
      </header>

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4 sm:p-5">
        <div className="flex items-center gap-3">
          {canListen && (
            <button
              type="button"
              onClick={listening ? stopListening : () => void startListening()}
              aria-pressed={listening}
              data-testid="mise-mic"
              className={
                'flex min-h-14 min-w-14 items-center justify-center rounded-full text-ink transition-colors ' +
                (listening ? 'animate-pulse bg-cream' : 'bg-copper hover:bg-copper/90')
              }
              aria-label={listening ? 'Stop listening' : 'Start talking'}
            >
              <MicIcon />
            </button>
          )}
          <p className="text-sm text-muted" data-testid="mise-status">
            {listening ? 'Listening… tap to stop.' : canListen ? 'Tap the mic and talk, or type below.' : "Type below, or use your keyboard's mic."}
          </p>
        </div>
        {micError && (
          <p className="text-sm text-red-300" data-testid="mise-mic-error">
            {micError}
          </p>
        )}
        <label className="sr-only" htmlFor="mise-draft">
          Note
        </label>
        <textarea
          id="mise-draft"
          data-testid="mise-draft"
          rows={3}
          maxLength={MAX_NOTE * 5}
          value={heard}
          onChange={(e) => {
            // Typing while the mic is on: stop listening, so the two don't write over each other.
            if (listen.current) abandon();
            putDraft(e.target.value);
            setInterim('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void save();
            }
          }}
          placeholder="Order more shallots. Next note: halibut special with brown butter and capers."
          className="w-full rounded-md border border-line bg-raised px-3 py-2 text-cream placeholder:text-muted/60 focus:border-copper focus:outline-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave || !ready}
            data-testid="mise-save"
            className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-50"
          >
            Save to Mise
          </button>
          {canSave && (
            <button
              type="button"
              onClick={() => {
                abandon();
                putDraft('');
              }}
              className="min-h-11 px-2 text-sm text-muted underline"
            >
              Clear
            </button>
          )}
          <span className="text-xs text-muted/80">New line or &ldquo;next note&rdquo; = a new note. Things to do go on the to-do list; the rest are ideas.</span>
        </div>
      </div>

      {key === 'guest' && enabled && (
        <p className="rounded-md border border-line bg-panel px-4 py-3 text-sm text-muted" data-testid="mise-guest">
          Notes stay in this tab until you sign in.{' '}
          <button type="button" onClick={() => openSignIn('mise')} className="text-copper underline">
            Sign in
          </button>{' '}
          to keep them on every device, for each venue.
        </p>
      )}
      {(error || (ready && loaded?.error)) && (
        <p className="text-sm text-red-300" role="alert" data-testid="mise-error">
          {error || "Couldn't load your notes. Check your connection and reload."}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        {(
          [
            ['all', `All (${notes.length})`],
            ['todo', `To do (${openTodos})`],
            ['idea', `Ideas (${ideas})`],
          ] as const
        ).map(([f, label]) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            data-testid={`mise-filter-${f}`}
            className={
              'min-h-9 rounded-full border px-3 text-sm ' + (filter === f ? 'border-copper bg-copper/15 text-cream' : 'border-line text-muted hover:text-cream')
            }
          >
            {label}
          </button>
        ))}
        <span className="flex-1" />
        {openTodos > 0 && (
          <button type="button" onClick={() => void copyTodos()} className="min-h-9 text-sm text-copper underline" data-testid="mise-copy">
            {copied ? 'Copied' : 'Copy to-do list'}
          </button>
        )}
        {doneIds.length > 0 && (
          <button type="button" onClick={() => void remove(doneIds)} className="min-h-9 text-sm text-muted underline" data-testid="mise-clear-done">
            Clear done ({doneIds.length})
          </button>
        )}
      </div>

      {!ready && key !== 'guest' ? (
        <p className="text-sm text-muted">Loading your notes…</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted" data-testid="mise-empty">
          {notes.length === 0 ? 'Nothing here yet. Talk it out and it lands here.' : filter === 'todo' ? 'No to-dos. Nice.' : 'No ideas yet.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-panel" data-testid="mise-list">
          {shown.map((n) => (
            <li key={n.id} className="flex items-start gap-3 px-4 py-3" data-testid="mise-note" data-kind={n.kind} data-done={n.done}>
              {n.kind === 'todo' ? (
                <input
                  type="checkbox"
                  checked={n.done}
                  onChange={(e) => void patch(n.id, { done: e.target.checked })}
                  aria-label={`Done: ${n.text}`}
                  data-testid="mise-done"
                  className="mt-1 size-5 shrink-0 accent-copper"
                />
              ) : (
                <span aria-hidden className="mt-1 flex size-5 shrink-0 items-center justify-center text-brass">
                  ✦
                </span>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {editing?.id === n.id ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = editing.text.trim().slice(0, MAX_NOTE);
                      setEditing(null);
                      if (text && text !== n.text) void patch(n.id, { text });
                    }}
                  >
                    <textarea
                      autoFocus
                      rows={2}
                      value={editing.text}
                      maxLength={MAX_NOTE}
                      onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      aria-label="Edit note"
                      data-testid="mise-edit-text"
                      className="w-full rounded-md border border-line bg-raised px-2 py-1.5 text-sm text-cream focus:border-copper focus:outline-none"
                    />
                    <div className="flex gap-3 text-sm">
                      <button type="submit" className="text-copper underline" data-testid="mise-edit-save">
                        Save
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className="text-muted underline">
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className={'whitespace-pre-wrap break-words ' + (n.done ? 'text-muted line-through' : 'text-cream')} data-testid="mise-text">
                    {n.text}
                  </p>
                )}
                <div className="flex flex-wrap gap-3 text-xs text-muted">
                  <button
                    type="button"
                    onClick={() => void patch(n.id, { kind: n.kind === 'todo' ? 'idea' : 'todo', done: false })}
                    className="underline hover:text-cream"
                    data-testid="mise-kind"
                  >
                    {n.kind === 'todo' ? 'Make it an idea' : 'Make it a to-do'}
                  </button>
                  {editing?.id !== n.id && (
                    <button type="button" onClick={() => setEditing({ id: n.id, text: n.text })} className="underline hover:text-cream" data-testid="mise-edit">
                      Edit
                    </button>
                  )}
                  <button type="button" onClick={() => void remove([n.id])} className="underline hover:text-red-300" data-testid="mise-delete">
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}
