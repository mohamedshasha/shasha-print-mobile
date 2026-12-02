/* invoice-editor.js — إصدار الفاتورة: الكتابة مباشرة على فاتورة المطبعة، أو نموذج الإدخال العادي */
'use strict';

Pages['invoice-edit'] = {
  nav: 'invoices',
  title: p => (p && p.id ? 'تعديل فاتورة' : p && p.type === 'proforma' ? 'فاتورة مبدئية جديدة' : 'فاتورة جديدة'),
  async render(view, actions, p) {
    const s = App.settings;
    let inv = { type: p.type === 'proforma' ? 'proforma' : 'invoice', date: today(), items: [], discount: 0, tax_rate: Number(s.tax_rate) || 0, customer_name: '', customer_tax_id: '', notes: '' };
    let jobId = null;
    if (p.id) inv = await api('invoices.get', p.id);
    else if (p.copyOf) {
      const src = await api('invoices.get', p.copyOf);
      inv.customer_name = src.customer_name; inv.customer_tax_id = src.customer_tax_id; inv.customer_phone = src.phone;
      inv.items = src.items.map(it => ({ description: it.description, qty: it.qty, unit_price: it.unit_price }));
      inv.discount = src.discount; inv.tax_rate = src.tax_rate; inv.notes = src.notes;
    } else if (p.fromJob) {
      const j = await api('jobs.get', p.fromJob);
      jobId = j.id;
      inv.customer_phone = j.phone;
      inv.customer_name = j.customer_name;
      inv.items = [{ description: j.title, qty: j.qty || 1, unit_price: j.qty ? r2(j.price / j.qty) : j.price }];
    } else if (p.customer) inv.customer_name = p.customer;
    if (inv.customer_name === 'عميل نقدي') inv.customer_name = '';
    const isNew = !inv.id, isInv = inv.type === 'invoice';
    const pay = { paid: '', method: 'cash', saveCustomer: true };
    const dl = await customerDatalist('invCust');
    // بنود سبق بيعها: تُقترح عند الكتابة ويُملأ آخر سعر لها
    const known = await api('items.suggest');
    const priceOf = new Map(known.map(k => [k.description, k.unit_price]));
    const itemsList = `<datalist id="invItems">${known.map(k => `<option value="${esc(k.description)}">`).join('')}</datalist>`;
    if (inv.phone && !inv.customer_phone) inv.customer_phone = inv.phone;
    $('#title').textContent = isNew ? (isInv ? 'فاتورة جديدة' : 'فاتورة مبدئية جديدة') : 'تعديل ' + (isInv ? 'الفاتورة ' : 'الفاتورة المبدئية ') + inv.no;

    /* فاتورة المطبعة: تصلح للكتابة المباشرة إن كانت أعمدة البيان والكمية والسعر محددة عليها */
    const tpl = await api('templates.getDefault');
    const F = (tpl && tpl.fields) || {};
    const has = k => !!(F[k] && F[k].on);
    const rowsMax = tpl ? Math.max(1, tpl.rows) : 0;
    const canSheet = !!tpl && has('col_desc') && has('col_qty') && has('col_price') && inv.items.length <= rowsMax;
    let mode = 'form';
    try { if (canSheet && localStorage.getItem('invMode') !== 'form') mode = 'sheet'; } catch (_) { if (canSheet) mode = 'sheet'; }

    actions.innerHTML = `
      ${canSheet ? `<span class="seg" data-modes><button data-mode="sheet">الكتابة على الفاتورة</button><button data-mode="form">نموذج إدخال</button></span>` : ''}
      <button class="btn" data-act="cancel">تراجع</button>
      <button class="btn" data-act="save-print">${icon('print')}حفظ وطباعة</button>
      <button class="btn accent" data-act="save">${icon('check')}حفظ</button>`;

    const val = v => (v == null || v === '' ? '' : esc(v));

    /* ---------- وضع النموذج ---------- */
    const formRow = it => `<tr data-row>
      <td><input type="text" data-f="description" list="invItems" value="${val(it.description)}" placeholder="البيان"></td>
      <td class="q"><input type="number" data-f="qty" value="${val(it.qty)}" min="0" step="any" placeholder="1"></td>
      <td class="p"><input type="number" data-f="unit_price" value="${val(it.unit_price)}" min="0" step="any" placeholder="0"></td>
      <td class="tot" data-o="net">0</td>
      <td class="x"><button type="button" class="icon-btn danger" data-del title="حذف البند" tabindex="-1">${icon('x')}</button></td></tr>`;
    const formHtml = () => `<div class="panel"><div class="panel-body">
        <div class="form-grid" style="grid-template-columns:2fr 1fr 1fr;margin-bottom:18px">
          <label class="field"><span>العميل</span><input type="text" data-cust list="invCust" value="${val(inv.customer_name)}" placeholder="عميل نقدي — أو اكتب الاسم"></label>
          <label class="field"><span>الرقم التعريفي للعميل</span><input type="text" data-tax value="${val(inv.customer_tax_id)}"></label>
          <label class="field"><span>التاريخ</span><input type="date" data-date value="${inv.date}"></label>
        </div>
        <table class="items"><thead><tr><th>البيان</th><th>الكمية</th><th>سعر الوحدة</th><th style="text-align:end;padding-inline-end:8px">القيمة</th><th></th></tr></thead>
          <tbody data-rows>${(inv.items.length ? inv.items : [{}, {}, {}]).map(formRow).join('')}</tbody></table>
        <button type="button" class="btn sm" data-act="add" style="margin-top:10px">${icon('plus')}بند جديد</button>
      </div></div>`;

    /* ---------- وضع الكتابة على الفاتورة ---------- */
    function sheetHtml() {
      const k = 133.33 / (tpl.page === 'A5' ? 559 : 794);
      const css = (f, box) => `left:${box.x}%;top:${box.y}%;width:${box.w}%;height:${box.h}%;font-size:${((f.size || 11) * k).toFixed(3)}cqw;` +
        `font-weight:${f.bold ? 700 : 500};text-align:${f.align || 'right'};color:${/^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '#111111'};`;
      const whole = f => css(f, f);
      const rowBox = (f, i) => ({ x: f.x, w: f.w, y: f.y + (i * f.h) / rowsMax, h: f.h / rowsMax });
      const out = (key, name, i) => (has(key) ? `<div class="o" data-o="${name}" style="${css(F[key], rowBox(F[key], i))}"></div>` : '');
      // خانات الرقم التعريفي: تباعد الأحرف يساوي عرض الخانة فيقع كل رقم في خانته (عرض الرقم 0.6 من حجم الخط)
      const taxCells = () => {
        const f = F.customer_tax_id, n = parseInt(f.cells, 10) || 0;
        if (n < 2) return 'text-align:center;direction:ltr;';
        const gap = f.w / n - 0.6 * (f.size || 11) * k;
        return `direction:ltr;text-align:left;font-variant-numeric:tabular-nums;letter-spacing:${gap.toFixed(3)}cqw;padding:0 0 0 ${(gap / 2).toFixed(3)}cqw;`;
      };
      let h = `<img src="${tpl.image}" alt="">`;
      if (has('customer_name')) h += `<input type="text" class="w" data-cust list="invCust" value="${val(inv.customer_name)}" placeholder="اسم العميل" style="${whole(F.customer_name)}">`;
      if (has('customer_tax_id')) h += `<input type="text" class="w" data-tax value="${val(inv.customer_tax_id)}" maxlength="${parseInt(F.customer_tax_id.cells, 10) || 20}" style="${whole(F.customer_tax_id)}${taxCells()}">`;
      if (has('date')) h += `<input type="date" class="w" data-date value="${inv.date}" style="${whole(F.date)}">`;
      for (let i = 0; i < rowsMax; i++) {
        const it = inv.items[i] || {};
        h += `<div data-row style="display:contents">
          <input type="text" class="w" data-f="description" list="invItems" value="${val(it.description)}" style="${css(F.col_desc, rowBox(F.col_desc, i))}">
          <input type="number" class="w" data-f="qty" value="${val(it.qty)}" min="0" step="any" style="${css(F.col_qty, rowBox(F.col_qty, i))}">
          <input type="number" class="w" data-f="unit_price" value="${val(it.unit_price)}" min="0" step="any" style="${css(F.col_price, rowBox(F.col_price, i))}">
          ${out('col_value', 'net', i)}${out('col_tax', 'tax', i)}${out('col_total', 'gross', i)}</div>`;
      }
      if (has('total')) h += `<div class="o" data-o="grand" style="${whole(F.total)}"></div>`;
      if (has('words')) h += `<div class="o wrap" data-o="words" style="${whole(F.words)}"></div>`;
      return `<div class="write-wrap"><div class="sheet-write" style="aspect-ratio:1/${tpl.page === 'A5' ? 210 / 148 : 297 / 210}">${h}</div></div>`;
    }

    /* ---------- اللوحة الجانبية: الحساب النهائي ---------- */
    const sideHtml = () => `<div class="panel side-sticky"><div class="panel-body totals">
        ${mode === 'sheet' && !has('customer_name') ? `<label class="field"><span>العميل</span><input type="text" data-cust list="invCust" value="${val(inv.customer_name)}" placeholder="عميل نقدي"></label>` : ''}
        ${mode === 'sheet' && !has('date') ? `<label class="field"><span>التاريخ</span><input type="date" data-date value="${inv.date}"></label>` : ''}
        ${mode === 'sheet' && !has('customer_tax_id') ? `<label class="field"><span>الرقم التعريفي للعميل</span><input type="text" data-tax value="${val(inv.customer_tax_id)}"></label>` : ''}
        <div class="line"><span>القيمة قبل الضريبة</span><b data-sub class="num">0</b></div>
        <div class="line"><span>الخصم</span><input type="number" data-discount value="${inv.discount || ''}" min="0" step="any" placeholder="0"></div>
        <div class="line"><span>نسبة الضريبة %</span><input type="number" data-taxrate value="${inv.tax_rate || ''}" min="0" step="any" placeholder="0"></div>
        <div class="line"><span>ضريبة القيمة المضافة</span><b data-taxamt class="num">0</b></div>
        <div class="line grand"><span>الإجمالي</span><span><span data-total class="num">0</span> <small class="muted" style="font-size:12px;font-weight:500">${cur()}</small></span></div>
        <div class="words" data-words></div>
        ${isNew && isInv ? `<div class="line" style="border-top:1px solid var(--line);padding-top:11px"><span>المدفوع الآن</span><input type="number" data-paid value="${val(pay.paid)}" min="0" step="any" placeholder="0"></div>
          <div class="line"><span>طريقة الدفع</span><select data-method style="width:124px">${methodOptions(pay.method)}</select></div>
          <div class="line"><span>المتبقي</span><b data-rest class="num">0</b></div>
          <button type="button" class="btn sm" data-act="payall">دفع المبلغ كاملاً</button>` : ''}
        ${!isNew && isInv ? `<div class="line" style="border-top:1px solid var(--line);padding-top:11px"><span>المحصّل سابقاً</span><b class="num">${num(inv.paid)}</b></div>` : ''}
        <label class="field" style="border-top:1px solid var(--line);padding-top:11px"><span>ملاحظات</span><textarea data-notes rows="2">${val(inv.notes)}</textarea></label>
        <label class="field"><span>هاتف العميل (واتساب)</span><input type="tel" data-phone value="${val(inv.customer_phone)}" placeholder="09xxxxxxxx"></label>
        <label class="check" data-savecust-wrap hidden><input type="checkbox" data-savecust ${pay.saveCustomer ? 'checked' : ''}>حفظ العميل في قائمة العملاء</label>
        ${mode === 'sheet' ? `<p class="hint">اكتب على الفاتورة مباشرة. Enter ينقلك للخانة التالية، و Ctrl+S يحفظ.${rowsMax ? ' الفاتورة تتسع لـ ' + rowsMax + ' بنداً؛ للمزيد استخدم «نموذج إدخال».' : ''}</p>` : ''}
      </div></div>`;

    function draw() {
      view.innerHTML = `<div class="editor${mode === 'sheet' ? ' on-sheet' : ''}">${mode === 'sheet' ? sheetHtml() : formHtml()}${sideHtml()}</div>${dl.html}${itemsList}`;
      $$('[data-modes] button', actions).forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
      recalc();
      const first = $(inv.customer_name ? '[data-f=description]' : '[data-cust]', view);
      if (first) first.focus();
    }

    const q = sel => $(sel, view);
    function collect() {
      const items = $$('[data-row]', view).map(row => ({
        description: $('[data-f=description]', row).value.trim(),
        qty: $('[data-f=qty]', row).value === '' ? 1 : Number($('[data-f=qty]', row).value),
        unit_price: Number($('[data-f=unit_price]', row).value) || 0
      }));
      const isUsed = it => !!(it.description || it.unit_price);
      const calc = calcInvoice(items.map(it => (isUsed(it) ? it : { qty: 0, unit_price: 0 })), q('[data-discount]').value, q('[data-taxrate]').value);
      return Object.assign(calc, { items, isUsed, used: items.filter(isUsed) });
    }
    function recalc() {
      const c = collect();
      $$('[data-row]', view).forEach((row, i) => {
        const l = c.lines[i], show = c.isUsed(c.items[i]);
        $$('[data-o]', row).forEach(o => { o.textContent = show || mode === 'form' ? num(l[o.dataset.o]) : ''; });
      });
      q('[data-sub]').textContent = num(c.subtotal);
      q('[data-taxamt]').textContent = num(c.tax);
      q('[data-total]').textContent = num(c.total);
      const words = c.total > 0 ? Words(c.total, s.currency_name) : '';
      q('[data-words]').textContent = words;
      const g = q('[data-o=grand]'), w = q('[data-o=words]');
      if (g) g.textContent = c.total > 0 ? num(c.total) : '';
      if (w) w.textContent = words;
      const paid = q('[data-paid]');
      if (paid) q('[data-rest]').textContent = num(Math.max(0, c.total - (Number(paid.value) || 0)));
      const name = q('[data-cust]').value.trim();
      q('[data-savecust-wrap]').hidden = !name || dl.list.some(x => x.name === name);
    }
    /** ينقل ما كُتب إلى inv حتى لا يضيع عند التبديل بين الوضعين */
    function snapshot() {
      const c = collect();
      inv.customer_name = q('[data-cust]').value.trim();
      inv.customer_tax_id = q('[data-tax]').value.trim();
      inv.date = q('[data-date]').value || inv.date;
      inv.items = c.used; inv.discount = c.discount; inv.tax_rate = c.taxRate;
      inv.notes = q('[data-notes]').value;
      inv.customer_phone = q('[data-phone]').value.trim();
      if (q('[data-paid]')) { pay.paid = q('[data-paid]').value; pay.method = q('[data-method]').value; }
      pay.saveCustomer = q('[data-savecust]').checked;
    }

    let dirty = false;
    view.addEventListener('input', () => { dirty = true; recalc(); });
    App.leaveGuard = async () => !dirty || confirmBox('لم تُحفظ هذه الفاتورة. الخروج بدون حفظ؟', 'خروج بدون حفظ', true);
    on(view, 'change', '[data-cust]', el => {
      const c = dl.list.find(x => x.name === el.value.trim());
      if (c && c.tax_id && !q('[data-tax]').value) q('[data-tax]').value = c.tax_id;
      if (c && c.phone && !q('[data-phone]').value) q('[data-phone]').value = c.phone;
    });
    // بيان معروف: يُملأ آخر سعر بيع له إن كانت خانة السعر فارغة
    on(view, 'change', '[data-f=description]', el => {
      const price = $('[data-f=unit_price]', el.closest('[data-row]'));
      if (priceOf.has(el.value.trim()) && price.value === '') { price.value = priceOf.get(el.value.trim()); recalc(); }
    });
    function addRow() {
      q('[data-rows]').insertAdjacentHTML('beforeend', formRow({}));
      $('[data-row]:last-child [data-f=description]', view).focus();
    }
    on(view, 'click', '[data-act=add]', addRow);
    on(view, 'click', '[data-act=payall]', () => { q('[data-paid]').value = collect().total; recalc(); });
    on(view, 'click', '[data-del]', el => { el.closest('[data-row]').remove(); if (!$$('[data-row]', view).length) q('[data-rows]').insertAdjacentHTML('beforeend', formRow({})); recalc(); });
    view.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S' || e.key === 'س')) { e.preventDefault(); return save(false); }
      if (e.key !== 'Enter' || !e.target.matches('[data-row] input, input.w')) return;
      e.preventDefault();
      const inputs = $$('input.w, [data-row] input', view), i = inputs.indexOf(e.target);
      if (i === inputs.length - 1) { if (mode === 'form') addRow(); } else inputs[i + 1].focus();
    });

    let saving = false;
    async function save(thenPrint) {
      if (saving) return;
      saving = true;
      try {
        const c = collect();
        const name = q('[data-cust]').value.trim();
        const known = dl.list.find(x => x.name === name);
        const paidEl = q('[data-paid]');
        const id = await attempt(() => api('invoices.save', {
          id: inv.id, type: inv.type, job_id: jobId,
          customer_id: known ? known.id : null, customer_name: name,
          save_customer: !known && !!name && q('[data-savecust]').checked,
          customer_tax_id: q('[data-tax]').value, date: q('[data-date]').value, customer_phone: q('[data-phone]').value,
          items: c.used, discount: c.discount, tax_rate: c.taxRate, notes: q('[data-notes]').value,
          paid_now: paidEl ? Number(paidEl.value) || 0 : 0, method: paidEl ? q('[data-method]').value : 'cash'
        }));
        if (!id) return;
        toast('تم حفظ الفاتورة');
        dirty = false;
        await App.go('invoices');
        if (thenPrint) Print.invoice(await api('invoices.get', id));
      } finally { saving = false; }
    }
    on(actions, 'click', '[data-act]', el => {
      if (el.dataset.act === 'cancel') return App.go('invoices');
      save(el.dataset.act === 'save-print');
    });
    on(actions, 'click', '[data-mode]', el => {
      if (el.dataset.mode === mode) return;
      snapshot();
      if (el.dataset.mode === 'sheet' && inv.items.length > rowsMax) return toast('الفاتورة تتسع لـ ' + rowsMax + ' بنداً فقط. أكمل في نموذج الإدخال.', 'bad');
      mode = el.dataset.mode;
      try { localStorage.setItem('invMode', mode); } catch (_) {}
      draw();
    });
    draw();
  }
};
