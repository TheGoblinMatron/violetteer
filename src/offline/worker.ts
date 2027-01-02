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
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const route = /^\/(?:collections|settings|list\/\d+|plant\/\d+)?\/?$/.test(url.pathname);
  const key = request.mode === 'navigate' && route ? '/index.html' : url.pathname;
  if (!Object.hasOwn(FILES, key)) return;
  event.respondWith(caches.open(SHELL).then(async (cache) => (await cache.match(key)) || fetch(request)));
});
