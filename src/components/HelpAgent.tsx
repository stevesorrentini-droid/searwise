'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { track } from '@/lib/analytics';
import { AGENT_NAME, faqById, matchFaq, MAX_QUESTION, STARTER_QUESTIONS, type HelpMessage } from '@/lib/help';
import { useAuth } from './AuthProvider';

interface Shown extends HelpMessage {
  /** Answered from the list (no AI), so it can offer to ask the AI instead. */
  fromList?: boolean;
  /** The question it answered, for "ask another way". */
  question?: string;
  error?: boolean;
}

/** Where the person is, so an answer can start from there: the open tab (the server only accepts known names). */
function currentPlace(): string | null {
  return document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() || null;
}

/**
 * Expo, the help assistant in the corner (Shakewise's Barback, for the kitchen). Common questions are answered on the spot from a
 * list (no AI, nothing sent). Anything else is sent, signed in, to a small model for a short answer.
 */
export default function HelpAgent() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Shown[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function askAi(question: string, before: Shown[]) {
    setBusy(true);
    try {
      const res = await fetch('/api/help', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({
          question,
          history: before.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t })),
          place: currentPlace(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (!res.ok || !body.answer) throw new Error(body.error ?? `${AGENT_NAME} couldn't answer just now. Try again in a minute.`);
      track('help_answered', { source: 'ai' });
      setMessages((m) => [...m, { role: 'assistant', text: body.answer as string }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: err instanceof Error ? err.message : 'Try again in a minute.', error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function ask(raw: string, opts: { aiOnly?: boolean } = {}) {
    const question = raw.trim().slice(0, MAX_QUESTION);
    if (!question || busy) return;
    const before = messages;
    const withQuestion: Shown[] = [...before, { role: 'user', text: question }];
    setMessages(withQuestion);
    setText('');
    const faq = opts.aiOnly ? null : matchFaq(question);
    if (faq) {
      track('help_asked', { source: 'list', topic: faq.id });
      setMessages([...withQuestion, { role: 'assistant', text: faq.a, fromList: true, question }]);
      return;
    }
    track('help_asked', { source: session ? 'ai' : 'signed_out' });
    if (!session) {
      setMessages([
        ...withQuestion,
        {
          role: 'assistant',
          text: `I can answer the common questions below without an account. Sign in at the top of the page and I can answer anything about Searwise.`,
        },
      ]);
      return;
    }
    void askAi(question, before);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(text);
  }

  const starters = STARTER_QUESTIONS.map(faqById).filter((f): f is NonNullable<typeof f> => f !== null);
  const asked = new Set(messages.filter((m) => m.role === 'user').map((m) => m.text));

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            track('help_opened', { signed_in: Boolean(session) });
          }}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-copper/60 bg-panel px-4 py-2.5 text-sm text-cream shadow-lg shadow-black/40 hover:border-copper"
          aria-label={`Ask ${AGENT_NAME}, the Searwise helper`}
          data-testid="help-open"
        >
          <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-copper text-[11px] font-semibold text-ink">
            ?
          </span>
          Ask {AGENT_NAME}
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={`${AGENT_NAME}, Searwise help`}
          className="fixed inset-x-2 bottom-2 z-40 flex max-h-[80vh] flex-col rounded-2xl border border-line bg-ink shadow-2xl shadow-black/60 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[380px]"
          data-testid="help-panel"
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <p className="font-serif text-xl text-cream">{AGENT_NAME}</p>
              <p className="text-xs text-muted">Quick answers about using Searwise</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md px-2 py-1 text-muted hover:text-cream"
              aria-label={`Close ${AGENT_NAME}`}
              data-testid="help-close"
            >
              ✕
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 text-sm" data-testid="help-messages">
            <p className="rounded-xl bg-panel px-3 py-2 text-cream">
              Hi, I&apos;m {AGENT_NAME}. Ask me how to do anything in Searwise, or pick a question.
            </p>
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-1'}>
                <p
                  className={
                    'max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 ' +
                    (m.role === 'user' ? 'bg-copper/20 text-cream' : m.error ? 'bg-panel text-bad' : 'bg-panel text-cream')
                  }
                  data-testid={m.role === 'user' ? 'help-question' : 'help-answer'}
                >
                  {m.text}
                </p>
                {m.fromList && session && i === messages.length - 1 && !busy && (
                  <button
                    type="button"
                    onClick={() => ask(m.question ?? '', { aiOnly: true })}
                    className="text-xs text-muted underline hover:text-cream"
                    data-testid="help-ask-ai"
                  >
                    Not what you meant? Ask {AGENT_NAME}
                  </button>
                )}
              </div>
            ))}
            {busy && (
              <p className="w-fit rounded-xl bg-panel px-3 py-2 text-muted" data-testid="help-thinking" aria-live="polite">
                {AGENT_NAME} is thinking…
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {starters
                .filter((f) => !asked.has(f.q))
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => ask(f.q)}
                    className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-copper hover:text-cream"
                    data-testid="help-suggestion"
                  >
                    {f.q}
                  </button>
                ))}
            </div>
            <div ref={end} />
          </div>

          <form onSubmit={submit} className="flex gap-2 border-t border-line px-3 py-3">
            <input
              ref={box}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_QUESTION}
              placeholder="Ask a question…"
              className="min-w-0 flex-1 rounded-md border border-line bg-raised px-3 py-2 text-sm text-cream placeholder:text-muted/60 focus:border-copper focus:outline-none"
              aria-label={`Ask ${AGENT_NAME} a question`}
              data-testid="help-input"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              className="rounded-md bg-copper px-3 py-2 text-sm font-medium text-ink disabled:opacity-40"
              data-testid="help-send"
            >
              Ask
            </button>
          </form>
          <p className="px-4 pb-3 text-[11px] text-muted/70">{AGENT_NAME} can&apos;t see your account and can get things wrong. Still stuck? Use Contact at the top or bottom of the page.</p>
        </div>
      )}
    </>
  );
}
