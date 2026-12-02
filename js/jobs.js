/* jobs.js — الأعمال اليومية: لوحة أوامر الشغل من الاستلام حتى التسليم */
'use strict';

const Jobs = {
  /** عند وصول العمل لحالة «جاهز»: عرض إبلاغ العميل عبر واتساب */
  async offerNotify(id) {
    const j = await api('jobs.get', id);
    if (!j) return;
    if (await confirmBox('العمل «' + j.title + '» أصبح جاهزاً. إبلاغ ' + j.customer_name + ' عبر واتساب' + (j.phone ? ' (' + j.phone + ')' : '') + '؟', 'إبلاغ العميل')) WA.jobReady(j);
  },
  /** نافذة إضافة/تعديل عمل */
  async edit(id, done) {
    const j = id ? await api('jobs.get', id) : { date: today(), qty: 1, status: 'new' };
    const dl = await customerDatalist('jobCust');
    // اختيار عميل مسجّل يملأ هاتفه
    setTimeout(() => {
      const nameEl = $('.modal [name=customer_name]'), phoneEl = $('.modal [name=customer_phone]');
      if (nameEl && phoneEl) nameEl.addEventListener('change', () => { const c = dl.list.find(x => x.name === nameEl.value.trim()); if (c && c.phone && !phoneEl.value) phoneEl.value = c.phone; });
    }, 0);
    const m = modal({
      title: id ? 'العمل ' + j.no : 'عمل جديد',
      body: `<div class="form-grid">
          <label class="field wide"><span>وصف العمل</span><input type="text" name="title" value="${esc(j.title)}" placeholder="مثال: 1000 كرت شخصي وجهين"></label>
          <label class="field"><span>العميل</span><input type="text" name="customer_name" list="jobCust" value="${esc(j.customer_name === 'عميل نقدي' ? '' : j.customer_name)}" placeholder="عميل نقدي">${dl.html}</label>
          <label class="field"><span>هاتف العميل (واتساب)</span><input type="tel" name="customer_phone" value="${esc(j.phone || j.customer_phone)}" placeholder="09xxxxxxxx"></label>
          <label class="field"><span>الحالة</span><select name="status">${JOB_STATUS.map(s => `<option value="${s[0]}"${s[0] === j.status ? ' selected' : ''}>${s[1]}</option>`).join('')}</select></label>
          <label class="field"><span>الكمية</span><input type="number" name="qty" value="${j.qty}" min="0" step="any"></label>
          <label class="field"><span>السعر المتفق عليه (${cur()})</span><input type="number" name="price" value="${j.price || ''}" min="0" step="any"></label>
          <label class="field"><span>تاريخ الاستلام</span><input type="date" name="date" value="${j.date}"></label>
          <label class="field"><span>موعد التسليم</span><input type="date" name="due_date" value="${j.due_date || ''}"></label>
          <label class="field wide"><span>تفاصيل (المقاس، الورق، الألوان، التشطيب)</span><textarea name="details" rows="3">${esc(j.details)}</textarea></label>
        </div>
        ${j.invoice_no ? `<p class="hint" style="margin-top:10px">صدرت لهذا العمل الفاتورة <span class="num">${esc(j.invoice_no)}</span></p>` : ''}`,
      buttons: [
        { label: 'حفظ', cls: 'primary', main: true, act: async mm => { await save(mm); } },
        id && !j.invoice_id ? { label: 'حفظ وإصدار فاتورة', icon: 'invoice', act: async mm => { const jid = await save(mm); App.go('invoice-edit', { fromJob: jid }); } } : null,
        id ? { label: 'إبلاغ العميل بالجاهزية', icon: 'phone', act: mm => { const v = mm.values(); WA.jobReady({ phone: v.customer_phone, customer_name: v.customer_name || j.customer_name, title: v.title, no: j.no }); return false; } } : null,
        { spacer: true },
        id && isAdmin() ? { label: 'حذف', cls: 'danger', act: async () => {
          if (!(await confirmBox('حذف العمل «' + j.title + '» نهائياً؟', 'حذف', true))) return false;
          await api('jobs.remove', id); toast('تم حذف العمل'); if (done) done();
        } } : null
      ].filter(Boolean)
    });
    async function save(mm) {
      const v = mm.values();
      const c = dl.list.find(x => x.name === v.customer_name.trim());
      const jid = await api('jobs.save', Object.assign(v, { id, customer_id: c ? c.id : null }));
      toast('تم حفظ العمل');
      if (v.status === 'ready' && j.status !== 'ready') Jobs.offerNotify(jid);
      if (done) done();
      return jid;
    }
    return m;
  }
};

