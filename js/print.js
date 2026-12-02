/* print.js — معاينة وطباعة المستندات: الفاتورة القياسية، فاتورة المطبعة (القالب المصوّر)، السندات والتقارير */
'use strict';

const TPL_FIELDS = [
  { key: 'customer_name', label: 'اسم العميل', def: { x: 30, y: 26, w: 45, h: 2.6 } },
  { key: 'customer_tax_id', label: 'الرقم التعريفي للعميل', def: { x: 6, y: 20, w: 30, h: 2.4, align: 'center' } },
  { key: 'date', label: 'التاريخ', def: { x: 70, y: 22, w: 18, h: 2.4, align: 'center' } },
  { key: 'no', label: 'رقم الفاتورة', def: { x: 6, y: 26, w: 18, h: 2.4, align: 'center' } },
  { key: 'col_desc', label: 'عمود البيان', col: true, def: { x: 5, y: 34, w: 50, h: 50 } },
  { key: 'col_qty', label: 'عمود العدد', col: true, def: { x: 55, y: 34, w: 10, h: 50, align: 'center' } },
  { key: 'col_price', label: 'عمود سعر الوحدة', col: true, def: { x: 65, y: 34, w: 15, h: 50, align: 'center' } },
  { key: 'col_value', label: 'عمود القيمة (قبل الضريبة)', col: true, def: { x: 66, y: 34, w: 12, h: 50, align: 'center' } },
  { key: 'col_tax', label: 'عمود الضريبة', col: true, def: { x: 72, y: 34, w: 10, h: 50, align: 'center' } },
  { key: 'col_total', label: 'عمود القيمة الكلية', col: true, def: { x: 80, y: 34, w: 15, h: 50, align: 'center' } },
  { key: 'total', label: 'الإجمالي', def: { x: 80, y: 86, w: 15, h: 3, align: 'center', bold: true } },
  { key: 'words', label: 'المبلغ كتابةً', def: { x: 5, y: 86, w: 50, h: 3, wrap: true } },
  { key: 'paid', label: 'المدفوع', def: { x: 80, y: 90, w: 15, h: 2.4, align: 'center' } },
  { key: 'remaining', label: 'المتبقي', def: { x: 80, y: 93, w: 15, h: 2.4, align: 'center' } },
  { key: 'notes', label: 'ملاحظات', def: { x: 5, y: 90, w: 50, h: 4, wrap: true } }
];
const tplField = key => TPL_FIELDS.find(f => f.key === key);

