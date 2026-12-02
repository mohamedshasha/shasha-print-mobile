/* smart.js — البحث الشامل، التنبيهات الذكية، إقفال اليومية، سجل المراجعة، ورسائل واتساب */
'use strict';

/* ---------- واتساب ---------- */
const WA = {
  /** يملأ قالب رسالة من الإعدادات: {العميل} {المطبعة} {الرقم} {المبلغ} {المتبقي} {العمل} {النوع} */
  text(key, vars) {
    const v = Object.assign({ 'المطبعة': App.settings.shop_name || '' }, vars);
    return String(App.settings[key] || '').replace(/\{([^}]+)\}/g, (m, k) => (v[k] == null ? '' : String(v[k])));
  },
  amount: n => num(n) + ' ' + (App.settings.currency || ''),
  async send(phone, text) {
    const r = await window.bridge.whatsapp(waNumber(phone), text);
    if (!r.ok) toast('تعذّر فتح واتساب', 'bad');
    else if (!waNumber(phone)) toast('لا يوجد رقم للعميل — اختر المحادثة من واتساب');
    return r.ok;
  },
  jobReady: j => WA.send(j.phone, WA.text('wa_ready', { 'العميل': j.customer_name, 'العمل': j.title, 'الرقم': j.no })),
  remind: (name, phone, remaining) => WA.send(phone, WA.text('wa_remind', { 'العميل': name, 'المتبقي': WA.amount(remaining) }))
};

/* ---------- البحث الشامل ---------- */
const Search = (() => {
  let box, input, panel, rows = [], active = -1, seq = 0;
  const KIND = {
    customers: r => App.go('customer', { id: r.id }),
    invoices: r => Invoices.view(r.id, App.reload),
    jobs: r => Jobs.edit(r.id, App.reload),
    payments: r => (r.invoice_id ? Invoices.view(r.invoice_id, App.reload) : r.customer_id ? App.go('customer', { id: r.customer_id }) : App.go('accounts', { tab: 'payments' })),
    expenses: async r => Accounts.expense(await api('expenses.get', r.id), App.reload)
  };
  function close() { panel.hidden = true; active = -1; }
  function mark() { $$('.sr', panel).forEach((el, i) => el.classList.toggle('on', i === active)); const el = $$('.sr', panel)[active]; if (el) el.scrollIntoView({ block: 'nearest' }); }
  function pick(i) { const r = rows[i]; if (!r) return; close(); input.value = ''; input.blur(); KIND[r.kind](r.row); }
  const side = (g, r) => {
    if (g.key === 'customers') return r.amount > 0.009 ? `<span class="chip bad">عليه ${num(r.amount)}</span>` : '';
    if (g.key === 'invoices') return (r.status === 'void' ? '<span class="chip">ملغاة</span>' : r.type === 'proforma' ? '<span class="chip">مبدئية</span>' : r.remaining > 0.009 ? `<span class="chip warn">متبقٍ ${num(r.remaining)}</span>` : '<span class="chip good">مسددة</span>') + `<b class="num">${num(r.amount)}</b>`;
    if (g.key === 'jobs') return `<span class="chip"><i class="dot st-${r.status}"></i>${jobLabel(r.status)}</span>`;
    return `<b class="num">${num(r.amount)}</b>`;
  };
  async function run() {
    const q = input.value.trim(), my = ++seq;
    if (q.length < 2) return close();
    let res;
    try { res = await api('search', { q }); } catch (_) { return; }
    if (my !== seq) return;                       // وصلت نتيجة أقدم بعد كتابة أحدث
    rows = []; active = res.total ? 0 : -1;
    panel.hidden = false;
    panel.innerHTML = res.total ? res.groups.map(g => `<div class="sg">${g.label}</div>` + g.rows.map(r => {
      rows.push({ kind: g.key, row: r });
      return `<button class="sr" data-i="${rows.length - 1}"><span class="t"><b>${esc(r.title)}</b><small>${[r.date ? fmtDate(r.date) : '', r.sub].filter(Boolean).map(esc).join(' — ')}</small></span>${side(g, r)}</button>`;
    }).join('')).join('') : `<div class="empty" style="padding:22px">لا نتائج لـ «${esc(q)}»</div>`;
    mark();
  }
  function init() {
    box = $('#gsearch'); input = $('input', box); panel = $('#gresults');
    input.addEventListener('input', debounce(run, 160));
    input.addEventListener('focus', () => { if (input.value.trim().length >= 2) run(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(rows.length - 1, active + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(active); }
      else if (e.key === 'Escape') { close(); input.blur(); }
    });
    panel.addEventListener('mousedown', e => { const b = e.target.closest('.sr'); if (b) { e.preventDefault(); pick(Number(b.dataset.i)); } });
    document.addEventListener('mousedown', e => { if (!box.contains(e.target)) close(); });
    document.addEventListener('keydown', e => {
      if (!App.user || $('#print-layer').children.length) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.key === 'ن')) { e.preventDefault(); input.focus(); input.select(); }
      if ($('#modals').children.length) return;
      if (e.key === 'F2') { e.preventDefault(); App.go('invoice-edit'); }
      if (e.key === 'F3') { e.preventDefault(); Jobs.edit(null, App.reload); }
    });
  }
  return { init, close };
})();

