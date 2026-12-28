'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { tipLayout, type TipLayout } from '@/lib/install-tip';

/** Chrome and Edge's install prompt, held until the button is tapped. */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

const standaloneQuery = '(display-mode: standalone)';
function subscribe(onChange: () => void) {
  const mq = window.matchMedia(standaloneQuery);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const isStandalone = () => window.matchMedia(standaloneQuery).matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const layoutHere = () => tipLayout(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);

/** How long a first visit on an iPhone waits before pointing at Share, once. */
export const TIP_DELAY_MS = 4000;

function seenKey(app: string) {
  return `${app.toLowerCase()}:install-tip-seen`;
}
function readSeen(app: string) {
  try {
    return window.localStorage.getItem(seenKey(app)) === '1';
  } catch {
    return true;
  }
}
function markSeen(app: string) {
  try {
    window.localStorage.setItem(seenKey(app), '1');
  } catch {
    /* private mode: it may show again, which is fine */
  }
}

/** Safari's Share icon: a square with an arrow up. */
function ShareIcon() {
  return (
    <svg aria-label="Share" role="img" viewBox="0 0 24 24" className="inline h-5 w-5 -translate-y-0.5 align-middle" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M7 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

function TipText({ layout }: { layout: TipLayout }) {
  switch (layout) {
    case 'iphone-bottom':
      return (
        <>
          Tap <ShareIcon /> below, then <b>Add to Home Screen</b>.
        </>
      );
    case 'iphone-compact':
      return (
        <>
          Tap <b>⋯</b> below, then <ShareIcon />, then <b>Add to Home Screen</b>.
        </>
      );
    case 'ipad':
      return (
        <>
          Tap <ShareIcon /> at the top, then <b>Add to Home Screen</b>.
        </>
      );
    case 'in-app':
      return (
        <>
          Open this page in <b>Safari</b> first: tap <b>⋯</b>, then <b>Open in browser</b>. Then tap <ShareIcon />, <b>Add to Home Screen</b>.
        </>
      );
    default:
      return (
        <>
          Tap <ShareIcon /> in your browser, then <b>Add to Home Screen</b>. Don&apos;t see it? Open this page in Safari.
        </>
      );
  }
}

/** Where the bubble sits, and where its little arrow points (at Safari's button). */
const PLACE: Record<TipLayout, { box: string; arrow: string | null }> = {
  'iphone-bottom': { box: 'bottom-3 left-1/2 -translate-x-1/2', arrow: 'down left-1/2 -translate-x-1/2 border-t-muted' },
  'iphone-compact': { box: 'bottom-3 right-3', arrow: 'down right-6 border-t-muted' },
  ipad: { box: 'top-3 right-3', arrow: 'up right-16 border-b-muted' },
  'in-app': { box: 'bottom-3 left-1/2 -translate-x-1/2', arrow: null },
  'other-browser': { box: 'bottom-3 left-1/2 -translate-x-1/2', arrow: null },
};

/**
 * "Get the app": put APP on the home screen, where it opens full screen like an app (no app store).
 * Chrome and Edge get their own one-tap install prompt. On iPhone and iPad (where Apple lets no website
 * install itself) a bubble points at Safari's Share button; it also shows once, on a first visit.
 * Hidden once it's running as the installed app.
 */
export default function InstallButton({ app }: { app: string }) {
  const installed = useSyncExternalStore(subscribe, isStandalone, () => false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [tip, setTip] = useState<TipLayout | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => {
      setJustInstalled(true);
      setPrompt(null);
      track('app_installed', {});
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // First visit on an iPhone or iPad: point at Share once, a few seconds in.
  useEffect(() => {
    if (isStandalone() || readSeen(app)) return;
    const layout = layoutHere();
    if (!layout) return;
    const timer = window.setTimeout(() => {
      markSeen(app);
      setTip(layout);
      track('install_opened', { how: 'auto_tip', layout });
    }, TIP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [app]);

  if (installed) return null;
  if (justInstalled)
    return (
      <span className="text-good" data-testid="install-done">
        Added to your home screen
      </span>
    );

  async function install() {
    if (prompt) {
      track('install_opened', { how: 'prompt' });
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      track('install_choice', { outcome });
      setPrompt(null);
      return;
    }
    const layout = layoutHere();
    markSeen(app);
    if (layout) {
      setTip(layout);
      track('install_opened', { how: 'tip', layout });
    } else {
      setHelp(true);
      track('install_opened', { how: 'steps' });
    }
  }

  const place = tip ? PLACE[tip] : null;

  return (
    <span className="inline">
      <button type="button" onClick={() => void install()} className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="install-app">
        Get the app
      </button>
      {help && (
        <span className="mt-2 block max-w-md rounded-lg border border-line bg-panel p-3 text-sm text-cream" role="status" data-testid="install-help">
          In Chrome, open the menu (⋮) and tap Add to Home screen or Install app. On a computer, click the install icon at the right of the address bar.{' '}
          <button type="button" onClick={() => setHelp(false)} className="underline" data-testid="install-help-close">
            OK
          </button>
        </span>
      )}
      {tip && place && (
        <span
          className={`fixed z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-muted/60 bg-raised p-4 text-left text-sm leading-relaxed text-cream shadow-2xl ${place.box}`}
          style={tip === 'ipad' ? undefined : { marginBottom: 'env(safe-area-inset-bottom)' }}
          role="status"
          data-testid="install-tip"
          data-layout={tip}
        >
          <span className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon-192.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl" />
            <span className="block">
              <b className="block text-base">Add {app} to your home screen</b>
              <span className="block text-cream/90">
                <TipText layout={tip} />
              </span>
            </span>
          </span>
          <span className="mt-3 flex justify-end">
            <button type="button" onClick={() => setTip(null)} className="min-h-11 rounded-lg px-4 font-semibold underline" data-testid="install-tip-close">
              Got it
            </button>
          </span>
          {place.arrow && (
            <span aria-hidden className={`absolute h-0 w-0 border-8 border-transparent ${place.arrow}`} style={place.arrow.startsWith('down') ? { bottom: '-16px' } : { top: '-16px' }} />
          )}
        </span>
      )}
    </span>
  );
}
