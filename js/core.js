/* core.js — أدوات مشتركة: الاتصال بقاعدة البيانات، التنسيق، النوافذ، التنبيهات */
'use strict';

const App = { user: null, settings: {}, page: 'dashboard', params: null };
const Pages = {};

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(method, args) {
  const r = await window.bridge.db(method, args);
  if (!r.ok) {
    if (r.unlicensed && typeof showGate === 'function' && !$('#gate').children.length) showGate();
    throw new Error(r.error);
  }
  return r.data;
}
/** ينفّذ عملية ويعرض الخطأ كتنبيه بدل أن يضيع */
async function attempt(fn) {
  try { return await fn(); }
  catch (e) { toast(e.message, 'bad'); return undefined; }
}

/* ---------- تنسيق ---------- */
const pad2 = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const today = () => iso(new Date());
const fmtDate = s => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '');
const num = n => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const money = n => '<span class="num">' + num(n) + '</span>';
const cur = () => esc(App.settings.currency || '');
const isAdmin = () => App.user && App.user.role === 'admin';

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
/**
 * حساب الفاتورة بنفس قاعدة قاعدة البيانات: ضريبة كل بند على قيمته بعد الخصم، والإجمالي مجموع البنود.
 * items: [{qty, unit_price}] ← lines: [{net, tax, gross}]
 */
function calcInvoice(items, discount, taxRate) {
  const nets = items.map(it => r2((Number(it.qty) || 0) * (Number(it.unit_price) || 0)));
  const subtotal = r2(nets.reduce((s, n) => s + n, 0));
  discount = r2(discount); taxRate = Math.max(0, Number(taxRate) || 0);
  const factor = subtotal > 0 ? (subtotal - discount) / subtotal : 1;
  const lines = nets.map(net => { const tax = r2(net * factor * taxRate / 100); return { net, tax, gross: r2(net + tax) }; });
  const tax = r2(lines.reduce((s, l) => s + l.tax, 0));
  return { lines, subtotal, discount, taxRate, tax, total: r2(subtotal - discount + tax) };
}
const invoiceLines = inv => calcInvoice(inv.items, inv.discount, inv.tax_rate).lines;

const JOB_STATUS = [
  ['new', 'جديد'], ['design', 'تصميم'], ['printing', 'طباعة'], ['ready', 'جاهز للتسليم'], ['delivered', 'تم التسليم']
];
const jobLabel = s => (JOB_STATUS.find(x => x[0] === s) || ['', s])[1];
const PAY_METHODS = { cash: 'نقداً', bankak: 'بنكك', transfer: 'تحويل بنكي', cheque: 'شيك' };
const methodOptions = sel => Object.keys(PAY_METHODS).map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${PAY_METHODS[k]}</option>`).join('');

function periodRange(key) {
  const d = new Date(), t = today();
  if (key === 'today') return [t, t];
  if (key === 'week') { const s = new Date(d); s.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return [iso(s), t]; } // الأسبوع يبدأ السبت
  if (key === 'month') return [t.slice(0, 8) + '01', t];
  if (key === 'year') return [t.slice(0, 4) + '-01-01', t];
  return null;
}
/** شريط اختيار الفترة. state = {period, from, to} */
function periodBar(state) {
  const opts = [['today', 'اليوم'], ['week', 'هذا الأسبوع'], ['month', 'هذا الشهر'], ['year', 'هذه السنة'], ['custom', 'فترة محددة']];
  return `<div class="seg" data-period>${opts.map(o => `<button data-p="${o[0]}" class="${state.period === o[0] ? 'on' : ''}">${o[1]}</button>`).join('')}</div>
    ${state.period === 'custom' ? `<input type="date" data-from value="${state.from}"> <span class="muted">إلى</span> <input type="date" data-to value="${state.to}">` : ''}`;
}
function bindPeriod(root, state, onChange) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-period] button');
    if (!b) return;
    state.period = b.dataset.p;
    const r = periodRange(state.period);
    if (r) { state.from = r[0]; state.to = r[1]; }
    onChange();
  });
  root.addEventListener('change', e => {
    if (e.target.matches('[data-from]')) { state.from = e.target.value || state.from; onChange(); }
    if (e.target.matches('[data-to]')) { state.to = e.target.value || state.to; onChange(); }
  });
}
function newPeriod(key) { const r = periodRange(key); return { period: key, from: r[0], to: r[1] }; }

/* ---------- التفقيط: المبلغ كتابةً ---------- */
const Words = (() => {
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة',
    'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const scales = [null, ['ألف', 'ألفان', 'آلاف'], ['مليون', 'مليونان', 'ملايين'], ['مليار', 'ملياران', 'مليارات']];
  function under1000(n) {
    const parts = [];
    if (n >= 100) parts.push(hundreds[Math.floor(n / 100)]);
    const r = n % 100;
    if (r > 0 && r < 20) parts.push(ones[r]);
    else if (r >= 20) parts.push((r % 10 ? ones[r % 10] + ' و' : '') + tens[Math.floor(r / 10)]);
    return parts.join(' و');
  }
  function integer(n) {
    if (n === 0) return 'صفر';
    const groups = [];
    for (let i = 0; n > 0 && i < 4; i++) { groups.push(n % 1000); n = Math.floor(n / 1000); }
    const out = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (!g) continue;
      if (i === 0) out.push(under1000(g));
      else if (g === 1) out.push(scales[i][0]);
      else if (g === 2) out.push(scales[i][1]);
      else if (g <= 10) out.push(under1000(g) + ' ' + scales[i][2]);
      else out.push(under1000(g) + ' ' + scales[i][0]);
    }
    return out.join(' و');
  }
  return function (amount, currencyName) {
    const v = Math.round((Number(amount) || 0) * 100);
    const whole = Math.floor(v / 100), frac = v % 100;
    return 'فقط ' + integer(whole) + ' ' + (currencyName || '') + (frac ? ' و' + frac + '/100' : '') + ' لا غير';
  };
})();

/* ---------- أيقونات ---------- */
const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10',
  jobs: 'M9 3.5h6v3H9zM9 5H5.5v16h13V5H15M8.5 11.5h7M8.5 15.5h4.5',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  users: 'M15.5 20v-1.5a4 4 0 0 0-4-4h-4a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20.5 20v-1.5a4 4 0 0 0-3-3.8M15 4.2a3.5 3.5 0 0 1 0 6.6',
  wallet: 'M3 7.5h16a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7.5V6a2 2 0 0 1 2-2h11v3.5M16 13.7h2',
  chart: 'M4 4v16h16M8 16v-4M12 16V8M16 16v-6',
  template: 'M4 4h16v16H4zM4 9h16M9.5 9v11',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  plus: 'M12 5v14M5 12h14',
  print: 'M7 8V3.5h10V8M7 17H4.5V9.5h15V17H17M7 14h10v6.5H7z',
  trash: 'M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6',
  edit: 'M4 20h4L19.5 8.5l-4-4L4 16zM13.5 6.5l4 4',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  next: 'M14 6l-6 6 6 6',
  prev: 'M10 6l6 6-6 6',
  logout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  cash: 'M3 6.5h18v11H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 9.5v5M18 9.5v5',
  phone: 'M5 4h4l1.5 5-2.2 1.4a11 11 0 0 0 5.3 5.3L15 13.5l5 1.5v4a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4',
  file: 'M6.5 3h8l4 4v14h-12zM14 3v4.5h4.5',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14',
  copy: 'M8.5 8.5h11v11h-11zM5 15.5H4.5v-11h11V5'
};
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[n] || ''}"/></svg>`;