const Print = (() => {
  const layer = () => $('#print-layer');
  let current = null;

  function setPage(size, margin) {
    $('#page-style').textContent = `@page { size: ${size}; margin: ${margin}; }`;
  }

  /**
   * يفتح المعاينة. doc: {title, name, size, margin, html(), controls?(html), onControl?(el)}
   */
  function open(doc) {
    current = doc;
    const el = layer();
    el.hidden = false;
    el.innerHTML = `<div class="print-bar">
        <h2>${esc(doc.title)}</h2>
        <span data-controls></span>
        <button class="btn accent" data-pa="print">${icon('print')}طباعة</button>
        <button class="btn" data-pa="pdf">${icon('download')}حفظ PDF</button>
        ${doc.share ? `<button class="btn" data-pa="wa">${icon('phone')}إرسال واتساب</button>` : ''}
        <button class="btn" data-pa="close">${icon('x')}إغلاق</button>
      </div>
      <div class="print-scroll"></div>`;
    refresh();
  }
  function refresh() {
    if (!current) return;
    const el = layer();
    setPage(current.size || 'A4', current.margin || '13mm');
    $('[data-controls]', el).innerHTML = current.controls ? current.controls() : '';
    $('.print-scroll', el).innerHTML = current.html();
  }
  function close() { layer().hidden = true; layer().innerHTML = ''; current = null; }

  document.addEventListener('click', async e => {
    if (!current) return;
    const b = e.target.closest('#print-layer [data-pa]');
    if (b) {
      if (b.dataset.pa === 'close') return close();
      if (b.dataset.pa === 'print') { const r = await window.bridge.print(); if (!r.ok && r.reason && r.reason !== 'cancelled' && r.reason !== 'canceled') toast('تعذّرت الطباعة: ' + r.reason, 'bad'); }
      if (b.dataset.pa === 'wa') {
        // يحفظ PDF وينسخه، ثم يفتح محادثة العميل والرسالة جاهزة: يبقى لصق الملف بـ Ctrl+V
        const r = await window.bridge.pdf({ name: current.name || current.title, share: true });
        if (!r.ok) return r.canceled ? undefined : toast('تعذّر تجهيز الملف: ' + (r.error || ''), 'bad');
        await WA.send(current.share.phone, current.share.text);
        toast(r.mobile ? 'أرفق ملف PDF الذي حفظته في محادثة العميل' : r.copied ? 'الملف منسوخ: اضغط Ctrl+V في محادثة واتساب ثم إرسال' : 'حُفظ الملف في «المستندات\\Shasha Print». أرفقه في المحادثة');
      }
      if (b.dataset.pa === 'pdf') {
        const r = await window.bridge.pdf({ name: current.name || current.title });
        if (r.ok) toast('تم حفظ الملف'); else if (!r.canceled) toast('تعذّر الحفظ: ' + r.error, 'bad');
      }
      return;
    }
    const c = e.target.closest('#print-layer [data-pc]');
    if (c && c.tagName !== 'INPUT' && current.onControl) { current.onControl(c); refresh(); }
  });
  document.addEventListener('keydown', e => { if (current && e.key === 'Escape' && !$('#modals').children.length) close(); });

  /* ---------- ترويسة المطبعة ---------- */
  function head() {
    const s = App.settings;
    const contact = [s.phone, s.email, s.address, s.tax_id ? 'الرقم التعريفي: ' + s.tax_id : ''].filter(Boolean);
    return `<div class="doc-head">
      ${s.logo ? `<img src="${s.logo}" alt="">` : ''}
      <div><h1>${esc(s.shop_name)}</h1>${s.shop_name_en ? `<div class="en">${esc(s.shop_name_en)}</div>` : ''}</div>
      <div class="contact">${contact.map(esc).join('<br>')}</div>
    </div>`;
  }
  const flowSheet = body => `<div class="sheet a4 flow" dir="rtl">${head()}${body}</div>`;

  /* ---------- الفاتورة القياسية ---------- */
  function standardInvoice(inv) {
    const s = App.settings, isInv = inv.type === 'invoice';
    const L = invoiceLines(inv), taxed = inv.tax > 0;
    const rows = inv.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}</td><td class="n">${num(it.qty)}</td><td class="n">${num(it.unit_price)}</td><td class="n">${num(L[i].net)}</td>${taxed ? `<td class="n">${num(L[i].tax)}</td><td class="n">${num(L[i].gross)}</td>` : ''}</tr>`).join('');
    const line = (l, v, cls) => `<tr class="${cls || ''}"><td>${l}</td><td>${v}</td></tr>`;
    return flowSheet(`
      <div class="doc-title"><h2>${isInv ? 'فاتورة' : 'فاتورة مبدئية'}${inv.status === 'void' ? ' — ملغاة' : ''}</h2><span>رقم <b class="num">${esc(inv.no)}</b></span></div>
      <div class="doc-meta">
        <div>المطلوب من السيد/السادة: <b>${esc(inv.customer_name)}</b></div><div>التاريخ: <b class="num">${fmtDate(inv.date)}</b></div>
        ${inv.customer_tax_id ? `<div>الرقم التعريفي للعميل: <b class="num">${esc(inv.customer_tax_id)}</b></div><div></div>` : ''}
      </div>
      <table class="doc"><thead><tr><th style="width:9mm">م</th><th>البيان</th><th class="n" style="width:22mm">العدد</th><th class="n" style="width:25mm">سعر الوحدة</th><th class="n" style="width:26mm">${taxed ? 'القيمة' : 'المبلغ الكلي'}</th>${taxed ? `<th class="n" style="width:24mm">ق م ${num(inv.tax_rate)}%</th><th class="n" style="width:28mm">القيمة الكلية</th>` : ''}</tr></thead>
        <tbody>${rows}</tbody></table>
      <div class="doc-sum">
        <div class="words"><b>الجملة كتابةً:</b> ${esc(Words(inv.total, s.currency_name))}</div>
        <table>
          ${inv.discount || inv.tax ? line('إجمالي البنود', num(inv.subtotal)) : ''}
          ${inv.discount ? line('الخصم', num(inv.discount)) : ''}
          ${inv.tax ? line('ضريبة القيمة المضافة ' + num(inv.tax_rate) + '%', num(inv.tax)) : ''}
          ${line('الإجمالي (' + esc(s.currency) + ')', num(inv.total), 'grand')}
          ${isInv && inv.paid ? line('المدفوع', num(inv.paid)) + line('المتبقي', num(inv.remaining)) : ''}
        </table>
      </div>
      ${inv.notes ? `<div class="doc-notes"><b>ملاحظات:</b> ${esc(inv.notes)}</div>` : ''}
      <div class="doc-sign"><div>توقيع المحاسب</div><div>توقيع المستلم</div></div>
      ${s.invoice_footer ? `<div class="doc-foot">${esc(s.invoice_footer)}</div>` : ''}`);
  }

  /* ---------- فاتورة المطبعة: الكتابة فوق صورة الفاتورة ---------- */
  function fieldStyle(f, k) {
    return `left:${f.x}%;top:${f.y}%;width:${f.w}%;height:${f.h}%;font-size:${((f.size || 11) * k).toFixed(3)}cqw;` +
      `font-weight:${f.bold ? 700 : 500};color:${/^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '#111111'};`;
  }
  function cellsHtml(parts, n) {
    const a = parts.slice(0, n);
    while (a.length < n) a.push('');
    return `<div class="cells" style="grid-template-columns:repeat(${n},1fr)">${a.map(c => `<i>${esc(c)}</i>`).join('')}</div>`;
  }
  function templateSheets(tpl, inv, withBg) {
    const a5 = tpl.page === 'A5';
    const k = 133.33 / (a5 ? 559 : 794);       // نقطة طباعية ← نسبة من عرض الصفحة
    const F = tpl.fields || {};
    const rows = Math.max(1, tpl.rows || 12);
    const pages = [];
    for (let i = 0; i < Math.max(1, inv.items.length); i += rows) pages.push(inv.items.slice(i, i + rows).map((it, n) => ({ it, l: null, i: i + n })));
    const isInv = inv.type === 'invoice';
    const text = {
      customer_name: inv.customer_name, customer_tax_id: inv.customer_tax_id || '', date: fmtDate(inv.date), no: inv.no,
      total: num(inv.total), words: Words(inv.total, App.settings.currency_name),
      paid: isInv ? num(inv.paid) : '', remaining: isInv ? num(inv.remaining) : '', notes: inv.notes || ''
    };
    const lines = invoiceLines(inv);
    const colVal = { col_desc: it => it.description, col_qty: it => num(it.qty), col_price: it => num(it.unit_price),
      col_value: (it, l) => num(l.net), col_tax: (it, l) => num(l.tax), col_total: (it, l) => num(l.gross) };
    return pages.map((items, p) => {
      const last = p === pages.length - 1;
      let h = '';
      for (const def of TPL_FIELDS) {
        const f = F[def.key];
        if (!f || !f.on) continue;
        const st = fieldStyle(f, k), al = `text-align:${f.align || 'right'}`;
        if (def.col) {
          h += `<div class="tf-col" style="${st}grid-template-rows:repeat(${rows},1fr)">${items.map(r => `<div><span style="${al}">${esc(colVal[def.key](r.it, lines[r.i]))}</span></div>`).join('')}</div>`;
          continue;
        }
        let v = text[def.key];
        if (!last && ['total', 'words', 'paid', 'remaining'].includes(def.key)) v = def.key === 'total' ? 'يتبع' : '';
        if (!v) continue;
        const n = parseInt(f.cells, 10) || 0;
        const inner = n > 1
          ? cellsHtml(def.key === 'date' && n === 3 ? v.split('/') : Array.from(v), n)
          : `<span style="${al}">${esc(v)}</span>`;
        h += `<div class="tf${f.wrap ? ' wrap' : ''}" style="${st}">${inner}</div>`;
      }
      return `<div class="sheet tpl ${a5 ? 'a5' : 'a4'}">${withBg ? `<img class="tpl-bg" src="${tpl.image}" alt="">` : ''}${h}</div>`;
    }).join('');
  }

  /** معاينة الفاتورة مع إمكانية التبديل بين تصميم البرنامج وفاتورة المطبعة */
  async function invoice(inv, opts) {
    opts = opts || {};
    const tpl = opts.template || await api('templates.getDefault');
    const state = { mode: tpl && opts.mode !== 'standard' ? 'template' : 'standard', bg: true };
    open({
      title: (inv.type === 'invoice' ? 'فاتورة ' : 'فاتورة مبدئية ') + inv.no,
      name: inv.no + ' ' + inv.customer_name,
      share: { phone: inv.phone || '', text: WA.text('wa_invoice', { 'العميل': inv.customer_name, 'النوع': inv.type === 'invoice' ? 'فاتورة' : 'فاتورة مبدئية', 'الرقم': inv.no, 'المبلغ': WA.amount(inv.total), 'المتبقي': WA.amount(inv.remaining) }) },
      get size() { return state.mode === 'template' ? tpl.page : 'A4'; },
      get margin() { return state.mode === 'template' ? '0' : '13mm'; },
      html: () => (state.mode === 'template' ? templateSheets(tpl, inv, state.bg) : standardInvoice(inv)),
      controls: () => (tpl ? `
        ${state.mode === 'template' ? `<label class="check" title="للطباعة على ورق الفواتير المطبوع مسبقاً"><input type="checkbox" data-pc="bg" ${state.bg ? '' : 'checked'}>بدون الخلفية</label>` : ''}
        <span class="seg"><button data-pc="template" class="${state.mode === 'template' ? 'on' : ''}">فاتورة المطبعة</button><button data-pc="standard" class="${state.mode === 'standard' ? 'on' : ''}">التصميم القياسي</button></span>` : ''),
      onControl(el) {
        if (el.dataset.pc === 'bg') state.bg = !el.checked;
        else state.mode = el.dataset.pc;
      }
    });
  }
  // مربع "بدون الخلفية" يتغير بحدث change لا click
  document.addEventListener('change', e => {
    const c = e.target.closest('#print-layer input[data-pc]');
    if (c && current && current.onControl) { current.onControl(c); refresh(); }
  });

  const sampleInvoice = () => ({
    no: 'INV-0001', type: 'invoice', status: 'active', customer_name: 'شركة النيل للتجارة', customer_tax_id: '110023456789',
    date: today(), subtotal: 23500, discount: 0, tax: 3995, tax_rate: 17, total: 27495, paid: 10000, remaining: 17495, notes: 'التسليم خلال ثلاثة أيام',
    items: [
      { description: 'كروت شخصية وجهين — ورق 350 جم', qty: 1000, unit_price: 5, total: 5000 },
      { description: 'بنر خارجي 3×1 متر', qty: 2, unit_price: 4500, total: 9000 },
      { description: 'دفتر فواتير مكربن A5', qty: 10, unit_price: 950, total: 9500 }
    ]
  });

  /** مستند عام (تقرير، كشف حساب، سند) */
  function flow(title, bodyHtml, name, share) {
    open({ title, name: name || title, size: 'A4', margin: '13mm', html: () => flowSheet(bodyHtml), share });
  }

  function receipt(p) {
    const s = App.settings;
    flow('سند قبض ' + p.no, `
      <div class="doc-title"><h2>سند قبض</h2><span>رقم <b class="num">${esc(p.no)}</b></span></div>
      <div class="doc-meta"><div>استلمنا من السيد/السادة: <b>${esc(p.customer_name || '')}</b></div><div>التاريخ: <b class="num">${fmtDate(p.date)}</b></div></div>
      <table class="doc"><tbody>
        <tr><td style="width:40mm">المبلغ</td><td><b class="num">${num(p.amount)}</b> ${esc(s.currency)}</td></tr>
        <tr><td>المبلغ كتابةً</td><td>${esc(Words(p.amount, s.currency_name))}</td></tr>
        <tr><td>طريقة الدفع</td><td>${PAY_METHODS[p.method] || ''}</td></tr>
        <tr><td>وذلك عن</td><td>${p.invoice_no ? 'الفاتورة <span class="num">' + esc(p.invoice_no) + '</span>' : 'دفعة على الحساب'}${p.note ? ' — ' + esc(p.note) : ''}</td></tr>
      </tbody></table>
      <div class="doc-sign"><div>توقيع المستلم</div><div>توقيع الدافع</div></div>`, p.no,
      { phone: p.phone || '', text: WA.text('wa_receipt', { 'العميل': p.customer_name || '', 'المبلغ': WA.amount(p.amount), 'الرقم': p.no }) });
  }

  return { open, close, invoice, flow, receipt, templateSheets, sampleInvoice };
})();
