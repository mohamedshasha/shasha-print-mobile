/* app.js — الإقلاع، تسجيل الدخول، والتنقل بين الصفحات */
'use strict';

const NAV = [
  ['dashboard', 'الرئيسية', 'home'],
  ['jobs', 'الأعمال اليومية', 'jobs'],
  ['invoices', 'الفواتير', 'invoice'],
  ['customers', 'العملاء', 'users'],
  ['accounts', 'الحسابات', 'wallet'],
  ['reports', 'التقارير', 'chart'],
  ['template', 'فاتورة المطبعة', 'template', true],
  ['settings', 'الإعدادات', 'settings', true]
];

function applyShop() {
  const s = App.settings;
  $('#shopName').textContent = s.shop_name || 'Shasha Print';
  $('#shopLogo').innerHTML = s.logo ? `<img src="${s.logo}" alt="">` : esc((s.shop_name || 'ش').replace(/^مطبعة\s*/, '').trim().charAt(0) || 'ش');
  document.title = (s.shop_name ? s.shop_name + ' — ' : '') + 'Shasha Print';
}

function buildNav() {
  const active = (Pages[App.page] && Pages[App.page].nav) || App.page;
  $('#nav').innerHTML = NAV.filter(n => !n[3] || isAdmin())
    .map(n => `<button data-go="${n[0]}" class="${n[0] === active ? 'on' : ''}">${icon(n[2])}<span>${n[1]}</span></button>`).join('');
}

/** الانتقال لصفحة. كل انتقال يبدأ بحاوية جديدة فلا تتراكم مستمعات الأحداث */
App.go = async function (page, params) {
  // صفحة فيها عمل غير محفوظ تسأل قبل المغادرة
  if (App.leaveGuard && !(await App.leaveGuard())) return false;
  App.leaveGuard = null;
  const def = Pages[page] || Pages.dashboard;
  App.page = Pages[page] ? page : 'dashboard';
  App.params = params || null;
  buildNav();
  $('#title').textContent = typeof def.title === 'function' ? def.title(params) : def.title;
  const fresh = id => { const old = $(id), el = old.cloneNode(false); old.replaceWith(el); return el; };
  const actions = fresh('#actions'), view = fresh('#view');
  Search.close();
  Alerts.refresh();
  try { await def.render(view, actions, params || {}); }
  catch (e) { view.innerHTML = `<div class="panel"><div class="empty"><b>تعذّر عرض الصفحة</b>${esc(e.message)}</div></div>`; console.error(e); }
};
App.reload = () => App.go(App.page, App.params);

async function enter(user) {
  App.user = user;
  App.settings = await api('settings.get');
  applyShop();
  $('#userName').textContent = user.name;
  $('#userRole').textContent = user.role === 'admin' ? 'مدير' : 'محاسب';
  $('#gate').innerHTML = '';
  $('#shell').hidden = false;
  showLicenseBar(App.license);
  await syncPresetImage();
  App.go('dashboard');
}

/** عند تحديث صورة الفاتورة في app/preset تُستبدل صورة فاتورة المطبعة المحفوظة (مع بقاء مواضع الحقول) */
async function syncPresetImage() {
  if (App.user.role !== 'admin') return;
  try {
    const preset = await window.bridge.preset();
    if (!preset || !preset.template || !preset.template.image) return;
    for (const row of await api('templates.list')) {
      if (row.name !== preset.template.name) continue;
      const t = await api('templates.get', row.id);
      if (t.image !== preset.template.image) await api('templates.save', Object.assign({}, t, { image: preset.template.image }));
    }
  } catch (_) { /* لا يوقف الدخول */ }
}

const gateCard = inner => `<div class="gate-card"><div class="cmyk"><i></i><i></i><i></i><i></i></div><div class="gate-in">
  <img class="gate-brand" src="img/shasha.png" alt="Shasha Tech Solutions">${inner}</div></div>`;

