/**
 * Talking into Mise, with the browser's own speech-to-text (Chrome, and Safari on iPhone; not Firefox).
 *
 * iPhone Safari decides how this works. Once it is listening in "keep listening" (continuous)
 * mode, it may never let go of the mic, even when told to stop, and then every later start hears
 * nothing. So:
 * - Every tap starts a new recognizer, right inside the tap (Safari only allows the mic then).
 *   Whatever came before is cut off and forgotten; nothing waits for it to say it has ended.
 * - On Apple devices each tap takes one stretch of speech, and Safari ends it by itself after a
 *   pause, which frees the mic. Elsewhere (Chrome, Android) it keeps listening through pauses
 *   until the chef taps stop.
 * - If the mic doesn't come on within a few seconds, it says so instead of sitting silent.
 */

export interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onnomatch?: (() => void) | null;
}
export type RecognitionClass = new () => Recognition;

export function speechRecognition(): RecognitionClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** iPhone or iPad (including an iPad asking for the desktop site): they have a keyboard dictation mic. */
export function isIPhoneOrIPad(ua: string, touchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** iPhone, iPad, or Safari on a Mac: every browser on an iPhone is Safari underneath. */
export function isAppleWebKit(ua: string, touchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  if (/Macintosh/.test(ua) && touchPoints > 1) return true; // iPad asking for the desktop site
  return /Safari\//.test(ua) && /AppleWebKit/.test(ua) && !/Chrome\/|Chromium|Edg\/|OPR\/|Android/.test(ua);
}

export type DictationProblem = 'blocked' | 'failed' | 'keeps-stopping' | 'no-mic';

export interface DictationEvents {
  /** The words of the current stretch of listening so far: settled, and still being heard. */
  words: (settled: string, pending: string) => void;
  /** A stretch ended and another starts (Chrome stops after a pause): keep what was heard. */
  pause: () => void;
  /** Listening is over. A problem says why, if it stopped by itself. */
  ended: (problem?: DictationProblem) => void;
  /** Every step, in plain words, for finding out what a phone's mic is doing (?micdebug=1). */
  debug?: (step: string) => void;
}

export interface DictationOptions {
  /** Keep listening through pauses until stop() (Chrome). Off on Apple devices. */
  continuous: boolean;
  /** How long to wait for any sign of the mic before saying it didn't come on. */
  noMicAfterMs?: number;
  /** After stop(), how long to wait for the last words before finishing anyway. */
  stopGraceMs?: number;
}

interface Take {
  r: Recognition;
  auto: boolean;
  startedAt: number;
  alive: boolean; // the recognizer said it started, heard audio, or gave a result
  heard: boolean; // it gave words
  error: string;
  timers: number[];
}

export class Dictation {
  private take: Take | null = null;
  /** Keep listening through pauses (continuous mode, until stop() or drop()). */
  private want = false;
  private quickEnds = 0;
  /** Bumped by every tap, stop and drop: a start that was waiting for the mic checks it's still wanted. */
  private tapId = 0;
  /** The last recognizer cut off, until it has let go of the mic. */
  private releasing: Promise<void> | null = null;
  private readonly noMicAfterMs: number;
  private readonly stopGraceMs: number;

  constructor(
    private readonly SR: RecognitionClass,
    private readonly ev: DictationEvents,
    private readonly opts: DictationOptions,
  ) {
    this.noMicAfterMs = opts.noMicAfterMs ?? 6000;
    this.stopGraceMs = opts.stopGraceMs ?? 1500;
  }

  private log(step: string) {
    this.ev.debug?.(step);
  }

  /** Call this right inside the tap. False if the browser wouldn't start listening. */
  start(): boolean {
    this.log(`tap: start (${this.opts.continuous ? 'keeps listening' : 'one stretch'})`);
    const released = this.cutOff() ?? this.releasing;
    const id = ++this.tapId;
    this.want = this.opts.continuous;
    this.quickEnds = 0;
    // Apple: start now, inside the tap, whatever the last one is doing (it won't let go anyway).
    if (!released || !this.opts.continuous) return this.begin(false);
    // Chrome: let the last one let go of the mic first (it doesn't need the tap to start).
    void released.then(() => {
      if (id !== this.tapId) return;
      if (!this.begin(false)) {
        this.want = false;
        this.ev.ended('failed');
      }
    });
    return true;
  }

  /** Stop listening, keeping the last words. Finishes even if the browser never says it ended. */
  stop(): void {
    this.log('tap: stop');
    this.tapId++;
    this.want = false;
    const t = this.take;
    if (!t) return;
    try {
      t.r.stop();
    } catch {
      // Already stopped.
    }
    t.timers.push(
      window.setTimeout(() => {
        if (this.take !== t) return;
        this.log('no end after stop: finishing anyway');
        this.cutOff();
        this.ev.ended();
      }, this.stopGraceMs),
    );
  }

  /** Stop at once and ignore anything more it hears (saved, cleared, or typed over). */
  drop(): void {
    this.log('drop');
    this.tapId++;
    this.want = false;
    this.cutOff();
  }

  /**
   * Forget the current recognizer: no more events from it count, and it is told to stop. Returns
   * when it has let go of the mic (or soon after, if it never says), or null if there was none.
   */
  private cutOff(): Promise<void> | null {
    const t = this.take;
    this.take = null;
    if (!t) return null;
    t.timers.forEach((x) => clearTimeout(x));
    const released: Promise<void> = new Promise<void>((resolve) => {
      t.r.onend = () => resolve();
      window.setTimeout(resolve, 800);
    }).then(() => {
      if (this.releasing === released) this.releasing = null;
    });
    this.releasing = released;
    t.r.onresult = null;
    t.r.onerror = null;
    t.r.onstart = null;
    t.r.onaudiostart = null;
    t.r.onspeechstart = null;
    t.r.onnomatch = null;
    try {
      if (t.r.abort) t.r.abort();
      else t.r.stop();
    } catch {
      // Already stopped.
    }
    return released;
  }

  private begin(auto: boolean): boolean {
    let r: Recognition;
    try {
      r = new this.SR();
    } catch (e) {
      this.log(`couldn't make a recognizer: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    r.continuous = this.opts.continuous;
    r.interimResults = true;
    r.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    const t: Take = { r, auto, startedAt: Date.now(), alive: false, heard: false, error: '', timers: [] };
    const mine = () => this.take === t;

    r.onstart = () => {
      this.log('started');
      if (mine()) t.alive = true;
    };
    r.onaudiostart = () => {
      this.log('hearing audio');
      if (mine()) t.alive = true;
    };
    r.onspeechstart = () => this.log('hearing speech');
    r.onnomatch = () => this.log('no match');
    r.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      this.log(`result: ${e.results.length} result(s), last ${last?.isFinal ? 'final' : 'pending'}, "${(last?.[0]?.transcript ?? '').slice(0, 40)}"`);
      if (!mine()) return;
      t.alive = true;
      // Every result of this stretch, each time: Chrome and Safari report them differently.
      let settled = '';
      let pending = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const text = (res?.[0]?.transcript ?? '').trim();
        if (!text) continue;
        if (res.isFinal) settled += (settled ? ' ' : '') + text;
        else pending += (pending ? ' ' : '') + text;
      }
      if (settled || pending) t.heard = true;
      this.ev.words(settled, pending);
    };
    r.onerror = (e) => {
      this.log(`error: ${e.error}`);
      if (mine()) t.error = e.error;
    };
    r.onend = () => {
      this.log('ended');
      if (mine()) this.ended(t);
    };

    this.take = t;
    try {
      r.start();
      this.log(`start() ok${auto ? ' (after a pause)' : ''}`);
    } catch (e) {
      this.log(`start() threw: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      this.take = null;
      return false;
    }
    // No sign of the mic at all: say so, rather than sit there looking like it's listening.
    t.timers.push(
      window.setTimeout(() => {
        if (!mine() || t.alive) return;
        this.log('no sign of the mic');
        this.want = false;
        this.cutOff();
        this.ev.ended(auto ? undefined : 'no-mic');
      }, this.noMicAfterMs),
    );
    return true;
  }

  private ended(t: Take) {
    t.timers.forEach((x) => clearTimeout(x));
    this.take = null;
    const err = t.error;
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      // After a pause, the browser may refuse to carry on without a tap: just stop, it isn't blocked.
      this.want = false;
      this.ev.ended(t.auto ? undefined : 'blocked');
      return;
    }
    if (this.want) {
      const quick = !t.heard && Date.now() - t.startedAt < 1500;
      this.quickEnds = quick ? this.quickEnds + 1 : 0;
      if (this.quickEnds >= 3) {
        this.want = false;
        this.ev.ended('keeps-stopping');
        return;
      }
      this.ev.pause();
      if (this.begin(true)) return;
      this.want = false;
      this.ev.ended();
      return;
    }
    const failed = err && err !== 'no-speech' && err !== 'aborted' && !t.heard;
    this.ev.ended(failed ? 'failed' : undefined);
  }
}
