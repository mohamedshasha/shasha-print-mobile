/* reports.js — التقارير: ملخص الفترة، المبيعات والمصروفات، كبار العملاء، الذمم */
'use strict';

Pages.reports = {
  title: 'التقارير',
  async render(view, actions) {
    const state = newPeriod('month');
    let s = null;
    actions.innerHTML = `<button class="btn accent" data-act="print">${icon('print')}طباعة التقرير</button>`;
    on(actions, 'click', '[data-act=print]', () => printReport());
    view.innerHTML = `<div class="bar" data-bar></div><div data-body></div>`;
    bindPeriod(view, state, draw);

    const table = (cls, head, rows, foot) => `<table class="${cls}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody>${foot ? `<tfoot><tr>${foot}</tr></tfoot>` : ''}</table>`;
    const parts = cls => ({
      expenses: s.expensesByCategory.length ? table(cls, '<th>البند</th><th class="n">عدد</th><th class="n">المبلغ</th><th class="n">النسبة</th>',
        s.expensesByCategory.map(r => `<tr><td>${esc(r.category)}</td><td class="n">${r.n}</td><td class="n">${num(r.amount)}</td><td class="n">${Math.round((r.amount / s.expenses) * 100)}%</td></tr>`).join(''),
        `<td colspan="2">الإجمالي</td><td class="n">${num(s.expenses)}</td><td></td>`) : '',
      customers: s.topCustomers.length ? table(cls, '<th>العميل</th><th class="n">فواتير</th><th class="n">المبيعات</th>',
        s.topCustomers.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.n}</td><td class="n">${num(r.amount)}</td></tr>`).join('')) : '',
      methods: s.collectedByMethod.length ? table(cls, '<th>طريقة الدفع</th><th class="n">المحصّل</th>',
        s.collectedByMethod.map(r => `<tr><td>${PAY_METHODS[r.method] || r.method}</td><td class="n">${num(r.amount)}</td></tr>`).join(''),
        `<td>الإجمالي</td><td class="n">${num(s.collected)}</td>`) : '',
      receivables: s.receivables.length ? table(cls, '<th>العميل</th><th class="n">المستحق</th>',
        s.receivables.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${num(r.balance)}</td></tr>`).join(''),
        `<td>الإجمالي</td><td class="n">${num(s.receivablesTotal)}</td>`) : '',
      days: s.series.length ? table(cls, `<th>${s.byMonth ? 'الشهر' : 'اليوم'}</th><th class="n">المبيعات</th><th class="n">المحصّل</th><th class="n">المصروفات</th><th class="n">الصافي</th>`,
        s.series.map(r => `<tr><td class="num">${r.key.length === 7 ? r.key.slice(5) + '/' + r.key.slice(0, 4) : fmtDate(r.key)}</td><td class="n">${num(r.sales)}</td><td class="n">${num(r.collected)}</td><td class="n">${num(r.expenses)}</td><td class="n">${num(r.sales - r.expenses)}</td></tr>`).join(''),
        `<td>الإجمالي</td><td class="n">${num(s.sales)}</td><td class="n">${num(s.collected)}</td><td class="n">${num(s.expenses)}</td><td class="n">${num(s.profit)}</td>`) : ''
    });
    const jobsLine = () => JOB_STATUS.map(st => `${st[1]}: <b>${(s.jobs.find(j => j.status === st[0]) || { n: 0 }).n}</b>`).join(' &nbsp; ');

    function printReport() {
      const p = parts('doc');
      const sec = (title, html) => (html ? `<h3 class="doc-h3">${title}</h3>${html}` : '');
      Print.flow('تقرير الفترة', `<div class="doc-title"><h2>تقرير ${state.from === state.to ? 'يوم ' + fmtDate(state.from) : 'الفترة'}</h2><span>${state.from === state.to ? '' : 'من ' + fmtDate(state.from) + ' إلى ' + fmtDate(state.to)}</span></div>
        <div class="doc-figs"><div><span>المبيعات (${s.invoiceCount} فاتورة)</span><b>${num(s.sales)}</b></div><div><span>المحصّل</span><b>${num(s.collected)}</b></div>
          <div><span>المصروفات</span><b>${num(s.expenses)}</b></div><div><span>صافي الربح</span><b>${num(s.profit)}</b></div></div>
        ${s.tax ? `<p style="font-size:10pt">ضريبة القيمة المضافة ضمن المبيعات: <b class="num">${num(s.tax)}</b> — المبيعات قبل الضريبة: <b class="num">${num(s.sales - s.tax)}</b>${s.discount ? ' — الخصومات: <b class="num">' + num(s.discount) + '</b>' : ''}</p>` : ''}
        <p style="font-size:10pt">الأعمال المستلمة في الفترة — ${jobsLine()}</p>
        ${sec(s.byMonth ? 'الحركة الشهرية' : 'الحركة اليومية', p.days)}${sec('المصروفات حسب البند', p.expenses)}${sec('التحصيل حسب طريقة الدفع', p.methods)}
        ${sec('أكبر العملاء مبيعاتٍ', p.customers)}${sec('الذمم المستحقة حتى اليوم', p.receivables)}`,
        'تقرير ' + state.from + ' - ' + state.to);
    }

    async function draw() {
      $('[data-bar]', view).innerHTML = periodBar(state);
      s = await api('reports.summary', { from: state.from, to: state.to });
      const p = parts('grid');
      const series = s.byMonth ? s.series : fillDays(s.series, s.from, s.to);
      const panel = (title, html, empty) => `<div class="panel"><div class="panel-head"><h2>${title}</h2></div>${html || `<div class="empty">${empty}</div>`}</div>`;
      $('[data-body]', view).innerHTML = `
        <div class="figures">
          <div><span>المبيعات</span><b>${num(s.sales)}</b><small>${s.invoiceCount} فاتورة${s.tax ? ' — منها ضريبة ' + num(s.tax) : ''}</small></div>
          <div><span>المحصّل</span><b>${num(s.collected)}</b><small>نقداً وتحويلات</small></div>
          <div><span>المصروفات</span><b>${num(s.expenses)}</b><small>${s.expensesByCategory.length} بند</small></div>
          <div class="hl"><span>صافي الربح</span><b class="${s.profit < 0 ? 'neg' : ''}">${num(s.profit)}</b><small>المبيعات − المصروفات</small></div>
          <div><span>صافي النقد</span><b class="${s.cashNet < 0 ? 'neg' : ''}">${num(s.cashNet)}</b><small>المحصّل − المصروفات</small></div>
        </div>
        <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>${s.byMonth ? 'المبيعات والمصروفات شهرياً' : 'المبيعات والمصروفات يومياً'}</h2>${chartLegend}</div>
          <div class="panel-body">${barChart(series.length <= 62 ? series : s.series, 1240)}</div></div>
        <div class="dash" style="grid-template-columns:1fr 1fr">
          <div class="col">${panel('المصروفات حسب البند', p.expenses, 'لا مصروفات في هذه الفترة')}${panel('التحصيل حسب طريقة الدفع', p.methods, 'لا مقبوضات في هذه الفترة')}</div>
          <div class="col">${panel('أكبر العملاء مبيعاتٍ', p.customers, 'لا مبيعات في هذه الفترة')}
            <div class="panel"><div class="panel-head"><h2>الأعمال المستلمة في الفترة</h2></div><div class="panel-body">${jobsLine()}</div></div></div>
        </div>
        <div style="margin-top:16px">${panel(s.byMonth ? 'تفصيل الشهور' : 'تفصيل الأيام', p.days, 'لا حركة في هذه الفترة')}</div>`;
    }
    await draw();
  }
};
