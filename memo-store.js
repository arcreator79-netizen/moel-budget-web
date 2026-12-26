/* 2027 예산 사업 관리 — 개인 메모 첨부파일 저장소(IndexedDB) + 메모·첨부 전체 백업/복원(ZIP, Store)
 * - 외부 라이브러리/CDN 없이 오프라인·암호화 환경에서 동작
 * - IndexedDB: DB 'moel-budget-memo' / store 'attachments' (keyPath: id, index: noteKey)
 * - 백업 ZIP: [memo.json] + [files/0001_<파일명> ...] (무압축 store, UTF-8 파일명)
 * - 로그아웃·비밀번호 변경(pw_version) 시 이 저장소와 note_* localStorage 는 건드리지 않는다
 */
(function () {
  'use strict';

  var DB_NAME = 'moel-budget-memo';
  var DB_VERSION = 1;
  var STORE = 'attachments';
  var NOTE_PREFIX = 'note_';
  var BACKUP_FORMAT = 'moel-budget-memo-backup';
  var idCounter = 0;

  function genId() {
    idCounter += 1;
    var rand = Math.floor(Math.random() * 0x100000).toString(36);
    return 'att_' + Date.now().toString(36) + '_' + idCounter.toString(36) + '_' + rand;
  }

  /* ---------------- IndexedDB ---------------- */
  var dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('indexeddb_unavailable'));
    dbPromise = new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        var store;
        if (!db.objectStoreNames.contains(STORE)) {
          store = db.createObjectStore(STORE, { keyPath: 'id' });
        } else {
          store = req.transaction.objectStore(STORE);
        }
        if (!store.indexNames.contains('noteKey')) store.createIndex('noteKey', 'noteKey', { unique: false });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { try { db.close(); } catch (e) {} dbPromise = null; };
        db.onclose = function () { dbPromise = null; };
        resolve(db);
      };
      req.onerror = function () { dbPromise = null; reject(req.error || new Error('indexeddb_open_failed')); };
      req.onblocked = function () { reject(new Error('indexeddb_blocked')); };
    });
    return dbPromise;
  }

  function txDone(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error || new Error('indexeddb_tx_failed')); };
      tx.onabort = function () { reject(tx.error || new Error('indexeddb_tx_aborted')); };
    });
  }

  function addAttachment(rec) {
    return openDb().then(function (db) {
      var blob = rec.blob;
      // Safari 등 일부 브라우저에서 File 객체 대신 Blob 으로 정규화해 저장
      try { if (typeof File !== 'undefined' && blob && (blob instanceof File)) blob = blob.slice(0, blob.size, blob.type); } catch (e) {}
      var row = {
        id: rec.id || genId(),
        noteKey: String(rec.noteKey || ''),
        projectCode: String(rec.projectCode || ''),
        projectName: String(rec.projectName || ''),
        name: String(rec.name || 'file'),
        size: Number(rec.size) || (blob ? blob.size : 0),
        type: String(rec.type || (blob && blob.type) || ''),
        addedAt: Number(rec.addedAt) || Date.now(),
        blob: blob
      };
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(row);
        tx.oncomplete = function () { resolve(row); };
        tx.onerror = function () { reject(tx.error || new Error('idb_put_failed')); };
        tx.onabort = function () { reject(tx.error || new Error('idb_put_aborted')); };
      });
    });
  }

  function putAttachmentRaw(rec) {
    // 복원용: id·메타데이터를 지정해 그대로 저장
    return openDb().then(function (db) {
      var row = {
        id: String(rec.id || genId()),
        noteKey: String(rec.noteKey || ''),
        projectCode: String(rec.projectCode || ''),
        projectName: String(rec.projectName || ''),
        name: String(rec.name || 'file'),
        size: Number(rec.size) || (rec.blob ? rec.blob.size : 0),
        type: String(rec.type || (rec.blob && rec.blob.type) || ''),
        addedAt: Number(rec.addedAt) || Date.now(),
        blob: rec.blob
      };
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(row);
        tx.oncomplete = function () { resolve(row); };
        tx.onerror = function () { reject(tx.error || new Error('idb_put_failed')); };
        tx.onabort = function () { reject(tx.error || new Error('idb_put_aborted')); };
      });
    });
  }

  function listForProject(noteKey) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).index('noteKey').getAll(String(noteKey || ''));
        req.onsuccess = function () {
          var rows = Array.from(req.result || []);
          rows.sort(function (a, b) { return (a.addedAt - b.addedAt) || String(a.id).localeCompare(String(b.id)); });
          resolve(rows);
        };
        req.onerror = function () { reject(req.error || new Error('idb_list_failed')); };
      });
    });
  }

  function listAll() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).getAll();
        req.onsuccess = function () {
          var rows = Array.from(req.result || []);
          rows.sort(function (a, b) { return (a.addedAt - b.addedAt) || String(a.id).localeCompare(String(b.id)); });
          resolve(rows);
        };
        req.onerror = function () { reject(req.error || new Error('idb_list_failed')); };
      });
    });
  }

  function getAttachment(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).get(String(id));
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('idb_get_failed')); };
      });
    });
  }

  function deleteAttachment(id) {
    return openDb().then(function (db) {
      var tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(String(id));
      return txDone(tx);
    });
  }

  function allNoteKeys() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var idx = tx.objectStore(STORE).index('noteKey');
        var keys = [];
        var seen = {};
        var req = idx.openKeyCursor();
        req.onsuccess = function () {
          var cur = req.result;
          if (!cur) { resolve(keys); return; }
          var k = String(cur.key);
          if (!seen[k]) { seen[k] = true; keys.push(k); }
          cur.continue();
        };
        req.onerror = function () { reject(req.error || new Error('idb_keys_failed')); };
      });
    });
  }

  function clearAll() {
    return openDb().then(function (db) {
      var tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      return txDone(tx);
    });
  }

  /* ---------------- ZIP (Store, 외부 라이브러리 없음) ---------------- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) {
    return new TextEncoder().encode(String(str));
  }

  function utf8Decode(u8) {
    return new TextDecoder('utf-8').decode(u8);
  }

  function dosDateTime(d) {
    d = d || new Date();
    var year = Math.max(1980, d.getFullYear());
    return {
      time: ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | (Math.floor(d.getSeconds() / 2) & 0x1F),
      date: (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F)
    };
  }

  function makeZip(entries, when) {
    var chunks = [];
    var offset = 0;
    var central = [];
    var dt = dosDateTime(when);
    entries.forEach(function (en) {
      var nameBytes = utf8(en.name);
      var data = en.data instanceof Uint8Array ? en.data : new Uint8Array(en.data || 0);
      var crc = crc32(data);
      var lh = new Uint8Array(30 + nameBytes.length);
      var v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);          // version needed
      v.setUint16(6, 0x0800, true);      // UTF-8 file name flag
      v.setUint16(8, 0, true);           // method 0 = store
      v.setUint16(10, dt.time, true);
      v.setUint16(12, dt.date, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true);
      v.setUint32(22, data.length, true);
      v.setUint16(26, nameBytes.length, true);
      v.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      chunks.push(lh, data);
      central.push({ nameBytes: nameBytes, data: data, crc: crc, offset: offset });
      offset += lh.length + data.length;
    });
    var cdStart = offset;
    var cdSize = 0;
    central.forEach(function (c) {
      var ch = new Uint8Array(46 + c.nameBytes.length);
      var v = new DataView(ch.buffer);
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, 20, true);          // version made by
      v.setUint16(6, 20, true);          // version needed
      v.setUint16(8, 0x0800, true);
      v.setUint16(10, 0, true);
      v.setUint16(12, dt.time, true);
      v.setUint16(14, dt.date, true);
      v.setUint32(16, c.crc, true);
      v.setUint32(20, c.data.length, true);
      v.setUint32(24, c.data.length, true);
      v.setUint16(28, c.nameBytes.length, true);
      v.setUint16(30, 0, true);          // extra len
      v.setUint16(32, 0, true);          // comment len
      v.setUint16(34, 0, true);          // disk number
      v.setUint16(36, 0, true);          // internal attrs
      v.setUint32(38, 0, true);          // external attrs
      v.setUint32(42, c.offset, true);
      ch.set(c.nameBytes, 46);
      chunks.push(ch);
      cdSize += ch.length;
    });
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdStart, true);
    ev.setUint16(20, 0, true);
    chunks.push(eocd);
    return new Blob(chunks, { type: 'application/zip' });
  }

  function readZip(arrayBuffer) {
    var u8 = new Uint8Array(arrayBuffer);
    var dv = new DataView(arrayBuffer);
    if (u8.length < 22 || dv.getUint32(0, true) !== 0x04034b50) throw new Error('백업 ZIP 파일이 아니에요.');
    var eocd = -1;
    var minPos = Math.max(0, u8.length - 22 - 65535);
    for (var i = u8.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ZIP 파일 구조를 찾지 못했어요.');
    var count = dv.getUint16(eocd + 10, true);
    var cdSize = dv.getUint32(eocd + 12, true);
    var cdOffset = dv.getUint32(eocd + 16, true);
    if (cdOffset === 0xFFFFFFFF || count === 0xFFFF) throw new Error('ZIP64 백업 파일은 지원하지 않아요.');
    if (cdOffset + cdSize > u8.length) throw new Error('ZIP 파일이 손상되었어요.');
    var files = Object.create(null);
    var p = cdOffset;
    for (var n = 0; n < count; n++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 중앙 목록이 손상되었어요.');
      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commentLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var name = utf8Decode(u8.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (method !== 0) throw new Error('압축된 항목은 지원하지 않아요: ' + name);
      if (localOff + 30 > u8.length || dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('ZIP 항목 머리가 손상되었어요: ' + name);
      var lNameLen = dv.getUint16(localOff + 26, true);
      var lExtraLen = dv.getUint16(localOff + 28, true);
      var dataStart = localOff + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > u8.length) throw new Error('ZIP 항목 데이터가 잘렸어요: ' + name);
      files[name] = u8.slice(dataStart, dataStart + compSize);
    }
    return files;
  }

  /* ---------------- 백업 / 복원 ---------------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad4(n) { var s = String(n); while (s.length < 4) s = '0' + s; return s; }

  function backupFilename(d) {
    d = d || new Date();
    return '예산메모_백업_' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '.zip';
  }

  function sanitizePathName(name) {
    var s = String(name || 'file').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_').replace(/^\.+/, '_').trim();
    if (!s) s = 'file';
    if (s.length > 80) {
      var dot = s.lastIndexOf('.');
      var ext = (dot > 0 && s.length - dot <= 12) ? s.slice(dot) : '';
      s = s.slice(0, 80 - ext.length) + ext;
    }
    return s;
  }

  function collectLocalMemos() {
    var memos = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(NOTE_PREFIX) === 0) {
          var text = localStorage.getItem(k) || '';
          if (text.trim()) memos.push({ key: k, text: text });
        }
      }
    } catch (e) {}
    memos.sort(function (a, b) { return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0); });
    return memos;
  }

  async function exportBackup() {
    var now = new Date();
    var memos = collectLocalMemos();
    var records = [];
    try { records = await listAll(); } catch (e) { records = []; }
    var entries = [];
    var manifestAtts = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      var blob = r.blob;
      if (!blob) continue;
      var buf;
      try { buf = await blob.arrayBuffer(); } catch (e) { continue; }
      var bytes = new Uint8Array(buf);
      var path = 'files/' + pad4(manifestAtts.length + 1) + '_' + sanitizePathName(r.name);
      manifestAtts.push({
        id: r.id,
        noteKey: r.noteKey,
        projectCode: r.projectCode,
        projectName: r.projectName,
        name: r.name,
        size: bytes.length,
        type: r.type || blob.type || '',
        addedAt: r.addedAt,
        path: path
      });
      entries.push({ name: path, data: bytes });
    }
    var manifest = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: now.toISOString(),
      memoCount: memos.length,
      fileCount: manifestAtts.length,
      memos: memos,
      attachments: manifestAtts
    };
    entries.unshift({ name: 'memo.json', data: utf8(JSON.stringify(manifest, null, 2)) });
    entries.unshift({
      name: 'README.txt',
      data: utf8('2027 예산 사업 관리 — 메모·첨부파일 백업\n' +
        '백업 시각: ' + now.toLocaleString('ko-KR') + '\n' +
        '메모 ' + memos.length + '건 · 첨부파일 ' + manifestAtts.length + '개\n' +
        '이 ZIP 파일을 웹앱의 [메모 복원]에서 선택하면 메모와 첨부파일이 복구됩니다.\n')
    });
    var blob = makeZip(entries, now);
    return {
      blob: blob,
      filename: backupFilename(now),
      memoCount: memos.length,
      fileCount: manifestAtts.length,
      exportedAt: now.getTime()
    };
  }

  async function parseBackupFile(file) {
    if (!file) throw new Error('백업 파일이 없어요.');
    var buf;
    try { buf = await file.arrayBuffer(); } catch (e) { throw new Error('백업 파일을 읽지 못했어요.'); }
    var files = readZip(buf);
    var mfBytes = files['memo.json'];
    if (!mfBytes) throw new Error('메모 백업 파일이 아니에요(memo.json 없음).');
    var manifest;
    try { manifest = JSON.parse(utf8Decode(mfBytes)); } catch (e) { throw new Error('백업 파일 내용이 손상되었어요.'); }
    if (!manifest || manifest.format !== BACKUP_FORMAT) throw new Error('지원하지 않는 백업 형식이에요.');
    var memos = Array.isArray(manifest.memos) ? manifest.memos.filter(function (m) {
      return m && typeof m.key === 'string' && m.key.indexOf(NOTE_PREFIX) === 0 && typeof m.text === 'string';
    }) : [];
    var metaAtts = Array.isArray(manifest.attachments) ? manifest.attachments : [];
    var attachments = [];
    var missing = 0;
    metaAtts.forEach(function (a) {
      if (!a || !a.path || !files[a.path]) { missing += 1; return; }
      var b = files[a.path];
      attachments.push({
        id: a.id,
        noteKey: a.noteKey,
        projectCode: a.projectCode,
        projectName: a.projectName,
        name: a.name || 'file',
        size: b.length,
        type: a.type || '',
        addedAt: Number(a.addedAt) || Date.now(),
        blob: new Blob([b], { type: a.type || 'application/octet-stream' })
      });
    });
    return {
      manifest: manifest,
      memos: memos,
      attachments: attachments,
      missing: missing,
      exportedAt: manifest.exportedAt || ''
    };
  }

  async function restoreBackup(parsed, mode) {
    mode = mode === 'merge' ? 'merge' : 'overwrite';
    var memos = (parsed && parsed.memos) || [];
    var atts = (parsed && parsed.attachments) || [];
    if (mode === 'overwrite') {
      var delKeys = [];
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf(NOTE_PREFIX) === 0) delKeys.push(k);
        }
        delKeys.forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) {}
      await clearAll();
    }
    var memosWritten = 0;
    memos.forEach(function (m) {
      try {
        if (m && typeof m.key === 'string' && m.key.indexOf(NOTE_PREFIX) === 0) {
          localStorage.setItem(m.key, String(m.text == null ? '' : m.text));
          memosWritten += 1;
        }
      } catch (e) {}
    });
    var existing = [];
    try { existing = mode === 'merge' ? await listAll() : []; } catch (e) { existing = []; }
    var usedIds = {};
    var sigSet = {};
    existing.forEach(function (r) {
      usedIds[r.id] = true;
      sigSet[r.noteKey + '|' + r.name + '|' + (r.size || 0) + '|' + r.addedAt] = true;
    });
    var filesWritten = 0;
    var filesSkipped = 0;
    for (var j = 0; j < atts.length; j++) {
      var a = atts[j];
      if (!a || !a.blob) continue;
      var sig = a.noteKey + '|' + a.name + '|' + a.blob.size + '|' + a.addedAt;
      if (mode === 'merge' && sigSet[sig]) { filesSkipped += 1; continue; }
      var id = a.id && !usedIds[a.id] ? String(a.id) : genId();
      while (usedIds[id]) id = genId();
      usedIds[id] = true;
      sigSet[sig] = true;
      await putAttachmentRaw({
        id: id,
        noteKey: a.noteKey,
        projectCode: a.projectCode,
        projectName: a.projectName,
        name: a.name,
        size: a.blob.size,
        type: a.type,
        addedAt: a.addedAt,
        blob: a.blob
      });
      filesWritten += 1;
    }
    return { mode: mode, memosWritten: memosWritten, filesWritten: filesWritten, filesSkipped: filesSkipped };
  }

  window.BudgetMemo = {
    DB_NAME: DB_NAME,
    addAttachment: addAttachment,
    listForProject: listForProject,
    listAll: listAll,
    getAttachment: getAttachment,
    deleteAttachment: deleteAttachment,
    allNoteKeys: allNoteKeys,
    clearAll: clearAll,
    exportBackup: exportBackup,
    parseBackupFile: parseBackupFile,
    restoreBackup: restoreBackup,
    backupFilename: backupFilename
  };
})();
