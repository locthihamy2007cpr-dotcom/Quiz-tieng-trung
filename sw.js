const CACHE_VERSION = 'quiz-v1';
const CACHE_NAME = 'quiz-' + CACHE_VERSION;
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'manifest.json',
  'icons/icon-512.png',
  'Model/Data.js',
  'Model/HSK1.js',
  'Model/HSK2.js',
  'Model/HSK3.js',
  'Model/HSK4.js',
  'Model/HSK5.js',
  'Model/HSK6.js',
  'Model/UTF8.js',
  'Model/js/app.js',
  'Model/js/loader.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(ASSETS.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('quiz-') && key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match('index.html'));
    })
  );
});
