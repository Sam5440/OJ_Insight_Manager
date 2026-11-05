// OJ Insight Manager Service Worker
// 策略：带 hash 的 /assets/ 走 cache-first（与响应头 immutable 一致）；
// API 与其余请求一律直连网络（JSON API 本就 no-store），导航请求离线时回退缓存。
const VERSION = 'v1';
const CACHE = `oji-assets-${VERSION}`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API 永远直连，不缓存

  if (url.pathname.startsWith('/assets/')) {
    // 带内容 hash 的静态资源：cache-first
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (req.mode === 'navigate') {
    // 页面导航：network-first，离线回退到缓存的 index.html
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put('/index.html', res.clone());
        return res;
      } catch {
        const cached = await caches.match('/index.html');
        return cached || new Response('离线且无缓存', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
    })());
  }
});