/* ---------- التنبيهات ---------- */
const Alerts = {
  data: { items: [], total: 0 },
  async refresh() {
    if (!App.user) return;
    try { Alerts.data = await api('alerts', {}); } catch (_) { return; }
    const b = $('#bellCount');
    b.hidden = !Alerts.data.total;
    b.textContent = Alerts.data.total > 99 ? '99+' : Alerts.data.total;
    $('#bellBtn').classList.toggle('has', Alerts.data.items.some(i => i.level === 'bad'));
  },
  rowHtml(a, r, i) {
    const wa = `<button type="button" class="icon-btn" data-wa="${i}" title="مراسلة العميل واتساب">${icon('phone')}</button>`;
    if (a.kind === 'overdue') return `<div class="arow"><button type="button" class="t" data-open="${i}"><b>${esc(r.customer_name)}</b><small><span class="num">${esc(r.no)}</span> — ${fmtDate(r.date)}</small></button><span class="chip bad">متبقٍ ${num(r.remaining)}</span>${wa}</div>`;
    if (a.kind === 'closing') return `<div class="arow"><button type="button" class="t" data-open="${i}"><b>${fmtDate(r.date)}</b><small>لم تُقفل يوميته</small></button><button type="button" class="btn sm" data-open="${i}">إقفال</button></div>`;
    if (a.kind === 'diff') return `<div class="arow"><span class="t"><b>${fmtDate(r.date)}</b><small>المتوقع ${num(r.expected)} — المعدود ${num(r.counted)}${r.closed_by ? ' — ' + esc(r.closed_by) : ''}</small></span><span class="chip bad">فرق ${num(r.diff)}</span></div>`;
    const tail = a.kind === 'unbilled' ? `<button type="button" class="btn sm" data-bill="${i}">إصدار فاتورة</button>`
      : (r.due_date ? `<span class="chip ${a.level}">${fmtDate(r.due_date).slice(0, 5)}</span>` : '') + (a.kind === 'ready' ? wa : '');
    return `<div class="arow"><button type="button" class="t" data-open="${i}"><b>${esc(r.title)}</b><small><span class="num">${esc(r.no)}</span> — ${esc(r.customer_name)}${r.price ? ' — ' + num(r.price) : ''}</small></button>${tail}</div>`;
  },
  async open() {
    await Alerts.refresh();
    const items = Alerts.data.items, flat = [];
    const body = items.length ? items.map(a => `<section class="agroup ${a.level}">
        <h3>${esc(a.title)} <span class="chip ${a.level}">${a.count}</span>${a.amount != null ? ` <span class="num muted">${num(a.amount)} ${cur()}</span>` : ''}</h3>
        <p class="hint">${esc(a.text)}</p>
        ${a.rows.map(r => { flat.push({ a, r }); return Alerts.rowHtml(a, r, flat.length - 1); }).join('')}
        ${a.count > a.rows.length ? `<p class="hint">و ${a.count - a.rows.length} أخرى</p>` : ''}
      </section>`).join('') : '<div class="empty"><b>لا شيء يحتاج انتباهك</b>الأعمال في موعدها والحسابات مكتملة.</div>';
    const m = modal({ title: 'التنبيهات', wide: true, noFocus: true, body, buttons: [{ label: 'إغلاق' }] });
    const again = () => { App.reload(); Alerts.refresh(); };
    on(m.el, 'click', '[data-open]', el => {
      const { a, r } = flat[Number(el.dataset.open)];
      m.close();
      if (a.kind === 'overdue') Invoices.view(r.id, again);
      else if (a.kind === 'closing') Closing.open(r.date, again);
      else Jobs.edit(r.id, again);
    });
    on(m.el, 'click', '[data-bill]', el => { m.close(); App.go('invoice-edit', { fromJob: flat[Number(el.dataset.bill)].r.id }); });
    on(m.el, 'click', '[data-wa]', el => {
      const { a, r } = flat[Number(el.dataset.wa)];
      if (a.kind === 'overdue') WA.remind(r.customer_name, r.phone, r.remaining); else WA.jobReady(r);
    });
  },
  /** ملخص قصير للوحة الرئيسية */
  panel(data) {
    if (!data || !data.items.length) return '';
    return `<div class="panel attention"><div class="panel-head"><h2>يحتاج انتباهك</h2><button class="btn sm" data-alerts>عرض الكل</button></div>
      <div class="rows">${data.items.map(a => `<button data-alerts><i class="dot ${a.level === 'bad' ? 'bad' : 'warn'}"></i>
        <div class="t"><b>${esc(a.title)}</b><span>${esc(a.text)}</span></div>
        <span class="chip ${a.level}">${a.count}${a.amount != null ? ' — ' + num(a.amount) : ''}</span></button>`).join('')}</div></div>`;
  }
};

