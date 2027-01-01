const CACHE_NAME = 'plastikaa-pos-v6';
const APP_SHELL = ['./', './index.html', './logo.png', './bnw-logo.png', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .catch(() => {})
  );
  self.clients.claim();
});

async function pruneOldAssets(cache, htmlText) {
  try {
    const keys = await cache.keys();
    for (const req of keys) {
      const pathname = new URL(req.url).pathname;
      const assetMatch = pathname.match(/\/assets\/([^/]+)$/);
      if (assetMatch && !htmlText.includes(assetMatch[1])) {
        await cache.delete(req);
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          const htmlCopy = res.clone();
          caches
            .open(CACHE_NAME)
            .then(async (cache) => {
              await cache.put(req, copy);
              const text = await htmlCopy.text();
              await pruneOldAssets(cache, text);
            })
            .catch(() => {});
          return res;
        })
        .catch(() =>
          caches
            .match(req)
            .then((matched) => matched || caches.match('./index.html'))
            .then((m) => m || Response.error())
            .catch(() => Response.error())
        )
    );
    return;
  }

  event.respondWith(
    caches
      .match(req)
      .then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(req, copy))
              .catch(() => {});
          }
          return res;
        });
      })
      .catch(() => fetch(req))
  );
});
