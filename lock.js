/* 2027 예산 사업 관리 — 잠금 화면 · 구글 시트(이름+개인코드) 로그인 · 자동 로그인 · 원격 차단 · pw_version 감시
 * - 로그인: 이름·개인코드를 GAS 웹앱(구글 시트 「예산 웹앱 사용자 관리」)에 verify 로 보내고,
 *           성공 응답 { ok:true, key, name } 의 key 로 budget_lite.json.enc 복호화 검증 후 통과
 * - 저장: moel_auth(AES JWK)·pw_version + moel_user_name·moel_user_code (다음 접속 자동 로그인·재확인용)
 * - 원격 차단: 자동 로그인으로 앱이 열릴 때마다, 그리고 앱이 다시 보일 때 백그라운드로 verify 재확인 →
 *           { ok:false, reason:"blocked" } 또는 "invalid" 이면 로컬 인증 키만 지우고 잠금 화면 + 서버 안내 메시지.
 *           네트워크 요청 자체가 실패(오프라인)할 때만 그대로 둬서 오프라인 PWA 캐시로 계속 쓸 수 있게 한다.
 * - 구버전 세션 차단: moel_auth 가 있어도 moel_user_name·moel_user_code 가 없으면(구버전 공용 비번 로그인 세션)
 *           유효한 로그인으로 인정하지 않고 인증 키를 지우고 잠금 화면 + "사용자 확인을 위해 이름과 개인코드로 다시 로그인해 주세요."
 *           (boot 때와 앱을 켜 둔 중 화면 복귀 때 모두 확인)
 * - 보호: 로그아웃·원격 차단·pw_version 변경 때도 개인 메모(note_*)와 IndexedDB(moel-budget-memo) 첨부는 지우지 않는다.
 * - version.json(pw_version)은 cache:'no-store'로 항상 확인. 다르면 저장 키 삭제 + "비밀번호가 변경되어 다시 입력해 주세요"
 * - 기기 기록(v1.4.12): 브라우저마다 고유 device_id(localStorage moel_device_id)와 기기 종류 라벨(Android·iPhone·iPad·Mac·Windows… UA 판별)을 만들어
 *           GAS verify 요청(주소 쿼리 + JSON 본문)에 함께 보낸다. 로그아웃·원격 차단·pw_version 변경 때도 지우지 않아
 *           같은 기기(브라우저)면 다시 로그인해도 같은 device_id 로 시트에 기록된다(구버전 GAS는 추가 파라미터를 무시해 그대로 동작).
 * - 새 버전 자동 반영(v1.4.46): 부팅 때 fetchVersion() 으로 받은 app_version 을 loadedAppVersion 으로 기억하고,
 *           포그라운드 복귀(visibilitychange → visible / focus, 마지막 확인 후 15초 이상)와 주기 확인(3분, 온라인·화면 표시 중) 때
 *           version.json 을 조용히 다시 읽어(fetchVersion) 서비스워커 업데이트(reg.update)도 함께 확인한다.
 *           서버 app_version 이 loadedAppVersion 과 다르면(새 버전 배포 감지) 암호화 캐시(.enc)를 선제 정리한 뒤,
 *           읽고 있는 모달·PDF 뷰어(.backdrop.open · .search-overlay.open · .zoom-viewer.open)가 없으면
 *           토스트("새 버전(vX.X.X)을 반영하고 있어요")와 함께 location.reload(), 읽는 중이면 pendingReload 로 잡아 두고
 *           상단 배너만 조용히 띄운 뒤 그 화면이 닫히는 순간(MutationObserver) 또는 다음 복귀 때 자동 리로드한다.
 *           reloading 플래그로 중복 리로드를 막고, 20초 안 3회를 넘는 자동 리로드는 무한 리로드 방지로 중단한다.
 * - 서비스워커 controllerchange(v1.4.46): 최초 설치(기존 controller 없음)는 hadController 로 구분해 무시하고,
 *           실제 업데이트 교체일 때만 서버 app_version 을 확인해 아직 구버전 페이지면 위와 같은 안전 리로드를 탄다.
 * - 수동 업데이트 버튼(v1.4.47): 메인 히어로 카드(.hero) 바로 밑 #manualUpdateBtn 을 누르면
 *           localStorage moel_manual_update_done_1447='1' 을 먼저 저장(일회성 — 다시 보이지 않게), .enc·moel-budget-shell-* 캐시를 정리하고,
 *           서비스워커 reg.update() 를 시도(최대 1.5초 대기)한 뒤 토스트("최신 버전을 불러오고 있어요...")와 함께 location.reload().
 *           이미 완료 플래그가 있으면 마운트 직후 버튼을 DOM 에서 제거해 다시 보이지 않는다.
 */