const LICENSE_TEXT = {
  NOT_FOUND: 'البرنامج غير مفعّل على هذا الجهاز. أرسل بصمة الجهاز للمورّد لتحصل على كود التفعيل.',
  EXPIRED: 'انتهت مدة الترخيص. بياناتك محفوظة كما هي، وتعود للعمل فور إدخال كود التجديد.',
  DEVICE_MISMATCH: 'الترخيص صادر لجهاز آخر. أرسل بصمة هذا الجهاز للمورّد.',
  CLOCK_TAMPERED: 'تاريخ الجهاز أقدم من آخر تشغيل للبرنامج. صحّح تاريخ الجهاز ثم أعد فتح البرنامج.',
  CORRUPTED: 'ملف الترخيص تالف. أدخل كود التفعيل من جديد.'
};

/** شريط التنبيه باقتراب انتهاء الترخيص */
function showLicenseBar(lic) {
  const bar = $('#licbar');
  bar.hidden = !(lic && lic.runnable && lic.warn);
  if (bar.hidden) return;
  const text = lic.status === 'GRACE_PERIOD'
    ? 'انتهت مدة الترخيص. يعمل البرنامج في فترة سماح تنتهي بعد ' + lic.graceDaysLeft + ' يوم.'
    : 'ينتهي الترخيص بعد ' + lic.daysLeft + ' يوم (' + fmtDate(lic.expiresAt) + ').';
  bar.className = lic.status === 'GRACE_PERIOD' || lic.daysLeft <= 5 ? 'urgent' : '';
  bar.innerHTML = '<span>' + esc(text) + '</span>' + (lic.support ? '<button class="btn sm" data-lic="request">طلب التجديد عبر واتساب</button>' : '') +
    (isAdmin() ? '<button class="btn sm" data-lic="code">إدخال كود التجديد</button>' : '');
}

/** نافذة إدخال كود جديد من داخل البرنامج (تجديد) */
function licenseCodeModal() {
  modal({
    title: 'إدخال كود التفعيل',
    body: '<label class="field"><span>الصق الكود كما وصلك</span><textarea name="code" rows="4" class="code" dir="ltr"></textarea></label>',
    buttons: [
      { label: 'تفعيل', cls: 'primary', main: true, act: async m => {
        const r = await window.bridge.license.activate(m.values().code);
        if (!r.success) throw new Error(r.message);
        toast('تم تجديد الترخيص'); showLicenseBar(r.status);
        if (App.page === 'settings') App.reload();
      } },
      { label: 'تراجع' }
    ]
  });
}

function showActivation(lic) {
  $('#shell').hidden = true;
  $('#modals').innerHTML = '';
  const gate = $('#gate');
  gate.innerHTML = gateCard(`
    <h1>تفعيل Shasha Print</h1>
    <p class="sub">${esc(LICENSE_TEXT[lic.status] || LICENSE_TEXT.NOT_FOUND)}</p>
    <div class="field"><span>بصمة هذا الجهاز</span>
      <div class="device"><b id="deviceId">${esc(lic.deviceId)}</b><button type="button" class="btn sm" id="copyId">نسخ</button></div></div>
    <form id="activate" novalidate>
      <label class="field"><span>كود التفعيل</span><textarea name="code" rows="4" class="code" dir="ltr" placeholder="الصق الكود هنا"></textarea></label>
      <div class="gate-err" id="gateErr"></div>
      <button class="btn primary">تفعيل البرنامج</button>
      ${lic.support ? '<button type="button" class="btn" id="askCode">طلب كود التفعيل عبر واتساب</button>' : ''}
    </form>`);
  $('#copyId').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(lic.deviceId); toast('نُسخت بصمة الجهاز'); } catch (_) { toast('تعذّر النسخ. اكتب البصمة يدوياً', 'bad'); }
  });
  if ($('#askCode')) $('#askCode').addEventListener('click', () => window.bridge.license.request());
  $('#activate').addEventListener('submit', async e => {
    e.preventDefault();
    const code = e.target.code.value.trim();
    if (!code) { $('#gateErr').textContent = 'الصق كود التفعيل أولاً'; return; }
    const r = await window.bridge.license.activate(code);
    if (!r.success) { $('#gateErr').textContent = r.message; return; }
    toast('تم تفعيل البرنامج');
    showGate();
  });
}

