/* ============================================================
   Service Worker - Inventario UT Edificio 3
   Estrategia:
   - Shell de la app (html/css/js/iconos): CACHE PRIMERO
     -> la app abre aunque no haya internet.
   - Peticiones a Supabase: se dejan pasar tal cual (sin cachear
     aqui); la cache de datos vive en IndexedDB y la maneja
     offline.js (con cola de sincronizacion).
   ============================================================ */
const CACHE = 'inventario-utc-v1';

const SHELL = [
  './',
  'index.html',
  'style.css',
  'jsbarcode.min.js',
  'supabase.js',
  'offline.js',
  'scanner.js',
  'labels.js',
  'app.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // API de Supabase: no tocar (la app decide con su cola offline)
  if (url.origin !== self.location.origin) return;
  if (e.request.method !== 'GET') return;

  // Archivos de la app: cache primero, red para refrescar
  e.respondWith(
    caches.match(e.request).then((cacheado) => {
      const red = fetch(e.request)
        .then((res) => {
          if (res && res.ok) {
            const copia = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copia));
          }
          return res;
        })
        .catch(() => cacheado);
      return cacheado || red;
    })
  );
});
