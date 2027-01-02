import { useEffect, useState } from 'react';
import { Alert, Button } from '../design-system/index.ts';
import { isAuthPage } from '../lib/auth-navigation.ts';

export function ShellUpdate() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

    const workers = navigator.serviceWorker;
    const shell = document.documentElement.dataset.shell;
    const events = new AbortController();
    const { signal } = events;

    // Never interrupt a draft, an action, or an account recovery flow.
    let untouched = !isAuthPage(location.pathname);
    const markActive = () => {
      untouched = false;
    };
    for (const name of ['pointerdown', 'keydown', 'click', 'input', 'submit']) {
      window.addEventListener(name, markActive, { capture: true, once: true, signal });
    }
    function compareVersion() {
      workers.controller?.postMessage({ shell });
    }
    workers.addEventListener(
      'message',
      (event) => {
        if (!shell || event.source !== workers.controller || !event.data?.shell || event.data.shell === shell)
          return;
        events.abort();
        if (untouched && event.data.cachedRoute && navigator.onLine && !isAuthPage(location.pathname))
          location.reload();
        else setReady(true);
      },
      { signal },
    );
    workers.addEventListener('controllerchange', compareVersion, { signal });
    compareVersion();

    // The worker verifies the entire release before taking control. Never wait
    // for a network check before rendering the last working offline copy.
    let pending = false;
    let lastCheck = -Infinity;
    async function check() {
      if (pending || !navigator.onLine || signal.aborted) return;
      pending = true;
      lastCheck = performance.now();
      try {
        const registration = await workers.getRegistration();
        if (!registration) {
          await workers.register('/sw.js', { updateViaCache: 'none' });
          return;
        }
        if (!registration.installing) await registration.update();
      } catch {
        // Offline, interrupted and denied requests leave the current worker in place.
        console.warn('Could not check for an app update.');
      } finally {
        pending = false;
      }
    }
    function checkVisible() {
      if (!document.hidden && performance.now() - lastCheck >= 60000) void check();
    }
    void check();
    window.addEventListener('online', check, { signal });
    document.addEventListener('visibilitychange', checkVisible, { signal });
    const timer = window.setInterval(checkVisible, 60 * 60 * 1000);
    signal.addEventListener('abort', () => window.clearInterval(timer));
    return () => events.abort();
  }, []);

  if (!ready) return null;
  return (
    <Alert
      severity="info"
      role="status"
      style={{ borderRadius: 0, justifyContent: 'center' }}
      action={
        <Button className="neutral-action" size="small" onClick={() => location.reload()}>
          Reload
        </Button>
      }
    >
      Update ready. Save your work before reloading.
    </Alert>
  );
}
