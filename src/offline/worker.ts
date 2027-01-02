// The build injects the version and exact list of static assets.
declare const SHELL: string;
declare const FILES: Record<string, string>;
declare const self: ServiceWorkerGlobalScope;

self.addEventListener('install', (event) => {
  // A sign-in redirect must never replace the last working offline shell.
  // Activate only a complete release. Leave open documents and drafts alone.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // A login page or a different release can also arrive with HTTP 200.
      const requests = Object.entries(FILES).map(
        ([path, integrity]) => new Request(path, { integrity, redirect: 'error', cache: 'reload' }),
      );
      await cache.addAll(requests);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('violetteer-shell-') && name !== SHELL) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
const shellRoute = /^\/(?:collections|settings|list\/\d+|plant\/\d+)?\/?$/;

// Activation can finish before the new document listens for controllerchange.
self.addEventListener('message', (event) => {
  const client = event.source;
  if (!client || !('url' in client) || !event.data?.shell || event.data.shell === SHELL) return;
  // If storage was evicted, a reload would just fetch the same network document.
  event.waitUntil(
    caches.match('/index.html', { cacheName: SHELL }).then((cached) => {
      if (cached)
        client.postMessage({ shell: SHELL, cachedRoute: shellRoute.test(new URL(client.url).pathname) });
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = request.mode === 'navigate' && shellRoute.test(url.pathname) ? '/index.html' : url.pathname;
  if (!Object.hasOwn(FILES, key)) return;
  event.respondWith(caches.open(SHELL).then(async (cache) => (await cache.match(key)) || fetch(request)));
});