(function () {
  'use strict';
  var BASE = new URL('./', location.href).href;
  // 구글 시트 사용자 인증 웹 앱(Google Apps Script, scripts/gas_auth_code.gs 배포본)
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbydlAXFTCno533kFt5-8qAVYNCJIcloe2zM7dZDeGYPQGJaj0w-FZCbTMww65ZgRuTClg/exec';
  var LS_AUTH = 'moel_auth';
  var LS_PWVER = 'pw_version';
  var LS_USER_NAME = 'moel_user_name';
  var LS_USER_CODE = 'moel_user_code';
  var LS_DEVICE_ID = 'moel_device_id';
  var NOTICE_KEY = 'moel_lock_notice';
  var VERIFY_TIMEOUT_MS = 12000;
  var RECHECK_MIN_MS = 30000;
  // ---- 새 버전 자동 반영 (v1.4.46) ----
  var UPDATE_CHECK_MIN_MS = 15000;        // 포그라운드 복귀 때 최소 확인 간격
  var UPDATE_POLL_MS = 3 * 60 * 1000;     // 주기 확인(온라인·화면 표시 중) 3분
  var UPDATE_TOAST_MS = 900;              // 토스트를 보여 주고 리로드하기까지
  var UPDATE_LOOP_KEY = 'moel_update_reloads';
  var UPDATE_LOOP_WINDOW_MS = 20000;      // 무한 리로드 방지: 이 시간 안에
  var UPDATE_LOOP_MAX = 3;                //   자동 리로드가 3회를 넘으면 중단
  var UPDATE_BANNER_TEXT = '이 화면을 닫으면 자동 반영';
  // ---- 수동 업데이트 버튼 (v1.4.47) ----
  var LS_MANUAL_DONE = 'moel_manual_update_done_1447';
  var MANUAL_TOAST_TEXT = '최신 버전을 불러오고 있어요...';
  var MANUAL_TOAST_MS = 800;               // 토스트를 보여 주고 리로드하기까지
  var MANUAL_SW_UPDATE_TIMEOUT_MS = 1500;  // reg.update() 최대 대기
  var cachedVersion = null;
  var loadedAppVersion = null;            // 부팅 때 version.json 으로 받은 app_version (= 지금 페이지가 기준하는 버전)
  var lastCheckAt = 0;
  var pendingReload = null;               // { version } — 모달·뷰어를 읽는 중이라 미뤄 둔 자동 리로드
  var reloading = false;                  // location.reload() 중복 방지 가드
  var swRegistration = null;
  var overlayObserver = null;
  var updateToastTimer = null;
  var hadController = false;
  try { hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller); } catch (e) {}
  var appMounted = false;
  var watching = false;
  var blockWatchOn = false;
  var busy = false;
  var verifying = false;
  var lastVerifyAt = 0;
  var deviceIdMemo = null;

  function $(id) { return document.getElementById(id); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }

  async function clearEncCaches() {
    try {
      if (!window.caches) return;
      var keys = await caches.keys();
      await Promise.all(keys.filter(function (k) { return k.indexOf('moel-budget-enc') === 0; }).map(function (k) { return caches.delete(k); }));
    } catch (e) {}
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_ENC' });
      }
    } catch (e) {}
  }

  async function clearShellCaches() {
    try {
      if (!window.caches) return;
      var keys = await caches.keys();
      await Promise.all(keys.filter(function (k) { return k.indexOf('moel-budget-shell-') === 0; }).map(function (k) { return caches.delete(k); }));
    } catch (e) {}
  }

  async function fetchVersion() {
    var url = new URL('version.json', BASE).href + '?t=' + Date.now();
    var res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('version_http_' + res.status);
    return await res.json();
  }

  /* ---------- 자동 업데이트 안내 UI (토스트 · 상단 대기 배너) — 잠금 화면·앱·모달 위 모두에서 보이게 z-index 600 ---------- */
  function ensureUpdateUi() {
    if (document.getElementById('updateToast')) return;
    if (!document.body) return;
    var st = document.createElement('style');
    st.id = 'updateUiStyle';
    st.textContent =
      '.update-toast{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translate(-50%,12px);' +
      'background:rgb(17 18 20 / .92);color:#fff;font-size:13px;font-weight:600;line-height:1.4;padding:10px 16px;border-radius:12px;' +
      'max-width:min(86vw,420px);text-align:center;opacity:0;pointer-events:none;transition:opacity 160ms ease-out,transform 160ms ease-out;z-index:600;}' +
      '.update-toast.show{opacity:1;transform:translate(-50%,0);}' +
      '.update-banner{position:fixed;top:calc(8px + env(safe-area-inset-top));left:50%;transform:translate(-50%,-160%);' +
      'max-width:calc(100vw - 24px);box-sizing:border-box;background:rgb(23 63 99 / .96);color:#fff;font-size:12.5px;font-weight:700;' +
      'line-height:1.35;letter-spacing:-.01em;padding:8px 14px;border-radius:999px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' +
      'opacity:0;pointer-events:none;box-shadow:0 6px 18px rgb(0 0 0 / .22);transition:opacity 180ms ease-out,transform 180ms ease-out;z-index:600;}' +
      '.update-banner.show{opacity:1;transform:translate(-50%,0);}';
    (document.head || document.documentElement).appendChild(st);
    var toast = document.createElement('div');
    toast.id = 'updateToast';
    toast.className = 'update-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
    var banner = document.createElement('div');
    banner.id = 'updateBanner';
    banner.className = 'update-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    document.body.appendChild(banner);
  }

  function showUpdateToast(msg) {
    try {
      ensureUpdateUi();
      var t = document.getElementById('updateToast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      if (updateToastTimer) clearTimeout(updateToastTimer);
      updateToastTimer = setTimeout(function () { t.classList.remove('show'); }, 6000);
    } catch (e) {}
  }

  function showUpdateBanner(msg, version) {
    try {
      ensureUpdateUi();
      var b = document.getElementById('updateBanner');
      if (!b) return;
      b.textContent = msg;
      if (version) b.setAttribute('data-version', version); else b.removeAttribute('data-version');
      b.classList.add('show');
    } catch (e) {}
  }

  function hideUpdateBanner() {
    try {
      var b = document.getElementById('updateBanner');
      if (b) { b.classList.remove('show'); b.removeAttribute('data-version'); }
    } catch (e) {}
  }

  /* ---------- 새 버전 자동 반영 (v1.4.46) ----------
   * 서버 version.json 의 app_version 이 loadedAppVersion 과 다르면 새 배포로 본다.
   * - 읽는 중인 모달·PDF 뷰어(.backdrop.open, .search-overlay.open, .zoom-viewer.open)가 없으면
   *   .enc 캐시를 선제 정리하고 토스트 후 location.reload()
   * - 읽는 중이면 pendingReload 로 잡아 두고 상단 배너만 띄운 뒤, 모달이 닫히는 순간(MutationObserver)이나
   *   다음 복귀 때 같은 방식으로 리로드한다. reloading 플래그로 중복 리로드를 막는다.
   */
  function isReadingOverlayOpen() {
    try {
      return !!document.querySelector('.backdrop.open, .search-overlay.open, .zoom-viewer.open');
    } catch (e) { return false; }
  }

  function updatePendingBanner() {
    if (!pendingReload) return;
    showUpdateBanner('새 버전(v' + pendingReload.version + ') 준비됨 · ' + UPDATE_BANNER_TEXT, pendingReload.version);
  }

  function handleNewVersion(newVer) {
    if (reloading) return;
    if (pendingReload) {
      if (pendingReload.version !== newVer) { pendingReload.version = newVer; updatePendingBanner(); }
      return;
    }
    if (isReadingOverlayOpen()) {
      pendingReload = { version: newVer };
      updatePendingBanner();
      watchOverlayClose();
      return;
    }
    reloadForUpdate(newVer);
  }

  function watchOverlayClose() {
    if (overlayObserver) return;
    try {
      overlayObserver = new MutationObserver(function () {
        if (!pendingReload || reloading) return;
        if (isReadingOverlayOpen()) return;
        var ver = pendingReload.version;
        stopOverlayWatch();
        hideUpdateBanner();
        reloadForUpdate(ver);
      });
      // 모달·오버레이는 모두 class 'open' 토글로 열고 닫으므로 class 변화만 감시한다
      overlayObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true });
    } catch (e) {}
  }

  function stopOverlayWatch() {
    if (overlayObserver) {
      try { overlayObserver.disconnect(); } catch (e) {}
      overlayObserver = null;
    }
  }

  // 무한 리로드 방지 — 짧은 시간 안에 자동 리로드가 여러 번 겹치면 멈춘다
  function allowAutoReload(version) {
    try {
      var now = Date.now();
      var arr = [];
      try { arr = JSON.parse(ssGet(UPDATE_LOOP_KEY) || '[]') || []; } catch (e0) { arr = []; }
      arr = arr.filter(function (t) { return typeof t === 'number' && now - t < UPDATE_LOOP_WINDOW_MS; });
      if (arr.length >= UPDATE_LOOP_MAX) {
        console.warn('[lock] 자동 업데이트 리로드가 반복되어 중단합니다', version);
        return false;
      }
      arr.push(now);
      ssSet(UPDATE_LOOP_KEY, JSON.stringify(arr));
    } catch (e) {}
    return true;
  }

  async function reloadForUpdate(version) {
    if (reloading) return;
    if (!allowAutoReload(version)) return;
    reloading = true;
    pendingReload = null;
    stopOverlayWatch();
    hideUpdateBanner();
    showUpdateToast('새 버전(v' + version + ')을 반영하고 있어요');
    var started = Date.now();
    // 암호화 캐시(.enc) 선제 정리 — 새 버전의 셸·스크립트로 리로드하기 전에 옛 데이터 캐시를 비운다
    try { await clearEncCaches(); } catch (e) {}
    var wait = Math.max(0, UPDATE_TOAST_MS - (Date.now() - started));
    setTimeout(function () { location.reload(); }, wait);
  }

  // 미뤄 둔 새 버전이 있고 읽는 화면이 없으면 바로 반영한다 (다음 복귀·주기 확인 때)
  function applyPendingReloadIfReady() {
    if (!pendingReload || reloading) return false;
    if (isReadingOverlayOpen()) return false;
    var ver = pendingReload.version;
    stopOverlayWatch();
    hideUpdateBanner();
    reloadForUpdate(ver);
    return true;
  }

  /* ---------- 수동 업데이트(새로고침) 버튼 (v1.4.47) ----------
   * 메인 히어로 카드 바로 밑 버튼을 누르면 일회성으로 동작한다.
   * 1) 완료 플래그(moel_manual_update_done_1447)를 먼저 저장 → 새로고침 후에는 버튼을 숨긴다
   * 2) .enc 캐시 + moel-budget-shell-* 캐시 정리, 서비스워커 reg.update() 시도(최대 1.5초)
   * 3) 토스트("최신 버전을 불러오고 있어요...")와 함께 location.reload()
   * 오프라인이면 캐시를 비우고 리로드했을 때 빈 화면이 될 수 있어 안내만 띄우고 아무것도 바꾸지 않는다.
   */
  function manualUpdateDone() {
    return lsGet(LS_MANUAL_DONE) === '1';
  }

  function hideManualUpdateIfDone() {
    if (!manualUpdateDone()) return;
    var b = document.getElementById('manualUpdateBtn');
    if (b && b.parentNode) b.parentNode.removeChild(b);
  }

  async function manualRefresh() {
    if (reloading) return;
    if (navigator.onLine === false) {
      showUpdateToast('오프라인 상태예요. 연결한 뒤 다시 눌러 주세요.');
      return;
    }
    lsSet(LS_MANUAL_DONE, '1');
    reloading = true;
    pendingReload = null;
    stopOverlayWatch();
    hideUpdateBanner();
    var btn = document.getElementById('manualUpdateBtn');
    if (btn) { btn.classList.add('is-busy'); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    showUpdateToast(MANUAL_TOAST_TEXT);
    var started = Date.now();
    try { await clearEncCaches(); } catch (e) {}
    try { await clearShellCaches(); } catch (e) {}
    try {
      var reg = null;
      if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistration === 'function') {
        reg = await navigator.serviceWorker.getRegistration();
      }
      if (reg && typeof reg.update === 'function') {
        await Promise.race([
          Promise.resolve(reg.update()).catch(function () {}),
          new Promise(function (resolve) { setTimeout(resolve, MANUAL_SW_UPDATE_TIMEOUT_MS); })
        ]);
      }
    } catch (e) {}
    var wait = Math.max(0, MANUAL_TOAST_MS - (Date.now() - started));
    setTimeout(function () { location.reload(); }, wait);
  }

  function bindManualUpdate() {
    hideManualUpdateIfDone();
    var b = document.getElementById('manualUpdateBtn');
    if (!b || b.getAttribute('data-mu-bound') === '1') return;
    b.setAttribute('data-mu-bound', '1');
    b.addEventListener('click', function () { manualRefresh(); });
  }

  try { window.moelManualRefresh = manualRefresh; } catch (e) {}

  async function fetchEnc(rel, pwVersion) {
    var url = new URL(rel + '?v=' + encodeURIComponent(pwVersion), BASE).href;
    var res = await fetch(url);
    if (!res.ok) throw new Error('enc_http_' + res.status + '_' + rel);
    return new Uint8Array(await res.arrayBuffer());
  }

  async function fetchEncJson(rel, pwVersion, key) {
    var bytes = await fetchEnc(rel, pwVersion);
    var pt = await window.BudgetCrypto.decryptWithKey(key, bytes);
    return JSON.parse(new TextDecoder('utf-8').decode(pt));
  }

  /* ---------- 기기 식별 (브라우저별 고유 device_id · 기기 종류 라벨) ----------
   * device_id 는 localStorage moel_device_id 에 영구 보관한다. clearAuthStorage()·로그아웃·원격 차단·
   * pw_version 변경 때도 지우지 않아 같은 기기(브라우저)면 다시 로그인해도 같은 id 로 기기가 기록된다.
   */
  function newDeviceId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return String(window.crypto.randomUUID()).replace(/-/g, '').slice(0, 12);
      }
    } catch (e) {}
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        var arr = new Uint8Array(6);
        window.crypto.getRandomValues(arr);
        var hex = '';
        for (var i = 0; i < arr.length; i++) hex += ('0' + arr[i].toString(16)).slice(-2);
        return hex;
      }
    } catch (e) {}
    var chars = '0123456789abcdef';
    var out = '';
    for (var j = 0; j < 12; j++) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
  }
  function getDeviceId() {
    if (deviceIdMemo) return deviceIdMemo;
    var id = lsGet(LS_DEVICE_ID);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = newDeviceId();
      lsSet(LS_DEVICE_ID, id);
    }
    deviceIdMemo = id;
    return id;
  }
  function getDeviceLabel() {
    var ua = navigator.userAgent || '';
    var touch = navigator.maxTouchPoints || 0;
    if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && touch > 0)) return 'iPad';
    if (/iPhone|iPod/i.test(ua)) return 'iPhone';
    if (/Android/i.test(ua)) return 'Android';
    if (/CrOS/i.test(ua)) return 'ChromeOS';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
    if (/Linux/i.test(ua)) return 'Linux';
    return '기타';
  }
  function gasRequestUrl() {
    var sep = GAS_URL.indexOf('?') === -1 ? '?' : '&';
    return GAS_URL + sep + 'device_id=' + encodeURIComponent(getDeviceId()) + '&device_label=' + encodeURIComponent(getDeviceLabel());
  }

  /* ---------- 구글 시트 인증(GAS) verify ----------
   * CORS 미리 요청(OPTIONS)을 피하려고 text/plain 본문에 JSON 을 담아 POST 한다.
   * (GAS doPost 가 JSON 본문과 주소 쿼리 파라미터를 함께 읽는다. GET ?action=verify&... 도 동작하지만
   *  개인코드를 URL 에 남기지 않으려 POST 사용. device_id·device_label 은 주소 쿼리와 본문 양쪽에 담아 보낸다)
   * 응답: { ok:true, key, name } | { ok:false, reason, message }
   * 네트워크 실패·시간초과·비정상 응답은 throw (호출한 쪽에서 '오프라인/일시 오류'로 처리)
   */
  async function gasVerify(name, code) {
    var ctrl = null;
    var timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, VERIFY_TIMEOUT_MS);
      }
      var res = await fetch(gasRequestUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'verify', name: name, code: code, device_id: getDeviceId(), device_label: getDeviceLabel() }),
        cache: 'no-store',
        redirect: 'follow',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) throw new Error('gas_http_' + res.status);
      var text = await res.text();
      var data = null;
      try { data = JSON.parse(text); } catch (e) { data = null; }
      if (!data || typeof data !== 'object' || typeof data.ok !== 'boolean') throw new Error('gas_bad_response');
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ---------- 잠금 화면 UI ---------- */
  function showLock() {
    var ls = $('lockScreen');
    if (ls) ls.hidden = false;
    var ar = $('appRoot');
    if (ar) ar.hidden = true;
    document.documentElement.classList.add('lock-only');
  }
  function hideLock() {
    var ls = $('lockScreen');
    if (ls) ls.hidden = true;
    document.documentElement.classList.remove('lock-only');
  }
  function setLockBusy(b, text) {
    busy = !!b;
    var btn = $('lockSubmit');
    var nameInp = $('lockName');
    var codeInp = $('lockCode');
    var eyeBtn = $('lockCodeToggle');
    var st = $('lockStatus');
    if (btn) { btn.disabled = !!b; btn.textContent = b ? '확인 중…' : '열기'; }
    if (nameInp) nameInp.disabled = !!b;
    if (codeInp) codeInp.disabled = !!b;
    if (eyeBtn) eyeBtn.disabled = !!b;
    if (st) {
      st.textContent = b ? (text || '') : '';
      st.className = 'lock-status' + (b ? ' is-busy' : '');
    }
  }
  function setLockError(msg) {
    var st = $('lockStatus');
    if (!st) return;
    st.textContent = msg || '';
    st.className = 'lock-status' + (msg ? ' is-error' : '');
  }
  function setLockNotice(msg) {
    var n = $('lockNotice');
    if (!n) return;
    n.textContent = msg || '';
    n.hidden = !msg;
  }
  function setLockErrorMsgOnInput() {
    ['lockName', 'lockCode'].forEach(function (id) {
      var inp = $(id);
      if (!inp) return;
      inp.addEventListener('input', function () {
        var st = $('lockStatus');
        if (st && st.classList.contains('is-error')) setLockError('');
        setLockNotice('');
      });
    });
  }
  function setCodeVisible(show) {
    var inp = $('lockCode');
    var btn = $('lockCodeToggle');
    if (!inp || !btn) return;
    inp.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    btn.setAttribute('aria-label', show ? '개인코드 숨기기' : '개인코드 보기');
    btn.setAttribute('title', show ? '개인코드 숨기기' : '개인코드 보기');
  }
  function bindCodeToggle() {
    var btn = $('lockCodeToggle');
    var inp = $('lockCode');
    if (!btn || !inp) return;
    btn.addEventListener('click', function () {
      setCodeVisible(inp.type === 'password');
      try { inp.focus({ preventScroll: true }); } catch (e) {}
    });
  }

  function clearAuthStorage() {
    // 인증 키·재확인용 개인코드만 지운다. 개인 메모(note_*)·IndexedDB 첨부·기기 식별자(moel_device_id)는 건드리지 않는다.
    // (moel_user_name 은 다음 로그인 때 이름 칸을 채워 주려고 남긴다)
    lsDel(LS_AUTH);
    lsDel(LS_PWVER);
    lsDel(LS_USER_CODE);
  }

  async function clearAuthAndCaches() {
    clearAuthStorage();
    await clearEncCaches();
  }

  /* ---------- 앱 마운트 ---------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('script_load_' + src)); };
      document.body.appendChild(s);
    });
  }

  async function unlockWithKey(key, lite, version) {
    if (appMounted) return;
    var pwv = version.pw_version;
    var loaded = await Promise.all([
      fetchEncJson('data/budget_extras.json.enc', pwv, key),
      fetchEncJson('data/budget_index.json.enc', pwv, key),
      fetchEncJson('data/budget_details.json.enc', pwv, key),
      fetchEncJson('data/pdf_map.json.enc', pwv, key),
      fetchEncJson('data/budget_funds.json.enc', pwv, key),
      fetchEncJson('data/visual_extras.json.enc', pwv, key)
    ]);
    var extras = loaded[0], index = loaded[1], details = loaded[2], pdfMap = loaded[3], funds = loaded[4], visual = loaded[5];

    window.BudgetFunds = funds;
    // v1.4.34: 예산구조·프로그램별·대상·테마별 요약 수치·각주(평문 app.js 에서 분리한 데이터)
    window.BudgetVisual = visual;
    window.BudgetApi.init({
      lite: lite, extras: extras, index: index, details: details, pdfMap: pdfMap,
      key: key, pwVersion: pwv, baseUrl: BASE
    });
    window.BudgetApi.installFetchShim();

    // 앱 마크업(템플릿)을 지금 DOM으로 옮긴다 — 로그인 전에는 비어 있다.
    var tpl = $('appTpl');
    var root = $('appRoot');
    if (tpl && root) {
      root.appendChild(tpl.content.cloneNode(true));
      tpl.remove();
    }
    var kw = $('kukchwiBody');
    if (kw && funds && funds.kukchwi_html) kw.innerHTML = funds.kukchwi_html;
    var lnb = $('loanBody');
    if (lnb && funds && funds.loan_html) lnb.innerHTML = funds.loan_html;
    var ytb = $('yetaBody');
    if (ytb && funds && funds.yeta_html) ytb.innerHTML = funds.yeta_html;
    var agb = $('agendaBody');
    if (agb && funds && funds.agenda_html) agb.innerHTML = funds.agenda_html;
    var tcb = $('totalCostBody');
    if (tcb && funds && funds.totalcost_html) tcb.innerHTML = funds.totalcost_html;
    var osb = $('outsourceBody');
    if (osb && funds && funds.outsource_html) osb.innerHTML = funds.outsource_html;

    window.initialData = lite;
    hideLock();
    if (root) root.hidden = false;
    document.documentElement.classList.add('app-ready');
    appMounted = true;
    setLockNotice('');
    setLockError('');
    try {
      await loadScript('app.js?v=' + encodeURIComponent(version.app_version || '1'));
    } catch (e) {
      console.warn('[lock] app.js load failed', e);
    }
    bindLockNow();
    bindManualUpdate();
    startVersionWatch(version);
    startBlockWatch();
  }

  function bindLockNow() {
    var b = $('lockNowBtn');
    if (!b) return;
    b.addEventListener('click', function () {
      lsDel(LS_AUTH);
      lsDel(LS_PWVER);
      lsDel(LS_USER_NAME);
      lsDel(LS_USER_CODE);
      location.reload();
    });
  }

  /* ---------- 비밀번호 변경 · 새 버전 배포 감지 (앱을 켜 둔 사이에도) ----------
   * v1.4.46: 비밀번호(pw_version) 변경 감지에 더해, 서버 app_version 이 loadedAppVersion 과 달라지면
   *           새 버전 자동 반영(handleNewVersion)을 탄다. 포그라운드 복귀(visibilitychange·focus·pageshow·online) 때는
   *           마지막 확인 후 15초가 지났으면 fetchVersion() 과 reg.update() 를 조용히 실행하고,
   *           온라인·화면 표시 중에는 3분 간격으로도 확인한다.
   */
  function startVersionWatch(version) {
    if (watching) return;
    watching = true;
    async function check() {
      if (reloading) return;
      var now = Date.now();
      if (now - lastCheckAt < UPDATE_CHECK_MIN_MS) return;
      lastCheckAt = now;
      var v = null;
      try { v = await fetchVersion(); } catch (e) { v = null; }
      if (v && !reloading) {
        var storedVer = lsGet(LS_PWVER);
        var changed = (v.pw_version !== version.pw_version) || (storedVer != null && String(storedVer) !== String(v.pw_version));
        if (changed) { forceLockForPwChange(); return; }
        var sv = (v.app_version != null) ? String(v.app_version) : '';
        if (sv && loadedAppVersion && sv !== loadedAppVersion) { handleNewVersion(sv); return; }
      }
      // 버전 변경이 없어도 서비스워커 업데이트는 조용히 확인한다
      try {
        if (swRegistration && typeof swRegistration.update === 'function') {
          var up = swRegistration.update();
          if (up && typeof up.catch === 'function') up.catch(function () {});
        }
      } catch (e) {}
    }
    function onForeground() {
      if (applyPendingReloadIfReady()) return;
      check();
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') onForeground();
    });
    window.addEventListener('focus', onForeground);
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) onForeground(); });
    window.addEventListener('online', onForeground);
    // 주기 확인: 온라인이고 화면이 보일 때만
    try {
      setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        if (navigator.onLine === false) return;
        if (applyPendingReloadIfReady()) return;
        check();
      }, UPDATE_POLL_MS);
    } catch (e) {}
  }

  async function forceLockForPwChange() {
    if (!appMounted) return;
    appMounted = false;
    await clearAuthAndCaches();
    ssSet(NOTICE_KEY, 'pw_changed');
    location.reload();
  }

  /* ---------- 원격 차단 재확인 (자동 로그인 직후 · 앱이 다시 보일 때) ---------- */
  function startBlockWatch() {
    if (blockWatchOn) return;
    blockWatchOn = true;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') backgroundVerify(false);
    });
    window.addEventListener('focus', function () { backgroundVerify(false); });
    window.addEventListener('pageshow', function (ev) {
      if (ev.persisted) backgroundVerify(false);
    });
  }

  async function backgroundVerify(force) {
    if (verifying || !appMounted) return;
    if (!lsGet(LS_AUTH)) return;
    var name = lsGet(LS_USER_NAME);
    var code = lsGet(LS_USER_CODE);
    if (!name || !code) {
      // 구버전(시트 연동 이전 공용 비번) 세션: 이름·개인코드가 없으면 유효한 로그인으로 인정하지 않고 즉시 잠금
      await forceLockForBlocked('사용자 확인을 위해 이름과 개인코드로 다시 로그인해 주세요.');
      return;
    }
    var now = Date.now();
    if (!force && now - lastVerifyAt < RECHECK_MIN_MS) return;
    verifying = true;
    lastVerifyAt = now;
    try {
      var vr = await gasVerify(name, code);
      if (vr && vr.ok === false && (vr.reason === 'blocked' || vr.reason === 'invalid')) {
        await forceLockForBlocked(vr.message || (vr.reason === 'blocked' ? '접속 권한이 중지되었습니다.' : '이름 또는 개인코드를 확인해 주세요.'));
      }
      // busy·unknown_action 같은 일시 오류는 그대로 둔다
    } catch (e) {
      // 오프라인·시간초과·네트워크 오류 → 저장된 키로 계속 사용 (오프라인 PWA 캐시 유지)
    } finally {
      verifying = false;
    }
  }

  async function forceLockForBlocked(message) {
    var msg = message || '접속 권한이 중지되었습니다.';
    clearAuthStorage();
    await clearEncCaches();
    ssSet(NOTICE_KEY, JSON.stringify({ kind: 'blocked', msg: msg }));
    if (appMounted) {
      appMounted = false;
      location.reload();
      return;
    }
    // 앱이 아직 열리기 전이면 잠금 화면에 안내만 띄운다
    showLock();
    setLockBusy(false);
    setLockNotice(msg);
  }

  /* ---------- 로그인 폼 ---------- */
  async function signInWithKey(pwKey, userName, userCode, displayName, version) {
    var pwv = version.pw_version;
    var enc = await fetchEnc('data/budget_lite.json.enc', pwv);
    var key = await window.BudgetCrypto.deriveKeyFromEnc(pwKey, enc);
    var pt = await window.BudgetCrypto.decryptWithKey(key, enc);
    var lite = JSON.parse(new TextDecoder('utf-8').decode(pt));
    var jwk = await window.BudgetCrypto.exportKey(key);
    lsSet(LS_AUTH, JSON.stringify({ key: jwk, pw_version: pwv, created: Date.now(), name: displayName }));
    lsSet(LS_PWVER, String(pwv));
    lsSet(LS_USER_NAME, displayName);
    lsSet(LS_USER_CODE, userCode);
    lastVerifyAt = Date.now();
    var codeInp = $('lockCode');
    if (codeInp) codeInp.value = '';
    setCodeVisible(false);
    await unlockWithKey(key, lite, version);
    setLockBusy(false);
  }

  function bindForm() {
    var form = $('lockForm');
    if (!form) return;
    var nameInp = $('lockName');
    var codeInp = $('lockCode');
    // 이름 칸에서 엔터 → 개인코드 칸이 비어 있으면 그 칸으로 이동, 아니면 폼 제출(기본 동작)
    if (nameInp && codeInp) {
      nameInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !codeInp.value.trim()) {
          e.preventDefault();
          try { codeInp.focus(); } catch (er) {}
        }
      });
    }
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (busy) return;
      var name = nameInp ? nameInp.value.trim() : '';
      var code = codeInp ? codeInp.value.trim() : '';
      if (!name) { setLockError('이름을 입력해 주세요.'); if (nameInp) nameInp.focus(); return; }
      if (!code) { setLockError('개인코드를 입력해 주세요.'); if (codeInp) codeInp.focus(); return; }
      setLockError('');
      setLockNotice('');
      setLockBusy(true, '확인 중…');
      var version = cachedVersion;
      try { version = await fetchVersion(); cachedVersion = version; } catch (e0) {}
      if (!version) {
        setLockBusy(false);
        setLockError('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      var vr = null;
      try {
        vr = await gasVerify(name, code);
      } catch (netErr) {
        setLockBusy(false);
        setLockError('인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        if (codeInp) { try { codeInp.select(); } catch (e2) {} }
        return;
      }
      if (!vr.ok) {
        setLockBusy(false);
        var reason = String(vr.reason || '');
        var msg = vr.message || (reason === 'blocked' ? '접속 권한이 중지되었습니다.' : '이름 또는 개인코드를 확인해 주세요.');
        setLockError(msg);
        if (reason === 'blocked' || reason === 'invalid') clearAuthStorage();
        if (codeInp) { try { codeInp.select(); } catch (e3) {} }
        return;
      }
      try {
        await signInWithKey(String(vr.key || ''), name, code, String(vr.name || name), version);
      } catch (err) {
        setLockBusy(false);
        var ename = err && err.name;
        if (ename === 'OperationError' || ename === 'SyntaxError' || ename === 'DataError') {
          setLockError('자료를 여는 열쇠가 현재 자료와 맞지 않습니다. 관리자에게 문의해 주세요.');
        } else {
          setLockError('불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
        if (codeInp) { try { codeInp.select(); } catch (e4) {} }
      }
    });
  }

  function bindVisibility() {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || appMounted) return;
      var nameInp = $('lockName');
      var codeInp = $('lockCode');
      var target = (nameInp && !nameInp.value.trim()) ? nameInp : codeInp;
      if (target && !target.disabled) {
        try { target.focus({ preventScroll: true }); } catch (e) {}
      }
    });
  }

  /* ---------- 부팅 ---------- */
  function takeNotice() {
    var raw = ssGet(NOTICE_KEY);
    if (raw) ssDel(NOTICE_KEY);
    if (!raw) return null;
    if (raw === 'pw_changed') return { kind: 'pw_changed', msg: '비밀번호가 변경되어 다시 입력해 주세요' };
    try {
      var o = JSON.parse(raw);
      if (o && o.kind === 'blocked') return { kind: 'blocked', msg: o.msg || '접속 권한이 중지되었습니다.' };
    } catch (e) {}
    return null;
  }

  async function boot() {
    showLock();
    bindForm();
    bindVisibility();
    bindCodeToggle();
    setLockErrorMsgOnInput();

    var notice = takeNotice();
    if (notice && notice.kind === 'blocked') setLockNotice(notice.msg);

    var savedName = lsGet(LS_USER_NAME);
    var nameInp = $('lockName');
    if (savedName && nameInp && !nameInp.value) nameInp.value = savedName;

    try {
      cachedVersion = await fetchVersion();
    } catch (e) {
      setLockError('서버에 연결하지 못했습니다. 잠시 후 새로고침해 주세요.');
      return;
    }
    var v = cachedVersion;
    // v1.4.46: 이 페이지가 기준하는 서버 app_version 을 기억하고, 잠금 화면에 떠 있는 동안에도 새 버전을 감시한다
    loadedAppVersion = (v.app_version != null) ? String(v.app_version) : null;
    startVersionWatch(v);
    var verEl = $('lockVersion');
    if (verEl) verEl.textContent = 'v' + (v.app_version || '1.0') + ' · © 2027년 고용노동부 예산팀';

    var authRaw = lsGet(LS_AUTH);
    var storedVer = lsGet(LS_PWVER);

    if (authRaw) {
      // 구버전(시트 연동 이전 공용 비번) 로그인 세션은 유효한 세션으로 인정하지 않는다.
      // moel_user_name·moel_user_code 가 없으면 인증 키를 지우고 이름·개인코드 재로그인 안내를 띄운다.
      if (!lsGet(LS_USER_NAME) || !lsGet(LS_USER_CODE)) {
        await clearAuthAndCaches();
        setLockBusy(false);
        setLockNotice('사용자 확인을 위해 이름과 개인코드로 다시 로그인해 주세요.');
        return;
      }
      if (String(storedVer) !== String(v.pw_version)) {
        await clearAuthAndCaches();
        setLockNotice('비밀번호가 변경되어 다시 입력해 주세요');
        setLockBusy(false);
        return;
      }
      // 재방문: 저장된 키로 즉시 자동 복호화 → 로그인 화면 없이 앱 진입
      try {
        setLockBusy(true, '자동 로그인 중…');
        var auth = JSON.parse(authRaw);
        var key = await window.BudgetCrypto.importKey(auth.key);
        var liteBytes = await fetchEnc('data/budget_lite.json.enc', v.pw_version);
        var pt = await window.BudgetCrypto.decryptWithKey(key, liteBytes);
        var lite = JSON.parse(new TextDecoder('utf-8').decode(pt));
        // 저장된 키가 현재 salt 세대와 맞지 않으면 여기서 실패한다 → 다시 로그인
        await unlockWithKey(key, lite, v);
        setLockBusy(false);
        // 앱이 열린 직후 백그라운드로 원격 차단(허용 X·명단에서 빠짐) 재확인 — 응답 오면 즉시 잠금
        backgroundVerify(true);
        return;
      } catch (e) {
        await clearAuthAndCaches();
        setLockBusy(false);
        setLockNotice('저장된 로그인 정보가 만료되었습니다. 비밀번호를 다시 입력해 주세요');
        return;
      }
    }
    setLockBusy(false);
  }

  /* ---------- 서비스워커 컨트롤러 교체 감지 (v1.4.46) ----------
   * - 최초 설치·첫 claim(hadController=false)에는 아무것도 하지 않는다 → 무한 리로드 방지
   * - 실제 업데이트로 컨트롤러가 바뀌면 서버 app_version 을 확인해, 이 페이지가 아직 구버전일 때만
   *   위와 같은 안전 리로드(handleNewVersion → 모달 열려 있으면 대기, 아니면 캐시 정리 + 토스트 + 리로드)를 탄다
   */
  async function onServiceWorkerControllerChange() {
    if (reloading) return;
    var v = null;
    try { v = await fetchVersion(); } catch (e) { v = null; }
    if (reloading) return;
    var sv = (v && v.app_version != null) ? String(v.app_version) : '';
    if (sv && loadedAppVersion && sv !== loadedAppVersion) handleNewVersion(sv);
  }

  // Service Worker 등록 (PWA · 아이폰 홈 화면 추가)
  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController) { hadController = true; return; }
        onServiceWorkerControllerChange();
      });
    } catch (e) {}
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register(new URL('sw.js', BASE).href, { scope: BASE }).then(function (reg) {
          swRegistration = reg;
          return reg;
        }).catch(function () {});
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
