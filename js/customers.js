/* customers.js — العملاء وكشف الحساب */
'use strict';

const Customers = {
  edit(c, done) {
    c = c || {};
    modal({
      title: c.id ? 'تعديل بيانات العميل' : 'عميل جديد',
      body: `<div class="form-grid">
          <label class="field wide"><span>اسم العميل</span><input type="text" name="name" value="${esc(c.name)}"></label>
          <label class="field"><span>الهاتف</span><input type="tel" name="phone" value="${esc(c.phone)}"></label>
          <label class="field"><span>الرقم التعريفي</span><input type="text" name="tax_id" value="${esc(c.tax_id)}"></label>
          <label class="field wide"><span>العنوان</span><input type="text" name="address" value="${esc(c.address)}"></label>
          <label class="field"><span>رصيد سابق عليه (${cur()})</span><input type="number" name="opening_balance" step="any" value="${c.opening_balance || ''}" placeholder="0"></label>
          <label class="field"><span>ملاحظات</span><input type="text" name="notes" value="${esc(c.notes)}"></label>
        </div>`,
      buttons: [
        { label: 'حفظ', cls: 'primary', main: true, act: async m => { await api('customers.save', Object.assign(m.values(), { id: c.id })); toast('تم حفظ العميل'); if (done) done(); } },
        { label: 'تراجع' }
      ]
    });
  },

  statementHtml(st, forPrint) {
    const rows = st.rows.map(r => `<tr${!forPrint && r.kind === 'invoice' ? ` class="link" data-inv="${r.ref}"` : ''}><td class="num">${fmtDate(r.date)}</td>
      <td>${r.kind === 'invoice' ? 'فاتورة' : 'سند قبض'} <span class="num">${esc(r.no)}</span></td>
      <td class="n">${r.debit ? num(r.debit) : ''}</td><td class="n">${r.credit ? num(r.credit) : ''}</td><td class="n">${num(r.balance)}</td></tr>`).join('');
    return `<table class="${forPrint ? 'doc' : 'grid'}"><thead><tr><th>التاريخ</th><th>البيان</th><th class="n">مدين (عليه)</th><th class="n">دائن (له)</th><th class="n">الرصيد</th></tr></thead>
      <tbody><tr><td></td><td>رصيد أول المدة</td><td class="n"></td><td class="n"></td><td class="n">${num(st.opening)}</td></tr>${rows}</tbody>
      <tfoot><tr><td colspan="2">الرصيد المستحق على العميل</td><td class="n">${num(st.rows.reduce((t, r) => t + r.debit, 0))}</td><td class="n">${num(st.rows.reduce((t, r) => t + r.credit, 0))}</td><td class="n">${num(st.closing)}</td></tr></tfoot></table>`;
  }
};

