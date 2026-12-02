/* dashboard.js — الرئيسية: أرقام اليوم، حركة آخر 14 يوماً، الأعمال الجارية، الفواتير غير المسددة */
'use strict';

/** يملأ الأيام الخالية حتى يظهر المحور الزمني كاملاً */
function fillDays(series, from, to) {
  const map = Object.fromEntries(series.map(s => [s.key, s]));
  const out = [];
  for (let d = new Date(from + 'T00:00:00'); iso(d) <= to; d.setDate(d.getDate() + 1)) {
    const k = iso(d);
    out.push(map[k] || { key: k, sales: 0, collected: 0, expenses: 0 });
  }
  return out;
}

/** أعمدة مزدوجة: المبيعات والمصروفات. الزمن يسير من اليمين إلى اليسار */
function barChart(series, width) {
  const W = width || 720, H = 220, padR = 8, padL = 52, padT = 12, padB = 26;
  if (!series.some(s => s.sales || s.expenses)) return '<div class="empty">لا توجد حركة في هذه الفترة</div>';
  const max = Math.max(1, ...series.map(s => Math.max(s.sales, s.expenses)));
  const mag = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / mag) * mag;
  const iw = W - padL - padR, ih = H - padT - padB;
  const slot = iw / series.length, bw = Math.min(16, slot * 0.34);
  const y = v => padT + ih - (v / top) * ih;
  const short = v => (v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v % 1e3 ? 1 : 0) + 'K' : String(v));
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i, yy = y(v);
    g += `<line x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}" stroke="#E6EAF2"/><text x="${padL - 8}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#7A869E">${short(v)}</text>`;
  }
  const every = Math.ceil(series.length / 12);
  series.forEach((s, i) => {
    const cx = W - padR - slot * (i + 0.5);
    const label = s.key.length === 7 ? s.key.slice(5) + '/' + s.key.slice(2, 4) : s.key.slice(8) + '/' + s.key.slice(5, 7);
    const tip = `${label} — المبيعات ${num(s.sales)}، المصروفات ${num(s.expenses)}`;
    g += `<g><title>${tip}</title>
      <rect x="${cx}" y="${y(s.sales)}" width="${bw}" height="${Math.max(0, padT + ih - y(s.sales))}" rx="2" fill="#19356B"/>
      <rect x="${cx - bw - 2}" y="${y(s.expenses)}" width="${bw}" height="${Math.max(0, padT + ih - y(s.expenses))}" rx="2" fill="#F5821F"/>
      <rect x="${cx - slot / 2}" y="${padT}" width="${slot}" height="${ih}" fill="transparent"/></g>`;
    if (i % every === 0) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#7A869E">${label}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="المبيعات والمصروفات">${g}</svg>`;
}
const chartLegend = '<div class="legend"><span><i style="background:#19356B"></i>المبيعات</span><span><i style="background:#F5821F"></i>المصروفات</span></div>';

Pages.dashboard = {
  title: 'الرئيسية',
  async render(view, actions) {
    const d = await api('dashboard');
    actions.innerHTML = `<button class="btn" data-act="close">${icon('cash')}إقفال اليوم</button>
      <button class="btn" data-act="job">${icon('plus')}عمل جديد</button>
      <button class="btn accent" data-act="invoice">${icon('plus')}فاتورة جديدة</button>`;
    on(actions, 'click', '[data-act]', el => (el.dataset.act === 'job' ? Jobs.edit(null, App.reload) : el.dataset.act === 'close' ? Closing.open(null, App.reload) : App.go('invoice-edit')));

    const open = Object.fromEntries(d.openJobs.map(j => [j.status, j.n]));
    const t = today();
    view.innerHTML = `
      <div class="figures">
        <div><span>مبيعات اليوم</span><b>${num(d.today.sales)}</b><small>${d.today.invoices} فاتورة</small></div>
        <div><span>المحصّل اليوم</span><b>${num(d.today.collected)}</b><small>مصروفات اليوم ${num(d.today.expenses)}</small></div>
        <div><span>رصيد الخزينة</span><b>${num(d.cash)}</b><small>${cur()}</small></div>
        <div><span>مبيعات الشهر</span><b>${num(d.month.sales)}</b><small>صافي الشهر ${num(d.month.profit)}</small></div>
        <div class="hl"><span>ذمم على العملاء</span><b>${num(d.receivablesTotal)}</b><small>لم تُحصَّل بعد</small></div>
      </div>
      <div class="dash">
        <div class="col">
          <div class="panel">
            <div class="panel-head"><h2>آخر 14 يوماً</h2>${chartLegend}</div>
            <div class="panel-body">${barChart(fillDays(d.series, d.seriesFrom, t))}</div>
          </div>
          <div class="panel">
            <div class="panel-head"><h2>فواتير لم تُسدَّد</h2><button class="btn sm" data-go-page="invoices">كل الفواتير</button></div>
            ${d.unpaid.length ? `<div class="rows">${d.unpaid.map(i => `<button data-inv="${i.id}">
                <div class="t"><b>${esc(i.customer_name)}</b><span><span class="num">${esc(i.no)}</span> — ${fmtDate(i.date)}</span></div>
                <span class="chip ${i.paid > 0 ? 'warn' : 'bad'}">متبقٍ ${money(i.remaining)}</span></button>`).join('')}</div>`
              : '<div class="empty"><b>لا توجد فواتير معلّقة</b>كل الفواتير مسددة.</div>'}
          </div>
        </div>
        <div class="col">
          ${Alerts.panel(d.alerts)}
          <div class="panel">
            <div class="panel-head"><h2>الأعمال الجارية</h2><button class="btn sm" data-go-page="jobs">لوحة الأعمال</button></div>
            <div class="panel-body" style="display:flex;flex-wrap:wrap;gap:8px 16px;padding-bottom:10px">
              ${JOB_STATUS.slice(0, 4).map(s => `<span><i class="dot st-${s[0]}"></i> ${s[1]} <b>${open[s[0]] || 0}</b></span>`).join('')}
            </div>
            ${d.dueJobs.length ? `<div class="rows" style="border-top:1px solid var(--line-soft)">${d.dueJobs.map(j => `<button data-job="${j.id}">
                <i class="dot st-${j.status}"></i>
                <div class="t"><b>${esc(j.title)}</b><span>${esc(j.customer_name)}</span></div>
                ${j.due_date ? `<span class="chip ${j.due_date < t ? 'bad' : ''}">${j.due_date < t ? 'متأخر ' : 'التسليم '}${fmtDate(j.due_date).slice(0, 5)}</span>` : ''}</button>`).join('')}</div>`
              : '<div class="empty"><b>لا توجد أعمال جارية</b>أضف أول عمل من زر «عمل جديد».</div>'}
          </div>
        </div>
      </div>`;
    on(view, 'click', '[data-go-page]', el => App.go(el.dataset.goPage));
    on(view, 'click', '[data-alerts]', () => Alerts.open());
    on(view, 'click', '[data-inv]', el => Invoices.view(Number(el.dataset.inv), App.reload));
    on(view, 'click', '[data-job]', el => Jobs.edit(Number(el.dataset.job), App.reload));
  }
};