Pages.jobs = {
  title: 'الأعمال اليومية',
  async render(view, actions) {
    const state = { q: '' };
    actions.innerHTML = `<button class="btn accent" data-act="new">${icon('plus')}عمل جديد</button>`;
    on(actions, 'click', '[data-act=new]', () => Jobs.edit(null, load));
    view.innerHTML = `<div class="bar"><input type="search" class="search" placeholder="بحث بالوصف أو العميل أو الرقم" data-q>
        <span class="hint">العمود الأخير يعرض أحدث ما سُلِّم خلال آخر 30 يوماً. للأقدم استخدم البحث</span></div><div class="board" data-board></div>`;
    $('[data-q]', view).addEventListener('input', debounce(e => { state.q = e.target.value; load(); }));

    async function load() {
      const since = new Date(); since.setDate(since.getDate() - 30);
      const [openJobs, delivered] = await Promise.all([
        api('jobs.list', { status: 'open', q: state.q }),
        api('jobs.list', { status: 'delivered', q: state.q, from: iso(since), limit: 40 })
      ]);
      const all = openJobs.concat(delivered), t = today();
      $('[data-board]', view).innerHTML = JOB_STATUS.map((s, i) => {
        const list = all.filter(j => j.status === s[0]);
        return `<div class="lane ${s[0]}"><div class="lane-head">${s[1]}<span>${list.length}</span></div><div class="lane-body">
          ${list.map(j => `<div class="job" data-job="${j.id}">
              <span class="no">${esc(j.no)}</span>
              <h3>${esc(j.title)}</h3>
              <div class="cust">${esc(j.customer_name)}${j.price ? ' — ' + money(j.price) : ''}</div>
              <div class="meta">
                ${j.due_date && s[0] !== 'delivered' ? `<span class="${j.due_date < t ? 'late' : ''}">${j.due_date < t ? 'متأخر منذ ' : 'التسليم '}${fmtDate(j.due_date).slice(0, 5)}</span>` : ''}
                ${j.invoice_no ? `<span class="num">${esc(j.invoice_no)}</span>` : ''}
                <span class="move">
                  ${i > 0 ? `<button class="icon-btn" data-move="${JOB_STATUS[i - 1][0]}" title="إرجاع إلى: ${JOB_STATUS[i - 1][1]}">${icon('prev')}</button>` : ''}
                  ${i < JOB_STATUS.length - 1 ? `<button class="icon-btn" data-move="${JOB_STATUS[i + 1][0]}" title="نقل إلى: ${JOB_STATUS[i + 1][1]}">${icon('next')}</button>` : ''}
                </span>
              </div></div>`).join('') || '<div class="lane-empty">لا شيء هنا</div>'}
        </div></div>`;
      }).join('');
    }
    on(view, 'click', '.job', async (el, e) => {
      const id = Number(el.dataset.job), mv = e.target.closest('[data-move]');
      if (mv) {
        await attempt(() => api('jobs.setStatus', { id, status: mv.dataset.move }));
        await load();
        if (mv.dataset.move === 'ready') Jobs.offerNotify(id);
        return;
      }
      Jobs.edit(id, load);
    });
    await load();
  }
};
