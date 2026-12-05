/* settings.js — الإعدادات: بيانات المطبعة، الفواتير، المستخدمون، النسخ الاحتياطي */
'use strict';

Pages.settings = {
  title: 'الإعدادات',
  async render(view, actions) {
    const s = App.settings = await api('settings.get');
    const users = await api('users.list');
    const info = await window.bridge.info();
    const lic = await window.bridge.license.status();
    const licLine = lic.perpetual ? 'ترخيص دائم'
      : lic.status === 'GRACE_PERIOD' ? 'انتهت المدة — فترة سماح متبقٍ منها ' + lic.graceDaysLeft + ' يوم'
      : 'ساري حتى ' + fmtDate(lic.expiresAt) + ' (متبقٍ ' + lic.daysLeft + ' يوم)';
    let logo = s.logo || '';
    actions.innerHTML = `<button class="btn accent" data-act="save">${icon('check')}حفظ الإعدادات</button>`;

    const inp = (name, label, type, extra) => `<label class="field ${extra && extra.wide ? 'wide' : ''}"><span>${label}</span><input type="${type || 'text'}" name="${name}" value="${esc(s[name])}" ${type === 'number' ? 'step="any" min="0"' : ''}></label>`;
    view.innerHTML = `<form data-form novalidate style="display:grid;gap:16px;max-width:880px">
      <div class="panel"><div class="panel-head"><h2>بيانات المطبعة</h2></div><div class="panel-body">
        <div style="display:flex;gap:18px;align-items:flex-start">
          <div style="text-align:center">
            <div data-logo style="width:96px;height:96px;border:1px dashed var(--line);border-radius:8px;display:grid;place-items:center;overflow:hidden;background:#fff;color:var(--muted);font-size:12.5px"></div>
            <button type="button" class="btn sm" data-act="logo" style="margin-top:8px">شعار المطبعة</button>
            <button type="button" class="btn sm danger" data-act="nologo" style="margin-top:6px" hidden>إزالة</button>
          </div>
          <div class="form-grid grow">
            ${inp('shop_name', 'اسم المطبعة')}${inp('shop_name_en', 'الاسم بالإنجليزية (اختياري)')}
            ${inp('phone', 'الهاتف')}${inp('email', 'البريد الإلكتروني')}
            ${inp('address', 'العنوان')}${inp('tax_id', 'الرقم التعريفي الضريبي')}
          </div>
        </div>
      </div></div>

      <div class="panel"><div class="panel-head"><h2>الفواتير والخزينة</h2></div><div class="panel-body"><div class="form-grid" style="grid-template-columns:repeat(4,1fr)">
        ${inp('currency', 'رمز العملة')}${inp('currency_name', 'اسم العملة كتابةً')}${inp('tax_rate', 'الضريبة الافتراضية %', 'number')}${inp('opening_cash', 'رصيد الخزينة الافتتاحي', 'number')}
        <label class="field wide"><span>عبارة أسفل الفاتورة</span><input type="text" name="invoice_footer" value="${esc(s.invoice_footer)}"></label>
      </div></div></div>

      <div class="panel"><div class="panel-head"><h2>التنبيهات ورسائل واتساب</h2></div><div class="panel-body">
        <div class="form-grid" style="margin-bottom:12px">
          ${inp('overdue_days', 'نبّهني عن فاتورة لم تُسدَّد بعد (يوم)', 'number')}${inp('ready_days', 'نبّهني عن عمل جاهز لم يُستلم بعد (يوم)', 'number')}
        </div>
        <div class="form-grid">
          ${[['wa_ready', 'رسالة جاهزية العمل'], ['wa_invoice', 'رسالة إرسال الفاتورة'], ['wa_remind', 'رسالة التذكير بالسداد'], ['wa_receipt', 'رسالة استلام مبلغ']].map(t => `<label class="field"><span>${t[1]}</span><textarea name="${t[0]}" rows="3">${esc(s[t[0]])}</textarea></label>`).join('')}
        </div>
        <p class="hint" style="margin-top:8px">تُستبدل تلقائياً: {العميل} {المطبعة} {الرقم} {المبلغ} {المتبقي} {العمل} {النوع}</p>
      </div></div>

      <div class="panel"><div class="panel-head"><h2>بنود المصروفات</h2></div><div class="panel-body">
        <label class="field"><span>بند في كل سطر</span><textarea name="expense_categories" rows="5">${esc((s.expense_categories || []).join('\n'))}</textarea></label>
      </div></div>
    </form>

    <div style="display:grid;gap:16px;max-width:880px;margin-top:16px">
      <div class="panel"><div class="panel-head"><h2>المستخدمون</h2><button class="btn sm" data-act="user">${icon('plus')}مستخدم جديد</button></div>
        <table class="grid"><tbody>${users.map(u => `<tr class="link" data-user="${u.id}"><td><b style="font-weight:600">${esc(u.name)}</b></td><td>${u.role === 'admin' ? 'مدير — كل الصلاحيات' : 'محاسب — بلا حذف ولا إعدادات'}</td>
          <td class="tools">${u.active ? '<span class="chip good">نشط</span>' : '<span class="chip">موقوف</span>'}</td></tr>`).join('')}</tbody></table></div>

      <div class="panel"><div class="panel-head"><h2>سجل المراجعة</h2><button class="btn sm" data-act="audit">فتح السجل</button></div>
        <div class="panel-body"><p class="hint">كل إصدار فاتورة أو تعديلها أو إلغائها، وكل سند قبض أو مصروف يُحذف أو يُعدَّل، مسجّل باسم المستخدم والوقت. لا يمكن تعديل السجل من البرنامج.</p></div></div>

      <div class="panel"><div class="panel-head"><h2>النسخ الاحتياطي</h2></div><div class="panel-body">
        <p class="hint" style="margin-bottom:12px">البيانات محفوظة داخل هذا الهاتف، ويحفظ البرنامج نسخة تلقائية كل يوم (آخر 7 أيام). احفظ نسخة يدوية خارج الهاتف بانتظام (Google Drive أو واتساب أو الكمبيوتر): حذف التطبيق أو مسح بياناته أو فقدان الهاتف يمسح البيانات. ملف النسخة نفسه يُسترجع في برنامج الكمبيوتر والعكس.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn primary" data-act="backup">${icon('download')}حفظ نسخة احتياطية</button>
          <button class="btn" data-act="restore">استرجاع نسخة</button>
          <button class="btn" data-act="autos">النسخ التلقائية في الهاتف</button>
        </div>
      </div></div>

      <div class="panel"><div class="panel-head"><h2>الترخيص</h2><span class="chip ${lic.warn ? 'warn' : 'good'}">${esc(licLine)}</span></div><div class="panel-body">
        <dl class="kv" style="margin-bottom:12px">
          ${lic.customer ? `<dt>مرخّص لـ</dt><dd>${esc(lic.customer)}</dd>` : ''}
          <dt>بصمة الجهاز</dt><dd class="num">${esc(lic.deviceId)}</dd>
        </dl>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" data-act="lic-code">إدخال كود تجديد</button>
          ${lic.support ? '<button class="btn" data-act="lic-request">طلب التجديد عبر واتساب</button>' : ''}
        </div>
      </div></div>

      <div class="panel"><div class="panel-body" style="display:flex;align-items:center;gap:16px">
        <img src="img/shasha.png" alt="" style="width:120px;height:60px;object-fit:cover;object-position:center 46%">
        <div><b style="color:var(--ink)">Shasha Print <span class="num">${esc(info.version)}</span></b><br>
          <span class="hint">نظام إدارة المطابع من Shasha Tech Solutions<br>مكان البيانات: <span class="num">${esc(info.dataDir)}</span></span></div>
      </div></div>
    </div>`;

    const drawLogo = () => {
      $('[data-logo]', view).innerHTML = logo ? `<img src="${logo}" alt="" style="width:100%;height:100%;object-fit:contain">` : 'بلا شعار';
      $('[data-act=nologo]', view).hidden = !logo;
    };
    drawLogo();

    function userModal(u) {
      u = u || { role: 'accountant', active: 1 };
      modal({
        title: u.id ? 'تعديل مستخدم' : 'مستخدم جديد',
        body: `<div class="form-grid">
            <label class="field"><span>الاسم</span><input type="text" name="name" value="${esc(u.name)}"></label>
            <label class="field"><span>الصلاحية</span><select name="role"><option value="accountant"${u.role !== 'admin' ? ' selected' : ''}>محاسب</option><option value="admin"${u.role === 'admin' ? ' selected' : ''}>مدير</option></select></label>
            <label class="field"><span>${u.id ? 'رمز دخول جديد (اتركه فارغاً لإبقائه)' : 'رمز الدخول (4 إلى 8 أرقام)'}</span><input type="password" name="pin" class="pin" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>
            ${u.id ? `<label class="check" style="align-self:end;height:36px"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}>الحساب نشط</label>` : ''}
          </div>`,
        buttons: [
          { label: 'حفظ', cls: 'primary', main: true, act: async m => {
            const v = m.values();
            await api('users.save', { id: u.id, name: v.name, role: v.role, pin: v.pin, active: u.id ? (v.active ? 1 : 0) : 1 });
            toast('تم حفظ المستخدم'); App.reload();
          } },
          { label: 'تراجع' }
        ]
      });
    }

    on(view, 'click', '[data-user]', el => userModal(users.find(u => u.id === Number(el.dataset.user))));
    on(view, 'click', '[data-act]', async el => {
      const a = el.dataset.act;
      if (a === 'logo') { const img = await pickImage(400); if (img) { logo = img.data; drawLogo(); } }
      if (a === 'nologo') { logo = ''; drawLogo(); }
      if (a === 'user') userModal(null);
      if (a === 'backup') { const r = await window.bridge.backup(); if (r.ok) toast('حُفظت النسخة الاحتياطية'); else if (!r.canceled) toast(r.error, 'bad'); }
      if (a === 'autos') window.bridge.openBackups();
      if (a === 'audit') Audit.open();
      if (a === 'lic-code') licenseCodeModal();
      if (a === 'lic-request') window.bridge.license.request();
      if (a === 'restore') {
        if (!(await confirmBox('استرجاع نسخة يستبدل كل البيانات الحالية بمحتوى النسخة ثم يعيد تشغيل البرنامج. تُحفظ نسخة من البيانات الحالية تلقائياً قبل الاستبدال.', 'اختيار ملف النسخة', true))) return;
        const r = await window.bridge.restore();
        if (!r.ok && !r.canceled) toast(r.error, 'bad');
      }
    });
    async function save() {
      const v = Object.fromEntries(new FormData($('[data-form]', view)));
      v.logo = logo;
      v.tax_rate = Number(v.tax_rate) || 0;
      v.opening_cash = Number(v.opening_cash) || 0;
      v.overdue_days = Math.max(1, parseInt(v.overdue_days, 10) || 15);
      v.ready_days = Math.max(1, parseInt(v.ready_days, 10) || 3);
      v.expense_categories = v.expense_categories.split('\n').map(x => x.trim()).filter(Boolean);
      if (!v.shop_name.trim()) return toast('اكتب اسم المطبعة', 'bad');
      const r = await attempt(() => api('settings.set', v));
      if (r) { App.settings = r; applyShop(); toast('تم حفظ الإعدادات'); }
    }
    on(actions, 'click', '[data-act=save]', save);
    $('[data-form]', view).addEventListener('submit', e => { e.preventDefault(); save(); });
  }
};
