/* 2027 예산 사업 관리 — 잠금 화면 · 로그인 유지 · 비밀번호 버전(pw_version) 자동 리프레시
 * - version.json(pw_version)은 cache:'no-store'로 항상 확인
 * - 첫 로그인: PBKDF2 → AES 키 파생 → budget_lite.json.enc 복호화 성공 = 인증
 * - 저장: moel_auth(localStorage, JWK+salt 아님) + pw_version
 * - pw_version 이 다르면 저장 키 삭제 후 잠금 화면 + "비밀번호가 변경되어 다시 입력해 주세요"
 */
(function () {
  'use strict';
  var BASE = new URL('./', location.href).href;
  var LS_AUTH = 'moel_auth';
  var LS_PWVER = 'pw_version';
  var NOTICE_KEY = 'moel_lock_notice';
  var cachedVersion = null;
  var appMounted = false;
  var watching = false;
  var busy = false;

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

  async function fetchVersion() {
    var url = new URL('version.json', BASE).href + '?t=' + Date.now();
    var res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('version_http_' + res.status);
    return await res.json();
  }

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
    var inp = $('lockPassword');
    var st = $('lockStatus');
    if (btn) { btn.disabled = !!b; btn.textContent = b ? '확인 중…' : '열기'; }
    if (inp) inp.disabled = !!b;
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
    var inp = $('lockPassword');
    if (!inp) return;
    inp.addEventListener('input', function () {
      var st = $('lockStatus');
      if (st && st.classList.contains('is-error')) setLockError('');
      setLockNotice('');
    });
  }

  async function clearAuthAndCaches() {
    lsDel(LS_AUTH);
    lsDel(LS_PWVER);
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
      fetchEncJson('data/budget_funds.json.enc', pwv, key)
    ]);
    var extras = loaded[0], index = loaded[1], details = loaded[2], pdfMap = loaded[3], funds = loaded[4];

    window.BudgetFunds = funds;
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
    startVersionWatch(version);
  }

  function bindLockNow() {
    var b = $('lockNowBtn');
    if (!b) return;
    b.addEventListener('click', function () {
      lsDel(LS_AUTH);
      lsDel(LS_PWVER);
      location.reload();
    });
  }

  /* ---------- 비밀번호 변경 감지 (앱을 켜 둔 사이에도) ---------- */
  function startVersionWatch(version) {
    if (watching) return;
    watching = true;
    var lastCheck = 0;
    async function check() {
      var now = Date.now();
      if (now - lastCheck < 15000) return;
      lastCheck = now;
      try {
        var v = await fetchVersion();
        var storedVer = lsGet(LS_PWVER);
        var changed = (v.pw_version !== version.pw_version) || (String(storedVer) !== String(v.pw_version));
        if (changed) forceLockForPwChange();
      } catch (e) {}
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) check(); });
  }

  async function forceLockForPwChange() {
    if (!appMounted) return;
    appMounted = false;
    await clearAuthAndCaches();
    ssSet(NOTICE_KEY, 'pw_changed');
    location.reload();
  }

  /* ---------- 로그인 폼 ---------- */
  function bindForm() {
    var form = $('lockForm');
    if (!form) return;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (busy) return;
      var input = $('lockPassword');
      var pw = input ? input.value : '';
      if (!pw) { setLockError('비밀번호를 입력해 주세요.'); if (input) input.focus(); return; }
      setLockError('');
      setLockNotice('');
      setLockBusy(true, '확인 중…');
      try {
        var version = cachedVersion;
        try { version = await fetchVersion(); cachedVersion = version; } catch (e) {}
        if (!version) throw new Error('version_unavailable');
        var enc = await fetchEnc('data/budget_lite.json.enc', version.pw_version);
        var key = await window.BudgetCrypto.deriveKeyFromEnc(pw, enc);
        var pt = await window.BudgetCrypto.decryptWithKey(key, enc);
        var lite = JSON.parse(new TextDecoder('utf-8').decode(pt));
        var jwk = await window.BudgetCrypto.exportKey(key);
        lsSet(LS_AUTH, JSON.stringify({ key: jwk, pw_version: version.pw_version, created: Date.now() }));
        lsSet(LS_PWVER, String(version.pw_version));
        if (input) input.value = '';
        await unlockWithKey(key, lite, version);
        setLockBusy(false);
      } catch (err) {
        setLockBusy(false);
        var name = err && err.name;
        if (name === 'OperationError' || name === 'SyntaxError' || name === 'DataError') {
          setLockError('비밀번호가 올바르지 않습니다.');
        } else {
          setLockError('불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
        if (input) { try { input.select(); } catch (e) {} }
      }
    });
  }

  function bindVisibility() {
    document.addEventListener('visibilitychange', function () {
      var inp = $('lockPassword');
      if (document.visibilityState === 'visible' && inp && !inp.disabled && !appMounted) {
        try { inp.focus({ preventScroll: true }); } catch (e) {}
      }
    });
  }

  /* ---------- 부팅 ---------- */
  async function boot() {
    showLock();
    bindForm();
    bindVisibility();
    setLockErrorMsgOnInput();

    var notice = ssGet(NOTICE_KEY);
    if (notice) ssDel(NOTICE_KEY);
    if (notice === 'pw_changed') setLockNotice('비밀번호가 변경되어 다시 입력해 주세요');

    try {
      cachedVersion = await fetchVersion();
    } catch (e) {
      setLockError('서버에 연결하지 못했습니다. 잠시 후 새로고침해 주세요.');
      return;
    }
    var v = cachedVersion;
    var verEl = $('lockVersion');
    if (verEl) verEl.textContent = 'v' + (v.app_version || '1.0') + ' · © 2027년 고용노동부 예산팀';

    var authRaw = lsGet(LS_AUTH);
    var storedVer = lsGet(LS_PWVER);

    if (authRaw) {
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

  // Service Worker 등록 (PWA · 아이폰 홈 화면 추가)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register(new URL('sw.js', BASE).href, { scope: BASE }).catch(function () {});
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
