const CACHE = 'qs-v4';
const ASSETS = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './detect.js',
  './slide.js',
  './export.js',
  './zip.js',
  './view.js',
  './pdf.min.mjs',
  './pdf.worker.min.mjs',
  './pdf-lib.min.js',
  './Cairo.ttf',
  './manifest.webmanifest',
  './14-icon-192.png',
  './15-icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => hit);
    })
  );
});
