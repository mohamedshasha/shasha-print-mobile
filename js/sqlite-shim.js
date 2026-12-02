/**
 * sqlite-shim.js — بديل لـ node:sqlite (DatabaseSync) فوق sql.js (SQLite مترجمة إلى WebAssembly)
 * يكفي ما يستخدمه src/db.js من برنامج سطح المكتب: exec و prepare(...).all/get/run و close،
 * فيعمل db.js نفسه على الهاتف دون أي تعديل، بنفس قواعد الحسابات والصلاحيات.
 *
 * القاعدة تعيش في الذاكرة، والحفظ يتولاه من يستدعي (storage):
 *   storage.read(name)  → Uint8Array | null   محتوى الملف عند الفتح
 *   storage.write(name, bytes)                  عند close() وعند VACUUM INTO (النسخة الاحتياطية)
 * يعمل في المتصفح وفي Node (لاختبارات db.test.js على هذا البديل نفسه).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSqliteShim = factory;
})(typeof self !== 'undefined' ? self : this, function createSqliteShim(SQL, storage) {
  'use strict';
  const instances = new Map();

  // node:sqlite يرفض القيم غير المدعومة؛ هنا نحوّلها بهدوء لما يفهمه sql.js
  const bindable = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'bigint' ? Number(v) : v);
  const params = p => (p.length === 1 && p[0] && typeof p[0] === 'object' && !ArrayBuffer.isView(p[0]) && !Array.isArray(p[0])
    ? Object.fromEntries(Object.entries(p[0]).map(([k, v]) => [/^[:@$]/.test(k) ? k : ':' + k, bindable(v)]))
    : p.map(bindable));

  class StatementSync {
    constructor(owner, sql) { this.owner = owner; this.sql = sql; this.st = null; this.gen = -1; }
    /** العبارة المحضّرة، وتُعاد بعد كل تصدير للقاعدة */
    _stmt() {
      if (!this.st || this.gen !== this.owner.gen) {
        this.st = this.owner.db.prepare(this.sql);
        this.gen = this.owner.gen;
        this.owner.stmts.add(this);
      }
      return this.st;
    }
    _rows(p, one) {
      const st = this._stmt();
      try {
        st.bind(params(p));
        const out = [];
        while (st.step()) { out.push(st.getAsObject()); if (one) break; }
        return out;
      } finally { st.reset(); }
    }
    all(...p) { return this._rows(p, false); }
    get(...p) { return this._rows(p, true)[0]; }
    run(...p) {
      if (this.vacuumInto) return this.owner._vacuumInto(params(p)[0]);
      const st = this._stmt();
      try { st.bind(params(p)); while (st.step()); }
      finally { st.reset(); }
      const db = this.owner.db;
      return { changes: db.getRowsModified(), lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
    }
  }

  class DatabaseSync {
    constructor(name) {
      const bytes = storage && storage.read ? storage.read(String(name)) : null;
      // ملف منسوخ مباشرة من قاعدة سطح المكتب يكون بوضع WAL؛ يُقرأ هنا بالوضع العادي
      if (bytes && bytes.length > 100 && (bytes[18] === 2 || bytes[19] === 2)) { bytes[18] = 1; bytes[19] = 1; }
      this.name = String(name);
      this.db = new SQL.Database(bytes || undefined);
      this.gen = 0;
      this.stmts = new Set();
      this.pragmas = [];
      this.open = true;
      instances.set(this.name, this);
    }
    exec(sql) {
      // PRAGMA تُحفظ لتُعاد بعد التصدير، لأن sql.js يعيد فتح القاعدة عند export()
      for (const m of String(sql).matchAll(/PRAGMA\s+(foreign_keys|synchronous)\s*=\s*\w+/gi)) this.pragmas.push(m[0]);
      this.db.exec(sql);
    }
    prepare(sql) {
      const s = new StatementSync(this, sql);
      if (/^\s*VACUUM\s+INTO\s+\?\s*$/i.test(sql)) s.vacuumInto = true; else s._stmt();
      return s;
    }
    /** عدد التعديلات منذ الفتح — يعرف منه المتصل هل يحتاج للحفظ */
    totalChanges() { return this.db.exec('SELECT total_changes()')[0].values[0][0]; }
    /** محتوى القاعدة كملف SQLite عادي (نفس صيغة نسخ سطح المكتب) */
    exportBytes() {
      for (const s of this.stmts) { try { s.st && s.st.free(); } catch (_) {} s.st = null; }
      this.stmts.clear();
      const bytes = this.db.export();
      this.gen++;
      for (const p of this.pragmas) this.db.exec(p);
      return bytes;
    }
    _vacuumInto(target) {
      storage.write(String(target), this.exportBytes());
      return { changes: 0, lastInsertRowid: 0 };
    }
    close() {
      if (!this.open) return;
      if (storage && storage.write && storage.persistOnClose !== false) storage.write(this.name, this.exportBytes());
      for (const s of this.stmts) { try { s.st && s.st.free(); } catch (_) {} }
      this.db.close();
      this.open = false;
      if (instances.get(this.name) === this) instances.delete(this.name);
    }
  }

  return { DatabaseSync, StatementSync, instances };
});
