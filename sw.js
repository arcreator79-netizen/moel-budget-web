/* 2027 예산 사업 관리 — Service Worker
 * - version.json: network-first (cache:'no-store') → 비밀번호 변경 즉시 감지
 * - 암호화 에셋(.enc, ?v=pw_version): cache-first (세대별 URL이라 안전)
 * - 앱 코드(.js · .html · .css · manifest.json): network-first — 온라인이면 항상 최신본을 받아
 *   SHELL_CACHE 를 갱신하고, 오프라인·네트워크 실패일 때만 캐시로 폴백한다.
 *   (v1.4.35: index.html 만 network-first 이고 app.js·lock.js 는 cache-first 여서
 *    업데이트 직후 새 HTML + 구버전 JS 가 섞이던 캐시 엇박자를 없앰)
 * - pdfjs/ · icons/ 정적 자원: cache-first
 */
const APP_VERSION = '1.4.38';
const SHELL_CACHE = 'moel-budget-shell-' + APP_VERSION;
const ENC_CACHE = 'moel-budget-enc-v1-1.4.38';   // data/*.enc 전부 — data/visual_extras.json.enc(로그인 후 요약 데이터) 포함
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

// 앱 코드(.js·.html·.css·manifest.json)인지 — pdfjs/·icons/·data/·pdf/ 는 제외
function isAppCodePath(pathname) {
  if (/\/(?:pdfjs|icons|data|pdf)\//.test(pathname)) return false;
  if (pathname.endsWith('/manifest.json')) return true;
  return /\.(?:html?|css|js)$/i.test(pathname);
}

// 버전 쿼리(?v=...)를 뗀 URL — SHELL_ASSETS 의 항목과 같은 캐시 키
function shellKey(url) {
  return url.origin + url.pathname;
}

// network-first: 온라인이면 항상 네트워크(no-cache 재검증)에서 받아 캐시 갱신, 실패 시에만 캐시 폴백
async function networkFirstShell(req, keyUrl) {
  const cache = await caches.open(SHELL_CACHE);
  const fromCache = async () => (await cache.match(keyUrl)) || (await cache.match(req, { ignoreSearch: true }));
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res && res.ok) {
      cache.put(keyUrl, res.clone()).catch(() => {});
      return res;
    }
    // HTTP 오류(404 등) — 정상 캐시본이 있으면 그걸 쓰고, 없으면 응답 그대로
    const cached = await fromCache();
    return cached || res;
  } catch (e) {
    const cached = await fromCache();
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!isInScope(url)) return;

  // version.json — 항상 네트워크 우선(no-store), 오프라인·실패 시에만 캐시 폴백
  // (요청마다 ?t= 타임스탬프가 붙으므로 캐시 키는 쿼리를 뗀 SHELL_ASSETS 의 ./version.json)
  if (url.pathname.endsWith('/version.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const keyUrl = shellKey(url);
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res && res.ok) cache.put(keyUrl, res.clone()).catch(() => {});
        return res;
      } catch (e) {
        const cached = (await cache.match(keyUrl)) || (await cache.match(req, { ignoreSearch: true }));
        if (cached) return cached;
        throw e;
      }
    })());
    return;
  }

  // 암호화 에셋(data/*.enc · pdf/*.enc) — 세대 URL(?v=pw_version) 기준 cache-first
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

  // 내비게이션(앱 셸 HTML) — 네트워크 우선, 실패 시 index.html 캐시
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    event.respondWith(networkFirstShell(req, new URL('./index.html', self.registration.scope).href));
    return;
  }

  // 앱 코드(.js · .html · .css · manifest.json) — 네트워크 우선(network-first), 실패 시에만 캐시
  if (isAppCodePath(url.pathname)) {
    event.respondWith(networkFirstShell(req, shellKey(url)));
    return;
  }

  // 그 밖의 정적 자원(pdfjs/ · icons/ 등) — cache-first
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  })());
});