/* ---------- تنبيهات ونوافذ ---------- */
function toast(msg, kind) {
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'bad' ? ' bad' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 5200 : 2800);
}

/**
 * نافذة. opts: {title, body(html), wide, buttons:[{label, cls, act}]}
 * act يستقبل (modal) ويُغلق النافذة إن أعاد قيمة غير false.
 */
function modal(opts) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="modal${opts.wide ? ' wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${esc(opts.title)}</h2><button class="icon-btn" data-close title="إغلاق">${icon('x')}</button></div>
    <form class="modal-body" novalidate>${opts.body}</form>
    <div class="modal-foot">${(opts.buttons || []).map((b, i) => (b.spacer ? '<span class="grow"></span>' : `<button class="btn ${b.cls || ''}" data-b="${i}">${b.icon ? icon(b.icon) : ''}${esc(b.label)}</button>`)).join('')}</div>
  </div>`;
  const m = {
    el: ov, form: $('form', ov),
    close() { ov.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); },
    values() { const o = {}; new FormData(m.form).forEach((v, k) => { o[k] = v; }); $$('input[type=checkbox][name]', m.form).forEach(c => { o[c.name] = c.checked; }); return o; }
  };
  async function press(i) {
    const b = opts.buttons[i];
    if (!b.act) return m.close();
    const btn = $(`[data-b="${i}"]`, ov);
    btn.disabled = true;
    try { if ((await b.act(m)) !== false) m.close(); }
    catch (e) { toast(e.message, 'bad'); }
    finally { btn.disabled = false; }
  }
  function onKey(e) {
    if ($('#modals').lastElementChild !== ov) return;
    if (e.key === 'Escape') m.close();
  }
  ov.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return m.close();
    const b = e.target.closest('[data-b]');
    if (b) press(Number(b.dataset.b));
  });
  m.form.addEventListener('submit', e => {
    e.preventDefault();
    const i = (opts.buttons || []).findIndex(b => b.main);
    if (i >= 0) press(i);
  });
  // Enter داخل حقل نصي ينفّذ الزر الرئيسي
  m.form.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); m.form.requestSubmit(); }
  });
  document.addEventListener('keydown', onKey);
  $('#modals').appendChild(ov);
  const first = $('input:not([type=hidden]):not([type=checkbox]), select, textarea', m.form);
  if (first && !opts.noFocus) first.focus();
  return m;
}

function confirmBox(text, okLabel, danger) {
  return new Promise(resolve => {
    let done = false;
    modal({
      title: 'تأكيد', body: `<p>${esc(text)}</p>`, noFocus: true,
      onClose: () => { if (!done) resolve(false); },
      buttons: [
        { label: okLabel || 'تأكيد', cls: danger ? 'danger' : 'primary', act: () => { done = true; resolve(true); } },
        { label: 'تراجع' }
      ]
    });
  });
}

/** تفويض الأحداث: on(root, 'click', '[data-act]', (el, e) => ...) */
function on(root, type, sel, fn) {
  root.addEventListener(type, e => { const el = e.target.closest(sel); if (el && root.contains(el)) fn(el, e); });
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms || 220); }; }

const emptyState = (title, text, btn) => `<div class="empty"><b>${esc(title)}</b>${esc(text || '')}${btn ? `<br><button class="btn primary" data-act="${btn[0]}">${icon('plus')}${esc(btn[1])}</button>` : ''}</div>`;

/** رقم واتساب دولي من رقم سوداني محلي */
function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '249' + d.slice(1);
  return d;
}
function openWhatsApp(phone, text) { return WA.send(phone, text); }

/** قائمة العملاء لحقول الإكمال التلقائي */
async function customerDatalist(id) {
  const list = await api('customers.names');
  return { list, html: `<datalist id="${id}">${list.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>` };
}
