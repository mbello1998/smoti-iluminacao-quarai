const CACHE_NAME = 'smoti-quarai-v10';
const APP_SHELL = [
  '/index.html',
  '/styles.css',
  '/app.js',
  '/live-map.js',
  '/offline-sync.js',
  '/manifest.json',
  '/icons/icon.svg',
  '/icons/brasao-quarai.jpg',
  '/icons/app-192.png',
  '/icons/app-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('smoti-quarai-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() => new Response(JSON.stringify({ offline: true }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' }
      }))
    );
    return;
  }

  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const isMapFile = pathname.startsWith('/vendor/leaflet-1.9.4/');
  if (!isMapFile && !APP_SHELL.includes(pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(pathname);
    if (isMapFile && cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(pathname, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
