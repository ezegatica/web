// Network-first Service Worker for Patentes Diplomáticas PWA installability.
// Bumps CACHE_NAME to purge any stale pre-fix entries and forces HTTP revalidation
// for unhashed HTML/JS/CSS assets so module graphs never mix old and new versions.
const CACHE_NAME = 'patentes-v3';

self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    // Only handle same-origin requests; leave CARTO/CDN/API calls untouched
    if (url.origin !== self.location.origin) return;
    // Never cache the service worker script itself or same-origin API/auth paths
    if (url.pathname === '/patentes-sw.js' || url.pathname.startsWith('/api/')) return;

    const isCodeOrDoc =
        req.mode === 'navigate' ||
        req.destination === 'document' ||
        req.destination === 'script' ||
        req.destination === 'style' ||
        /\.(html|js|css|json)$/i.test(url.pathname);

    const fetchReq = isCodeOrDoc ? new Request(req, { cache: 'no-cache' }) : req;

    event.respondWith(
        fetch(fetchReq)
            .then((res) => {
                if (res && res.status === 200 && res.type === 'basic') {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(req))
    );
});
