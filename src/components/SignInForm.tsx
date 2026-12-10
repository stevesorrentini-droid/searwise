'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import type { SignInSource } from '@/lib/analytics';
import { inAppBrowserName } from '@/lib/sign-in-link';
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
}: {
  from: SignInSource;
  intro?: ReactNode;
  testIdPrefix?: string;
  autoFocus?: boolean;
}) {
  const { linkError, sendSignInLink, verifyCode } = useAuth();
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
        </form>
      )}
    </div>
  );
}
