/* Service worker: precaches the app shell and CDN libraries so the app loads fully offline.
   Bump VERSION whenever any cached file changes so clients pick up the update. */
const VERSION = 'poultry-munshi-v1.3.1';
const SHELL = [
  './', './index.html', './manifest.json', './css/poultry.css',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
  './js/app.js',
  './js/config.js',
  './js/core/charts.js',
  './js/core/consts.js',
  './js/core/lang.js',
  './js/core/settings.js',
  './js/core/share.js',
  './js/core/ui.js',
  './js/core/ur-dict.js',
  './js/core/utils.js',
  './js/core/views.js',
  './js/db/idb.js',
  './js/db/schema.js',
  './js/lang-boot.js',
  './js/modules/accounts.js',
  './js/modules/assets.js',
  './js/modules/backup.js',
  './js/modules/copilot.js',
  './js/modules/daily.js',
  './js/modules/flocks.js',
  './js/modules/health.js',
  './js/modules/home.js',
  './js/modules/money.js',
  './js/modules/more.js',
  './js/modules/parties.js',
  './js/modules/partners.js',
  './js/modules/rates.js',
  './js/modules/reports.js',
  './js/modules/settings.js',
  './js/modules/stock.js',
  './js/modules/team.js',
  './js/modules/welcome.js',
  './js/services/auth.js',
  './js/services/calc.js',
  './js/services/copilot-tools.js',
  './js/services/copilot.js',
  './js/services/demo.js',
  './js/services/store.js',
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.rtl.min.css',
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-nastaliq-urdu@5.2.8/arabic-400.css',
  'https://cdn.jsdelivr.net/npm/@fontsource/noto-nastaliq-urdu@5.2.8/arabic-700.css',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
  'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css',
  'https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js',
];

async function cacheCdn(cache) {
  for (const url of CDN) {
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) continue;
      await cache.put(url, res.clone());
      // Also cache fonts referenced by stylesheets (Bootstrap Icons).
      if (url.endsWith('.css')) {
        const css = await res.text();
        for (const m of css.matchAll(/url\(["']?([^"')]+\.woff2?[^"')]*)["']?\)/g)) {
          const fontUrl = new URL(m[1], url).href;
          try { const f = await fetch(fontUrl, { mode: 'cors', credentials: 'omit' }); if (f.ok) await cache.put(fontUrl, f); } catch (e) { /* retry at runtime */ }
        }
      }
    } catch (e) { /* offline during install: cached at runtime later */ }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    await cacheCdn(cache);
    // First install activates immediately; updates wait for the user to confirm.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (req.mode === 'navigate' && url.origin === self.location.origin) {
    // App shell: serve the cached index.html of this version (works offline). New versions arrive via a new service worker.
    event.respondWith((async () => {
      const cached = await caches.match('./index.html', { cacheName: VERSION });
      if (cached) return cached;
      try { return await fetch(req); } catch (e) { return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } }); }
    })());
    return;
  }

  // The key file must always be fetched fresh, never cached.
  if (/\/(ai)?\.?env$/.test(url.pathname)) return;
  // Never cache API traffic (login etc.).
  if (url.pathname.startsWith('/api/')) return;
  const sameOrigin = url.origin === self.location.origin;
  const isCdn = url.hostname === 'cdn.jsdelivr.net';
  if (!sameOrigin && !isCdn) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: sameOrigin });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(req, res.clone());
      return res;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
