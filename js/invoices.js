/* invoices.js — الفواتير: القائمة، المحرر، العرض، التحصيل */
'use strict';

function invoiceChip(i) {
  if (i.status === 'void') return '<span class="chip">ملغاة</span>';
  if (i.type === 'proforma') return '<span class="chip">مبدئية</span>';
  if (i.remaining <= 0) return '<span class="chip good">مسددة</span>';
  return i.paid > 0 ? '<span class="chip warn">مسددة جزئياً</span>' : '<span class="chip bad">غير مسددة</span>';
}

const Invoices = {
  /** نافذة تحصيل: من فاتورة محددة أو على حساب عميل */
  async collect(opts, done) {
    const inv = opts.invoice;
    let dl = null;
    if (!inv && !opts.customer) dl = await customerDatalist('payCust');
    modal({
      title: inv ? 'تحصيل من الفاتورة ' + inv.no : 'سند قبض',
      body: `<div class="form-grid">
          ${inv ? `<div class="wide">العميل: <b>${esc(inv.customer_name)}</b> — المتبقي ${money(inv.remaining)} ${cur()}</div>`
            : opts.customer ? `<div class="wide">العميل: <b>${esc(opts.customer.name)}</b> — الرصيد المستحق ${money(opts.customer.balance)} ${cur()}</div>`
            : `<label class="field wide"><span>العميل</span><input type="text" name="customer_name" list="payCust" placeholder="اختر من العملاء المسجلين">${dl.html}</label>`}
          <label class="field"><span>المبلغ (${cur()})</span><input type="number" name="amount" min="0" step="any" value="${inv ? inv.remaining : ''}"></label>
          <label class="field"><span>طريقة الدفع</span><select name="method">${methodOptions('cash')}</select></label>
          <label class="field"><span>التاريخ</span><input type="date" name="date" value="${today()}"></label>
          <label class="field"><span>ملاحظة</span><input type="text" name="note"></label>
          <label class="check wide"><input type="checkbox" name="send_wa">إرسال إشعار استلام للعميل عبر واتساب</label>
        </div>
        ${inv ? '' : '<p class="hint" style="margin-top:10px">يُوزَّع المبلغ تلقائياً على أقدم فواتير العميل غير المسددة.</p>'}`,
      buttons: [
        { label: 'حفظ السند', cls: 'primary', main: true, act: async m => {
          const v = m.values();
          if (inv) v.invoice_id = inv.id;
          else if (opts.customer) v.customer_id = opts.customer.id;
          else {
            const c = dl.list.find(x => x.name === v.customer_name.trim());
            if (!c) throw new Error('اختر عميلاً مسجلاً. للعميل النقدي حصّل من الفاتورة نفسها');
            v.customer_id = c.id;
          }
          const no = await api('payments.add', v);
          toast('تم حفظ سند القبض ' + no);
          if (done) done();
          if (v.send_wa) {
            const name = inv ? inv.customer_name : opts.customer ? opts.customer.name : v.customer_name;
            const phone = inv ? inv.phone : opts.customer ? opts.customer.phone : (dl.list.find(x => x.id === v.customer_id) || {}).phone;
            WA.send(phone, WA.text('wa_receipt', { 'العميل': name, 'المبلغ': WA.amount(v.amount), 'الرقم': no }));
          }
        } },
        { label: 'تراجع' }
      ]
    });
  },

  /** نافذة عرض الفاتورة وإجراءاتها */
  async view(id, done) {
    const inv = await api('invoices.get', id);
    if (!inv) return toast('الفاتورة غير موجودة', 'bad');
    const again = () => { if (done) done(); };
    const isInv = inv.type === 'invoice', active = inv.status === 'active';
    const m = modal({
      title: (isInv ? 'فاتورة ' : 'فاتورة مبدئية ') + inv.no, wide: true, noFocus: true,
      body: `
        <div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:12px">
          <dl class="kv"><dt>العميل</dt><dd>${esc(inv.customer_name)}${inv.phone ? ` <span class="muted num">${esc(inv.phone)}</span>` : ''}</dd>
            <dt>التاريخ</dt><dd class="num">${fmtDate(inv.date)}</dd>${inv.created_by ? `<dt>أصدرها</dt><dd>${esc(inv.created_by)}</dd>` : ''}</dl>
          <div>${invoiceChip(inv)}</div>
        </div>
        <div class="panel"><table class="grid"><thead><tr><th>البيان</th><th class="n">العدد</th><th class="n">سعر الوحدة</th><th class="n">المبلغ</th></tr></thead>
          <tbody>${inv.items.map(it => `<tr><td>${esc(it.description)}</td><td class="n">${num(it.qty)}</td><td class="n">${num(it.unit_price)}</td><td class="n">${num(it.total)}</td></tr>`).join('')}</tbody>
          <tfoot>
            ${inv.discount ? `<tr><td colspan="3">الخصم</td><td class="n">${num(inv.discount)}</td></tr>` : ''}
            ${inv.tax ? `<tr><td colspan="3">الضريبة ${num(inv.tax_rate)}%</td><td class="n">${num(inv.tax)}</td></tr>` : ''}
            <tr><td colspan="3">الإجمالي (${cur()})</td><td class="n">${num(inv.total)}</td></tr>
            ${isInv && active ? `<tr><td colspan="3">المدفوع</td><td class="n">${num(inv.paid)}</td></tr><tr><td colspan="3">المتبقي</td><td class="n ${inv.remaining > 0 ? 'neg' : ''}">${num(inv.remaining)}</td></tr>` : ''}
          </tfoot></table></div>
        ${inv.notes ? `<p style="margin-top:10px"><span class="muted">ملاحظات:</span> ${esc(inv.notes)}</p>` : ''}
        ${inv.payments.length ? `<h3 style="font-size:14px;margin:14px 0 6px;color:var(--ink)">سندات القبض</h3>
          <div class="panel"><table class="grid"><tbody>${inv.payments.map(p => `<tr><td class="num">${esc(p.no)}</td><td class="num">${fmtDate(p.date)}</td><td>${PAY_METHODS[p.method]}</td><td class="n">${num(p.amount)}</td>
            <td class="tools">${isAdmin() ? `<button type="button" class="icon-btn danger" data-delpay="${p.id}" title="حذف السند">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
      buttons: [
        { label: 'طباعة وإرسال', cls: 'primary', icon: 'print', act: () => { Print.invoice(inv); } },
        isInv && active && inv.remaining > 0 ? { label: 'تحصيل', cls: 'accent', icon: 'cash', act: () => { Invoices.collect({ invoice: inv }, again); } } : null,
        active ? { label: 'تعديل', icon: 'edit', act: () => { App.go('invoice-edit', { id: inv.id }); } } : null,
        !isInv ? { label: 'تحويل إلى فاتورة', icon: 'check', act: async () => { await api('invoices.convert', inv.id); toast('تم تحويلها إلى فاتورة'); again(); Invoices.view(inv.id, done); } } : null,
        isInv && active && inv.remaining > 0 ? { label: 'تذكير بالسداد', icon: 'phone', act: () => { WA.remind(inv.customer_name, inv.phone, inv.remaining); return false; } } : null,
        active ? { label: 'تكرار', icon: 'copy', act: () => { App.go('invoice-edit', { copyOf: inv.id }); } } : null,
        { spacer: true },
        isAdmin() && active && isInv ? { label: 'إلغاء الفاتورة', cls: 'danger', act: async () => {
          if (!(await confirmBox('إلغاء الفاتورة ' + inv.no + '؟ تبقى في السجل بحالة «ملغاة» ولا تُحسب في المبيعات.', 'إلغاء الفاتورة', true))) return false;
          await api('invoices.void', inv.id); toast('أُلغيت الفاتورة'); again();
        } } : null,
        isAdmin() && !isInv ? { label: 'حذف', cls: 'danger', act: async () => {
          if (!(await confirmBox('حذف الفاتورة المبدئية ' + inv.no + '؟', 'حذف', true))) return false;
          await api('invoices.remove', inv.id); toast('تم الحذف'); again();
        } } : null
      ].filter(Boolean)
    });
    on(m.el, 'click', '[data-delpay]', async el => {
      if (!(await confirmBox('حذف سند القبض؟ سيعود مبلغه إلى المتبقي على الفاتورة.', 'حذف السند', true))) return;
      await attempt(() => api('payments.remove', Number(el.dataset.delpay)));
      m.close(); again(); Invoices.view(id, done);
    });
  }
};

/* ---------- قائمة الفواتير ---------- */
Pages.invoices = {
  title: 'الفواتير',
  async render(view, actions) {
    const PAGE = 200;
    const state = { q: '', filter: 'all', limit: PAGE };
    actions.innerHTML = `<button class="btn" data-act="proforma">${icon('plus')}فاتورة مبدئية</button>
      <button class="btn accent" data-act="invoice">${icon('plus')}فاتورة جديدة</button>`;
    on(actions, 'click', '[data-act]', el => App.go('invoice-edit', { type: el.dataset.act }));
    const filters = [['all', 'الكل'], ['unpaid', 'غير مسددة'], ['paid', 'مسددة'], ['proforma', 'مبدئية'], ['void', 'ملغاة']];
    view.innerHTML = `<div class="bar">
        <input type="search" class="search" placeholder="بحث برقم الفاتورة أو اسم العميل" data-q>
        <div class="seg" data-filter>${filters.map(f => `<button data-f="${f[0]}" class="${f[0] === 'all' ? 'on' : ''}">${f[1]}</button>`).join('')}</div>
      </div><div class="panel" data-list></div>`;
    $('[data-q]', view).addEventListener('input', debounce(e => { state.q = e.target.value; state.limit = PAGE; load(); }));
    on(view, 'click', '[data-more]', () => { state.limit += PAGE * 2; load(); });
    on(view, 'click', '[data-filter] button', el => {
      state.filter = el.dataset.f; state.limit = PAGE;
      $$('[data-filter] button', view).forEach(b => b.classList.toggle('on', b === el));
      load();
    });
    on(view, 'click', 'tr[data-id]', el => Invoices.view(Number(el.dataset.id), load));
    on(view, 'click', '[data-act=new]', () => App.go('invoice-edit'));

    async function load() {
      const a = { q: state.q };
      if (state.filter === 'proforma') a.type = 'proforma';
      else if (state.filter !== 'all') a.status = state.filter;
      const [rows, tot] = await Promise.all([api('invoices.list', Object.assign({ limit: state.limit }, a)), api('invoices.totals', a)]);
      const box = $('[data-list]', view);
      if (!rows.length) {
        box.innerHTML = state.q || state.filter !== 'all' ? emptyState('لا توجد نتائج', 'جرّب بحثاً أو تصفية مختلفة.')
          : emptyState('لا توجد فواتير بعد', 'أصدر أول فاتورة وستظهر هنا.', ['new', 'فاتورة جديدة']);
        return;
      }
      box.innerHTML = `<table class="grid"><thead><tr><th>الرقم</th><th>التاريخ</th><th>العميل</th><th class="n">الإجمالي</th><th class="n">المدفوع</th><th class="n">المتبقي</th><th>الحالة</th></tr></thead>
        <tbody>${rows.map(i => `<tr class="link" data-id="${i.id}"><td class="num">${esc(i.no)}</td><td class="num">${fmtDate(i.date)}</td><td>${esc(i.customer_name)}</td>
          <td class="n">${num(i.total)}</td><td class="n">${i.type === 'invoice' ? num(i.paid) : '—'}</td><td class="n">${i.type === 'invoice' && i.status === 'active' ? num(i.remaining) : '—'}</td><td>${invoiceChip(i)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">${num(tot.count)} مستند</td><td class="n">${num(tot.total)}</td><td class="n">${num(tot.paid)}</td><td class="n">${num(tot.remaining)}</td><td></td></tr></tfoot></table>${moreButton(rows.length, tot.count)}`;
    }
    await load();
  }
};
