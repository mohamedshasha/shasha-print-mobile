/* مولَّد من shasha-print/src/db.js — لا تعدّله هنا */
window.ShashaDBFactory = function (require, Buffer) {
const module = { exports: {} }; const exports = module.exports;
/**
 * db.js — طبقة البيانات (SQLite المدمجة في Node عبر node:sqlite)
 * كل عمليات البرنامج تمر من call(method, args, user).
 * لا تعتمد على Electron، لذلك تُختبر مباشرة بـ node test/db.test.js
 */
'use strict';
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');

const JOB_STATUSES = ['new', 'design', 'printing', 'ready', 'delivered'];
const METHODS = ['cash', 'bankak', 'transfer', 'cheque'];

class AppError extends Error {}
const fail = msg => { throw new AppError(msg); };

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const str = v => (v == null ? '' : String(v)).trim();
const pad = n => String(n).padStart(2, '0');
function today() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dateOr = (s, def) => (isDate(s) ? s : def);

function hashPin(pin, salt) {
  salt = salt || crypto.randomBytes(8).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pin), salt, 24).toString('hex');
}
function checkPin(pin, stored) {
  if (!stored) return false;
  const salt = stored.split(':')[0];
  const a = Buffer.from(hashPin(pin, salt));
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, pin TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'accountant', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', tax_id TEXT DEFAULT '',
  address TEXT DEFAULT '', notes TEXT DEFAULT '', opening_balance REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, image TEXT NOT NULL, page TEXT NOT NULL DEFAULT 'A4',
  ratio REAL NOT NULL DEFAULT 1.4142, rows INTEGER NOT NULL DEFAULT 12,
  fields TEXT NOT NULL DEFAULT '{}', is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL DEFAULT 'invoice',
  customer_id INTEGER REFERENCES customers(id), customer_name TEXT NOT NULL DEFAULT '',
  customer_tax_id TEXT DEFAULT '', date TEXT NOT NULL, subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0, tax_rate REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0, notes TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, no TEXT NOT NULL, invoice_id INTEGER REFERENCES invoices(id),
  customer_id INTEGER REFERENCES customers(id), date TEXT NOT NULL, amount REAL NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash', note TEXT DEFAULT '', created_by TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL,
  payee TEXT DEFAULT '', method TEXT NOT NULL DEFAULT 'cash', note TEXT DEFAULT '',
  created_by TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, no TEXT NOT NULL UNIQUE, customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, details TEXT DEFAULT '',
  qty REAL NOT NULL DEFAULT 1, price REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'new',
  date TEXT NOT NULL, due_date TEXT DEFAULT '', invoice_id INTEGER REFERENCES invoices(id),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_inv_date ON invoices(date);
CREATE INDEX IF NOT EXISTS ix_inv_cust ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS ix_pay_inv ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS ix_pay_date ON payments(date);
CREATE INDEX IF NOT EXISTS ix_exp_date ON expenses(date);
CREATE INDEX IF NOT EXISTS ix_jobs_status ON jobs(status);
`;

const DEFAULT_SETTINGS = {
  shop_name: '', shop_name_en: '', phone: '', email: '', address: '', tax_id: '',
  currency: 'ج.س', currency_name: 'جنيه سوداني', tax_rate: 17, logo: '', invoice_footer: 'شكراً لثقتكم بنا',
  opening_cash: 0,
  overdue_days: 15,      // فاتورة لم تُسدَّد بعد هذه الأيام تظهر في التنبيهات
  ready_days: 3,         // عمل جاهز لم يُسلَّم بعد هذه الأيام يظهر في التنبيهات
  wa_ready: 'السلام عليكم {العميل}\nطلبكم «{العمل}» جاهز للاستلام.\n{المطبعة}',
  wa_invoice: 'السلام عليكم {العميل}\nمرفق {النوع} رقم {الرقم} بمبلغ {المبلغ}.\n{المطبعة}',
  wa_remind: 'السلام عليكم {العميل}\nنذكّركم بأن المتبقي عليكم {المتبقي}.\nشاكرين تعاونكم — {المطبعة}',
  wa_receipt: 'السلام عليكم {العميل}\nاستلمنا منكم {المبلغ}. شكراً لكم.\n{المطبعة}',
  expense_categories: ['ورق وخامات', 'أحبار', 'رواتب', 'إيجار', 'كهرباء ومياه', 'صيانة ماكينات', 'ترحيل', 'نثريات']
};

function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);

  // العبارات تُحضَّر مرة واحدة ثم يُعاد استخدامها
  const stmts = new Map();
  const prep = sql => { let st = stmts.get(sql); if (!st) { st = db.prepare(sql); stmts.set(sql, st); } return st; };
  const all = (sql, ...p) => prep(sql).all(...p);
  const get = (sql, ...p) => prep(sql).get(...p);
  const run = (sql, ...p) => prep(sql).run(...p);

  /* ترقية قواعد البيانات الأقدم: أعمدة وجداول وفهارس جديدة، بلا مساس بالبيانات */
  const hasCol = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some(x => x.name === c);
  if (!hasCol('invoices', 'paid')) {
    db.exec('ALTER TABLE invoices ADD COLUMN paid REAL NOT NULL DEFAULT 0');
    db.exec('UPDATE invoices SET paid = COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = invoices.id), 0)');
  }
  if (!hasCol('invoices', 'customer_phone')) db.exec("ALTER TABLE invoices ADD COLUMN customer_phone TEXT DEFAULT ''");
  if (!hasCol('jobs', 'customer_phone')) db.exec("ALTER TABLE jobs ADD COLUMN customer_phone TEXT DEFAULT ''");
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS closings (date TEXT PRIMARY KEY, expected REAL NOT NULL, counted REAL NOT NULL, diff REAL NOT NULL,
      note TEXT DEFAULT '', closed_by TEXT DEFAULT '', closed_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ix_pay_cust ON payments(customer_id);
    CREATE INDEX IF NOT EXISTS ix_items_inv ON invoice_items(invoice_id);
    CREATE INDEX IF NOT EXISTS ix_jobs_date ON jobs(date);
    CREATE INDEX IF NOT EXISTS ix_jobs_inv ON jobs(invoice_id);
    CREATE INDEX IF NOT EXISTS ix_cust_name ON customers(name);
    CREATE INDEX IF NOT EXISTS ix_inv_unpaid ON invoices(date) WHERE type='invoice' AND status='active' AND total - paid > 0.009;
    CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);
  `);
  const now = () => new Date().toISOString();
  let depth = 0;
  function tx(fn) {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE'); depth++;
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
    finally { depth--; }
  }

  /* ---------------- الإعدادات ---------------- */
  function getSettings() {
    const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    for (const row of all('SELECT key, value FROM settings')) {
      if (row.key.startsWith('seq_')) continue;
      try { out[row.key] = JSON.parse(row.value); } catch (_) { out[row.key] = row.value; }
    }
    return out;
  }
  function setSettings(obj) {
    tx(() => {
      for (const k of Object.keys(obj || {})) {
        if (!(k in DEFAULT_SETTINGS)) continue;
        run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(obj[k]));
      }
    });
    return getSettings();
  }
  function nextNo(kind, prefix) {
    const key = 'seq_' + kind;
    const row = get('SELECT value FROM settings WHERE key=?', key);
    const n = (row ? Number(row.value) : 0) + 1;
    run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(n));
    return prefix + '-' + String(n).padStart(4, '0');
  }

  /* ---------------- المستخدمون ---------------- */
  const publicUser = u => u && { id: u.id, name: u.name, role: u.role, active: u.active };
  const auth = {
    state() {
      return {
        needsSetup: !get('SELECT 1 AS x FROM users LIMIT 1'),
        users: all('SELECT id, name, role FROM users WHERE active=1 ORDER BY id'),
        shop: getSettings().shop_name
      };
    },
    setup(a) {
      if (get('SELECT 1 AS x FROM users LIMIT 1')) fail('تم إعداد البرنامج من قبل');
      if (!str(a.shop_name)) fail('اكتب اسم المطبعة');
      if (!str(a.name)) fail('اكتب اسم المدير');
      if (!/^\d{4,8}$/.test(str(a.pin))) fail('رمز الدخول من 4 إلى 8 أرقام');
      return tx(() => {
        setSettings({ shop_name: str(a.shop_name), phone: str(a.phone) });
        const r = run('INSERT INTO users(name,pin,role) VALUES(?,?,?)', str(a.name), hashPin(str(a.pin)), 'admin');
        return publicUser(get('SELECT * FROM users WHERE id=?', r.lastInsertRowid));
      });
    },
    login(a) {
      const u = get('SELECT * FROM users WHERE id=? AND active=1', Number(a.id));
      if (!u || !checkPin(str(a.pin), u.pin)) fail('رمز الدخول غير صحيح');
      return publicUser(u);
    }
  };
  const users = {
    list: () => all('SELECT id, name, role, active FROM users ORDER BY id'),
    save(a) {
      const name = str(a.name), role = a.role === 'admin' ? 'admin' : 'accountant';
      if (!name) fail('اكتب اسم المستخدم');
      if (a.id) {
        const u = get('SELECT * FROM users WHERE id=?', a.id) || fail('المستخدم غير موجود');
        const active = a.active === 0 || a.active === false ? 0 : 1;
        if (u.role === 'admin' && (role !== 'admin' || !active) &&
            get("SELECT COUNT(*) AS c FROM users WHERE role='admin' AND active=1 AND id<>?", a.id).c === 0)
          fail('يجب أن يبقى مدير واحد على الأقل');
        let pin = u.pin;
        if (str(a.pin)) { if (!/^\d{4,8}$/.test(str(a.pin))) fail('رمز الدخول من 4 إلى 8 أرقام'); pin = hashPin(str(a.pin)); }
        run('UPDATE users SET name=?, role=?, active=?, pin=? WHERE id=?', name, role, active, pin, a.id);
        return a.id;
      }
      if (!/^\d{4,8}$/.test(str(a.pin))) fail('رمز الدخول من 4 إلى 8 أرقام');
      return Number(run('INSERT INTO users(name,pin,role) VALUES(?,?,?)', name, hashPin(str(a.pin)), role).lastInsertRowid);
    }
  };

  /** LIMIT/OFFSET اختياريان للقوائم الطويلة */
  const lim = a => {
    const n = parseInt(a && a.limit, 10), o = parseInt(a && a.offset, 10) || 0;
    return n > 0 ? ' LIMIT ' + Math.min(n, 5000) + ' OFFSET ' + Math.max(0, o) : '';
  };

  /* ---------------- العملاء ---------------- */
  const CUST_BAL = `
    (c.opening_balance
     + COALESCE((SELECT SUM(total) FROM invoices i WHERE i.customer_id=c.id AND i.type='invoice' AND i.status='active'),0)
     - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.customer_id=c.id),0))`;
  const customers = {
    list(a) {
      const q = '%' + str(a && a.q) + '%';
      return all(`SELECT c.*, ${CUST_BAL} AS balance,
          (SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id AND i.type='invoice' AND i.status='active') AS invoices
        FROM customers c WHERE c.name LIKE ? OR c.phone LIKE ? ORDER BY c.name${lim(a)}`, q, q);
    },
    count(a) {
      const q = '%' + str(a && a.q) + '%';
      return get('SELECT COUNT(*) AS n FROM customers c WHERE c.name LIKE ? OR c.phone LIKE ?', q, q).n;
    },
    /** قائمة خفيفة لحقول الإكمال التلقائي (بلا أرصدة) */
    names: () => all('SELECT id, name, phone, tax_id FROM customers ORDER BY name'),
    get: id => get(`SELECT c.*, ${CUST_BAL} AS balance FROM customers c WHERE c.id=?`, id),
    save(a) {
      const name = str(a.name);
      if (!name) fail('اكتب اسم العميل');
      const dup = get('SELECT id FROM customers WHERE name=? AND id<>?', name, a.id || 0);
      if (dup) fail('يوجد عميل بنفس الاسم');
      const v = [name, str(a.phone), str(a.tax_id), str(a.address), str(a.notes), r2(a.opening_balance)];
      if (a.id) { run('UPDATE customers SET name=?, phone=?, tax_id=?, address=?, notes=?, opening_balance=? WHERE id=?', ...v, a.id); return a.id; }
      return Number(run('INSERT INTO customers(name,phone,tax_id,address,notes,opening_balance,created_at) VALUES(?,?,?,?,?,?,?)', ...v, now()).lastInsertRowid);
    },
    remove(id) {
      if (get('SELECT 1 AS x FROM invoices WHERE customer_id=? LIMIT 1', id) || get('SELECT 1 AS x FROM payments WHERE customer_id=? LIMIT 1', id))
        fail('لا يمكن حذف عميل له فواتير أو مقبوضات');
      run('UPDATE jobs SET customer_id=NULL WHERE customer_id=?', id);
      run('DELETE FROM customers WHERE id=?', id);
      return true;
    },
    /** كشف حساب: رصيد أول المدة ثم الفواتير (مدين) والمقبوضات (دائن) برصيد متحرك */
    statement(a) {
      const c = customers.get(a.id) || fail('العميل غير موجود');
      const from = dateOr(a.from, '0000-01-01'), to = dateOr(a.to, '9999-12-31');
      const before =
        c.opening_balance +
        get("SELECT COALESCE(SUM(total),0) AS s FROM invoices WHERE customer_id=? AND type='invoice' AND status='active' AND date<?", a.id, from).s -
        get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE customer_id=? AND date<?', a.id, from).s;
      const rows = all(`
        SELECT date, no, 'invoice' AS kind, total AS debit, 0 AS credit, id AS ref, created_at FROM invoices
          WHERE customer_id=? AND type='invoice' AND status='active' AND date BETWEEN ? AND ?
        UNION ALL
        SELECT date, no, 'payment' AS kind, 0 AS debit, amount AS credit, id AS ref, created_at FROM payments
          WHERE customer_id=? AND date BETWEEN ? AND ?
        ORDER BY date, created_at`, a.id, from, to, a.id, from, to);
      let bal = r2(before);
      for (const r of rows) { bal = r2(bal + r.debit - r.credit); r.balance = bal; }
      return { customer: c, opening: r2(before), rows, closing: bal };
    }
  };

  /* ---------------- الفواتير ---------------- */
  // المدفوع محفوظ في الفاتورة ويُحدَّث مع كل سند قبض، فلا يُعاد جمعه عند كل عرض
  const INV_SELECT = 'SELECT i.* FROM invoices i';
  const syncPaid = invId => { if (invId) run('UPDATE invoices SET paid = COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = ?), 0) WHERE id = ?', invId, invId); };
  const UNPAID = "i.type='invoice' AND i.status='active' AND i.total - i.paid > 0.009";
  function invWhere(a) {
    const w = ['1=1'], p = [];
    if (a.type) { w.push('i.type=?'); p.push(a.type); }
    if (a.customer_id) { w.push('i.customer_id=?'); p.push(a.customer_id); }
    if (isDate(a.from)) { w.push('i.date>=?'); p.push(a.from); }
    if (isDate(a.to)) { w.push('i.date<=?'); p.push(a.to); }
    if (str(a.q)) { w.push('(i.no LIKE ? OR i.customer_name LIKE ?)'); p.push('%' + str(a.q) + '%', '%' + str(a.q) + '%'); }
    if (a.status === 'void') w.push("i.status='void'");
    else if (a.status === 'unpaid') w.push(UNPAID);
    else if (a.status === 'paid') w.push("i.type='invoice' AND i.status='active' AND i.total - i.paid <= 0.009");
    return [w.join(' AND '), p];
  }
  const decorate = i => { if (i) { i.paid = r2(i.paid); i.remaining = i.type === 'invoice' && i.status === 'active' ? r2(i.total - i.paid) : 0; } return i; };
  const invoices = {
    list(a) {
      a = a || {};
      const [w, p] = invWhere(a);
      return all(`${INV_SELECT} WHERE ${w} ORDER BY i.date ${a.oldest ? 'ASC, i.id ASC' : 'DESC, i.id DESC'}${lim(a)}`, ...p).map(decorate);
    },
    /** عدد المستندات المطابقة وإجماليات الفواتير السارية منها (لتذييل القائمة مهما طالت) */
    totals(a) {
      a = a || {};
      const [w, p] = invWhere(a);
      const r = get(`SELECT COUNT(*) AS n,
          COALESCE(SUM(CASE WHEN i.type='invoice' AND i.status='active' THEN i.total END),0) AS total,
          COALESCE(SUM(CASE WHEN i.type='invoice' AND i.status='active' THEN i.paid END),0) AS paid
        FROM invoices i WHERE ${w}`, ...p);
      return { count: r.n, total: r2(r.total), paid: r2(r.paid), remaining: r2(r.total - r.paid) };
    },
    get(id) {
      const inv = decorate(get(`${INV_SELECT} WHERE i.id=?`, id));
      if (!inv) return null;
      inv.items = all('SELECT * FROM invoice_items WHERE invoice_id=? ORDER BY sort, id', id);
      inv.payments = all('SELECT * FROM payments WHERE invoice_id=? ORDER BY date, id', id);
      inv.customer = inv.customer_id ? get('SELECT id, name, phone, tax_id, address FROM customers WHERE id=?', inv.customer_id) : null;
      inv.phone = (inv.customer && inv.customer.phone) || inv.customer_phone || '';
      return inv;
    },
    /** إنشاء أو تعديل. a.paid_now ينشئ سند قبض مع الفاتورة الجديدة، a.job_id يربط أمر الشغل بها */
    save(a, user) {
      const type = a.type === 'proforma' ? 'proforma' : 'invoice';
      const items = (a.items || [])
        .map(it => ({ description: str(it.description), qty: Number(it.qty) || 0, unit_price: r2(it.unit_price) }))
        .filter(it => it.description || it.qty * it.unit_price);
      if (!items.length) fail('أضف بنداً واحداً على الأقل');
      for (const it of items) {
        if (!it.description) fail('اكتب بيان كل بند');
        if (it.qty <= 0) fail('الكمية يجب أن تكون أكبر من صفر');
        if (it.unit_price < 0) fail('السعر لا يكون سالباً');
        it.total = r2(it.qty * it.unit_price);
      }
      return tx(() => {
        let customerId = a.customer_id ? Number(a.customer_id) : null;
        let customerName = str(a.customer_name), taxId = str(a.customer_tax_id);
        if (customerId) {
          const c = get('SELECT * FROM customers WHERE id=?', customerId) || fail('العميل غير موجود');
          customerName = c.name; taxId = taxId || c.tax_id;
        } else if (customerName && a.save_customer) {
          const ex = get('SELECT id FROM customers WHERE name=?', customerName);
          customerId = ex ? ex.id : customers.save({ name: customerName, phone: a.customer_phone, tax_id: taxId });
        }
        if (!customerName) customerName = 'عميل نقدي';
        const phone = str(a.customer_phone);
        // هاتف كُتب في الفاتورة لعميل مسجّل بلا هاتف يُحفظ في بطاقته
        if (customerId && phone) run("UPDATE customers SET phone=? WHERE id=? AND COALESCE(phone,'')=''", phone, customerId);
        const subtotal = r2(items.reduce((s, it) => s + it.total, 0));
        const discount = r2(a.discount);
        if (discount < 0 || discount > subtotal) fail('الخصم يجب أن يكون بين صفر وإجمالي البنود');
        const taxRate = Math.max(0, Number(a.tax_rate) || 0);
        // الضريبة تُحسب لكل بند ثم تُجمع، فيطابق مجموع عمود الضريبة في الفاتورة إجماليها
        const factor = subtotal > 0 ? (subtotal - discount) / subtotal : 1;
        const tax = r2(items.reduce((s, it) => s + r2(it.total * factor * taxRate / 100), 0));
        const total = r2(subtotal - discount + tax);
        const date = dateOr(a.date, today());
        let id = a.id ? Number(a.id) : null;
        if (id) {
          const old = decorate(get(`${INV_SELECT} WHERE i.id=?`, id)) || fail('الفاتورة غير موجودة');
          if (old.status === 'void') fail('لا يمكن تعديل فاتورة ملغاة');
          if (total < old.paid) fail('إجمالي الفاتورة أقل من المبلغ المحصّل منها');
          run(`UPDATE invoices SET customer_id=?, customer_name=?, customer_tax_id=?, date=?, subtotal=?, discount=?, tax_rate=?, tax=?, total=?, notes=?, customer_phone=? WHERE id=?`,
            customerId, customerName, taxId, date, subtotal, discount, taxRate, tax, total, str(a.notes), phone, id);
          run('UPDATE payments SET customer_id=? WHERE invoice_id=?', customerId, id);
          run('DELETE FROM invoice_items WHERE invoice_id=?', id);
        } else {
          const no = type === 'invoice' ? nextNo('inv', 'INV') : nextNo('pf', 'PF');
          id = Number(run(`INSERT INTO invoices(no,type,customer_id,customer_name,customer_tax_id,date,subtotal,discount,tax_rate,tax,total,notes,customer_phone,created_by,created_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            no, type, customerId, customerName, taxId, date, subtotal, discount, taxRate, tax, total, str(a.notes), phone, user ? user.name : '', now()).lastInsertRowid);
        }
        items.forEach((it, n) => run('INSERT INTO invoice_items(invoice_id,description,qty,unit_price,total,sort) VALUES(?,?,?,?,?,?)',
          id, it.description, it.qty, it.unit_price, it.total, n));
        const paidNow = r2(a.paid_now);
        if (paidNow > 0) {
          if (type !== 'invoice') fail('الفاتورة المبدئية لا تُحصَّل. حوّلها إلى فاتورة أولاً');
          payments.add({ invoice_id: id, amount: paidNow, date, method: a.method }, user);
        }
        if (a.job_id) run('UPDATE jobs SET invoice_id=?, updated_at=? WHERE id=?', id, now(), a.job_id);
        return id;
      });
    },
    /** تحويل الفاتورة المبدئية إلى فاتورة فعلية برقم جديد */
    convert(id) {
      return tx(() => {
        const inv = get('SELECT * FROM invoices WHERE id=?', id) || fail('الفاتورة غير موجودة');
        if (inv.type !== 'proforma') fail('هذه ليست فاتورة مبدئية');
        run("UPDATE invoices SET type='invoice', no=?, date=? WHERE id=?", nextNo('inv', 'INV'), today(), id);
        return id;
      });
    },
    void(id) {
      const inv = decorate(get(`${INV_SELECT} WHERE i.id=?`, id)) || fail('الفاتورة غير موجودة');
      if (inv.paid > 0) fail('احذف سندات القبض المرتبطة بالفاتورة قبل إلغائها');
      run("UPDATE invoices SET status='void' WHERE id=?", id);
      run('UPDATE jobs SET invoice_id=NULL WHERE invoice_id=?', id);
      return true;
    },
    remove(id) {
      const inv = get('SELECT * FROM invoices WHERE id=?', id) || fail('الفاتورة غير موجودة');
      if (inv.type !== 'proforma') fail('الفواتير لا تُحذف، يمكن إلغاؤها فقط');
      run('UPDATE jobs SET invoice_id=NULL WHERE invoice_id=?', id);
      run('DELETE FROM invoices WHERE id=?', id);
      return true;
    }
  };

  /* ---------------- المقبوضات ---------------- */
  const payments = {
    list(a) {
      a = a || {};
      const w = ['1=1'], p = [];
      if (isDate(a.from)) { w.push('p.date>=?'); p.push(a.from); }
      if (isDate(a.to)) { w.push('p.date<=?'); p.push(a.to); }
      if (str(a.q)) { w.push('(p.no LIKE ? OR c.name LIKE ? OR i.customer_name LIKE ? OR i.no LIKE ?)'); const q = '%' + str(a.q) + '%'; p.push(q, q, q, q); }
      return all(`SELECT p.*, COALESCE(c.name, i.customer_name, '') AS customer_name, i.no AS invoice_no, COALESCE(NULLIF(c.phone,''), i.customer_phone, '') AS phone
        FROM payments p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN invoices i ON i.id=p.invoice_id
        WHERE ${w.join(' AND ')} ORDER BY p.date DESC, p.id DESC${lim(a)}`, ...p);
    },
    /**
     * سند قبض. مع invoice_id يُسجَّل على الفاتورة.
     * مع customer_id فقط يُوزَّع على أقدم الفواتير غير المسددة، وما يزيد يبقى دفعة على الحساب.
     */
    add(a, user) {
      const amount = r2(a.amount);
      if (amount <= 0) fail('اكتب مبلغاً أكبر من صفر');
      const method = METHODS.includes(a.method) ? a.method : 'cash';
      const date = dateOr(a.date, today()), note = str(a.note), by = user ? user.name : '';
      return tx(() => {
        const no = nextNo('rc', 'RC');
        const ins = (invId, custId, amt) => {
          run('INSERT INTO payments(no,invoice_id,customer_id,date,amount,method,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
            no, invId, custId, date, amt, method, note, by, now());
          syncPaid(invId);
        };
        if (a.invoice_id) {
          const inv = decorate(get(`${INV_SELECT} WHERE i.id=?`, a.invoice_id)) || fail('الفاتورة غير موجودة');
          if (inv.type !== 'invoice' || inv.status !== 'active') fail('لا يمكن التحصيل من هذه الفاتورة');
          if (amount > inv.remaining + 0.001) fail('المبلغ أكبر من المتبقي على الفاتورة');
          ins(inv.id, inv.customer_id, amount);
        } else {
          const custId = Number(a.customer_id) || fail('اختر العميل');
          get('SELECT id FROM customers WHERE id=?', custId) || fail('العميل غير موجود');
          let left = amount;
          const open = all(`${INV_SELECT} WHERE i.customer_id=? AND ${UNPAID} ORDER BY i.date, i.id`, custId).map(decorate);
          for (const inv of open) {
            if (left <= 0) break;
            if (inv.remaining <= 0) continue;
            const part = r2(Math.min(left, inv.remaining));
            ins(inv.id, custId, part);
            left = r2(left - part);
          }
          if (left > 0) ins(null, custId, left);
        }
        return no;
      });
    },
    remove(id) {
      return tx(() => {
        const p = get('SELECT invoice_id FROM payments WHERE id=?', id);
        run('DELETE FROM payments WHERE id=?', id);
        if (p) syncPaid(p.invoice_id);
        return true;
      });
    },
    totals(a) {
      a = a || {};
      const w = ['1=1'], p = [];
      if (isDate(a.from)) { w.push('date>=?'); p.push(a.from); }
      if (isDate(a.to)) { w.push('date<=?'); p.push(a.to); }
      const r = get(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM payments WHERE ${w.join(' AND ')}`, ...p);
      return { count: r.n, amount: r2(r.amount) };
    }
  };

  /* ---------------- المصروفات ---------------- */
  const expenses = {
    list(a) {
      a = a || {};
      const w = ['1=1'], p = [];
      if (isDate(a.from)) { w.push('date>=?'); p.push(a.from); }
      if (isDate(a.to)) { w.push('date<=?'); p.push(a.to); }
      if (str(a.category)) { w.push('category=?'); p.push(str(a.category)); }
      if (str(a.q)) { w.push('(payee LIKE ? OR note LIKE ? OR category LIKE ?)'); const q = '%' + str(a.q) + '%'; p.push(q, q, q); }
      return all(`SELECT * FROM expenses WHERE ${w.join(' AND ')} ORDER BY date DESC, id DESC${lim(a)}`, ...p);
    },
    totals(a) {
      a = a || {};
      const w = ['1=1'], p = [];
      if (isDate(a.from)) { w.push('date>=?'); p.push(a.from); }
      if (isDate(a.to)) { w.push('date<=?'); p.push(a.to); }
      const r = get(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM expenses WHERE ${w.join(' AND ')}`, ...p);
      return { count: r.n, amount: r2(r.amount) };
    },
    save(a, user) {
      const amount = r2(a.amount), category = str(a.category);
      if (amount <= 0) fail('اكتب مبلغاً أكبر من صفر');
      if (!category) fail('اختر بند المصروف');
      const v = [dateOr(a.date, today()), category, amount, str(a.payee), METHODS.includes(a.method) ? a.method : 'cash', str(a.note)];
      if (a.id) { run('UPDATE expenses SET date=?, category=?, amount=?, payee=?, method=?, note=? WHERE id=?', ...v, a.id); return a.id; }
      return Number(run('INSERT INTO expenses(date,category,amount,payee,method,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)', ...v, user ? user.name : '', now()).lastInsertRowid);
    },
    remove(id) { run('DELETE FROM expenses WHERE id=?', id); return true; }
  };

  /* ---------------- الأعمال اليومية (أوامر الشغل) ---------------- */
  // phone: هاتف العميل المسجّل، أو الهاتف المكتوب في أمر الشغل للعميل النقدي
  const JOB_SELECT = `SELECT j.*, i.no AS invoice_no, COALESCE(NULLIF(c.phone,''), j.customer_phone, '') AS phone
    FROM jobs j LEFT JOIN invoices i ON i.id=j.invoice_id LEFT JOIN customers c ON c.id=j.customer_id`;
  const jobs = {
    list(a) {
      a = a || {};
      const w = ['1=1'], p = [];
      if (a.status === 'open') w.push("j.status<>'delivered'");
      else if (JOB_STATUSES.includes(a.status)) { w.push('j.status=?'); p.push(a.status); }
      if (isDate(a.from)) { w.push('j.date>=?'); p.push(a.from); }
      if (isDate(a.to)) { w.push('j.date<=?'); p.push(a.to); }
      if (str(a.q)) { w.push('(j.no LIKE ? OR j.title LIKE ? OR j.customer_name LIKE ?)'); const q = '%' + str(a.q) + '%'; p.push(q, q, q); }
      return all(`${JOB_SELECT} WHERE ${w.join(' AND ')} ORDER BY j.date DESC, j.id DESC${lim(a)}`, ...p);
    },
    get: id => get(`${JOB_SELECT} WHERE j.id=?`, id),
    save(a) {
      const title = str(a.title);
      if (!title) fail('اكتب وصف العمل');
      let customerId = a.customer_id ? Number(a.customer_id) : null, customerName = str(a.customer_name);
      if (customerId) customerName = (get('SELECT name FROM customers WHERE id=?', customerId) || fail('العميل غير موجود')).name;
      if (!customerName) customerName = 'عميل نقدي';
      const qty = Number(a.qty) > 0 ? Number(a.qty) : 1;
      const status = JOB_STATUSES.includes(a.status) ? a.status : 'new';
      const v = [customerId, customerName, title, str(a.details), qty, r2(a.price), status, dateOr(a.date, today()), isDate(a.due_date) ? a.due_date : '', str(a.customer_phone)];
      if (customerId && str(a.customer_phone)) run("UPDATE customers SET phone=? WHERE id=? AND COALESCE(phone,'')=''", str(a.customer_phone), customerId);
      if (a.id) {
        run('UPDATE jobs SET customer_id=?, customer_name=?, title=?, details=?, qty=?, price=?, status=?, date=?, due_date=?, customer_phone=?, updated_at=? WHERE id=?', ...v, now(), a.id);
        return a.id;
      }
      return tx(() => Number(run(`INSERT INTO jobs(no,customer_id,customer_name,title,details,qty,price,status,date,due_date,customer_phone,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, nextNo('job', 'J'), ...v, now(), now()).lastInsertRowid));
    },
    setStatus(a) {
      if (!JOB_STATUSES.includes(a.status)) fail('حالة غير معروفة');
      run('UPDATE jobs SET status=?, updated_at=? WHERE id=?', a.status, now(), a.id);
      return true;
    },
    remove(id) { run('DELETE FROM jobs WHERE id=?', id); return true; }
  };

  /* ---------------- الخزينة ---------------- */
  function cashBook(a) {
    a = a || {};
    const from = dateOr(a.from, '0000-01-01'), to = dateOr(a.to, '9999-12-31');
    const opening = r2((Number(getSettings().opening_cash) || 0) +
      get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE date<?', from).s -
      get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE date<?', from).s);
    const rows = all(`
      SELECT p.date, p.created_at, 'in' AS dir, p.amount, p.method, p.no AS ref,
             'قبض من ' || COALESCE(c.name, i.customer_name, 'عميل') || COALESCE(' عن ' || i.no, ' على الحساب') AS label
        FROM payments p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN invoices i ON i.id=p.invoice_id
        WHERE p.date BETWEEN ? AND ?
      UNION ALL
      SELECT e.date, e.created_at, 'out' AS dir, e.amount, e.method, '' AS ref,
             e.category || CASE WHEN e.payee<>'' THEN ' — ' || e.payee ELSE '' END AS label
        FROM expenses e WHERE e.date BETWEEN ? AND ?
      ORDER BY date, created_at`, from, to, from, to);
    let bal = opening, totalIn = 0, totalOut = 0;
    for (const r of rows) {
      if (r.dir === 'in') { bal = r2(bal + r.amount); totalIn = r2(totalIn + r.amount); }
      else { bal = r2(bal - r.amount); totalOut = r2(totalOut + r.amount); }
      r.balance = bal;
    }
    // للعرض على الشاشة يكفي أحدث الحركات؛ الأرصدة والإجماليات محسوبة على الفترة كلها
    const cap = parseInt(a.limit, 10) || 0, count = rows.length;
    return { opening, rows: cap && count > cap ? rows.slice(count - cap) : rows, count, truncated: !!cap && count > cap, totalIn, totalOut, closing: bal };
  }
  const cashBalance = () => r2((Number(getSettings().opening_cash) || 0) +
    get('SELECT COALESCE(SUM(amount),0) AS s FROM payments').s - get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses').s);

  /* ---------------- التقارير ---------------- */
  const RECEIVABLES_SQL = `
    SELECT * FROM (
      SELECT c.id AS customer_id, c.name, c.phone, ${CUST_BAL} AS balance FROM customers c
      UNION ALL
      SELECT NULL, i.customer_name || ' (' || i.no || ')', '',
             i.total - i.paid
        FROM invoices i WHERE i.customer_id IS NULL AND ${UNPAID}
    ) WHERE balance > 0.009 ORDER BY balance DESC`;

  /** إجماليات فترة: مبيعات وتحصيل ومصروفات */
  function periodTotals(from, to) {
    const s = get("SELECT COALESCE(SUM(total),0) AS total, COUNT(*) AS n, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(tax),0) AS tax FROM invoices WHERE type='invoice' AND status='active' AND date BETWEEN ? AND ?", from, to);
    return { s,
      collected: get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE date BETWEEN ? AND ?', from, to).s,
      spent: get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE date BETWEEN ? AND ?', from, to).s };
  }
  function periodSeries(from, to, byMonth) {
    const bucket = byMonth ? 'substr(date,1,7)' : 'date';
    const map = {};
    const put = (k, f, v) => { (map[k] = map[k] || { key: k, sales: 0, collected: 0, expenses: 0 })[f] = r2(v); };
    all(`SELECT ${bucket} AS k, SUM(total) AS v FROM invoices WHERE type='invoice' AND status='active' AND date BETWEEN ? AND ? GROUP BY k`, from, to).forEach(r => put(r.k, 'sales', r.v));
    all(`SELECT ${bucket} AS k, SUM(amount) AS v FROM payments WHERE date BETWEEN ? AND ? GROUP BY k`, from, to).forEach(r => put(r.k, 'collected', r.v));
    all(`SELECT ${bucket} AS k, SUM(amount) AS v FROM expenses WHERE date BETWEEN ? AND ? GROUP BY k`, from, to).forEach(r => put(r.k, 'expenses', r.v));
    return Object.values(map).sort((x, y) => (x.key < y.key ? -1 : 1));
  }
  const receivablesTotal = () => r2(get(`SELECT COALESCE(SUM(balance),0) AS s FROM (${RECEIVABLES_SQL})`).s);

  function summary(a) {
    a = a || {};
    const from = dateOr(a.from, today()), to = dateOr(a.to, today());
    const span = (new Date(to) - new Date(from)) / 864e5;
    const byMonth = span > 62;
    const { s, collected, spent } = periodTotals(from, to);
    const receivables = all(RECEIVABLES_SQL);
    return {
      from, to, byMonth,
      sales: r2(s.total), invoiceCount: s.n, discount: r2(s.discount), tax: r2(s.tax),
      collected: r2(collected), expenses: r2(spent),
      profit: r2(s.total - spent), cashNet: r2(collected - spent),
      series: periodSeries(from, to, byMonth),
      expensesByCategory: all('SELECT category, SUM(amount) AS amount, COUNT(*) AS n FROM expenses WHERE date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC', from, to),
      collectedByMethod: all('SELECT method, SUM(amount) AS amount FROM payments WHERE date BETWEEN ? AND ? GROUP BY method ORDER BY amount DESC', from, to),
      topCustomers: all("SELECT customer_name AS name, SUM(total) AS amount, COUNT(*) AS n FROM invoices WHERE type='invoice' AND status='active' AND date BETWEEN ? AND ? GROUP BY customer_name ORDER BY amount DESC LIMIT 10", from, to),
      receivables, receivablesTotal: r2(receivables.reduce((t, r) => t + r.balance, 0)),
      jobs: all('SELECT status, COUNT(*) AS n FROM jobs WHERE date BETWEEN ? AND ? GROUP BY status', from, to)
    };
  }

  function dashboard() {
    const t = today();
    const month = t.slice(0, 7) + '-01';
    const d = new Date(); d.setDate(d.getDate() - 13);
    const from14 = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const day = periodTotals(t, t), m = periodTotals(month, t);
    return {
      today: { sales: r2(day.s.total), collected: r2(day.collected), expenses: r2(day.spent), invoices: day.s.n },
      month: { sales: r2(m.s.total), collected: r2(m.collected), expenses: r2(m.spent), profit: r2(m.s.total - m.spent) },
      receivablesTotal: receivablesTotal(),
      cash: cashBalance(),
      series: periodSeries(from14, t, false), seriesFrom: from14,
      openJobs: all("SELECT status, COUNT(*) AS n FROM jobs WHERE status<>'delivered' GROUP BY status"),
      dueJobs: all("SELECT * FROM jobs WHERE status<>'delivered' ORDER BY CASE WHEN due_date='' THEN 1 ELSE 0 END, due_date, id LIMIT 7"),
      unpaid: invoices.list({ status: 'unpaid', oldest: true, limit: 6 }),
      alerts: alerts({ limit: 5 })
    };
  }

  /* ---------------- البحث الشامل ---------------- */
  function search(a) {
    const text = str(a && a.q);
    if (text.length < 2) return { q: text, total: 0, groups: [] };
    const q = '%' + text + '%', n = Math.min(parseInt(a.limit, 10) || 6, 30);
    const amount = /^\d+(\.\d+)?$/.test(text.replace(/,/g, '')) ? Number(text.replace(/,/g, '')) : null;
    const groups = [
      { key: 'customers', label: 'العملاء', rows: all(`SELECT c.id, c.name AS title, c.phone AS sub, ${CUST_BAL} AS amount FROM customers c
          WHERE c.name LIKE ? OR c.phone LIKE ? OR c.tax_id LIKE ? ORDER BY c.name LIMIT ?`, q, q, q, n) },
      { key: 'invoices', label: 'الفواتير', rows: all(`SELECT i.id, i.no || ' — ' || i.customer_name AS title, i.date AS date, i.total AS amount, i.type, i.status, i.total - i.paid AS remaining
          FROM invoices i WHERE i.no LIKE ? OR i.customer_name LIKE ? OR i.customer_tax_id LIKE ? OR i.notes LIKE ?
            OR (? IS NOT NULL AND i.total = ?)
            OR i.id IN (SELECT invoice_id FROM invoice_items WHERE description LIKE ?)
          ORDER BY i.date DESC, i.id DESC LIMIT ?`, q, q, q, q, amount, amount, q, n) },
      { key: 'jobs', label: 'الأعمال', rows: all(`SELECT j.id, j.no || ' — ' || j.title AS title, j.customer_name AS sub, j.date AS date, j.price AS amount, j.status
          FROM jobs j WHERE j.no LIKE ? OR j.title LIKE ? OR j.customer_name LIKE ? OR j.details LIKE ? OR j.customer_phone LIKE ?
          ORDER BY j.date DESC, j.id DESC LIMIT ?`, q, q, q, q, q, n) },
      { key: 'payments', label: 'سندات القبض', rows: all(`SELECT p.id, p.no || ' — ' || COALESCE(c.name, i.customer_name, '') AS title, p.date AS date, p.amount AS amount, i.no AS sub, p.invoice_id, p.customer_id
          FROM payments p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN invoices i ON i.id=p.invoice_id
          WHERE p.no LIKE ? OR p.note LIKE ? OR c.name LIKE ? OR (? IS NOT NULL AND p.amount = ?)
          ORDER BY p.date DESC, p.id DESC LIMIT ?`, q, q, q, amount, amount, n) },
      { key: 'expenses', label: 'المصروفات', rows: all(`SELECT e.id, e.category || CASE WHEN e.payee<>'' THEN ' — ' || e.payee ELSE '' END AS title, e.note AS sub, e.date AS date, e.amount AS amount
          FROM expenses e WHERE e.category LIKE ? OR e.payee LIKE ? OR e.note LIKE ? OR (? IS NOT NULL AND e.amount = ?)
          ORDER BY e.date DESC, e.id DESC LIMIT ?`, q, q, q, amount, amount, n) }
    ].filter(g => g.rows.length);
    return { q: text, total: groups.reduce((t, g) => t + g.rows.length, 0), groups };
  }

  /* ---------------- التنبيهات الذكية ---------------- */
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  /**
   * ما يحتاج انتباه المدير الآن. كل تنبيه: {kind, level, title, text, count, amount, rows[]}
   * rows تحمل ما يكفي لفتح العنصر أو مراسلة العميل.
   */
  function alerts(a) {
    const st = getSettings(), t = today(), cap = Math.min(parseInt(a && a.limit, 10) || 25, 100);
    const out = [];
    const add = (kind, level, title, text, countSql, rowsSql, params, amount) => {
      const c = get(countSql, ...params);
      if (!c.n) return;
      out.push({ kind, level, title, text, count: c.n, amount: amount ? r2(c.amount) : null, rows: all(rowsSql + ' LIMIT ' + cap, ...params) });
    };
    const JR = `SELECT j.id, j.no, j.title, j.customer_name, j.due_date, j.status, j.price, j.updated_at, COALESCE(NULLIF(c.phone,''), j.customer_phone, '') AS phone
      FROM jobs j LEFT JOIN customers c ON c.id=j.customer_id`;
    add('late', 'bad', 'أعمال تأخرت عن موعد التسليم', 'تجاوزت موعدها ولم تُسلَّم بعد',
      "SELECT COUNT(*) AS n FROM jobs j WHERE j.status NOT IN ('delivered','ready') AND j.due_date<>'' AND j.due_date < ?",
      JR + " WHERE j.status NOT IN ('delivered','ready') AND j.due_date<>'' AND j.due_date < ? ORDER BY j.due_date", [t]);
    add('due', 'warn', 'أعمال موعدها اليوم أو غداً', 'تحتاج متابعة حتى تُسلَّم في وقتها',
      "SELECT COUNT(*) AS n FROM jobs j WHERE j.status NOT IN ('delivered','ready') AND j.due_date BETWEEN ? AND ?",
      JR + " WHERE j.status NOT IN ('delivered','ready') AND j.due_date BETWEEN ? AND ? ORDER BY j.due_date", [t, daysAgo(-1)]);
    const readyBefore = new Date(Date.now() - (Number(st.ready_days) || 3) * 864e5).toISOString();
    add('ready', 'warn', 'أعمال جاهزة لم يستلمها أصحابها', 'جاهزة منذ ' + (Number(st.ready_days) || 3) + ' أيام أو أكثر — ذكّر العميل',
      "SELECT COUNT(*) AS n FROM jobs j WHERE j.status='ready' AND j.updated_at < ?",
      JR + " WHERE j.status='ready' AND j.updated_at < ? ORDER BY j.updated_at", [readyBefore]);
    add('unbilled', 'bad', 'أعمال سُلِّمت بلا فاتورة', 'حسابات قد تضيع: عمل له سعر وسُلِّم ولم تصدر له فاتورة',
      "SELECT COUNT(*) AS n, COALESCE(SUM(j.price),0) AS amount FROM jobs j WHERE j.status='delivered' AND j.invoice_id IS NULL AND j.price > 0 AND j.date >= ?",
      JR + " WHERE j.status='delivered' AND j.invoice_id IS NULL AND j.price > 0 AND j.date >= ? ORDER BY j.date DESC", [daysAgo(90)], true);
    const overdue = daysAgo(Number(st.overdue_days) || 15);
    add('overdue', 'bad', 'فواتير تأخر سدادها', 'مضى عليها أكثر من ' + (Number(st.overdue_days) || 15) + ' يوماً ولم تُسدَّد كاملة',
      `SELECT COUNT(*) AS n, COALESCE(SUM(i.total - i.paid),0) AS amount FROM invoices i WHERE ${UNPAID} AND i.date <= ?`,
      `SELECT i.id, i.no, i.customer_name, i.customer_id, i.date, i.total, i.paid, i.total - i.paid AS remaining, COALESCE(NULLIF(c.phone,''), i.customer_phone, '') AS phone
        FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id WHERE ${UNPAID} AND i.date <= ? ORDER BY i.date`, [overdue], true);
    const cash = cashBalance();
    if (cash < -0.009) out.push({ kind: 'cash', level: 'bad', title: 'رصيد الخزينة بالسالب', text: 'المصروفات المسجلة أكثر من المقبوضات. راجع رصيد الخزينة الافتتاحي في الإعدادات أو سجّل المقبوضات الناقصة.', count: 1, amount: cash, rows: [] });
    // إقفال اليومية: أيام فيها حركة نقدية ولم تُقفل (آخر أسبوع، عدا اليوم)
    const open = all(`SELECT d AS date FROM (SELECT date AS d FROM payments WHERE date BETWEEN ? AND ? UNION SELECT date FROM expenses WHERE date BETWEEN ? AND ?)
      WHERE d NOT IN (SELECT date FROM closings) ORDER BY d DESC`, daysAgo(7), daysAgo(1), daysAgo(7), daysAgo(1));
    if (open.length) out.push({ kind: 'closing', level: 'warn', title: 'أيام لم تُقفل يوميتها', text: 'طابق النقد الموجود في الدرج مع المسجل لكل يوم', count: open.length, amount: null, rows: open });
    const diffs = all('SELECT date, expected, counted, diff, closed_by FROM closings WHERE date >= ? AND ABS(diff) > 0.009 ORDER BY date DESC', daysAgo(7));
    if (diffs.length) out.push({ kind: 'diff', level: 'bad', title: 'فرق بين النقد المعدود والمسجل', text: 'إقفال أُجري بفرق خلال آخر أسبوع', count: diffs.length, amount: r2(diffs.reduce((x, d) => x + d.diff, 0)), rows: diffs });
    return { items: out, total: out.reduce((x, i) => x + i.count, 0) };
  }

  /* ---------------- إقفال اليومية ---------------- */
  const closing = {
    /** المتوقع في الدرج = آخر نقد معدود (أو الرصيد الافتتاحي) + المقبوض نقداً − المصروف نقداً بعده وحتى نهاية اليوم */
    preview(a) {
      const date = dateOr(a && a.date, today());
      const prev = get('SELECT date, counted FROM closings WHERE date < ? ORDER BY date DESC LIMIT 1', date);
      const after = prev ? prev.date : '0000-00-00';
      const base = prev ? prev.counted : Number(getSettings().opening_cash) || 0;
      const sum = (table, extra, ...p) => get(`SELECT COALESCE(SUM(amount),0) AS s FROM ${table} WHERE method='cash' AND ${extra}`, ...p).s;
      const expected = r2(base + sum('payments', 'date > ? AND date <= ?', after, date) - sum('expenses', 'date > ? AND date <= ?', after, date));
      const tot = periodTotals(date, date);
      return {
        date, expected, base: r2(base), prevDate: prev ? prev.date : '',
        cashIn: r2(sum('payments', 'date = ?', date)), cashOut: r2(sum('expenses', 'date = ?', date)),
        sales: r2(tot.s.total), invoices: tot.s.n, collected: r2(tot.collected), expenses: r2(tot.spent),
        byMethod: all('SELECT method, SUM(amount) AS amount FROM payments WHERE date = ? GROUP BY method ORDER BY amount DESC', date),
        saved: get('SELECT * FROM closings WHERE date = ?', date) || null
      };
    },
    save(a, user) {
      const date = dateOr(a && a.date, today());
      if (date > today()) fail('لا يمكن إقفال يوم لم يأتِ بعد');
      if (a.counted === '' || a.counted == null || !isFinite(Number(a.counted)) || Number(a.counted) < 0) fail('اكتب النقد الموجود في الدرج');
      if (get('SELECT 1 AS x FROM closings WHERE date > ? LIMIT 1', date)) fail('يوجد إقفال ليوم لاحق. لا يُعدَّل إقفال قديم بعده');
      const p = closing.preview({ date }), counted = r2(a.counted), diff = r2(counted - p.expected);
      if (Math.abs(diff) > 0.009 && !str(a.note)) fail('يوجد فرق ' + diff + '. اكتب سببه في الملاحظة');
      run(`INSERT INTO closings(date,expected,counted,diff,note,closed_by,closed_at) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(date) DO UPDATE SET expected=excluded.expected, counted=excluded.counted, diff=excluded.diff, note=excluded.note, closed_by=excluded.closed_by, closed_at=excluded.closed_at`,
        date, p.expected, counted, diff, str(a.note), user ? user.name : '', now());
      return { date, expected: p.expected, counted, diff };
    },
    list: a => all('SELECT * FROM closings ORDER BY date DESC LIMIT ?', Math.min(parseInt(a && a.limit, 10) || 60, 400))
  };

  /* ---------------- اقتراحات البنود ---------------- */
  /** آخر سعر لكل بيان سبق بيعه، ليُقترح عند الكتابة */
  const itemSuggestions = () => all(`SELECT description, unit_price FROM invoice_items
    WHERE id IN (SELECT MAX(id) FROM invoice_items GROUP BY description) ORDER BY id DESC LIMIT 500`);

  /* ---------------- سجل المراجعة ---------------- */
  const audit = {
    list(a) {
      a = a || {};
      const q = '%' + str(a.q) + '%';
      return all(`SELECT * FROM audit WHERE (action LIKE ? OR detail LIKE ? OR user LIKE ?) ORDER BY id DESC${lim(Object.assign({ limit: 200 }, a))}`, q, q, q);
    }
  };
  const invNo = id => { const r = get('SELECT no, total FROM invoices WHERE id=?', id); return r ? r.no + ' (' + r.total + ')' : '#' + id; };
  /** وصف العملية قبل تنفيذها (للحذف والإلغاء: السجل يختفي بعدها) */
  const AUDIT_BEFORE = {
    'invoices.void': id => ['إلغاء فاتورة', invNo(id)],
    'invoices.remove': id => ['حذف فاتورة مبدئية', invNo(id)],
    'payments.remove': id => { const p = get('SELECT p.no, p.amount, i.no AS inv FROM payments p LEFT JOIN invoices i ON i.id=p.invoice_id WHERE p.id=?', id); return ['حذف سند قبض', p ? p.no + ' بمبلغ ' + p.amount + (p.inv ? ' عن ' + p.inv : '') : '#' + id]; },
    'expenses.remove': id => { const e = get('SELECT category, amount, date FROM expenses WHERE id=?', id); return ['حذف مصروف', e ? e.category + ' بمبلغ ' + e.amount + ' بتاريخ ' + e.date : '#' + id]; },
    'customers.remove': id => { const c = get('SELECT name FROM customers WHERE id=?', id); return ['حذف عميل', c ? c.name : '#' + id]; },
    'jobs.remove': id => { const j = get('SELECT no, title FROM jobs WHERE id=?', id); return ['حذف عمل', j ? j.no + ' — ' + j.title : '#' + id]; },
    'expenses.save': a => (a && a.id ? (() => { const e = get('SELECT category, amount FROM expenses WHERE id=?', a.id); return ['تعديل مصروف', (e ? e.category + ' من ' + e.amount : '') + ' إلى ' + r2(a.amount)]; })() : null),
    'invoices.save': a => (a && a.id ? ['تعديل فاتورة', 'قبل التعديل: ' + invNo(a.id)] : null)
  };
  /** وصف العملية بعد نجاحها */
  const AUDIT_AFTER = {
    'auth.login': (a, r) => ['تسجيل دخول', r.name],
    'invoices.save': (a, r) => (a && a.id ? ['تعديل فاتورة', 'بعد التعديل: ' + invNo(r)] : ['إصدار فاتورة', invNo(r)]),
    'invoices.convert': (a, r) => ['تحويل مبدئية إلى فاتورة', invNo(r)],
    'payments.add': (a, r) => ['سند قبض', r + ' بمبلغ ' + r2(a.amount)],
    'expenses.save': (a, r) => (a && a.id ? null : ['مصروف جديد', str(a.category) + ' بمبلغ ' + r2(a.amount)]),
    'customers.save': (a, r) => [a && a.id ? 'تعديل عميل' : 'عميل جديد', str(a.name)],
    'settings.set': a => ['تعديل الإعدادات', Object.keys(a || {}).filter(k => k !== 'logo').slice(0, 8).join('، ')],
    'users.save': a => [a && a.id ? 'تعديل مستخدم' : 'مستخدم جديد', str(a.name)],
    'templates.save': a => ['تعديل فاتورة المطبعة', str(a && a.name)],
    'closing.save': (a, r) => ['إقفال يومية', r.date + ' — المتوقع ' + r.expected + '، المعدود ' + r.counted + (r.diff ? '، الفرق ' + r.diff : '')]
  };
  const logAudit = (user, entry) => { if (entry) run('INSERT INTO audit(at,user,action,detail) VALUES(?,?,?,?)', now(), user ? user.name : '', entry[0], String(entry[1] || '')); };

  /* ---------------- قوالب الفاتورة ---------------- */
  const templates = {
    list: () => all('SELECT id, name, page, is_default, created_at FROM templates ORDER BY id'),
    get(id) {
      const t = get('SELECT * FROM templates WHERE id=?', id);
      if (t) t.fields = JSON.parse(t.fields || '{}');
      return t || null;
    },
    getDefault() {
      const t = get('SELECT id FROM templates WHERE is_default=1');
      return t ? templates.get(t.id) : null;
    },
    save(a) {
      const name = str(a.name) || 'فاتورة المطبعة';
      const fields = JSON.stringify(a.fields || {});
      const rows = Math.min(40, Math.max(1, parseInt(a.rows, 10) || 12));
      const page = a.page === 'A5' ? 'A5' : 'A4';
      const ratio = Number(a.ratio) > 0.3 ? Number(a.ratio) : 1.4142;
      if (a.id) {
        if (a.image) run('UPDATE templates SET image=? WHERE id=?', a.image, a.id);
        run('UPDATE templates SET name=?, page=?, ratio=?, rows=?, fields=? WHERE id=?', name, page, ratio, rows, fields, a.id);
        return a.id;
      }
      if (!/^data:image\//.test(a.image || '')) fail('اختر صورة الفاتورة أولاً');
      return tx(() => {
        const first = !get('SELECT 1 AS x FROM templates LIMIT 1');
        return Number(run('INSERT INTO templates(name,image,page,ratio,rows,fields,is_default,created_at) VALUES(?,?,?,?,?,?,?,?)',
          name, a.image, page, ratio, rows, fields, first ? 1 : 0, now()).lastInsertRowid);
      });
    },
    setDefault(id) {
      tx(() => { run('UPDATE templates SET is_default=0'); if (id) run('UPDATE templates SET is_default=1 WHERE id=?', id); });
      return true;
    },
    remove(id) { run('DELETE FROM templates WHERE id=?', id); return true; }
  };

  /* ---------------- التوجيه والصلاحيات ---------------- */
  const api = {
    'auth.state': auth.state, 'auth.setup': auth.setup, 'auth.login': auth.login,
    'settings.get': getSettings, 'settings.set': setSettings,
    'users.list': users.list, 'users.save': users.save,
    'customers.list': customers.list, 'customers.count': customers.count, 'customers.names': customers.names, 'customers.get': customers.get, 'customers.save': customers.save,
    'customers.remove': customers.remove, 'customers.statement': customers.statement,
    'invoices.list': invoices.list, 'invoices.totals': invoices.totals, 'invoices.get': invoices.get, 'invoices.save': invoices.save,
    'invoices.convert': invoices.convert, 'invoices.void': invoices.void, 'invoices.remove': invoices.remove,
    'payments.list': payments.list, 'payments.totals': payments.totals, 'payments.add': payments.add, 'payments.remove': payments.remove,
    'expenses.list': expenses.list, 'expenses.totals': expenses.totals, 'expenses.get': id => get('SELECT * FROM expenses WHERE id=?', id), 'expenses.save': expenses.save, 'expenses.remove': expenses.remove,
    'jobs.list': jobs.list, 'jobs.get': jobs.get, 'jobs.save': jobs.save, 'jobs.setStatus': jobs.setStatus, 'jobs.remove': jobs.remove,
    'cash.book': cashBook, 'reports.summary': summary, 'dashboard': dashboard,
    'search': search, 'alerts': alerts, 'items.suggest': itemSuggestions, 'audit.list': audit.list,
    'closing.preview': closing.preview, 'closing.save': closing.save, 'closing.list': closing.list,
    'templates.list': templates.list, 'templates.get': templates.get, 'templates.getDefault': templates.getDefault,
    'templates.save': templates.save, 'templates.setDefault': templates.setDefault, 'templates.remove': templates.remove
  };
  const PUBLIC = new Set(['auth.state', 'auth.setup', 'auth.login']);
  const ADMIN_ONLY = new Set(['settings.set', 'users.list', 'users.save', 'customers.remove', 'invoices.void', 'invoices.remove',
    'payments.remove', 'expenses.remove', 'jobs.remove', 'templates.save', 'templates.setDefault', 'templates.remove', 'audit.list']);

  function call(method, args, user) {
    const fn = api[method];
    if (!fn) fail('عملية غير معروفة: ' + method);
    if (!PUBLIC.has(method)) {
      if (!user) fail('سجّل الدخول أولاً');
      if (ADMIN_ONLY.has(method) && user.role !== 'admin') fail('هذه العملية للمدير فقط');
    }
    // العمليات الحساسة تُدوَّن في سجل المراجعة مع اسم من نفّذها
    const before = AUDIT_BEFORE[method] ? AUDIT_BEFORE[method](args) : null;
    const result = fn(args, user);
    try {
      logAudit(user || (method === 'auth.login' ? result : null), before);
      if (AUDIT_AFTER[method]) logAudit(user || (method === 'auth.login' ? result : null), AUDIT_AFTER[method](args, result));
    } catch (_) { /* السجل لا يُفشل العملية */ }
    return result;
  }

  return {
    call,
    backupTo(file) { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); run('VACUUM INTO ?', file); },
    close() { try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (_) {} db.close(); }
  };
}

module.exports = { open, AppError, JOB_STATUSES, METHODS, today };

return module.exports;
};
