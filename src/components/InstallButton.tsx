'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';

/** Chrome and Edge's install prompt, held until the button is tapped. */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

const standaloneQuery = '(display-mode: standalone)';
function subscribe(onChange: () => void) {
  const mq = window.matchMedia(standaloneQuery);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const isStandalone = () => window.matchMedia(standaloneQuery).matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * "Get the app": put APP on the home screen, where it opens full screen like an app (no app store).
 * Chrome and Edge get their own install prompt; on iPhone and iPad it says the two taps in Safari.
 * Hidden once it's running as the installed app.
 */
export default function InstallButton({ app }: { app: string }) {
  const installed = useSyncExternalStore(subscribe, isStandalone, () => false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [help, setHelp] = useState<'ios' | 'other' | null>(null);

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
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setHelp(ios ? 'ios' : 'other');
    track('install_opened', { how: ios ? 'ios_steps' : 'steps' });
  }

  return (
    <span className="inline">
      <button type="button" onClick={() => void install()} className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="install-app">
        Get the app
      </button>
      {help && (
        <span className="mt-2 block max-w-md rounded-lg border border-line bg-panel p-3 text-sm text-cream" role="status" data-testid="install-help">
          {help === 'ios'
            ? `In Safari, tap Share (the square with the arrow up), then Add to Home Screen. ${app} opens full screen from your home screen, like an app.`
            : `In Chrome, open the menu (⋮) and tap Add to Home screen or Install app. On a computer, click the install icon at the right of the address bar.`}{' '}
          <button type="button" onClick={() => setHelp(null)} className="underline" data-testid="install-help-close">
            OK
          </button>
        </span>
      )}
    </span>
  );
}
