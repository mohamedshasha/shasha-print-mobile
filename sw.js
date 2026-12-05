/* sw.js — يحفظ ملفات البرنامج في الهاتف ليعمل دون إنترنت. القائمة والإصدار يُكتبان عند البناء. */
'use strict';
const CACHE = 'shasha-print-f15b9c59926f';
const FILES = [
 "./",
 "css/app.css",
 "css/mobile.css",
 "css/print.css",
 "fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2",
 "fonts/ibm-plex-sans-arabic-arabic-500-normal.woff2",
 "fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2",
 "fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2",
 "fonts/ibm-plex-sans-arabic-latin-400-normal.woff2",
 "fonts/ibm-plex-sans-arabic-latin-500-normal.woff2",
 "fonts/ibm-plex-sans-arabic-latin-600-normal.woff2",
 "fonts/ibm-plex-sans-arabic-latin-700-normal.woff2",
 "icons/apple-touch-icon.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/maskable-512.png",
 "img/shasha.png",
 "index.html",
 "js/accounts.js",
 "js/app.js",
 "js/bridge.js",
 "js/config.js",
 "js/core.js",
 "js/crypto-shim.js",
 "js/customers.js",
 "js/dashboard.js",
 "js/db.bundle.js",
 "js/invoice-editor.js",
 "js/invoices.js",
 "js/jobs.js",
 "js/license-web.js",
 "js/mobile.js",
 "js/print.js",
 "js/reports.js",
 "js/settings.js",
 "js/smart.js",
 "js/sqlite-shim.js",
 "js/template.js",
 "manifest.webmanifest",
 "preset/invoice.jpg",
 "preset/logo.png",
 "preset/preset.json",
 "vendor/scrypt.js",
 "vendor/sql-wasm-browser.js",
 "vendor/sql-wasm-browser.wasm"
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('shasha-print-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit ||
    fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
