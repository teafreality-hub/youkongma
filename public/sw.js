const CACHE_NAME = 'youkongma-shell-v4';
const SHELL_URL = './';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shell = new URL(SHELL_URL, self.registration.scope).href;
    const response = await fetch(shell, { cache: 'reload' });
    await cache.put(shell, response.clone());
    const html = await response.text();
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)]
      .map((match) => new URL(match[1], self.registration.scope))
      .filter((url) => url.origin === self.location.origin);
    for (const url of [...assets, new URL('manifest.webmanifest', self.registration.scope), new URL('icons/icon.svg', self.registration.scope)]) {
      const asset = await fetch(url.href);
      if (asset.ok) await cache.put(url.href, asset);
    }
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
    self.clients.claim()
  ]));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'reload' });
        if (response.ok) await (await caches.open(CACHE_NAME)).put(new URL(SHELL_URL, self.registration.scope).href, response.clone());
        return response;
      } catch {
        return (await caches.match(new URL(SHELL_URL, self.registration.scope).href)) ?? Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(url.href);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) {
        await (await caches.open(CACHE_NAME)).put(url.href, response.clone());
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});
