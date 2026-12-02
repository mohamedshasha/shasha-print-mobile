/* accounts.js — الحسابات: الخزينة، المقبوضات، المصروفات، الذمم */
'use strict';

const Accounts = {
  expense(x, done) {
    x = x || { date: today(), method: 'cash' };
    const cats = App.settings.expense_categories || [];
    const OTHER = '__other__';
    // مصروف قديم ببند غير موجود في القائمة يُفتح على «أخرى» ونصّه مكتوب
    const isOther = !!x.category && !cats.includes(x.category);
    const m = modal({
      title: x.id ? 'تعديل مصروف' : 'مصروف جديد',
      body: `<div class="form-grid">
          <label class="field"><span>البند</span><select name="category_pick">
            <option value="">اختر البند</option>
            ${cats.map(c => `<option value="${esc(c)}"${c === x.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}
            <option value="${OTHER}"${isOther ? ' selected' : ''}>أخرى (تُكتب يدوياً)</option></select></label>
          <label class="field"><span>المبلغ (${cur()})</span><input type="number" name="amount" min="0" step="any" value="${x.amount || ''}"></label>
          <label class="field"><span>المدفوع له</span><input type="text" name="payee" value="${esc(x.payee)}"></label>
          <label class="field"><span>طريقة الدفع</span><select name="method">${methodOptions(x.method)}</select></label>
          <label class="field"><span>التاريخ</span><input type="date" name="date" value="${x.date}"></label>
          <label class="field"><span>ملاحظة</span><input type="text" name="note" value="${esc(x.note)}"></label>
          <label class="field wide" data-other ${isOther ? '' : 'hidden'}><span>اكتب بند المصروف</span><input type="text" name="category_other" value="${isOther ? esc(x.category) : ''}" placeholder="مثال: رسوم ترخيص المحلية"></label>
        </div>`,
      buttons: [
        { label: 'حفظ', cls: 'primary', main: true, act: async m => {
          const v = Object.assign(m.values(), { id: x.id });
          v.category = v.category_pick === OTHER ? v.category_other.trim() : v.category_pick;
          if (v.category_pick === OTHER && !v.category) throw new Error('اكتب بند المصروف');
          await api('expenses.save', v);
          toast('تم حفظ المصروف'); if (done) done();
        } },
        { label: 'تراجع' }
      ]
    });
    const pick = $('[name=category_pick]', m.el), other = $('[data-other]', m.el);
    pick.addEventListener('change', () => {
      other.hidden = pick.value !== OTHER;
      if (!other.hidden) $('input', other).focus();
    });
  }
};

Pages.accounts = {
  title: 'الحسابات',
  async render(view, actions, p) {
    const state = Object.assign({ tab: p.tab || 'cash', q: '' }, newPeriod('month'));
    const tabs = [['cash', 'الخزينة'], ['payments', 'المقبوضات'], ['expenses', 'المصروفات'], ['receivables', 'الذمم'], ['closing', 'إقفال اليومية']];
    const PAGE = 300;
    state.limit = PAGE;
    actions.innerHTML = `<button class="btn" data-act="pay">${icon('cash')}سند قبض</button>
      <button class="btn accent" data-act="expense">${icon('plus')}مصروف جديد</button>`;
    on(actions, 'click', '[data-act]', el => (el.dataset.act === 'pay' ? Invoices.collect({}, draw) : Accounts.expense(null, draw)));
    view.innerHTML = `<div class="tabs" data-tabs></div><div class="bar" data-bar></div><div data-body></div>`;
    on(view, 'click', '[data-tab]', el => { state.tab = el.dataset.tab; state.limit = PAGE; draw(); });
    on(view, 'click', '[data-more]', () => { state.limit += PAGE * 2; draw(); });
    on(view, 'click', '[data-close-day]', el => Closing.open(el.dataset.closeDay || null, draw));
    bindPeriod(view, state, () => { state.limit = PAGE; draw(); });
    let lastRows = [];

    on(view, 'click', '[data-exp]', el => Accounts.expense(lastRows.find(r => r.id === Number(el.dataset.exp)), draw));
    on(view, 'click', '[data-delexp]', async (el, e) => {
      e.stopPropagation();
      if (!(await confirmBox('حذف هذا المصروف؟', 'حذف', true))) return;
      await attempt(() => api('expenses.remove', Number(el.dataset.delexp))); draw();
    });
    on(view, 'click', '[data-delpay]', async el => {
      if (!(await confirmBox('حذف سند القبض؟ سيعود مبلغه إلى ذمة العميل.', 'حذف السند', true))) return;
      await attempt(() => api('payments.remove', Number(el.dataset.delpay))); draw();
    });
    on(view, 'click', '[data-rc]', el => Print.receipt(lastRows.find(r => r.id === Number(el.dataset.rc))));
    on(view, 'click', '[data-cust]', el => App.go('customer', { id: Number(el.dataset.cust) }));
    on(view, 'click', '[data-act=print-cash]', () => printCash());

    let book = null;
    async function printCash() {
      book = await api('cash.book', { from: state.from, to: state.to });     // الطباعة تشمل كل حركات الفترة
      Print.flow('دفتر الخزينة', `<div class="doc-title"><h2>دفتر الخزينة</h2><span>من ${fmtDate(state.from)} إلى ${fmtDate(state.to)}</span></div>
        <table class="doc"><thead><tr><th>التاريخ</th><th>البيان</th><th class="n">وارد</th><th class="n">منصرف</th><th class="n">الرصيد</th></tr></thead>
        <tbody><tr><td></td><td>رصيد أول المدة</td><td></td><td></td><td class="n">${num(book.opening)}</td></tr>
        ${book.rows.map(r => `<tr><td class="num">${fmtDate(r.date)}</td><td>${esc(r.label)}</td><td class="n">${r.dir === 'in' ? num(r.amount) : ''}</td><td class="n">${r.dir === 'out' ? num(r.amount) : ''}</td><td class="n">${num(r.balance)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">الإجمالي</td><td class="n">${num(book.totalIn)}</td><td class="n">${num(book.totalOut)}</td><td class="n">${num(book.closing)}</td></tr></tfoot></table>`);
    }

    async function draw() {
      $('[data-tabs]', view).innerHTML = tabs.map(t => `<button data-tab="${t[0]}" class="${t[0] === state.tab ? 'on' : ''}">${t[1]}</button>`).join('');
      const bar = $('[data-bar]', view), body = $('[data-body]', view);
      const range = { from: state.from, to: state.to };
      const noPeriod = state.tab === 'receivables' || state.tab === 'closing';
      bar.innerHTML = noPeriod ? '' : periodBar(state) + (state.tab === 'cash' ? `<span class="grow"></span><button class="btn" data-act="print-cash">${icon('print')}طباعة</button>` : '');
      bar.hidden = noPeriod;

      if (state.tab === 'cash') {
        book = await api('cash.book', Object.assign({ limit: 500 }, range));
        body.innerHTML = `<div class="figures">
            <div><span>رصيد أول المدة</span><b>${num(book.opening)}</b></div>
            <div><span>الوارد</span><b class="pos">${num(book.totalIn)}</b></div>
            <div><span>المنصرف</span><b class="neg">${num(book.totalOut)}</b></div>
            <div class="hl"><span>رصيد الخزينة</span><b>${num(book.closing)}</b><small>${cur()}</small></div></div>
          <div class="panel">${book.rows.length ? `<table class="grid"><thead><tr><th>التاريخ</th><th>البيان</th><th>الطريقة</th><th class="n">وارد</th><th class="n">منصرف</th><th class="n">الرصيد</th></tr></thead>
            <tbody>${book.rows.map(r => `<tr><td class="num">${fmtDate(r.date)}</td><td>${esc(r.label)}</td><td>${PAY_METHODS[r.method] || ''}</td>
              <td class="n pos">${r.dir === 'in' ? num(r.amount) : ''}</td><td class="n neg">${r.dir === 'out' ? num(r.amount) : ''}</td><td class="n">${num(r.balance)}</td></tr>`).join('')}</tbody></table>`
            : emptyState('لا توجد حركة في هذه الفترة', 'سندات القبض والمصروفات تظهر هنا تلقائياً.')}
            ${book.truncated ? `<div class="more"><span class="hint">تظهر أحدث 500 حركة من ${num(book.count)}. الأرصدة والإجماليات تشمل الفترة كلها، والطباعة تُخرج كل الحركات.</span></div>` : ''}</div>`;
      }

      if (state.tab === 'payments') {
        const [rows, tot] = await Promise.all([api('payments.list', Object.assign({ limit: state.limit }, range)), api('payments.totals', range)]);
        lastRows = rows;
        body.innerHTML = `<div class="panel">${rows.length ? `<table class="grid"><thead><tr><th>السند</th><th>التاريخ</th><th>العميل</th><th>عن</th><th>الطريقة</th><th class="n">المبلغ</th><th></th></tr></thead>
          <tbody>${rows.map(r => `<tr><td class="num">${esc(r.no)}</td><td class="num">${fmtDate(r.date)}</td><td>${esc(r.customer_name)}</td>
            <td>${r.invoice_no ? '<span class="num">' + esc(r.invoice_no) + '</span>' : 'على الحساب'}</td><td>${PAY_METHODS[r.method]}</td><td class="n">${num(r.amount)}</td>
            <td class="tools"><button class="icon-btn" data-rc="${r.id}" title="طباعة السند">${icon('print')}</button>${isAdmin() ? `<button class="icon-btn danger" data-delpay="${r.id}" title="حذف">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="5">${num(tot.count)} سند</td><td class="n">${num(tot.amount)}</td><td></td></tr></tfoot></table>${moreButton(rows.length, tot.count)}`
          : emptyState('لا توجد مقبوضات في هذه الفترة', 'حصّل من فاتورة أو أضف سند قبض على حساب عميل.')}</div>`;
      }

      if (state.tab === 'expenses') {
        const [rows, tot] = await Promise.all([api('expenses.list', Object.assign({ limit: state.limit }, range)), api('expenses.totals', range)]);
        lastRows = rows;
        body.innerHTML = `<div class="panel">${rows.length ? `<table class="grid"><thead><tr><th>التاريخ</th><th>البند</th><th>المدفوع له</th><th>ملاحظة</th><th>الطريقة</th><th class="n">المبلغ</th><th></th></tr></thead>
          <tbody>${rows.map(r => `<tr class="link" data-exp="${r.id}"><td class="num">${fmtDate(r.date)}</td><td>${esc(r.category)}</td><td>${esc(r.payee)}</td><td class="muted">${esc(r.note)}</td><td>${PAY_METHODS[r.method]}</td><td class="n">${num(r.amount)}</td>
            <td class="tools">${isAdmin() ? `<button class="icon-btn danger" data-delexp="${r.id}" title="حذف">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="5">${num(tot.count)} مصروف</td><td class="n">${num(tot.amount)}</td><td></td></tr></tfoot></table>${moreButton(rows.length, tot.count)}`
          : emptyState('لا توجد مصروفات في هذه الفترة', 'سجّل مصروفات المطبعة لتظهر في الخزينة والتقارير.')}</div>`;
      }

      if (state.tab === 'receivables') {
        const s = await api('reports.summary', { from: today(), to: today() });
        body.innerHTML = `<div class="figures"><div class="hl"><span>إجمالي الذمم على العملاء</span><b>${num(s.receivablesTotal)}</b><small>${cur()}</small></div>
            <div><span>عدد المدينين</span><b>${s.receivables.length}</b></div></div>
          <div class="panel">${s.receivables.length ? `<table class="grid"><thead><tr><th>العميل</th><th>الهاتف</th><th class="n">المستحق</th></tr></thead>
            <tbody>${s.receivables.map(r => `<tr ${r.customer_id ? `class="link" data-cust="${r.customer_id}"` : ''}><td>${esc(r.name)}</td><td class="num">${esc(r.phone)}</td><td class="n neg">${num(r.balance)}</td></tr>`).join('')}</tbody></table>`
            : emptyState('لا توجد ذمم', 'كل العملاء مسددون.')}</div>`;
      }

      if (state.tab === 'closing') {
        const [p, list] = await Promise.all([api('closing.preview', {}), api('closing.list', {})]);
        body.innerHTML = `<div class="figures">
            <div><span>المتوقع في الدرج الآن</span><b>${num(p.expected)}</b><small>${cur()} نقداً</small></div>
            <div><span>قُبض نقداً اليوم</span><b class="pos">${num(p.cashIn)}</b></div>
            <div><span>صُرف نقداً اليوم</span><b class="neg">${num(p.cashOut)}</b></div>
            <div class="hl"><span>يومية اليوم</span><b style="font-size:16px;direction:rtl;text-align:start">${p.saved ? 'مُقفلة' : 'لم تُقفل بعد'}</b>
              <small><button class="btn sm primary" data-close-day="">${p.saved ? 'مراجعة الإقفال' : 'إقفال اليوم'}</button></small></div></div>
          <div class="panel">${list.length ? `<table class="grid"><thead><tr><th>اليوم</th><th class="n">المتوقع</th><th class="n">المعدود</th><th class="n">الفرق</th><th>ملاحظة</th><th>أقفله</th></tr></thead>
            <tbody>${list.map(r => `<tr class="link" data-close-day="${r.date}"><td class="num">${fmtDate(r.date)}</td><td class="n">${num(r.expected)}</td><td class="n">${num(r.counted)}</td>
              <td class="n ${Math.abs(r.diff) > 0.009 ? 'neg' : 'pos'}">${Math.abs(r.diff) > 0.009 ? num(r.diff) : 'مطابق'}</td><td class="muted">${esc(r.note)}</td><td>${esc(r.closed_by)}</td></tr>`).join('')}</tbody></table>`
            : emptyState('لم تُقفل أي يومية بعد', 'في نهاية كل يوم عُدّ النقد في الدرج وسجّله هنا؛ أي فرق يظهر فوراً ويُنبَّه المدير عليه.')}</div>`;
      }
    }
    await draw();
  }
};