/* ---------- إقفال اليومية ---------- */
const Closing = {
  async open(date, done) {
    const p = await api('closing.preview', { date: date || today() });
    const s = p.saved;
    const m = modal({
      title: 'إقفال يومية ' + fmtDate(p.date), wide: true,
      body: `<div class="figures" style="margin-bottom:14px">
          <div><span>مبيعات اليوم</span><b>${num(p.sales)}</b><small>${p.invoices} فاتورة</small></div>
          <div><span>المحصّل</span><b>${num(p.collected)}</b><small>${p.byMethod.map(x => PAY_METHODS[x.method] + ' ' + num(x.amount)).join('، ') || 'لا مقبوضات'}</small></div>
          <div><span>المصروفات</span><b>${num(p.expenses)}</b><small>نقداً ${num(p.cashOut)}</small></div>
          <div class="hl"><span>المتوقع في الدرج نقداً</span><b data-exp>${num(p.expected)}</b><small>${p.prevDate ? 'من معدود ' + fmtDate(p.prevDate) : 'من الرصيد الافتتاحي'} ${num(p.base)}</small></div>
        </div>
        <div class="form-grid">
          <label class="field"><span>النقد الموجود في الدرج فعلاً (${cur()})</span><input type="number" name="counted" min="0" step="any" value="${s ? s.counted : ''}"></label>
          <div class="field"><span>الفرق</span><div class="diffbox" data-diff>—</div></div>
          <label class="field wide"><span>ملاحظة (مطلوبة إن وُجد فرق)</span><input type="text" name="note" value="${esc(s ? s.note : '')}"></label>
        </div>
        <p class="hint" style="margin-top:10px">المتوقع = آخر نقد معدود + ما قُبض نقداً − ما صُرف نقداً. التحويلات وبنكك لا تدخل الدرج.${s ? ' هذا اليوم مُقفل من قبل، والحفظ يحدّث الإقفال.' : ''}</p>`,
      buttons: [
        { label: s ? 'تحديث الإقفال' : 'إقفال اليوم', cls: 'primary', main: true, act: async mm => {
          const r = await api('closing.save', Object.assign(mm.values(), { date: p.date }));
          toast(r.diff ? 'أُقفل اليوم بفرق ' + num(r.diff) : 'أُقفل اليوم والنقد مطابق');
          Alerts.refresh(); if (done) done();
        } },
        { label: 'طباعة تقرير اليوم', icon: 'print', act: () => { Closing.print(p, $('[name=counted]', m.el).value, $('[name=note]', m.el).value); } },
        { label: 'تراجع' }
      ]
    });
    const inp = $('[name=counted]', m.el), box = $('[data-diff]', m.el);
    const show = () => {
      if (inp.value === '') { box.textContent = '—'; box.className = 'diffbox'; return; }
      const d = r2(Number(inp.value) - p.expected);
      box.textContent = d === 0 ? 'مطابق' : (d > 0 ? 'زيادة ' : 'عجز ') + num(Math.abs(d));
      box.className = 'diffbox ' + (d === 0 ? 'good' : 'bad');
    };
    inp.addEventListener('input', show); show();
  },
  print(p, counted, note) {
    const c = counted === '' || counted == null ? null : Number(counted);
    Print.flow('تقرير يوم ' + fmtDate(p.date), `<div class="doc-title"><h2>تقرير إقفال اليومية</h2><span class="num">${fmtDate(p.date)}</span></div>
      <div class="doc-figs"><div><span>المبيعات (${p.invoices} فاتورة)</span><b>${num(p.sales)}</b></div><div><span>المحصّل</span><b>${num(p.collected)}</b></div>
        <div><span>المصروفات</span><b>${num(p.expenses)}</b></div><div><span>المتوقع في الدرج</span><b>${num(p.expected)}</b></div></div>
      <table class="doc"><thead><tr><th>البيان</th><th class="n">المبلغ</th></tr></thead><tbody>
        <tr><td>${p.prevDate ? 'النقد المعدود في ' + fmtDate(p.prevDate) : 'رصيد الخزينة الافتتاحي'}</td><td class="n">${num(p.base)}</td></tr>
        ${p.byMethod.map(x => `<tr><td>مقبوضات اليوم — ${PAY_METHODS[x.method]}</td><td class="n">${num(x.amount)}</td></tr>`).join('')}
        <tr><td>مصروفات اليوم نقداً</td><td class="n">${num(p.cashOut)}</td></tr>
        <tr><td>المتوقع في الدرج نقداً</td><td class="n"><b>${num(p.expected)}</b></td></tr>
        ${c != null ? `<tr><td>النقد المعدود فعلاً</td><td class="n"><b>${num(c)}</b></td></tr><tr><td>الفرق</td><td class="n"><b>${num(r2(c - p.expected))}</b></td></tr>` : ''}
      </tbody></table>${note ? `<div class="doc-notes"><b>ملاحظة:</b> ${esc(note)}</div>` : ''}
      <div class="doc-sign"><div>توقيع أمين الخزينة</div><div>توقيع المدير</div></div>`, 'إقفال ' + p.date);
  }
};

