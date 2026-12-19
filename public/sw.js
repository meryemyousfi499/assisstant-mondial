/* Service worker — Mundial 2030 & Terroir : application installable + itinéraire hors connexion */
const V = 'v2';
const STATIC = `mundial-static-${V}`, API = `mundial-api-${V}`, TILES = `mundial-tiles-${V}`;
const SHELL = ['/mobile.html', '/dashboard.html', '/account.html', '/index.html', '/manifest.webmanifest',
  '/assets/css/theme.css', '/assets/css/dashboard.css', '/assets/css/mobile.css', '/assets/css/yalla.css', '/assets/css/shell.css', '/assets/css/finder.css', '/vitrine.html',
  '/assets/js/theme-init.js', '/assets/js/pwa.js', '/assets/js/account.js', '/assets/js/api.js', '/assets/js/i18n.js', '/assets/js/icons.js', '/assets/js/yalla.js',
  '/assets/js/dashboard.js', '/assets/js/finder.js', '/assets/js/mobile.js', '/assets/js/mapkit.js', '/assets/js/countries.js',
  '/assets/vendor/leaflet/leaflet.js', '/assets/vendor/leaflet/leaflet.css', '/assets/vendor/qrcode.js',
  '/assets/icons/icon-192.png', '/assets/icons/icon-512.png', '/assets/img/avatar.jpg'];
// Données personnelles consultables hors connexion (dernier état connu)
const OFFLINE_API = ['/api/state', '/api/itinerary', '/api/bookings', '/api/notifications'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(STATIC).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('mundial-') && !k.endsWith(V)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Les pages demandent le vidage des données personnelles (connexion / déconnexion)
self.addEventListener('message', e => { if (e.data === 'clear-api') e.waitUntil(caches.delete(API)); });

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function networkFirst(req, cacheName, ms) {
  const cache = await caches.open(cacheName);
  try {
    const res = await timeout(fetch(req), ms);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: cacheName === STATIC });
    if (hit) return hit;
    throw err;
  }
}
async function staleWhileRevalidate(req, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: cacheName === STATIC });
  const net = fetch(req).then(res => {
    if (res.ok || res.type === 'opaque') { cache.put(req, res.clone()); if (max) trim(cache, max); }
    return res;
  }).catch(() => null);
  return hit || (await net) || Response.error();
}
async function trim(cache, max) { const keys = await cache.keys(); for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]); }

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    if (url.pathname === '/api/events' || url.pathname === '/sw.js') return;
    if (url.pathname.startsWith('/api/')) {
      if (OFFLINE_API.includes(url.pathname)) e.respondWith(networkFirst(req, API, 4000).catch(() => new Response(JSON.stringify({ error: 'Hors connexion' }), { status: 503, headers: { 'Content-Type': 'application/json' } })));
      return; // les autres appels (chat, paiement, exports…) nécessitent internet
    }
    if (req.mode === 'navigate') { e.respondWith(networkFirst(req, STATIC, 3000)); return; }
    e.respondWith(staleWhileRevalidate(req, STATIC));
    return;
  }
  // Fonds de carte (zone déjà consultée) et polices : mis en cache à la volée
  if (/arcgisonline\.com|tile\./.test(url.hostname)) e.respondWith(staleWhileRevalidate(req, TILES, 250));
  else if (/fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) e.respondWith(staleWhileRevalidate(req, STATIC));
});
