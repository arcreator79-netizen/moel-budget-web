/* 2027 예산 사업 관리 — 암호화 코어 (PBKDF2-SHA256 + AES-256-GCM)
 * 파일 포맷: salt(16) + iv(12) + ciphertext(+16 tag)
 * 모든 .enc 파일은 같은 salt(=현재 비밀번호 세대)로 파생한 AES 키로 복호화한다.
 */
(function () {
  'use strict';
  var ITER = 200000;
  var SALT_LEN = 16;
  var IV_LEN = 12;
  var enc = new TextEncoder();
  var dec = new TextDecoder('utf-8');

  function b64FromBytes(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }
  function bytesFromB64(b64) {
    var s = atob(b64);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function saltOf(encBytes) {
    var u8 = encBytes instanceof Uint8Array ? encBytes : new Uint8Array(encBytes);
    if (u8.length < SALT_LEN + IV_LEN + 16) throw new Error('enc_too_short');
    return u8.subarray(0, SALT_LEN);
  }

  async function deriveKey(password, salt) {
    var km = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' },
      km,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
  }

  /* enc 파일 헤더의 salt로 키를 파생한다. */
  async function deriveKeyFromEnc(password, encBytes) {
    return deriveKey(password, saltOf(encBytes));
  }

  async function decryptWithKey(key, encBytes) {
    var u8 = encBytes instanceof Uint8Array ? encBytes : new Uint8Array(encBytes);
    if (u8.length < SALT_LEN + IV_LEN + 16) throw new Error('enc_too_short');
    var iv = u8.subarray(SALT_LEN, SALT_LEN + IV_LEN);
    var ct = u8.subarray(SALT_LEN + IV_LEN);
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
    return new Uint8Array(pt);
  }

  async function exportKey(key) {
    return crypto.subtle.exportKey('jwk', key);
  }
  async function importKey(jwk) {
    return crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  }

  function decryptJsonWithKey(key, encBytes) {
    return decryptWithKey(key, encBytes).then(function (pt) {
      return JSON.parse(dec.decode(pt));
    });
  }

  window.BudgetCrypto = {
    ITER: ITER,
    SALT_LEN: SALT_LEN,
    IV_LEN: IV_LEN,
    b64FromBytes: b64FromBytes,
    bytesFromB64: bytesFromB64,
    deriveKeyFromEnc: deriveKeyFromEnc,
    decryptWithKey: decryptWithKey,
    decryptJsonWithKey: decryptJsonWithKey,
    exportKey: exportKey,
    importKey: importKey
  };
})();
