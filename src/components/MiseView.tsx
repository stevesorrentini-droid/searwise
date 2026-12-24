'use client';

import PrepLabels from './PrepLabels';
import PrepList from './PrepList';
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
import { Dictation, isAppleWebKit, isIPhoneOrIPad, speechRecognition, type DictationProblem } from '@/lib/dictation';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';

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
  // On iPhone (and Safari) each tap takes one stretch of speech; elsewhere it listens until stopped.
  const apple = useSyncExternalStore(noSubscription, () => isAppleWebKit(navigator.userAgent, navigator.maxTouchPoints), () => false);
  // iPhone and iPad: Safari's speech-to-text stops turning speech into words after the first use,
  // on and off (seen in the mic check on Steven's iPhone). The keyboard's own dictation mic never
  // does, so there the mic button opens the keyboard on the box instead.
  const keyboardMic = useSyncExternalStore(noSubscription, () => isIPhoneOrIPad(navigator.userAgent, navigator.maxTouchPoints), () => false);
  const [keyboardHint, setKeyboardHint] = useState(false);
  /** Notes the chef switched in the preview (to-do <-> idea) before saving, by their text. */
  const [switched, setSwitched] = useState<Record<string, NoteKind>>({});
  const draftBox = useRef<HTMLTextAreaElement | null>(null);
  // ?micdebug=1: show every step the mic goes through, and send it to the server logs (test links only).
  const micDebug = useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).has('micdebug'),
    () => false,
  );
  const [debugLines, setDebugLines] = useState<string[]>([]);
  const debugStart = useRef(0);
  function debug(step: string) {
    if (!micDebug) return;
    if (!debugStart.current) debugStart.current = Date.now();
    const line = `${((Date.now() - debugStart.current) / 1000).toFixed(2)}s ${step}`;
    setDebugLines((l) => [...l.slice(-39), line]);
    try {
      navigator.sendBeacon('/api/mise/debug', JSON.stringify({ line, ua: navigator.userAgent }));
    } catch {
      // Best effort.
    }
  }

  /** One for the page, used for every take (see lib/dictation.ts). */
  const dictation = useRef<Dictation | null>(null);
  /** What was in the box when this stretch of listening started; new words go after it. */
  const base = useRef('');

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

  useEffect(() => () => dictation.current?.drop(), []);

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

  function joined(before: string, said: string): string {
    if (!said) return before;
    return before ? `${before}${/\s$/.test(before) ? '' : ' '}${said}` : said;
  }

  /** Keep what this stretch heard, settled or not, as the start of the next. */
  function keepHeard() {
    base.current = joined(draftRef.current, interimRef.current);
    putDraft(base.current);
    setInterim('');
  }

  function dictator(): Dictation | null {
    if (dictation.current) return dictation.current;
    const SR = speechRecognition();
    if (!SR) return null;
    const appleDevice = isAppleWebKit(navigator.userAgent, navigator.maxTouchPoints);
    dictation.current = new Dictation(SR, {
      words: (settled, pending) => {
        putDraft(joined(base.current, settled));
        setInterim(pending);
      },
      pause: keepHeard,
      debug,
      ended: (problem?: DictationProblem) => {
        keepHeard();
        setListening(false);
        if (problem) track('mise_mic_problem', { problem });
        const appleTip = appleDevice ? ' On iPhone, check Settings → General → Keyboard → Enable Dictation is on, and allow the microphone for this site.' : '';
        if (problem === 'blocked') {
          setMicError(`The microphone isn't allowed here.${appleTip || ' Allow it in your browser settings.'} Or tap the box and use the mic on your keyboard.`);
        } else if (problem === 'no-mic') {
          setMicError(`The mic didn't come on.${appleTip} Or tap the box and use the mic on your keyboard.`);
        } else if (problem) {
          setMicError("The mic stopped. Tap it again, or tap the box and use the mic on your keyboard.");
        }
      },
    }, { continuous: !appleDevice });
    return dictation.current;
  }

  /** iPhone: open the keyboard on the box (focus only opens it inside a tap), for its dictation mic. */
  function openKeyboardMic() {
    const box = draftBox.current;
    if (!box) return;
    box.focus();
    const end = box.value.length;
    box.setSelectionRange(end, end);
    setKeyboardHint(true);
    debug('tap: keyboard mic');
    track('mise_keyboard_mic', {});
  }

  /** Runs right inside the tap: Safari only turns the mic on then. */
  function startListening() {
    const d = dictator();
    if (!d) {
      debug('tap: no speech recognition in this browser');
      return;
    }
    setMicError('');
    base.current = draftRef.current;
    if (d.start()) {
      setListening(true);
      track('mise_listening', {});
    } else {
      setMicError("Couldn't start listening. Use your keyboard's mic in the box instead.");
    }
  }

  function stopListening() {
    dictation.current?.stop();
    setListening(false);
  }

  /** Stop at once, ignoring anything more it hears (saving, clearing, typing over). */
  function abandon() {
    dictation.current?.drop();
    setInterim('');
    setListening(false);
  }

  async function save() {
    const said = `${draftRef.current} ${interimRef.current}`.trim();
    abandon();
    const parts = splitNotes(said).map((p) => ({ ...p, kind: switched[p.text] ?? p.kind }));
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
    setSwitched({});
    setInterim('');
    track('mise_saved', { notes: fresh.length, todos: fresh.filter((n) => n.kind === 'todo').length, signed_in: key !== 'guest' });
    await change([...fresh, ...notes], async () => {
      await insertNotes(getSupabase()!, key, fresh);
    });
  }

  /** To-dos added from elsewhere on the tab (the prep list), newest first like saved notes. */
  async function addTodos(texts: string[]) {
    if (!texts.length) return;
    if (notes.length + texts.length > MAX_NOTES) {
      setError(`That's more than ${MAX_NOTES} notes. Clear the done ones first.`);
      return;
    }
    const now = Date.now();
    const fresh: Note[] = texts.map((text, i) => ({ id: crypto.randomUUID(), text, kind: 'todo', done: false, createdAt: new Date(now + (texts.length - i)).toISOString() }));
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
  // What Save will make, as it's said or typed: each note, and whether it's a to-do or an idea.
  const preview = splitNotes(heard).map((p) => ({ ...p, kind: switched[p.text] ?? p.kind }));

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
          {(canListen || keyboardMic) && (
            <button
              type="button"
              onClick={keyboardMic ? openKeyboardMic : listening ? stopListening : startListening}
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
            {keyboardMic
              ? keyboardHint
                ? 'Now tap 🎤 on your keyboard and talk. Say “next note” to start a new one.'
                : 'Tap the mic, then 🎤 on your keyboard, and talk. Or type below.'
              : listening
              ? apple
                ? 'Listening… it stops when you pause. Tap the mic again to add more.'
                : 'Listening… tap to stop.'
              : canListen
                ? 'Tap the mic and talk, or type below.'
                : "Type below, or use your keyboard's mic."}
          </p>
        </div>
        {micError && (
          <p className="text-sm text-red-300" data-testid="mise-mic-error">
            {micError}
          </p>
        )}
        {micDebug && (
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-ink p-2 text-[11px] leading-snug text-muted" data-testid="mise-debug">
            {`Mic check · ${canListen ? 'speech-to-text found' : 'no speech-to-text'}\n${debugLines.join('\n') || 'Tap the mic.'}`}
          </pre>
        )}
        <label className="sr-only" htmlFor="mise-draft">
          Note
        </label>
        <textarea
          ref={draftBox}
          onBlur={() => setKeyboardHint(false)}
          id="mise-draft"
          data-testid="mise-draft"
          rows={3}
          maxLength={MAX_NOTE * 5}
          value={heard}
          onChange={(e) => {
            // Typing while the mic is on: stop listening, so the two don't write over each other.
            if (listening) abandon();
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
        {preview.length > 0 && (
          <div className="flex flex-col gap-1.5" data-testid="mise-preview">
            <p className="text-xs text-muted">Saves as · tap a label to switch it</p>
            <ul className="flex flex-col gap-1.5">
              {preview.map((p, i) => (
                <li key={`${i}-${p.text}`} className="flex items-start gap-2 text-sm" data-testid="mise-preview-note" data-kind={p.kind}>
                  <button
                    type="button"
                    // Keep the keyboard (and its dictation) open while switching.
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setSwitched((sw) => ({ ...sw, [p.text]: p.kind === 'todo' ? 'idea' : 'todo' }))}
                    aria-label={p.kind === 'todo' ? `To do: ${p.text}. Tap to make it an idea.` : `Idea: ${p.text}. Tap to make it a to-do.`}
                    data-testid="mise-preview-kind"
                    className={
                      'min-h-8 shrink-0 rounded-full border px-2.5 text-xs font-medium ' +
                      (p.kind === 'todo' ? 'border-copper bg-copper/15 text-copper' : 'border-cream/40 bg-cream/5 text-cream')
                    }
                  >
                    {p.kind === 'todo' ? '☐ To do' : '✦ Idea'}
                  </button>
                  <span className="min-w-0 break-words pt-1 text-cream/90">{p.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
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
          <span className="text-xs text-muted/80">
            New line or &ldquo;next note&rdquo; = a new note. Start with &ldquo;to do&rdquo; or &ldquo;idea&rdquo; to decide, or tap its label.
          </span>
        </div>
      </div>

      <PrepList venueId={venueId} onAdd={addTodos} todos={notes.filter((n) => n.kind === 'todo' && !n.done).map((n) => n.text)} />

      {key === 'guest' && enabled && (
        <p className="rounded-md border border-line bg-panel px-4 py-3 text-sm text-muted" data-testid="mise-guest">
          Notes stay in this tab until you sign in.{' '}
          <button type="button" onClick={() => openSignIn('mise')} className="inline-block min-h-6 py-0.5 text-copper underline">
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
                <span aria-hidden className="mt-1 flex size-5 shrink-0 items-center justify-center text-cream/70">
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

      <PrepLabels />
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
