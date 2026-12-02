/**
 * crypto-shim.js — ما يحتاجه db.js من وحدة crypto في Node، داخل المتصفح.
 * scryptSync بنفس معاملات Node الافتراضية (N=16384, r=8, p=1) فرموز الدخول المحفوظة
 * في نسخة سطح المكتب تُقبل على الهاتف والعكس.
 */
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  const wrap = bytes => Object.assign(bytes, { toString: f => (f === 'hex' ? hex(bytes) : new TextDecoder().decode(bytes)) });

  root.ShashaCrypto = {
    randomBytes(n) { return wrap(crypto.getRandomValues(new Uint8Array(n))); },
    scryptSync(password, salt, keylen) {
      return wrap(Uint8Array.from(root.scrypt.syncScrypt(enc.encode(String(password)), enc.encode(String(salt)), 16384, 8, 1, keylen)));
    },
    timingSafeEqual(a, b) {
      if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
      let d = 0;
      for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
      return d === 0;
    }
  };
  root.ShashaBuffer = { from: s => enc.encode(String(s)) };
})(self);
