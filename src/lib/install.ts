import { useEffect, useState } from 'react';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;

/** Register the offline service worker and remember the browser's "install app" offer. */
export function setupAppInstall() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    window.dispatchEvent(new CustomEvent('terit:installable'));
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    window.dispatchEvent(new CustomEvent('terit:installable'));
  });
  const inFrame = window.self !== window.top;
  if (import.meta.env.PROD && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !inFrame) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
}

/** Whether the browser offers installing Terit, and a function that shows its install dialog. */
export function useInstallPrompt(): { canInstall: boolean; install: () => Promise<void> } {
  const [canInstall, setCanInstall] = useState(!!deferred);
  useEffect(() => {
    const sync = () => setCanInstall(!!deferred);
    window.addEventListener('terit:installable', sync);
    return () => window.removeEventListener('terit:installable', sync);
  }, []);
  return {
    canInstall,
    install: async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice.catch(() => undefined);
      deferred = null;
      setCanInstall(false);
    },
  };
}
