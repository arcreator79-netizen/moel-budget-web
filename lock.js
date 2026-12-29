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
  var cachedVersion = null;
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
