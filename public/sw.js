// Keeps the page itself available offline. Shares are never cached: the API is POST only and is not touched here.
const CACHE = 'claimcode-v9';
const SHELL = ['/', '/about', '/features', '/help', '/settings', '/offline', '/nav.js', '/settings.js', '/privacy', '/terms', '/style.css', '/theme.js', '/detect.js', '/app.js', '/pow.js', '/library.js', '/commands.js', '/zip.js', '/vendor/qrcode.js', '/favicon.svg', '/fonts/instrument.woff2', '/fonts/martian.woff2'];
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
// Network first, so a new version is used as soon as the server has it.
addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (!SHELL.includes(url.pathname)) {
    // A page that is not kept offline says so instead of showing the browser's error.
    if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline').then(page => page || Response.error())));
    return;
  }
  e.respondWith(fetch(e.request).then(response => {
    if (response.ok) { const copy = response.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url.pathname, copy))); }
    return response;
  }).catch(() => caches.match(url.pathname).then(cached => cached || Response.error())));
});
