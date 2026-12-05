/**
 * bridge.js — نسخة الهاتف من الجسر window.bridge (بدل main.js و preload.js في سطح المكتب)
 * الواجهة نفسها تستدعي نفس الدوال؛ هنا تُنفَّذ داخل المتصفح:
 *   قاعدة البيانات: src/db.js نفسه فوق sql.js، وتُحفظ في IndexedDB بعد كل تعديل
 *   الترخيص: license-web.js · الطباعة و PDF: نافذة طباعة الهاتف · واتساب: wa.me
 *   النسخ الاحتياطي: ملف .db بنفس صيغة سطح المكتب (مشاركة/تنزيل واسترجاع من ملف)
 */
(function () {
  'use strict';
  const CFG = window.SHASHA_LICENSE || {};
  // داخل تطبيق Android (Capacitor) تُستخدم إضافات النظام بدل ما لا يعمل في WebView: الطباعة، الملفات، فتح واتساب
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const P = NATIVE ? window.Capacitor.Plugins : {};
  const toBase64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const APP_VERSION = window.SHASHA_VERSION || '';
  const NOT_LICENSED = 'البرنامج غير مفعّل على هذا الجهاز';
  const AUTO_KEEP = 7;
  const pad = n => String(n).padStart(2, '0');
  const localDay = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const safeName = s => String(s || 'document').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 100) || 'document';

  /* ---------------- تخزين دائم (IndexedDB) ---------------- */
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('shasha-print', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('تعذّر فتح مخزن البيانات'));
    }));
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction('kv', mode), st = t.objectStore('kv');
        let out;
        const r = fn(st);
        if (r) r.onsuccess = () => { out = r.result; };
        t.oncomplete = () => res(out);
        t.onerror = t.onabort = () => rej(t.error || new Error('تعذّر الحفظ في ذاكرة الهاتف'));
      });
    };
    return {
      get: k => tx('readonly', st => st.get(k)),
      set: (k, v) => tx('readwrite', st => st.put(v, k)),
      del: k => tx('readwrite', st => st.delete(k)),
      keys: () => tx('readonly', st => st.getAllKeys())
    };
  })();

  /* ---------------- الإقلاع ---------------- */
  let db = null, raw = null, shim = null, dbModule = null, user = null, license = null;
  const mem = new Map();   // ملفات القاعدة المفتوحة في الذاكرة بالاسم

  async function boot() {
    // نسخة واحدة مفتوحة فقط، حتى لا تكتب نافذتان فوق بيانات بعضهما (كما في سطح المكتب)
    if (navigator.locks) {
      // عند إعادة التحميل قد تتأخر النافذة السابقة لحظة في ترك القفل، فننتظر قليلاً قبل الحكم
      const got = await new Promise(res => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 4000);
        navigator.locks.request('shasha-print-db', { signal: ctl.signal }, () => { clearTimeout(timer); res(true); return new Promise(() => {}); })
          .catch(() => res(false));
      });
      if (!got) throw Object.assign(new Error('البرنامج مفتوح في نافذة أو تبويب آخر. أغلق هذه النافذة واستخدم المفتوحة.'), { fatal: true });
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    const SQL = await initSqlJs({ locateFile: f => 'vendor/' + f });
    shim = createSqliteShim(SQL, { read: n => mem.get(n) || null, write: (n, b) => mem.set(n, b), persistOnClose: false });
    dbModule = window.ShashaDBFactory(name => {
      if (name === 'node:sqlite') return shim;
      if (name === 'crypto') return window.ShashaCrypto;
      throw new Error('module not available: ' + name);
    }, window.ShashaBuffer);

    const saved = await idb.get('db');
    if (saved) mem.set('main', new Uint8Array(saved));
    db = dbModule.open('main');
    raw = shim.instances.get('main');
    if (!saved) await persist();

    // في التطبيق: البصمة من معرّف Android (ثابت حتى بعد مسح بيانات التطبيق أو إعادة تثبيته)
    license = createLicense(CFG, idb, NATIVE ? async () => 'android:' + (await P.Device.getId()).identifier : null);
    await license.init();
    autoBackup();
    setInterval(() => { autoBackup(); notifyLicense(); }, 60 * 60 * 1000);
  }
  const ready = boot();
  ready.catch(err => showFatal(err));

  function showFatal(err) {
    const go = () => {
      document.body.innerHTML = '<div style="position:fixed;inset:0;display:grid;place-items:center;padding:24px;background:#0E2148;color:#fff;font:16px/1.8 system-ui,sans-serif;text-align:center;direction:rtl">' +
        '<div><b style="font-size:19px">تعذّر تشغيل Shasha Print</b><br>' + String(err && err.message || err).replace(/[<>&]/g, '') + '</div></div>';
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }

  /* ---------------- الحفظ ---------------- */
  let chain = Promise.resolve();
  function persist() {
    const bytes = raw.exportBytes();
    chain = chain.then(() => idb.set('db', bytes)).catch(err => {
      console.error('persist failed', err);
      if (window.toast) toast('تعذّر حفظ البيانات في ذاكرة الهاتف: ' + err.message, 'bad');
    });
    return chain;
  }

  /** نسخة تلقائية يومياً داخل الهاتف، مع الاحتفاظ بآخر 7 نسخ */
  async function autoBackup() {
    try {
      const keyName = 'auto:' + localDay();
      const keys = await idb.keys();
      if (!keys.includes(keyName)) await idb.set(keyName, raw.exportBytes());
      const autos = (await idb.keys()).filter(k => /^auto:/.test(k)).sort().reverse();
      for (const k of autos.slice(AUTO_KEEP)) await idb.del(k);
    } catch (e) { console.error('auto backup failed', e); }
  }

  /* ---------------- الترخيص ---------------- */
  let licCache = null, licAt = 0;
  async function licenseStatus(fresh) {
    if (fresh || !licCache || Date.now() - licAt > 60000) {
      const st = await license.check();
      const runnable = st.status === 'VALID' || st.status === 'GRACE_PERIOD';
      const days = st.perpetual ? null : (st.daysLeft == null ? null : st.daysLeft);
      licCache = {
        status: st.status, runnable, deviceId: license.getDeviceId(),
        perpetual: !!st.perpetual, daysLeft: days, graceDaysLeft: st.graceDaysLeft || 0,
        expiresAt: st.expiresAt || null, customer: st.customer || '', plan: (st.plan && st.plan.name) || '',
        warn: runnable && (st.status === 'GRACE_PERIOD' || (days != null && days <= (CFG.warnAtDays || 14))),
        support: !!CFG.supportWhatsApp
      };
      licAt = Date.now();
    }
    return licCache;
  }
  const licListeners = [];
  async function notifyLicense() { const st = await licenseStatus(true); licListeners.forEach(fn => fn(st)); }

  /* ---------------- ملفات: مشاركة أو تنزيل، واختيار ملف ---------------- */
  async function giveFile(bytes, name, mime) {
    if (NATIVE) {
      // يُكتب الملف في ذاكرة التطبيق المؤقتة ثم تُفتح قائمة المشاركة (Drive، واتساب، الملفات…)
      const w = await P.Filesystem.writeFile({ path: name, data: toBase64(bytes), directory: 'CACHE' });
      try { await P.Share.share({ title: name, files: [w.uri], dialogTitle: 'حفظ أو إرسال الملف' }); return { ok: true, path: name }; }
      catch (e) { if (/cancel/i.test(e && e.message || '')) return { ok: false, canceled: true }; throw e; }
    }
    const file = new File([bytes], name, { type: mime || 'application/octet-stream' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return { ok: true, path: name }; }
      catch (e) { if (e.name === 'AbortError') return { ok: false, canceled: true }; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { ok: true, path: name };
  }
  function pickFile() {
    return new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.style.display = 'none';
      inp.addEventListener('change', () => { resolve(inp.files[0] || null); inp.remove(); });
      inp.addEventListener('cancel', () => { resolve(null); inp.remove(); });
      document.body.appendChild(inp);
      inp.click();
    });
  }

  const adminOnly = async () => {
    if (!(await licenseStatus()).runnable) throw new Error(NOT_LICENSED);
    if (!user || user.role !== 'admin') throw new Error('هذه العملية للمدير فقط');
  };
  const backupName = () => 'shasha-print-backup-' + stamp() + '.db';

  /* ---------------- واتساب ---------------- */
  function openUrl(url) {
    if (NATIVE) { P.AppLauncher.openUrl({ url }).catch(() => { location.href = url; }); return; }
    const w = window.open(url, '_blank', 'noopener');
    if (!w) location.href = url;
  }

  /* ---------------- الطباعة ---------------- */
  function printNow(name) {
    if (NATIVE) {
      const size = /size:\s*A5/i.test(document.getElementById('page-style').textContent) ? 'A5' : 'A4';
      return P.ShashaPrint.print({ name: safeName(name || document.title), size }).then(() => ({ ok: true }), e => ({ ok: false, reason: e.message }));
    }
    return new Promise(resolve => {
      let done = false;
      const fin = () => { if (!done) { done = true; window.removeEventListener('afterprint', fin); resolve({ ok: true }); } };
      window.addEventListener('afterprint', fin);
      try { window.print(); } catch (e) { done = true; return resolve({ ok: false, reason: e.message }); }
      setTimeout(fin, 1500);   // بعض الهواتف لا تُطلق afterprint
    });
  }

  /** الإرسال بواتساب على الهاتف: حفظ PDF من نافذة الطباعة ثم فتح المحادثة لإرفاقه */
  function shareFlow() {
    return new Promise(resolve => {
      let result = { ok: false, canceled: true };
      const m = modal({
        title: 'إرسال المستند بواتساب',
        body: '<p style="line-height:1.9">١. اضغط «حفظ PDF» واختر <b>حفظ كملف PDF</b> في نافذة الطباعة.<br>٢. اضغط «فتح المحادثة» وأرفق الملف المحفوظ في محادثة العميل.</p>',
        noFocus: true,
        onClose: () => resolve(result),
        buttons: [
          { label: 'حفظ PDF', cls: 'accent', act: async () => { await printNow(); return false; } },
          { label: 'فتح المحادثة', cls: 'primary', act: () => { result = { ok: true, copied: false, mobile: true }; } },
          { label: 'إغلاق' }
        ]
      });
      m.el.style.zIndex = 80;   // فوق معاينة الطباعة
    });
  }

  /** قائمة النسخ التلقائية المحفوظة في الهاتف، وتنزيل أي منها */
  async function showAutoBackups() {
    await adminOnly();
    const keys = (await idb.keys()).filter(k => /^(auto|before-restore):/.test(k)).sort().reverse();
    const label = k => (k.startsWith('auto:') ? 'نسخة يوم ' + k.slice(5).split('-').reverse().join('/') : 'قبل الاسترجاع ' + k.slice(15));
    const m = modal({
      title: 'النسخ التلقائية في الهاتف',
      body: keys.length
        ? '<p class="hint" style="margin-bottom:8px">يحفظ البرنامج نسخة كل يوم داخل الهاتف (آخر ' + AUTO_KEEP + ' أيام). احفظ نسخة خارج الهاتف بانتظام، فحذف التطبيق أو مسح بياناته أو فقدان الهاتف يمسحها.</p><div class="rows">' +
          keys.map(k => '<div><span class="t"><b>' + label(k) + '</b></span><button type="button" class="btn sm" data-auto="' + k + '">حفظ الملف</button></div>').join('') + '</div>'
        : '<p>لا توجد نسخ تلقائية بعد.</p>',
      buttons: [{ label: 'إغلاق' }]
    });
    m.el.addEventListener('click', async e => {
      const b = e.target.closest('[data-auto]');
      if (!b) return;
      const bytes = await idb.get(b.dataset.auto);
      if (bytes) await giveFile(new Uint8Array(bytes), 'shasha-print-' + b.dataset.auto.replace(/[:]/g, '-') + '.db');
    });
  }

  /* ---------------- الجسر ---------------- */
  window.bridge = {
    async db(method, args) {
      await ready;
      if (!(await licenseStatus()).runnable) { user = null; return { ok: false, error: NOT_LICENSED, unlicensed: true }; }
      const before = raw.totalChanges();
      try {
        const data = db.call(method, args, user);
        if (method === 'auth.login' || method === 'auth.setup') user = data;
        return { ok: true, data };
      } catch (err) {
        if (!(err instanceof dbModule.AppError)) console.error(method, err);
        return { ok: false, error: err instanceof dbModule.AppError ? err.message : 'حدث خطأ غير متوقع: ' + err.message };
      } finally {
        if (raw.totalChanges() !== before) await persist();
      }
    },
    async logout() { user = null; return true; },
    print: () => printNow(),
    async pdf(o) {
      o = o || {};
      if (o.share) return shareFlow();
      await printNow(o.name);
      return { ok: false, canceled: true };   // الحفظ نفسه يتم من نافذة الطباعة
    },
    async backup() {
      try {
        await ready; await adminOnly();
        return await giveFile(raw.exportBytes(), backupName());
      } catch (err) { return { ok: false, error: err.message }; }
    },
    async restore() {
      try {
        await ready; await adminOnly();
        const file = await pickFile();
        if (!file) return { ok: false, canceled: true };
        const bytes = new Uint8Array(await file.arrayBuffer());
        // تحقق أن الملف نسخة صالحة من البرنامج قبل استبدال أي شيء
        mem.set('probe', bytes.slice());
        let probe = null;
        try { probe = dbModule.open('probe'); if (probe.call('auth.state').needsSetup) throw new Error('empty'); }
        catch (_) { return { ok: false, error: 'الملف ليس نسخة احتياطية صالحة من Shasha Print' }; }
        finally { if (probe) probe.close(); mem.delete('probe'); }
        await chain;
        await idb.set('before-restore:' + stamp(), raw.exportBytes());
        await idb.set('db', bytes);
        location.reload();
        return { ok: true };
      } catch (err) { return { ok: false, error: err.message }; }
    },
    async whatsapp(phone, text) {
      const digits = String(phone || '').replace(/\D/g, '');
      window.__lastWhatsApp = { phone: digits, text: String(text || '') };
      if (window.SHASHA_TEST) return { ok: true, via: 'test' };
      openUrl('https://wa.me/' + digits + '?text=' + encodeURIComponent(String(text || '')));
      return { ok: true, via: 'web' };
    },
    async lastWhatsApp() { return window.__lastWhatsApp || null; },
    async openExternal(url) {
      if (/^https:\/\/wa\.me\//.test(String(url))) { openUrl(url); return true; }
      return false;
    },
    async openBackups() {
      try { await ready; await showAutoBackups(); } catch (err) { toast(err.message, 'bad'); }
    },
    license: {
      async status() { await ready; return licenseStatus(true); },
      async activate(code) {
        await ready;
        const r = await license.activate(code);
        const st = await licenseStatus(true);
        if (r.success && !st.runnable) {
          return { success: false, status: st, message: st.status === 'EXPIRED' ? 'هذا الكود انتهت مدته. اطلب كود تجديد من المورّد.' : 'تعذّر تفعيل البرنامج بهذا الكود.' };
        }
        return { success: r.success, message: r.message, status: st };
      },
      async request() {
        await ready;
        const st = await licenseStatus(true);
        const phone = String(CFG.supportWhatsApp || '').replace(/\D/g, '');
        if (!phone) return false;
        const msg = 'مرحباً، أرغب في ' + (st.status === 'NOT_FOUND' ? 'تفعيل' : 'تجديد ترخيص') + ' برنامج «' + (CFG.appName || 'Shasha Print') + '» على الهاتف.\n' +
          'بصمة الجهاز: ' + st.deviceId + (st.expiresAt ? '\nينتهي في: ' + st.expiresAt : '');
        openUrl('https://wa.me/' + phone + '?text=' + encodeURIComponent(msg));
        return true;
      },
      onChange(fn) { licListeners.push(fn); }
    },
    async preset() {
      try {
        const p = await (await fetch('preset/preset.json')).json();
        // نفس صيغة سطح المكتب حرفياً، لأن الواجهة تقارن الصورة المحفوظة بصورة التجهيز
        const dataUrl = async f => {
          const buf = new Uint8Array(await (await fetch('preset/' + f)).arrayBuffer());
          let s = '';
          for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          return 'data:image/' + (/.png$/i.test(f) ? 'png' : 'jpeg') + ';base64,' + btoa(s);
        };
        if (p.logo) p.settings.logo = await dataUrl(p.logo);
        if (p.template && p.template.image) p.template.image = await dataUrl(p.template.image);
        return p;
      } catch (_) { return null; }
    },
    async info() {
      let used = '';
      try { const e = await navigator.storage.estimate(); used = ' — المستخدم ' + (e.usage / 1048576).toFixed(1) + ' م.ب'; } catch (_) {}
      return { version: APP_VERSION, dataDir: (NATIVE ? 'ذاكرة التطبيق على هذا الهاتف' : 'ذاكرة المتصفح على هذا الهاتف') + used, backupsDir: '' };
    }
  };

  // للاختبار الآلي فقط
  if (window.SHASHA_TEST) window.__shasha = { ready, idb, persist: () => persist() };
})();
