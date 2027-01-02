const CACHE = 'moodboard-cache';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/app.js',
  './js/editor.js',
  './js/db.js',
  './js/utils.js',
  './js/analytics.js',
  './js/repositories/baseRepository.js',
  './js/repositories/boardRepository.js',
  './js/repositories/itemRepository.js',
  './js/data/exportAllData.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Network first: always try the latest version, keep the cache updated,
// and fall back to the cached copy only when offline.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (event.request.url.includes('googletagmanager') || event.request.url.includes('google-analytics')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});