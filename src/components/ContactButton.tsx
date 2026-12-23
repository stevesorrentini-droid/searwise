'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { SISTER } from '@/lib/app-switch';
import { useAuth } from './AuthProvider';

/** What was open when the message was sent: the selected tab, else the page. */
function currentContext(): string {
  const tab = document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
  return (tab || window.location.pathname).slice(0, 60);
}

/**
 * Contact, at the top and the bottom of the page: a name, an email to reply to and a message,
 * emailed to Steven. Searwise has no mail sending of its own, so it posts to Shakewise's contact
 * endpoint (same accounts), which marks it as from Searwise. Signed in, the account's email is used.
 */
export default function ContactButton({ place }: { place: 'top' | 'bottom' }) {
  const { session } = useAuth();
  const signedIn = Boolean(session);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const ready = message.trim().length >= 3 && (signedIn || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

  async function send() {
    setBusy(true);
    setError(null);
    const context = currentContext();
    try {
      const res = await fetch(`${SISTER.url}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ kind: 'contact', name, message, email: signedIn ? undefined : email, context, website }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't send that just now. Try again in a minute.");
      track('contact_sent', { place, signed_in: signedIn });
      setDone(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send that just now. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  const field = 'rounded-md border border-line bg-ink px-3 py-2 text-cream';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setDone(false);
          setError(null);
          track('contact_opened', { place });
        }}
        className={
          place === 'top'
            ? 'inline-flex min-h-8 items-center gap-1.5 text-sm text-muted underline-offset-4 hover:text-cream hover:underline'
            : 'inline-flex min-h-6 items-center underline'
        }
        data-testid={`contact-open-${place}`}
      >
        {place === 'top' && (
          <span aria-hidden className="text-copper">
            ✉
          </span>
        )}
        Contact
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={() => setOpen(false)} data-testid="contact-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-title"
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-line bg-panel p-5 text-left text-sm text-cream"
            data-testid="contact-dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="contact-title" className="font-serif text-2xl">
                Contact Searwise
              </h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-muted hover:text-cream" data-testid="contact-close">
                ×
              </button>
            </div>
            {done ? (
              <>
                <p className="text-good" role="status" data-testid="contact-thanks">
                  Sent. Steven will reply to {signedIn ? 'your account email' : email.trim()} soon.
                </p>
                <button type="button" onClick={() => setOpen(false)} className="self-start rounded-md bg-copper px-4 py-1.5 font-medium text-ink">
                  Done
                </button>
              </>
            ) : (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (ready) void send();
                }}
              >
                <p className="text-muted">Questions, a demo for your team, or help getting set up? Send a note and Steven, who built Searwise, will get back to you.</p>
                <label className="flex flex-col gap-1 text-muted">
                  Name (optional)
                  <input ref={first} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={field} data-testid="contact-name" />
                </label>
                {!signedIn && (
                  <label className="flex flex-col gap-1 text-muted">
                    Email, so we can reply
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={field} data-testid="contact-email" />
                  </label>
                )}
                <label className="flex flex-col gap-1 text-muted">
                  Message
                  <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={4} className={field} data-testid="contact-message" />
                </label>
                {/* People never see or fill this in; bots do. */}
                <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" aria-hidden="true" name="website" />
                {error && (
                  <p className="text-bad" role="alert" data-testid="contact-error">
                    {error}
                  </p>
                )}
                <button type="submit" disabled={busy || !ready} className="self-start rounded-md bg-copper px-4 py-1.5 font-medium text-ink disabled:opacity-50" data-testid="contact-send">
                  {busy ? 'Sending…' : 'Send'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
