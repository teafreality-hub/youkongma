const CACHE_PREFIX = 'youkongma-shell-';
const BUILD_MARKER = '__youkongma_build_marker__';
const SHELL_URL = './';

function hashText(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

function buildMarkerUrl() {
  return new URL(BUILD_MARKER, self.registration.scope).href;
}

async function activeCacheName() {
  for (const name of await caches.keys()) {
    if (!name.startsWith(CACHE_PREFIX)) continue;
    const marker = await (await caches.open(name)).match(buildMarkerUrl());
    if (marker && (await marker.text()) === name) return name;
  }
  return undefined;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shellUrl = new URL(SHELL_URL, self.registration.scope).href;
    const response = await fetch(shellUrl, { cache: 'reload' });
    const html = await response.clone().text();
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)]
      .map((match) => new URL(match[1], self.registration.scope))
      .filter((url) => url.origin === self.location.origin);
    const cacheName = `${CACHE_PREFIX}${hashText(`${html}|${assets.map((asset) => asset.href).join('|')}`)}`;
    const cache = await caches.open(cacheName);
    await cache.put(buildMarkerUrl(), new Response(cacheName));
    await cache.put(shellUrl, response.clone());
    for (const url of [...assets, new URL('manifest.webmanifest', self.registration.scope), new URL('icons/icon.svg', self.registration.scope)]) {
      const asset = await fetch(url.href);
      if (asset.ok) await cache.put(url.href, asset);
    }
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const currentName = await activeCacheName();
    await Promise.all((await caches.keys())
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== currentName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const name = await activeCacheName();
    const cache = name ? await caches.open(name) : undefined;
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request, { cache: 'reload' });
        if (response.ok && cache) await cache.put(new URL(SHELL_URL, self.registration.scope).href, response.clone());
        return response;
      } catch {
        return (await cache?.match(new URL(SHELL_URL, self.registration.scope).href)) ?? Response.error();
      }
    }

    const cached = await cache?.match(url.href);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && cache) await cache.put(url.href, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