async function showGate() {
  const lic = await window.bridge.license.status();
  App.license = lic;
  if (!lic.runnable) { App.user = null; App.leaveGuard = null; return showActivation(lic); }
  const st = await api('auth.state');
  const gate = $('#gate');
  $('#shell').hidden = true;
  if (st.needsSetup) {
    const preset = await window.bridge.preset();
    const ps = (preset && preset.settings) || {};
    gate.innerHTML = gateCard(`
      <h1>إعداد Shasha Print</h1><p class="sub">ثلاث معلومات ويبدأ العمل</p>
      <form id="setup" novalidate>
        <label class="field"><span>اسم المطبعة</span><input type="text" name="shop_name" placeholder="مثال: مطبعة النيل" value="${esc(ps.shop_name)}"></label>
        <label class="field"><span>هاتف المطبعة (اختياري)</span><input type="tel" name="phone" value="${esc(ps.phone)}"></label>
        <label class="field"><span>اسم المدير</span><input type="text" name="name"></label>
        <label class="field"><span>رمز الدخول (4 إلى 8 أرقام)</span><input type="password" name="pin" class="pin" inputmode="numeric" maxlength="8" autocomplete="off"></label>
        <div class="gate-err" id="gateErr"></div>
        <button class="btn primary">بدء العمل</button>
      </form>`);
    $('#setup').addEventListener('submit', async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target));
      try {
        const user = await api('auth.setup', v);
        // بيانات المطبعة وشعارها وفاتورتها الجاهزة تُحمَّل مع الإعداد الأول
        if (preset) {
          await api('settings.set', Object.assign({}, ps, { shop_name: v.shop_name.trim(), phone: v.phone.trim() }));
          if (preset.template) await api('templates.save', preset.template);
        }
        await enter(user);
      }
      catch (err) { $('#gateErr').textContent = err.message; }
    });
    return;
  }
  gate.innerHTML = gateCard(`
    <h1>${esc(st.shop || 'Shasha Print')}</h1><p class="sub">تسجيل الدخول</p>
    <form id="login" novalidate>
      <label class="field"><span>المستخدم</span><select name="id">${st.users.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
      <label class="field"><span>رمز الدخول</span><input type="password" name="pin" class="pin" inputmode="numeric" maxlength="8" autocomplete="off" autofocus></label>
      <div class="gate-err" id="gateErr"></div>
      <button class="btn primary">دخول</button>
    </form>`);
  $('#login [name=pin]').focus();
  $('#login').addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    try { await enter(await api('auth.login', v)); }
    catch (err) { $('#gateErr').textContent = err.message; e.target.pin.value = ''; e.target.pin.focus(); }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  $('#logoutBtn').innerHTML = icon('logout');
  $('#bellBtn').insertAdjacentHTML('afterbegin', icon('bell'));
  $('#bellBtn').addEventListener('click', () => Alerts.open());
  Search.init();
  $('#nav').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) App.go(b.dataset.go); });
  $('#logoutBtn').addEventListener('click', async () => {
    if (App.leaveGuard && !(await App.leaveGuard())) return;
    App.leaveGuard = null;
    await window.bridge.logout(); App.user = null; showGate();
  });
  $('#licbar').addEventListener('click', e => {
    const b = e.target.closest('[data-lic]');
    if (b) (b.dataset.lic === 'request' ? window.bridge.license.request() : licenseCodeModal());
  });
  // الفحص الدوري من العملية الرئيسية: انتهاء الترخيص والبرنامج مفتوح يعيده لشاشة التفعيل
  window.bridge.license.onChange(lic => {
    App.license = lic;
    if (!lic.runnable) showGate(); else if (App.user) showLicenseBar(lic);
  });
  showGate();
});
