/**
 * license-web.js — الترخيص على الهاتف، بنفس صيغة أكواد أداة التراخيص (ECDSA P-256، المفتاح العام فقط)
 * الفرق عن سطح المكتب: المتصفح لا يكشف معرّفاً ثابتاً للجهاز، فالبصمة تُشتق من معرّف عشوائي
 * يُنشأ عند أول تشغيل ويُحفظ مع بيانات البرنامج. مسح بيانات الموقع يغيّر البصمة (ويمسح البيانات معها).
 * الحالات: VALID · GRACE_PERIOD · EXPIRED · DEVICE_MISMATCH · CLOCK_TAMPERED · NOT_FOUND
 */
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64url = s => b64(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4));
  const HIDDEN = /[\s​-‏‪-‮⁦-⁩﻿]+/g;   // محارف خفية تتسلل مع اللصق من واتساب
  const dayDiff = (a, b) => Math.ceil((a - b) / 86400000);

  /**
   * store: { get(key), set(key, value) } — مخزن دائم (IndexedDB)
   */
  function createLicense(CFG, store, deviceSeed) {
    let deviceId = null, key = null;

    async function init() {
      let raw = null;
      if (deviceSeed) { try { raw = await deviceSeed(); } catch (_) { raw = null; } }
      if (!raw) raw = await store.get('device');
      if (!raw) {
        raw = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
        await store.set('device', raw);
      }
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('web:' + raw + '::' + CFG.appId)));
      deviceId = Array.from(h, b => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(0, 20).match(/.{4}/g).join('-');
      if (CFG.publicKey) {
        key = await crypto.subtle.importKey('spki', b64(CFG.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      }
    }

    async function verifyCode(code) {
      const parts = String(code || '').replace(HIDDEN, '').split('.');
      if (parts.length !== 2 || !key) throw new Error('CORRUPTED');
      let ok = false, payload;
      try { ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64url(parts[1]), enc.encode(parts[0])); }
      catch (_) { throw new Error('CORRUPTED'); }
      if (!ok) throw new Error('CORRUPTED');
      try { payload = JSON.parse(new TextDecoder().decode(b64url(parts[0]))); } catch (_) { throw new Error('CORRUPTED'); }
      if (payload.a !== CFG.appId) throw new Error('APP_MISMATCH');
      if (payload.d !== deviceId) throw new Error('DEVICE_MISMATCH');
      return payload;
    }

    async function activate(code) {
      let payload;
      try { payload = await verifyCode(code); }
      catch (err) {
        const map = {
          DEVICE_MISMATCH: 'كود التفعيل مرتبط بجهاز آخر. أرسل بصمة هذا الهاتف للمورّد.',
          APP_MISMATCH: 'كود التفعيل صادر لبرنامج مختلف. تأكد من إصداره لهذا البرنامج تحديدًا من أداة التراخيص.',
          CORRUPTED: 'كود التفعيل غير صالح أو تالف. تأكد من نسخه كاملاً.'
        };
        return { success: false, code: err.message, message: map[err.message] || 'كود التفعيل غير صالح.' };
      }
      const now = new Date().toISOString();
      const prev = await store.get('license');
      await store.set('license', {
        payload, code: String(code).replace(HIDDEN, ''), activatedAt: now,
        firstSeen: (prev && prev.firstSeen) || now, lastSeen: now,
        activations: ((prev && prev.activations) || 0) + 1
      });
      return { success: true, message: 'تم تفعيل البرنامج بنجاح.' };
    }

    async function check() {
      const state = await store.get('license');
      if (!state || !state.payload) return { status: 'NOT_FOUND', deviceId };
      const p = state.payload, now = new Date();
      const last = new Date(state.lastSeen || state.activatedAt || now);
      if (now.getTime() < last.getTime() - 86400000) return { status: 'CLOCK_TAMPERED', deviceId, plan: { name: p.p } };
      if (now.getTime() > last.getTime()) { state.lastSeen = now.toISOString(); await store.set('license', state); }
      if (p.d !== deviceId) return { status: 'DEVICE_MISMATCH', deviceId };
      const base = { deviceId, plan: { name: p.p || 'subscription' }, customer: p.n || '', expiresAt: p.e || null };
      if (!p.e) return Object.assign(base, { status: 'VALID', daysLeft: Infinity, perpetual: true });
      const daysLeft = dayDiff(new Date(p.e), now);
      if (daysLeft > 0) return Object.assign(base, { status: 'VALID', daysLeft });
      const graceLeft = (CFG.graceDays || 0) + daysLeft;
      if (graceLeft > 0) return Object.assign(base, { status: 'GRACE_PERIOD', daysLeft: 0, graceDaysLeft: graceLeft });
      return Object.assign(base, { status: 'EXPIRED', daysLeft: 0 });
    }

    return { init, activate, check, getDeviceId: () => deviceId };
  }

  root.createLicense = createLicense;
})(self);
