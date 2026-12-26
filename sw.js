/* 2027 예산 사업 관리 — Service Worker
 * - version.json: network-first (cache:'no-store') → 비밀번호 변경 즉시 감지
 * - 암호화 에셋(.enc, ?v=pw_version): cache-first (세대별 URL이라 안전)
 * - 앱 셸: network-first(내비게이션) / cache-first(정적 자원)
 */
const APP_VERSION = '1.4.9';
const SHELL_CACHE = 'moel-budget-shell-' + APP_VERSION;
const ENC_CACHE = 'moel-budget-enc-v1-1.4.4';
const SHELL_ASSETS = [
  './',
  './index.html',
  './app.js',
  './crypto-core.js',
  './static-api.js',
  './pdf-viewer.js',
  './memo-store.js',
  './lock.js',
  './manifest.json',
  './version.json',
  './pdfjs/pdf.min.js',
  './pdfjs/pdf.worker.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => {
      if (k.indexOf('moel-budget-shell-') === 0 && k !== SHELL_CACHE) return caches.delete(k);
      if (k.indexOf('moel-budget-enc-') === 0 && k !== ENC_CACHE) return caches.delete(k);
      return null;
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CLEAR_ENC') {
    event.waitUntil(caches.delete(ENC_CACHE));
  }
});

function isInScope(url) {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.indexOf(scope.pathname) === 0;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!isInScope(url)) return;

  // version.json — 항상 네트워크 우선
  if (url.pathname.endsWith('/version.json')) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res && res.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      } catch (e) {
        const cached = await caches.match(req);
        if (cached) return cached;
        throw e;
      }
    })());
    return;
  }

  // 암호화 에셋 — 세대 URL(?v=pw_version) 기준 cache-first
  if (url.pathname.indexOf('.enc') >= 0) {
    event.respondWith((async () => {
      const cache = await caches.open(ENC_CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  // 내비게이션(앱 셸 HTML) — 네트워크 우선, 실패 시 캐시
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res && res.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(new URL('./index.html', self.registration.scope).href, res.clone()).catch(() => {});
        }
        return res;
      } catch (e) {
        const cache = await caches.open(SHELL_CACHE);
        const cached = (await cache.match(req)) || (await cache.match(new URL('./index.html', self.registration.scope).href));
        if (cached) return cached;
        throw e;
      }
    })());
    return;
  }

  // 그 밖의 셸 자원 — cache-first
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  })());
});
