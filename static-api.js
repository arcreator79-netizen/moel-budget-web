/* 2027 예산 사업 관리 — 정적(암호화) 데이터 API 브리지
 * 기존 미니앱(app.py)의 api/* 응답을 브라우저 메모리(복호화된 JSON)에서 동일하게 만들어 준다.
 * 로그인 전에는 init()/installFetchShim()이 호출되지 않으므로 아무 데이터도 메모리에 없다.
 */
(function () {
  'use strict';
  var PDF_CHUNK_SIZE = 172000;
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  var S = null;
  var installed = false;
  var pdfBytesCache = new Map();   // 파일명 -> Promise<Uint8Array>
  var summaryBytesPromise = null;
  var dec = new TextDecoder('utf-8');

  function stripWsLower(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }

  /* ---------- app.py 의 parse_contacts 포팅 ---------- */
  function formatPhone(digits) {
    var d = String(digits).replace(/\D/g, '');
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) {
      if (d.indexOf('02') === 0) return d.slice(0, 2) + '-' + d.slice(2, 6) + '-' + d.slice(6);
      return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    }
    if (d.length === 9 && d.indexOf('02') === 0) return d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5);
    return d;
  }

  function parseContacts(raw) {
    if (!raw || !String(raw).trim()) return [];
    var s = String(raw).replace(/\s+/g, ' ').trim();
    var buf = '';
    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === '/' && depth > 0) continue;
      buf += ch;
    }
    s = buf;
    var out = [];
    var phoneRe = /(0\d{1,2})[-\s]?(\d{3,4})[-\s]?(\d{4})/g;
    var segs = s.split(/\s*\/\s*|↳\s*|,?\s*<\s*/);
    for (var si = 0; si < segs.length; si++) {
      var seg = segs[si].replace(/^[ ,/]+|[ ,/]+$/g, '');
      if (!seg) continue;
      var lastEnd = 0;
      phoneRe.lastIndex = 0;
      var m;
      while ((m = phoneRe.exec(seg)) !== null) {
        var phone = formatPhone(m[0]);
        var pre = seg.slice(lastEnd, m.index).replace(/^[ ,]+|[ ,]+$/g, '');
        lastEnd = m.index + m[0].length;
        pre = pre.replace(/^\d+\)\s*/, '');
        var role = pre;
        var name = '';
        if (pre.indexOf('(') >= 0) {
          var p = pre.lastIndexOf('(');
          var rolePart = pre.slice(0, p);
          var inner = pre.slice(p + 1);
          role = rolePart.replace(/^[ ,]+|[ ,]+$/g, '');
          inner = inner.replace(/[, ]*(?:휴대번호|연락처|전화번호|전화|번호)\s*$/, '').replace(/^[ ,]+|[ ,]+$/g, '');
          if (inner.indexOf(',') >= 0) {
            var ci = inner.lastIndexOf(',');
            role = (role + ' ' + inner.slice(0, ci)).trim();
            name = inner.slice(ci + 1).trim();
          } else {
            name = inner;
          }
        } else {
          name = pre.trim();
          role = '';
        }
        if (role.indexOf(')') >= 0) role = role.slice(role.lastIndexOf(')') + 1);
        if (role.indexOf(',') >= 0) role = role.slice(role.lastIndexOf(',') + 1);
        role = role.replace(/^[-–•·\s]+/, '').trim();
        name = name.replace(/^[-–•·\s]+/, '').trim();
        name = name.replace(/^[),\s]+/, '').replace(/[(\s]+$/, '').trim();
        role = role.replace(/^[),\s]+/, '').replace(/[)\s]+$/, '').trim();
        if (!name && role) { name = role; role = ''; }
        if (name === '휴대번호' || !name) name = name || pre.trim();
        if (name && !role) role = '';
        if (name || role) out.push({ role: role, name: name, phone: phone });
      }
    }
    return out;
  }

  function detailKey(proj) {
    var code = proj && proj.code ? proj.code : '';
    var count = (S && S.codeCounts[code]) || 0;
    if (count <= 1) return code;
    var pf = proj.pdf_file || '';
    if (pf) return code + '::' + pf;
    return code + '::acct:' + (proj.account || '');
  }

  function basename(p) {
    var s = String(p == null ? '' : p).replace(/\\/g, '/');
    return s.split('/').pop();
  }

  /* ---------- 복호화된 PDF 바이트 ---------- */
  function encAssetUrl(rel) {
    var q = '?v=' + encodeURIComponent(S.pwVersion);
    return new URL(rel + q, S.baseUrl).href;
  }

  function getPdfBytes(file) {
    var name = basename(file);
    if (!name) return Promise.reject(new Error('pdf_name_missing'));
    if (pdfBytesCache.has(name)) return pdfBytesCache.get(name);
    var p = (async function () {
      // 범용 파일명 인코딩(한글 등) 대응
      var url = encAssetUrl('pdf/' + encodeURIComponent(name) + '.enc');
      var res = await nativeFetch(url);
      if (!res.ok) throw new Error('pdf_enc_http_' + res.status);
      var bytes = new Uint8Array(await res.arrayBuffer());
      var pt = await window.BudgetCrypto.decryptWithKey(S.key, bytes);
      return pt;
    })();
    pdfBytesCache.set(name, p);
    p.catch(function () { pdfBytesCache.delete(name); });
    // 캐시 상한 (복호화 원문은 큼): 4개 초과 시 오래된 것 삭제
    if (pdfBytesCache.size > 4) {
      var oldest = pdfBytesCache.keys().next().value;
      if (oldest !== name) pdfBytesCache.delete(oldest);
    }
    return p;
  }

  function getSummaryBytes() {
    if (!summaryBytesPromise) {
      summaryBytesPromise = (async function () {
        var res = await nativeFetch(encAssetUrl('data/summary_pdf.enc'));
        if (!res.ok) throw new Error('summary_enc_http_' + res.status);
        var bytes = new Uint8Array(await res.arrayBuffer());
        return await window.BudgetCrypto.decryptWithKey(S.key, bytes);
      })();
      summaryBytesPromise.catch(function () { summaryBytesPromise = null; });
    }
    return summaryBytesPromise;
  }

  /* ---------- api/* 라우트 (app.py 와 같은 응답 형태) ---------- */
  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  function apiSearch(q) {
    var qq = stripWsLower(q);
    var hits = {};
    if (!qq) return { hits: hits };
    var projects = (S.index && S.index.projects) || [];
    for (var i = 0; i < projects.length; i++) {
      var p = projects[i];
      if (p.is_other_ministry) continue;
      var matched = null;
      var labels = p.sub_labels || [];
      for (var j = 0; j < labels.length; j++) {
        if (stripWsLower(labels[j]).indexOf(qq) >= 0) { matched = labels[j]; break; }
      }
      if (!matched) {
        var contacts = p.contacts || '';
        var names = contacts.replace(/\([0-9\-\s]+\)/g, '');
        if (names && stripWsLower(names).indexOf(qq) >= 0) matched = '담당: ' + contacts;
      }
      if (matched) hits[detailKey(p)] = matched;
    }
    return { hits: hits };
  }

  function apiProject(params) {
    var code = (params.get('code') || '').trim();
    var name = (params.get('name') || '').trim();
    var pdfFile = (params.get('pdf_file') || '').trim();
    var account = (params.get('account') || '').trim();
    var projects = (S.index && S.index.projects) || [];
    var cands = [];
    if (code) {
      for (var i = 0; i < projects.length; i++) if (projects[i].code === code) cands.push(projects[i]);
    }
    var target = null;
    if (code && cands.length) {
      if (pdfFile) { for (var a = 0; a < cands.length; a++) if (cands[a].pdf_file === pdfFile) { target = cands[a]; break; } }
      if (!target && account) { for (var b = 0; b < cands.length; b++) if ((cands[b].account || '') === account) { target = cands[b]; break; } }
      if (!target && name) { for (var c = 0; c < cands.length; c++) if (cands[c].name === name) { target = cands[c]; break; } }
      if (!target) target = cands[0];
    }
    if (!target) return jsonResponse({ error: 'not_found' }, 404);
    var dk = detailKey(target);
    var details = (S.details && S.details[dk]) || {};
    var proj = {};
    for (var k in target) {
      if (!Object.prototype.hasOwnProperty.call(target, k)) continue;
      if (k === 'overview' || k === 'gov_proposal' || k === 'sub_labels') continue;
      proj[k] = target[k];
    }
    proj.contacts_parsed = parseContacts(target.contacts || '');
    proj.detail_key = dk;
    return jsonResponse({ project: proj, details: details });
  }

  function apiCongress() {
    var entries = [];
    var projects = (S.index && S.index.projects) || [];
    for (var i = 0; i < projects.length; i++) {
      var p = projects[i];
      var cl = p.congress || [];
      for (var j = 0; j < cl.length; j++) {
        var c = cl[j];
        if (!c || typeof c !== 'object') continue;
        entries.push({
          key: detailKey(p),
          code: p.code || '',
          pdf_file: p.pdf_file || '',
          pname: p.name || '',
          dept: p.dept || '',
          account: p.account || '',
          name: c.name || '',
          diff_eok: c.diff_eok == null ? 0 : c.diff_eok,
          type: c.type || '',
          tag: c.tag || '',
          note: c.note || ''
        });
      }
    }
    return {
      summary: (S.index && S.index.congress_summary) || {},
      entries: entries,
      unmatched: (S.index && S.index.congress_unmatched) || []
    };
  }

  function resolvePdfName(params) {
    var file = (params.get('file') || '').trim();
    if (file) file = basename(file);
    var code = (params.get('code') || '').trim();
    if (!file && code) {
      var projects = (S.index && S.index.projects) || [];
      for (var i = 0; i < projects.length; i++) {
        if (projects[i].code === code && projects[i].pdf_file) { file = basename(projects[i].pdf_file); break; }
      }
    }
    return file;
  }

  function apiPdfFile(params) {
    var file = resolvePdfName(params);
    var meta = file && S.pdfMap && S.pdfMap.files ? S.pdfMap.files[file] : null;
    if (!meta || !(meta.size > 0)) return jsonResponse({ exists: false, error: 'not_found' }, 404);
    var size = Number(meta.size);
    return jsonResponse({
      exists: true,
      size: size,
      chunk: PDF_CHUNK_SIZE,
      chunks: Math.ceil(size / PDF_CHUNK_SIZE),
      file: file
    });
  }

  async function apiPdfChunk(params) {
    var offset = parseInt(params.get('offset') || '0', 10);
    var length = parseInt(params.get('length') || String(PDF_CHUNK_SIZE), 10);
    if (!isFinite(offset) || !isFinite(length) || offset < 0 || length <= 0) {
      return jsonResponse({ error: 'invalid_range' }, 400);
    }
    length = Math.min(length, PDF_CHUNK_SIZE);
    var file = resolvePdfName(params);
    var meta = file && S.pdfMap && S.pdfMap.files ? S.pdfMap.files[file] : null;
    if (!meta) return jsonResponse({ error: 'not_found' }, 404);
    var total = Number(meta.size);
    if (offset > total) return jsonResponse({ error: 'out_of_range' }, 416);
    var bytes = await getPdfBytes(file);
    var slice = bytes.subarray(offset, Math.min(offset + length, total));
    return new Response(slice, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Pdf-Total-Size': String(total),
        'X-Pdf-Offset': String(offset),
        'X-Pdf-Length': String(slice.byteLength)
      }
    });
  }

  async function routeApi(route, params) {
    switch (route) {
      case 'extras': return jsonResponse(S.extras || { v: 1, n: [], i: [], s: null });
      case 'search': return jsonResponse(apiSearch(params.get('q') || ''));
      case 'project': return apiProject(params);
      case 'congress': return jsonResponse(apiCongress());
      case 'new-projects':
        if (!S.index || !S.index.new_projects) return jsonResponse({ error: 'not_found' }, 404);
        return jsonResponse(S.index.new_projects);
      case 'national-jobs':
        if (!S.index || !S.index.national_jobs) return jsonResponse({ error: 'not_found' }, 404);
        return jsonResponse(S.index.national_jobs);
      case 'pdf_file': return apiPdfFile(params);
      case 'pdf_chunk': return await apiPdfChunk(params);
      case 'load': return jsonResponse(S.lite);
      default: return jsonResponse({ error: 'not_found' }, 404);
    }
  }

  function init(opts) {
    var index = opts.index || {};
    var codeCounts = {};
    var projects = index.projects || [];
    for (var i = 0; i < projects.length; i++) {
      var c = projects[i].code || '';
      codeCounts[c] = (codeCounts[c] || 0) + 1;
    }
    S = {
      lite: opts.lite,
      extras: opts.extras,
      index: index,
      details: opts.details || {},
      pdfMap: opts.pdfMap || { files: {} },
      key: opts.key,
      pwVersion: opts.pwVersion,
      baseUrl: opts.baseUrl || new URL('./', location.href).href,
      codeCounts: codeCounts
    };
    pdfBytesCache.clear();
    summaryBytesPromise = null;
  }

  function installFetchShim() {
    if (installed || !S) return;
    installed = true;
    var basePath = new URL(S.baseUrl).pathname;
    window.fetch = async function (input, init_) {
      try {
        var urlStr = (typeof input === 'string') ? input : ((input && input.url) || String(input));
        var u = new URL(urlStr, document.baseURI);
        if (u.origin === location.origin && u.pathname.indexOf(basePath + 'api/') === 0) {
          var route = u.pathname.slice((basePath + 'api/').length);
          return await routeApi(route, u.searchParams);
        }
      } catch (e) {
        console.warn('[BudgetApi] api route error', e);
        return jsonResponse({ error: 'internal' }, 500);
      }
      return nativeFetch(input, init_);
    };
  }

  window.BudgetApi = {
    init: init,
    installFetchShim: installFetchShim,
    getPdfBytes: getPdfBytes,
    getSummaryBytes: getSummaryBytes,
    parseContacts: parseContacts,
    detailKey: detailKey,
    PDF_CHUNK_SIZE: PDF_CHUNK_SIZE,
    hasState: function () { return !!S; }
  };
})();
