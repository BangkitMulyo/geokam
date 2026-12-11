/* GeoKam TM-3 service worker: cache-first agar bisa dipakai offline di lapangan */
const C = 'geokam-v1';
const FILES = ['./', 'index.html', 'app.js', 'geo.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'lib/qrcode.js', 'lib/piexif.js', 'lib/exifr.umd.js', 'lib/jspdf.umd.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