Pages.customers = {
  title: 'العملاء',
  async render(view, actions) {
    const PAGE = 300;
    const state = { q: '', limit: PAGE };
    actions.innerHTML = `<button class="btn accent" data-act="new">${icon('plus')}عميل جديد</button>`;
    on(actions, 'click', '[data-act=new]', () => Customers.edit(null, load));
    view.innerHTML = `<div class="bar"><input type="search" class="search" placeholder="بحث بالاسم أو الهاتف" data-q></div><div class="panel" data-list></div>`;
    $('[data-q]', view).addEventListener('input', debounce(e => { state.q = e.target.value; state.limit = PAGE; load(); }));
    on(view, 'click', '[data-more]', () => { state.limit += PAGE * 2; load(); });
    on(view, 'click', 'tr[data-id]', el => App.go('customer', { id: Number(el.dataset.id) }));
    on(view, 'click', '[data-act=new]', () => Customers.edit(null, load));
    async function load() {
      const [rows, count] = await Promise.all([api('customers.list', { q: state.q, limit: state.limit }), api('customers.count', { q: state.q })]);
      const box = $('[data-list]', view);
      if (!rows.length) {
        box.innerHTML = state.q ? emptyState('لا يوجد عميل بهذا الاسم', '') : emptyState('لا يوجد عملاء بعد', 'أضف عملاءك الدائمين لتتابع حساباتهم وذممهم.', ['new', 'عميل جديد']);
        return;
      }
      box.innerHTML = `<table class="grid"><thead><tr><th>العميل</th><th>الهاتف</th><th class="n">عدد الفواتير</th><th class="n">الرصيد المستحق</th></tr></thead>
        <tbody>${rows.map(c => `<tr class="link" data-id="${c.id}"><td><b style="font-weight:600">${esc(c.name)}</b></td><td class="num">${esc(c.phone)}</td><td class="n">${c.invoices}</td>
          <td class="n ${c.balance > 0.009 ? 'neg' : ''}">${num(c.balance)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">${num(count)} عميل</td><td class="n">${rows.length === count ? num(rows.reduce((t, c) => t + c.balance, 0)) : ''}</td></tr></tfoot></table>${moreButton(rows.length, count)}`;
    }
    await load();
  }
};

/* صفحة العميل: بياناته وكشف حسابه */
Pages.customer = {
  nav: 'customers', title: 'العميل',
  async render(view, actions, p) {
    const state = { from: '', to: '' };
    let st = await api('customers.statement', { id: p.id });
    const c = st.customer;
    $('#title').textContent = c.name;
    actions.innerHTML = `<button class="btn" data-act="back">كل العملاء</button>
      <button class="btn" data-act="edit">${icon('edit')}تعديل</button>
      ${isAdmin() ? `<button class="btn danger" data-act="del">${icon('trash')}حذف</button>` : ''}
      <button class="btn" data-act="invoice">${icon('plus')}فاتورة له</button>
      <button class="btn accent" data-act="pay">${icon('cash')}سند قبض</button>`;
    const reload = () => App.go('customer', p);
    on(actions, 'click', '[data-act]', async el => {
      const a = el.dataset.act;
      if (a === 'back') App.go('customers');
      if (a === 'edit') Customers.edit(c, reload);
      if (a === 'invoice') App.go('invoice-edit', { customer: c.name });
      if (a === 'pay') Invoices.collect({ customer: c }, reload);
      if (a === 'del') {
        if (!(await confirmBox('حذف العميل «' + c.name + '»؟', 'حذف', true))) return;
        if ((await attempt(() => api('customers.remove', c.id))) !== undefined) { toast('تم حذف العميل'); App.go('customers'); }
      }
    });
    view.innerHTML = `
      <div class="figures">
        <div><span>الهاتف</span><b style="font-size:17px">${esc(c.phone) || '—'}</b></div>
        <div><span>الرقم التعريفي</span><b style="font-size:17px">${esc(c.tax_id) || '—'}</b></div>
        <div><span>العنوان</span><b style="font-size:15px;direction:rtl;text-align:start">${esc(c.address) || '—'}</b></div>
        <div class="hl"><span>الرصيد المستحق عليه</span><b>${num(c.balance)}</b><small>${cur()}</small></div>
      </div>
      <div class="bar"><h2 style="font-size:16px;color:var(--ink)">كشف الحساب</h2><span class="grow"></span>
        <span class="muted">من</span><input type="date" data-from><span class="muted">إلى</span><input type="date" data-to>
        <button class="btn" data-act="print">${icon('print')}طباعة الكشف</button>
        ${c.phone ? `<button class="btn" data-act="wa">${icon('phone')}تذكير واتساب</button>` : ''}</div>
      <div class="panel" data-st></div>`;
    const draw = () => { $('[data-st]', view).innerHTML = Customers.statementHtml(st); };
    view.addEventListener('change', async e => {
      if (!e.target.matches('[data-from],[data-to]')) return;
      state.from = $('[data-from]', view).value; state.to = $('[data-to]', view).value;
      st = await api('customers.statement', { id: p.id, from: state.from, to: state.to });
      draw();
    });
    on(view, 'click', '[data-inv]', el => Invoices.view(Number(el.dataset.inv), reload));
    on(view, 'click', '[data-act=print]', () => Print.flow('كشف حساب ' + c.name,
      `<div class="doc-title"><h2>كشف حساب</h2><span>${state.from || state.to ? 'من ' + (fmtDate(state.from) || 'البداية') + ' إلى ' + (fmtDate(state.to) || 'اليوم') : 'حتى ' + fmtDate(today())}</span></div>
       <div class="doc-meta"><div>العميل: <b>${esc(c.name)}</b></div><div>${c.phone ? 'الهاتف: <b class="num">' + esc(c.phone) + '</b>' : ''}</div></div>${Customers.statementHtml(st, true)}`));
    on(view, 'click', '[data-act=wa]', () => WA.remind(c.name, c.phone, c.balance));
    draw();
  }
};
