/* template.js — فاتورة المطبعة: ارفع صورة فاتورتك وحدّد أماكن الكتابة عليها بالسحب */
'use strict';

/** يقرأ ملف صورة ويصغّره إن كان كبيراً حتى تبقى قاعدة البيانات خفيفة */
function readImage(file, maxW) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('اختر ملف صورة (JPG أو PNG)'));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('تعذّرت قراءة الملف'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الملف ليس صورة صالحة'));
      img.onload = () => {
        const w = Math.min(img.naturalWidth, maxW || 1800), h = Math.round(img.naturalHeight * (w / img.naturalWidth));
        if (w === img.naturalWidth && fr.result.length < 1.4e6) return resolve({ data: fr.result, ratio: h / w });
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0, w, h);
        resolve({ data: cv.toDataURL('image/jpeg', 0.9), ratio: h / w });
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function pickImage(maxW) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
    inp.onchange = async () => resolve(inp.files[0] ? await attempt(() => readImage(inp.files[0], maxW)) : null);
    inp.click();
  });
}

Pages.template = {
  title: 'فاتورة المطبعة',
  async render(view, actions, p) {
    const list = await api('templates.list');
    let tpl = null, sel = null, dirty = false;
    if (list.length) tpl = await api('templates.get', p.id || (list.find(t => t.is_default) || list[0]).id);

    async function addNew() {
      const img = await pickImage();
      if (!img) return;
      const fields = {};
      // نبدأ بالحقول الأساسية مفعّلة في أماكن تقريبية؛ المستخدم يسحبها لمكانها
      ['customer_name', 'date', 'col_desc', 'col_qty', 'col_price', 'col_total', 'total', 'words'].forEach(k => { fields[k] = Object.assign({ on: true, size: 11 }, tplField(k).def); });
      const id = await attempt(() => api('templates.save', { name: 'فاتورة المطبعة' + (list.length ? ' ' + (list.length + 1) : ''), image: img.data, ratio: img.ratio, rows: 12, fields }));
      if (id) { toast('أُضيفت الفاتورة. اسحب الحقول إلى أماكنها ثم احفظ'); App.go('template', { id }); }
    }

    if (!tpl) {
      actions.innerHTML = '';
      view.innerHTML = `<div class="panel"><div class="empty" style="padding:56px 20px">
        <b>استخدم فاتورة مطبعتك كما هي</b>
        ارفع صورة الفاتورة الفارغة (سكانر أو تصميم)، ثم حدّد بالسحب أين يُكتب اسم العميل والتاريخ والبنود والإجمالي.<br>
        بعدها تُطبع كل فواتيرك على شكل فاتورتك، أو مباشرةً على ورق الفواتير المطبوع مسبقاً.
        <br><button class="btn accent" data-act="add">${icon('plus')}رفع صورة الفاتورة</button></div></div>`;
      on(view, 'click', '[data-act=add]', addNew);
      return;
    }

    const F = tpl.fields;
    const ratio = tpl.page === 'A5' ? 210 / 148 : 297 / 210;
    actions.innerHTML = `
      ${list.length > 1 ? `<select data-switch>${list.map(t => `<option value="${t.id}"${t.id === tpl.id ? ' selected' : ''}>${esc(t.name)}${t.is_default ? ' (المعتمدة)' : ''}</option>`).join('')}</select>` : ''}
      <button class="btn" data-act="add">${icon('plus')}فاتورة أخرى</button>
      <button class="btn" data-act="preview">${icon('print')}معاينة الطباعة</button>
      <button class="btn accent" data-act="save">${icon('check')}حفظ</button>`;

    view.innerHTML = `<div class="designer">
      <div class="side">
        <div class="panel"><div class="panel-body" style="display:grid;gap:10px">
          <label class="field"><span>اسم الفاتورة</span><input type="text" data-name value="${esc(tpl.name)}"></label>
          <div class="form-grid">
            <label class="field"><span>مقاس الورق</span><select data-page><option${tpl.page === 'A4' ? ' selected' : ''}>A4</option><option${tpl.page === 'A5' ? ' selected' : ''}>A5</option></select></label>
            <label class="field"><span>عدد سطور البنود</span><input type="number" data-rows min="1" max="40" value="${tpl.rows}"></label>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="btn sm" data-act="image">تغيير الصورة</button>
            ${tpl.is_default ? '<span class="chip good">المعتمدة في الطباعة</span>' : '<button class="btn sm" data-act="default">اعتمادها في الطباعة</button>'}
            <button class="btn sm danger" data-act="del">حذف</button>
          </div>
        </div></div>
        <div class="panel"><div class="panel-head"><h2>الحقول</h2></div><div class="flist" data-flist></div></div>
        <div class="panel" data-props hidden></div>
        <p class="hint">فعّل الحقل ثم اسحبه إلى مكانه على الفاتورة، واسحب الزاوية البرتقالية لتغيير حجمه. الأسهم في لوحة المفاتيح تحرّكه بدقة.</p>
      </div>
      <div class="canvas-wrap"><div class="sheet-edit" data-canvas style="aspect-ratio:1/${ratio}" tabindex="0"></div></div>
    </div>`;
    const canvas = $('[data-canvas]', view);
    const sample = Print.sampleInvoice();
    const touch = () => { dirty = true; };

    function drawList() {
      $('[data-flist]', view).innerHTML = TPL_FIELDS.map(d => `<label class="${sel === d.key ? 'sel' : ''}" data-key="${d.key}">
        <input type="checkbox" ${F[d.key] && F[d.key].on ? 'checked' : ''}>${d.label}</label>`).join('');
    }
    function drawProps() {
      const box = $('[data-props]', view), f = sel && F[sel], d = sel && tplField(sel);
      box.hidden = !(f && f.on);
      if (box.hidden) return;
      const al = f.align || 'right';
      box.innerHTML = `<div class="panel-head"><h2>${d.label}</h2></div><div class="panel-body" style="display:grid;gap:10px">
        <div class="form-grid">
          <label class="field"><span>حجم الخط</span><input type="number" data-prop="size" min="5" max="40" step="0.5" value="${f.size || 11}"></label>
          <label class="field"><span>لون الخط</span><input type="color" data-prop="color" value="${f.color || '#111111'}" style="height:36px;width:100%;padding:2px;border:1px solid var(--line);border-radius:6px;background:#fff"></label>
        </div>
        <div class="seg" data-align><button data-a="right" class="${al === 'right' ? 'on' : ''}">يمين</button><button data-a="center" class="${al === 'center' ? 'on' : ''}">وسط</button><button data-a="left" class="${al === 'left' ? 'on' : ''}">يسار</button></div>
        <label class="check"><input type="checkbox" data-prop="bold" ${f.bold ? 'checked' : ''}>خط عريض</label>
        ${d.col ? '' : `<label class="check"><input type="checkbox" data-prop="wrap" ${f.wrap ? 'checked' : ''}>السماح بأكثر من سطر</label>`}
        ${sel === 'customer_tax_id' || sel === 'date' ? `<label class="field"><span>${sel === 'date' ? 'خانات التاريخ (3 = يوم/شهر/سنة منفصلة)' : 'عدد الخانات (رقم في كل خانة)'}</span><input type="number" data-prop="cells" min="0" max="20" value="${f.cells || 0}"></label>` : ''}
      </div>`;
    }
    function drawCanvas() {
      const rows = Math.max(1, tpl.rows);
      canvas.innerHTML = Print.templateSheets(tpl, sample, true) + TPL_FIELDS.filter(d => F[d.key] && F[d.key].on).map(d => {
        const f = F[d.key];
        let lines = '';
        if (d.col) for (let i = 1; i < rows; i++) lines += `<i class="rowline" style="top:${(i / rows) * 100}%"></i>`;
        return `<div class="fbox${sel === d.key ? ' sel' : ''}" data-key="${d.key}" style="left:${f.x}%;top:${f.y}%;width:${f.w}%;height:${f.h}%">${lines}<span class="tag">${d.label}</span><span class="grip"></span></div>`;
      }).join('');
    }
    const drawAll = () => { drawList(); drawProps(); drawCanvas(); };

    /* تفعيل الحقول واختيارها */
    on(view, 'change', '[data-flist] input', el => {
      const key = el.closest('label').dataset.key;
      F[key] = F[key] || Object.assign({ size: 11 }, tplField(key).def);
      F[key].on = el.checked;
      sel = el.checked ? key : null;
      touch(); drawAll();
    });
    on(view, 'click', '[data-flist] label', (el, e) => {
      if (e.target.tagName === 'INPUT') return;
      e.preventDefault();
      if (F[el.dataset.key] && F[el.dataset.key].on) { sel = el.dataset.key; drawAll(); }
    });

    /* خصائص الحقل المحدد */
    on(view, 'input', '[data-prop]', el => {
      const f = F[sel], k = el.dataset.prop;
      if (el.type === 'checkbox') f[k] = el.checked;
      else if (k === 'color') f[k] = el.value;
      else f[k] = Number(el.value) || 0;
      touch(); drawCanvas();
    });
    on(view, 'click', '[data-align] button', el => { F[sel].align = el.dataset.a; touch(); drawProps(); drawCanvas(); });
    on(view, 'input', '[data-rows]', el => { tpl.rows = Math.min(40, Math.max(1, parseInt(el.value, 10) || 1)); touch(); drawCanvas(); });
    on(view, 'input', '[data-name]', el => { tpl.name = el.value; touch(); });
    on(view, 'change', '[data-page]', async el => { tpl.page = el.value; await save(true); App.go('template', { id: tpl.id }); });

    /* السحب وتغيير الحجم */
    canvas.addEventListener('pointerdown', e => {
      const box = e.target.closest('.fbox');
      if (!box) { if (sel) { sel = null; drawAll(); } return; }
      e.preventDefault();
      canvas.focus();
      const key = box.dataset.key, f = F[key], resize = e.target.classList.contains('grip');
      if (sel !== key) { sel = key; drawList(); drawProps(); $$('.fbox', canvas).forEach(b => b.classList.toggle('sel', b === box)); }
      const rect = canvas.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, o = { x: f.x, y: f.y, w: f.w, h: f.h };
      const r1 = v => Math.round(v * 10) / 10;
      function move(ev) {
        const dx = ((ev.clientX - sx) / rect.width) * 100, dy = ((ev.clientY - sy) / rect.height) * 100;
        if (resize) { f.w = r1(Math.min(100 - o.x, Math.max(1.5, o.w + dx))); f.h = r1(Math.min(100 - o.y, Math.max(1, o.h + dy))); }
        else { f.x = r1(Math.min(100 - o.w, Math.max(0, o.x + dx))); f.y = r1(Math.min(100 - o.h, Math.max(0, o.y + dy))); }
        box.style.cssText = `left:${f.x}%;top:${f.y}%;width:${f.w}%;height:${f.h}%`;
      }
      function up() {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        touch(); drawCanvas();
      }
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    canvas.addEventListener('keydown', e => {
      const f = sel && F[sel];
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!f || !d) return;
      e.preventDefault();
      const step = e.shiftKey ? 1 : 0.1;
      f.x = Math.round(Math.min(100 - f.w, Math.max(0, f.x + d[0] * step)) * 10) / 10;
      f.y = Math.round(Math.min(100 - f.h, Math.max(0, f.y + d[1] * step)) * 10) / 10;
      touch(); drawCanvas();
    });

    async function save(silent) {
      const id = await attempt(() => api('templates.save', { id: tpl.id, name: tpl.name, page: tpl.page, rows: tpl.rows, fields: F }));
      if (id) { dirty = false; if (!silent) toast('تم حفظ فاتورة المطبعة'); }
      return id;
    }
    on(actions, 'change', '[data-switch]', el => App.go('template', { id: Number(el.value) }));
    on(actions, 'click', '[data-act]', el => {
      const a = el.dataset.act;
      if (a === 'add') addNew();
      if (a === 'save') save();
      if (a === 'preview') Print.invoice(sample, { template: tpl });
    });
    on(view, 'click', '[data-act]', async el => {
      const a = el.dataset.act;
      if (a === 'image') {
        const img = await pickImage();
        if (!img) return;
        tpl.image = img.data;
        await attempt(() => api('templates.save', { id: tpl.id, name: tpl.name, page: tpl.page, rows: tpl.rows, fields: F, image: img.data, ratio: img.ratio }));
        drawCanvas(); toast('تم تغيير الصورة');
      }
      if (a === 'default') { if (!(await save(true))) return; await api('templates.setDefault', tpl.id); toast('اعتُمدت هذه الفاتورة في الطباعة'); App.go('template', { id: tpl.id }); }
      if (a === 'del') {
        if (!(await confirmBox('حذف «' + tpl.name + '»؟ الفواتير المسجلة لا تتأثر.', 'حذف', true))) return;
        await attempt(() => api('templates.remove', tpl.id));
        const rest = await api('templates.list');
        if (tpl.is_default && rest.length) await api('templates.setDefault', rest[0].id);
        dirty = false; toast('تم الحذف'); App.go('template');
      }
    });
    drawAll();
    App.leaveGuard = async () => !dirty || confirmBox('لم تُحفظ تعديلات فاتورة المطبعة. الخروج بدون حفظ؟', 'خروج بدون حفظ', true);
  }
};
