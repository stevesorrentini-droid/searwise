'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { Dictation, isAppleWebKit, isIPhoneOrIPad, speechRecognition, type DictationProblem } from '@/lib/dictation';
import { amountLabel, cleanVoiceRead, voiceTotals, type VoiceItem, type VoiceLine, type VoiceTotal } from '@/lib/voice-count';
import { useAuth } from './AuthProvider';
import SearLoader from './SearLoader';

const noSubscription = () => () => {};

type Step = { kind: 'idle'; error?: string; filled?: number } | { kind: 'reading' } | { kind: 'review'; lines: VoiceLine[] };

const field = 'rounded-md border border-line bg-raised px-2 py-1.5 text-base text-cream focus:border-copper focus:outline-none sm:text-sm';

/**
 * Count by voice: tap the mic, walk the walk-in and say each item and how much ("chicken thighs,
 * three cases and ten pounds"). The words show as they're heard and can be fixed by hand. Then the
 * AI matches each item to the ingredients, and nothing goes onto the count until it's checked.
 * On iPhone the mic opens the keyboard's own dictation (Safari's speech-to-text stops after one use).
 */
export default function VoiceCount({
  items,
  venueId,
  onApply,
  readLocally,
}: {
  items: VoiceItem[];
  venueId: string | null;
  onApply: (totals: VoiceTotal[]) => void;
  /** Tests and demos read the count right here instead of asking the server. */
  readLocally?: (transcript: string) => VoiceLine[];
}) {
  const { session } = useAuth();
  const [transcript, setTranscriptState] = useState('');
  const transcriptRef = useRef('');
  const [interim, setInterimState] = useState('');
  const interimRef = useRef('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState('');
  const [keyboardHint, setKeyboardHint] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const canListen = useSyncExternalStore(noSubscription, () => speechRecognition() !== null, () => false);
  const keyboardMic = useSyncExternalStore(noSubscription, () => isIPhoneOrIPad(navigator.userAgent, navigator.maxTouchPoints), () => false);
  const dictation = useRef<Dictation | null>(null);
  const base = useRef('');
  const box = useRef<HTMLTextAreaElement | null>(null);
  const byId = new Map(items.map((i) => [i.id, i]));

  useEffect(() => () => dictation.current?.drop(), []);

  function setTranscript(v: string) {
    transcriptRef.current = v;
    setTranscriptState(v);
  }
  function setInterim(v: string) {
    interimRef.current = v;
    setInterimState(v);
  }
  const joined = (before: string, said: string) => (!said ? before : before ? `${before}${/\s$/.test(before) ? '' : ' '}${said}` : said);
  function keepHeard() {
    base.current = joined(transcriptRef.current, interimRef.current);
    setTranscript(base.current);
    setInterim('');
  }

  function dictator(): Dictation | null {
    if (dictation.current) return dictation.current;
    const SR = speechRecognition();
    if (!SR) return null;
    const apple = isAppleWebKit(navigator.userAgent, navigator.maxTouchPoints);
    dictation.current = new Dictation(
      SR,
      {
        words: (settled, pending) => {
          setTranscript(joined(base.current, settled));
          setInterim(pending);
        },
        pause: keepHeard,
        ended: (problem?: DictationProblem) => {
          keepHeard();
          setListening(false);
          if (problem === 'blocked') setMicError("The microphone isn't allowed here. Allow it in your browser settings, or tap the box and use the mic on your keyboard.");
          else if (problem === 'no-mic') setMicError("The mic didn't come on. Tap the box and use the mic on your keyboard instead.");
          else if (problem) setMicError('The mic stopped. Tap it again, or tap the box and use the mic on your keyboard.');
        },
      },
      { continuous: !apple },
    );
    return dictation.current;
  }

  /** Runs inside the tap: browsers only turn the mic on then. */
  function start() {
    setMicError('');
    if (keyboardMic) {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      setKeyboardHint(true);
      track('voice_count_listening', { keyboard: true });
      return;
    }
    const d = dictator();
    if (!d) return;
    base.current = transcriptRef.current;
    if (d.start()) {
      setListening(true);
      track('voice_count_listening', { keyboard: false });
    } else {
      setMicError("Couldn't start listening. Use your keyboard's mic in the box instead.");
    }
  }

  function stop() {
    dictation.current?.stop();
    setListening(false);
  }

  function abandon() {
    dictation.current?.drop();
    setInterim('');
    setListening(false);
  }

  async function read() {
    const text = `${transcriptRef.current} ${interimRef.current}`.trim();
    abandon();
    setTranscript(text);
    if (!text) {
      setStep({ kind: 'idle', error: 'Say or type the count first.' });
      return;
    }
    const noneHeard = 'No items heard. Say each item and how much, like “chicken thighs, three cases and ten pounds”.';
    if (readLocally) {
      const lines = readLocally(text);
      if (lines.length === 0) setStep({ kind: 'idle', error: noneHeard });
      else {
        setStep({ kind: 'review', lines });
        track('voice_count_read', { lines: lines.length, matched: lines.filter((l) => l.itemId).length, seconds: 0 });
      }
      return;
    }
    setStep({ kind: 'reading' });
    const started = Date.now();
    try {
      const res = await fetch('/api/inventory/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({ transcript: text, venue: venueId }),
      });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that count. Try again.");
      // Checked again here against the count's own items.
      const lines = cleanVoiceRead({ lines: (body.lines ?? []).map(fromServer) }, items);
      if (lines.length === 0) throw new Error(noneHeard);
      setStep({ kind: 'review', lines });
      track('voice_count_read', { lines: lines.length, matched: lines.filter((l) => l.itemId).length, seconds: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so the count wasn’t read. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  function apply() {
    if (step.kind !== 'review') return;
    const totals = voiceTotals(step.lines, items);
    onApply(totals);
    track('voice_count_applied', { items: totals.length });
    setTranscript('');
    setKeyboardHint(false);
    setStep({ kind: 'idle', filled: totals.length });
  }

  if (step.kind === 'review') {
    const totals = voiceTotals(step.lines, items);
    const unmatched = step.lines.filter((l) => !l.itemId).length;
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-copper/60 bg-panel p-4" data-testid="voice-review">
        <p className="text-sm text-cream" data-testid="voice-review-summary">
          Heard {step.lines.length} item{step.lines.length === 1 ? '' : 's'}
          {unmatched > 0 ? `, ${unmatched} not matched to your ingredients` : ''}. Check each one; anything left as “Not on my list” is skipped.
        </p>
        <ul className="flex flex-col gap-2">
          {step.lines.map((l, i) => {
            const item = l.itemId ? (byId.get(l.itemId) ?? null) : null;
            return (
              <li key={l.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center" data-testid="voice-review-line">
                <div className="min-w-0">
                  <p className="text-sm text-cream" data-testid="voice-review-heard">
                    “{l.heard}”
                  </p>
                  <p className="text-xs text-muted" data-testid="voice-review-amount">
                    {amountLabel(item, l.full, l.loose)}
                  </p>
                  {l.note && <p className="text-xs text-copper">Check: {l.note}</p>}
                </div>
                <select
                  className={field + ' min-h-11 w-full min-w-0'}
                  value={l.itemId ?? ''}
                  onChange={(e) => setStep({ kind: 'review', lines: step.lines.map((x) => (x.id === l.id ? { ...x, itemId: e.target.value || null } : x)) })}
                  aria-label={`Heard ${i + 1} is`}
                  data-testid="voice-review-match"
                >
                  <option value="">Not on my list</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
        {totals.length > 0 && (
          <p className="text-xs text-muted" data-testid="voice-review-totals">
            {totals
              .map((t) => {
                const it = byId.get(t.itemId) as VoiceItem;
                return `${it.name}: ${amountLabel(it, t.full, t.loose)}${t.times > 1 ? ` (said ${t.times} times, added up)` : ''}`;
              })
              .join(' · ')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={apply}
            disabled={totals.length === 0}
            className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="voice-review-apply"
          >
            Fill in {totals.length} item{totals.length === 1 ? '' : 's'}
          </button>
          <button type="button" onClick={() => setStep({ kind: 'idle' })} className="min-h-11 text-sm text-muted hover:text-cream" data-testid="voice-review-back">
            Back
          </button>
          <p className="text-xs text-muted">This replaces the count for these items. Fix any on the sheet below.</p>
        </div>
      </div>
    );
  }

  const reading = step.kind === 'reading';
  const shown = transcript + (interim ? `${transcript ? ' ' : ''}${interim}` : '');
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-copper/60 bg-panel p-4" data-testid="voice-count">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-cream">Count by voice</p>
        <p className="text-xs text-muted">Say each item and how much. Words show as you talk.</p>
      </div>
      {(canListen || keyboardMic) && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={listening ? stop : start}
            disabled={reading}
            className={
              listening
                ? 'flex min-h-11 items-center gap-2 rounded-full bg-bad px-5 text-sm font-medium text-cream'
                : 'flex min-h-11 items-center gap-2 rounded-full bg-copper px-5 text-sm font-medium text-ink disabled:opacity-60'
            }
            aria-pressed={listening}
            data-testid="voice-mic"
          >
            <span aria-hidden className={'inline-block h-2.5 w-2.5 rounded-full ' + (listening ? 'animate-pulse bg-cream' : 'bg-ink')} />
            {listening ? 'Listening… tap to stop' : shown ? 'Keep counting' : 'Start counting'}
          </button>
          {shown && !listening && (
            <button type="button" onClick={() => setTranscript('')} className="min-h-11 text-sm text-muted hover:text-cream" data-testid="voice-clear">
              Clear
            </button>
          )}
        </div>
      )}
      {keyboardHint && (
        <p className="text-sm text-copper" data-testid="voice-keyboard-hint">
          Now tap 🎤 on your keyboard and talk. Tap it again when you&apos;re done.
        </p>
      )}
      <textarea
        ref={box}
        // 16px at every width: smaller and iPhone zooms in when the box is tapped (sideways counts as a wide screen).
        className={field.replace(' sm:text-sm', '') + ' min-h-28 w-full'}
        value={shown}
        onChange={(e) => {
          setInterim('');
          setTranscript(e.target.value);
        }}
        readOnly={listening}
        placeholder="Chicken thighs, three cases and ten pounds. Heavy cream two. Romaine, half a case. Eggs, one case and a dozen."
        aria-label="What you counted"
        data-testid="voice-transcript"
      />
      {!canListen && !keyboardMic && (
        <p className="text-xs text-muted" data-testid="voice-no-mic">
          This browser can&apos;t listen here: tap the mic on your keyboard and talk into the box, or type it.
        </p>
      )}
      {micError && (
        <p className="text-sm text-bad" role="alert" data-testid="voice-mic-error">
          {micError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void read()}
          disabled={reading || !shown.trim()}
          className="min-h-11 rounded-md border border-copper px-4 text-sm font-medium text-copper hover:bg-copper/10 disabled:opacity-50"
          data-testid="voice-read"
        >
          {reading ? 'Matching to your ingredients…' : 'Fill in my count'}
        </button>
        {reading && <SearLoader size="sm" label="Matching what you said to your ingredients…" testId="voice-reading" />}
        {step.kind === 'idle' && step.filled !== undefined && (
          <p className="text-sm text-good" role="status" data-testid="voice-filled">
            Filled in {step.filled} item{step.filled === 1 ? '' : 's'}. Check them below, then save.
          </p>
        )}
        {step.kind === 'idle' && step.error && (
          <p className="text-sm text-bad" role="alert" data-testid="voice-error">
            {step.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** The server sends checked lines ({heard, itemId, full, loose, note}); put them back in the AI's shape to check again. */
function fromServer(l: unknown) {
  const x = (l ?? {}) as Record<string, unknown>;
  return { heard: x.heard, match: x.itemId ?? '', full: x.full, loose: x.loose, loose_unit: null, note: x.note };
}