/* ---------- سجل المراجعة ---------- */
const Audit = {
  async open() {
    const m = modal({
      title: 'سجل المراجعة', wide: true,
      body: `<div class="bar"><input type="search" class="search" name="q" placeholder="بحث باسم المستخدم أو العملية أو رقم الفاتورة"><span class="hint">كل إصدار وتعديل وحذف مسجّل باسم من نفّذه ووقته</span></div><div class="panel" data-audit style="max-height:56vh;overflow:auto"></div>`,
      buttons: [{ label: 'إغلاق' }]
    });
    const draw = async q => {
      const rows = await api('audit.list', { q, limit: 300 });
      $('[data-audit]', m.el).innerHTML = rows.length ? `<table class="grid"><thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>التفاصيل</th></tr></thead><tbody>${rows.map(r => {
        const d = new Date(r.at);
        return `<tr><td class="num" style="white-space:nowrap">${fmtDate(iso(d))} ${pad2(d.getHours())}:${pad2(d.getMinutes())}</td><td>${esc(r.user)}</td><td><b style="font-weight:600">${esc(r.action)}</b></td><td>${esc(r.detail)}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="empty">لا توجد عمليات مطابقة</div>';
    };
    $('[name=q]', m.el).addEventListener('input', debounce(e => draw(e.target.value)));
    draw('');
  }
};

/** زر «عرض المزيد» للقوائم الطويلة */
const moreButton = (shown, total) => (shown < total ? `<div class="more"><button class="btn" data-more>عرض المزيد</button><span class="hint">يظهر ${num(shown)} من ${num(total)}</span></div>` : '');
