// Caches the app's own files only. API replies go to another address and are never touched here.
var VERSION = '119e65f17ea8';
var FILES = ['./', 'index.html', 'app.css', 'app.js', 'engine.js', 'icons.js', 'chevron.svg', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/cormorant-400-normal.woff2', 'fonts/cormorant-500-normal.woff2', 'fonts/cormorant-400-italic.woff2', 'fonts/inter-300.woff2', 'fonts/inter-400.woff2', 'fonts/inter-500.woff2'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open('budget-' + VERSION).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return k.indexOf('budget-') === 0 && k !== 'budget-' + VERSION ? caches.delete(k) : null; })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open('budget-' + VERSION).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) { return hit || (e.request.mode === 'navigate' ? c.match('index.html') : fetch(e.request)); });
  }));
});
