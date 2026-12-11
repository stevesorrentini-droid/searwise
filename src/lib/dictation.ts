/**
 * Talking into Mise, with the browser's own speech-to-text (Chrome and Safari; not Firefox).
 *
 * iPhone Safari is the hard one, and decides how this works:
 * - The mic only turns on when start() is called right inside the tap. Nothing waits first.
 * - One recognizer is made for the page and used again for every take. Safari on iPhone can go
 *   deaf to a second recognizer made on the same page, which is why Mise once heard only the first note.
 * - A take that has been dropped (saved, cleared, typed over) is ignored if it reports anything late.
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
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onnomatch?: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
export type RecognitionClass = new () => Recognition;

export function speechRecognition(): RecognitionClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type DictationProblem = 'blocked' | 'failed' | 'keeps-stopping';

export interface DictationEvents {
  /** The words of the current stretch of listening so far: settled, and still being heard. */
  words: (settled: string, pending: string) => void;
  /** A stretch of listening ended and another starts (phones stop after a pause): keep what was heard. */
  pause: () => void;
  /** Listening is over. A problem says why, if it stopped by itself. */
  ended: (problem?: DictationProblem) => void;
  /** Every step, in plain words, for finding out what a phone's mic is doing (?micdebug=1). */
  debug?: (step: string) => void;
}

export class Dictation {
  private r: Recognition | null = null;
  /** Between start() and the recognizer saying it ended. */
  private running = false;
  /** Told to stop, and waiting for it to say it has. */
  private stopping = false;
  /** Whether what the recognizer hears goes anywhere (false after drop()). */
  private live = false;
  /** Keep listening through pauses until stop() or drop(). */
  private want = false;
  /** Tapped while the last take was still ending: start as soon as it has. */
  private startWhenEnded = false;
  /** This stretch was started by Mise after a pause, not by a tap. */
  private auto = false;
  private heard = false;
  private startedAt = 0;
  private quickEnds = 0;
  private lastError = '';

  constructor(
    private readonly SR: RecognitionClass,
    private readonly ev: DictationEvents,
  ) {}

  private recognizer(): Recognition {
    if (this.r) return this.r;
    const r = new this.SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    const log = (step: string) => this.ev.debug?.(step);
    r.onstart = () => log('started');
    r.onaudiostart = () => log('hearing audio');
    r.onspeechstart = () => log('hearing speech');
    r.onnomatch = () => log('no match');
    r.onresult = (e) => {
      log(`result: ${e.results.length} result(s), from ${e.resultIndex}, last ${e.results[e.results.length - 1]?.isFinal ? 'final' : 'pending'}, "${(e.results[e.results.length - 1]?.[0]?.transcript ?? '').slice(0, 40)}"${this.live ? '' : ' (ignored)'}`);
      if (!this.live) return;
      // Every result of this stretch, each time: Chrome and Safari report them differently.
      let settled = '';
      let pending = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const t = (res?.[0]?.transcript ?? '').trim();
        if (!t) continue;
        if (res.isFinal) settled += (settled ? ' ' : '') + t;
        else pending += (pending ? ' ' : '') + t;
      }
      if (settled || pending) this.heard = true;
      this.ev.words(settled, pending);
    };
    r.onerror = (e) => {
      log(`error: ${e.error}${(e as { message?: string }).message ? ` (${(e as { message?: string }).message})` : ''}`);
      this.lastError = e.error;
    };
    r.onend = () => {
      log('ended');
      this.onEnd();
    };
    log(`made a recognizer (${typeof this.SR === 'function' ? this.SR.name || 'unnamed' : '?'}), lang ${r.lang}`);
    this.r = r;
    return r;
  }

  /** Call this right inside the tap. False if the browser wouldn't start listening. */
  start(): boolean {
    this.ev.debug?.(`tap: start (running ${this.running}, stopping ${this.stopping})`);
    this.want = true;
    this.live = true;
    this.quickEnds = 0;
    if (this.running) {
      // The last take is still ending; cut it short and start right after.
      this.startWhenEnded = true;
      this.cut();
      return true;
    }
    return this.begin(false);
  }

  /** Stop listening, keeping the last words (they arrive, then `ended`). */
  stop(): void {
    this.ev.debug?.('tap: stop');
    this.want = false;
    this.startWhenEnded = false;
    if (!this.running) {
      if (this.live) this.finish();
      return;
    }
    if (this.stopping) return;
    this.stopping = true;
    try {
      this.r?.stop();
    } catch {
      this.stopping = false;
      this.cut();
    }
  }

  /** Stop at once and ignore anything more this take hears (saved, cleared, or typed over). */
  drop(): void {
    this.ev.debug?.('drop');
    this.want = false;
    this.live = false;
    this.startWhenEnded = false;
    if (this.running) this.cut();
  }

  private cut() {
    if (this.stopping) return;
    this.stopping = true;
    try {
      if (this.r?.abort) this.r.abort();
      else this.r?.stop();
    } catch {
      // Already stopped.
    }
  }

  private begin(auto: boolean): boolean {
    const r = this.recognizer();
    this.auto = auto;
    this.heard = false;
    this.lastError = '';
    this.startedAt = Date.now();
    try {
      r.start();
      this.ev.debug?.(`start() ok${auto ? ' (after a pause)' : ''}`);
      this.running = true;
      this.stopping = false;
      return true;
    } catch (e) {
      this.ev.debug?.(`start() threw: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      this.running = false;
      return false;
    }
  }

  private finish(problem?: DictationProblem) {
    this.live = false;
    this.want = false;
    this.ev.ended(problem);
  }

  private onEnd() {
    this.running = false;
    this.stopping = false;
    if (this.startWhenEnded) {
      this.startWhenEnded = false;
      if (!this.begin(false)) this.finish('failed');
      return;
    }
    if (!this.live) return;
    const err = this.lastError;
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      // After a pause, Safari may refuse to carry on without a tap: just stop, the mic isn't blocked.
      this.finish(this.auto ? undefined : 'blocked');
      return;
    }
    if (this.want) {
      const quick = !this.heard && Date.now() - this.startedAt < 1500;
      this.quickEnds = quick ? this.quickEnds + 1 : 0;
      if (this.quickEnds >= 3) {
        this.finish('keeps-stopping');
        return;
      }
      this.ev.pause();
      if (this.begin(true)) return;
      this.finish();
      return;
    }
    const failed = err && err !== 'no-speech' && err !== 'aborted' && !this.heard;
    this.finish(failed ? 'failed' : undefined);
  }
}
