/* Service worker para la PWA Inventario UTC. */
const CACHE = 'inventario-utc-v8';
const SHELL = [
  './', './index.html', './style.css', './jsbarcode.min.js', './supabase.js',
  './offline.js', './scanner.js', './labels.js', './app.js', './manifest.json',
  './icon-192.png', './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Un archivo opcional faltante no debe impedir instalar el worker.
    await Promise.all(SHELL.map(async (path) => {
      try {
        const response = await fetch(new Request(path, { cache: 'reload' }));
        if (response.ok) await cache.put(path, response);
      } catch (_) { /* Se volverá a intentar cuando haya red. */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('inventario-utc-') && key !== CACHE)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;

  if (url.origin !== self.location.origin) return;

  // Navegaciones: usa la página guardada cuando no hay conexión.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put('./index.html', response.clone());
        }
        return response;
      } catch (_) {
        return (await caches.match(request)) || (await caches.match('./index.html')) ||
          new Response('La aplicación aún no está disponible sin conexión.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  // Archivos de la app: prioriza la copia local y actualízala en segundo plano.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    const refresh = fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
      return response;
    });
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    try { return await refresh; }
    catch (_) {
      return new Response('', { status: 503, statusText: 'Sin conexión' });
    }
  })());
});
