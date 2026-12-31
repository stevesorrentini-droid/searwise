'use client';

import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import type { SignInSource } from '@/lib/analytics';
import { SPAM_HINT } from '@/lib/inbox-hint';
import { inAppBrowserName } from '@/lib/sign-in-link';
import { enabledProviders, PROVIDER_LABEL, providersKey, type SignInProvider } from '@/lib/sign-in-providers';

const noSubscription = () => () => {};
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';

/**
 * Email in, sign-in link and 6-digit code out (ported from Shakewise). The code signs in right
 * here, which matters when the email's link would open in a different browser (the Gmail app's
 * own browser, Instagram's, another device) and lose this tab's work.
 */
export default function SignInForm({
  from,
  intro,
  testIdPrefix = 'sign-in',
  autoFocus = false,
  sentNote,
  onSent,
}: {
  from: SignInSource;
  intro?: ReactNode;
  testIdPrefix?: string;
  autoFocus?: boolean;
  /** A line under the code box once the email is sent ("Keep this tab open…"). */
  sentNote?: string;
  /** The email went out. */
  onSent?: () => void;
}) {
  const { linkError, sendSignInLink, verifyCode, signInWithProvider } = useAuth();
  // Known only in the browser (settings, preview switch, which app's browser this is).
  const providers = useSyncExternalStore(
    noSubscription,
    () => providersKey(navigator.userAgent, inAppBrowserName),
    () => '',
  )
    .split(',')
    .filter(Boolean) as SignInProvider[];
  const browserApp = useSyncExternalStore(noSubscription, () => inAppBrowserName(navigator.userAgent), () => null);
  const googleLeftOut = browserApp !== null && enabledProviders().includes('google');
  const [going, setGoing] = useState<SignInProvider | null>(null);
  const [providerError, setProviderError] = useState('');

  async function continueWith(provider: SignInProvider) {
    setGoing(provider);
    setProviderError('');
    try {
      await signInWithProvider(provider, from);
      // The page now goes to Google or Apple; the button stays busy until it does.
    } catch (err) {
      setGoing(null);
      setProviderError(err instanceof Error ? err.message : 'Try again, or use your email.');
    }
  }
  const [address, setAddress] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const email = address.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setStatus('error');
      setMessage('Enter a valid email address.');
      return;
    }
    setStatus('sending');
    try {
      await sendSignInLink(email, from);
      setStatus('sent');
      setSentTo(email);
      onSent?.();
      setMessage(`Check ${email} for your sign-in link and code.`);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    setCodeError('');
    try {
      await verifyCode(sentTo, code, from);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'That code didn’t work. Try again.');
    } finally {
      setChecking(false);
    }
  }

  // A sign-in link that didn't work shows its reason here, ready for a new link.
  const showLinkError = status === 'idle' && !message && linkError;
  const shownMessage = message || (showLinkError ? linkError : '');
  const isError = status === 'error' || Boolean(showLinkError);
  const id = `${testIdPrefix}-email`;
  // Only read once the link is sent (after a tap), so it never differs from the server's page.
  const inApp = status === 'sent' && typeof navigator !== 'undefined' ? inAppBrowserName(navigator.userAgent) : null;

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {status !== 'sent' && providers.length > 0 && (
        <div className="flex flex-col gap-2" data-testid={`${testIdPrefix}-providers`}>
          {providers.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void continueWith(p)}
              disabled={going !== null}
              className={
                p === 'apple'
                  ? 'min-h-11 w-full rounded-md bg-cream px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-60'
                  : 'min-h-11 w-full rounded-md border border-cream/70 bg-raised px-4 py-2.5 text-sm font-medium text-cream hover:border-cream disabled:opacity-60'
              }
              data-testid={`${testIdPrefix}-${p}`}
            >
              {going === p ? 'Opening…' : PROVIDER_LABEL[p]}
            </button>
          ))}
          {providerError && (
            <p className="text-sm text-bad" role="alert" data-testid={`${testIdPrefix}-provider-error`}>
              {providerError}
            </p>
          )}
          <p className="flex items-center gap-3 text-xs text-muted" aria-hidden>
            <span className="h-px flex-1 bg-line" />
            or use your email
            <span className="h-px flex-1 bg-line" />
          </p>
        </div>
      )}
      {status !== 'sent' && googleLeftOut && (
        <p className="text-xs text-muted" data-testid={`${testIdPrefix}-google-in-app`}>
          Google sign-in doesn&apos;t work inside {browserApp}&apos;s browser. Use your email below, or tap ••• and choose Open in
          browser to use Google.
        </p>
      )}
      <form onSubmit={submit} noValidate className="flex w-full flex-col gap-2" data-testid={`${testIdPrefix}-form`}>
        <label className="text-sm text-muted" htmlFor={id}>
          {intro ?? <>We&apos;ll email you a link and a code. No password needed.</>}
        </label>
        <div className="flex gap-2">
          <input
            id={id}
            type="email"
            autoComplete="email"
            inputMode="email"
            enterKeyHint="send"
            placeholder="you@yourkitchen.com"
            className={inputClass}
            value={address}
            autoFocus={autoFocus}
            onChange={(e) => setAddress(e.target.value)}
            data-testid={id}
          />
          <button
            type="submit"
            disabled={status === 'sending'}
            className="min-h-11 shrink-0 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60"
            data-testid={`${testIdPrefix}-submit`}
          >
            {status === 'sending' ? 'Sending…' : 'Email me a link'}
          </button>
        </div>
        {shownMessage && (
          <p className={'text-sm ' + (isError ? 'text-bad' : 'text-good')} data-testid={`${testIdPrefix}-message`} role="status">
            {shownMessage}
          </p>
        )}
      </form>
      {status === 'sent' && (
        <form onSubmit={submitCode} noValidate className="flex flex-col gap-2" data-testid={`${testIdPrefix}-code-form`}>
          {inApp && (
            <p className="rounded-md border border-copper/60 bg-copper/10 px-3 py-2 text-sm text-cream" data-testid={`${testIdPrefix}-in-app`}>
              You&apos;re in {inApp}&apos;s browser. The link in the email opens a different browser, so type the 6-digit code
              from the email here instead.
            </p>
          )}
          {sentNote && (
            <p className="text-sm text-cream" data-testid={`${testIdPrefix}-sent-note`}>
              {sentNote}
            </p>
          )}
          <label className="text-sm text-muted" htmlFor={`${testIdPrefix}-code`}>
            {inApp ? 'Code from the email' : 'Type the code from the email here, or tap the link in it.'}
          </label>
          <div className="flex gap-2">
            <input
              id={`${testIdPrefix}-code`}
              className={inputClass + ' tracking-[0.3em]'}
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              placeholder="123456"
              maxLength={12}
              value={code}
              autoFocus={Boolean(inApp)}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
              data-testid={`${testIdPrefix}-code`}
            />
            <button
              type="submit"
              disabled={checking}
              className="min-h-11 shrink-0 rounded-md border border-copper px-4 text-sm font-medium text-copper disabled:opacity-60"
              data-testid={`${testIdPrefix}-code-submit`}
            >
              {checking ? 'Checking…' : 'Sign in'}
            </button>
          </div>
          {codeError && (
            <p className="text-sm text-bad" data-testid={`${testIdPrefix}-code-error`} role="alert">
              {codeError}
            </p>
          )}
          <p className="text-xs text-muted" data-testid={`${testIdPrefix}-spam-hint`}>
            {SPAM_HINT}
          </p>
        </form>
      )}
    </div>
  );
}
