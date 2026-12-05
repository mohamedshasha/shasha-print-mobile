/* mobile.js — سلوك الهاتف: الشريط السفلي، القائمة المنزلقة، زر الرجوع، تصغير معاينة الطباعة */
'use strict';
(function () {
  const small = () => window.matchMedia('(max-width: 900px)').matches;
  const TABS = [
    ['dashboard', 'الرئيسية', 'home'],
    ['jobs', 'الأعمال', 'jobs'],
    ['invoices', 'الفواتير', 'invoice'],
    ['customers', 'العملاء', 'users']
  ];
  // على الهاتف يبدأ محرر الفاتورة بنموذج الإدخال (الكتابة على صورة الفاتورة تبقى متاحة بزر)
  try { if (small() && !localStorage.getItem('invMode')) localStorage.setItem('invMode', 'form'); } catch (_) {}

  const openDrawer = () => document.body.classList.add('drawer');
  const closeDrawer = () => document.body.classList.remove('drawer');

  function syncTabs() {
    const bar = $('#tabbar');
    if (!bar) return;
    const active = (Pages[App.page] && Pages[App.page].nav) || App.page;
    const inTabs = TABS.some(t => t[0] === active);
    $$('[data-tab]', bar).forEach(b => b.classList.toggle('on', b.dataset.tab === active || (b.dataset.tab === 'more' && !inTabs)));
  }

  /* ---------- زر الرجوع في الهاتف: يغلق النافذة المفتوحة، ثم يعود للرئيسية، ثم يخرج ---------- */
  function arm() { if (!history.state || !history.state.shasha) history.pushState({ shasha: 1 }, ''); }
  window.addEventListener('popstate', async () => {
    if (!App.user) return;
    if (document.body.classList.contains('drawer')) { closeDrawer(); return arm(); }
    if (!$('#gresults').hidden) { Search.close(); return arm(); }
    // نافذة فوق معاينة الطباعة (مثل نافذة الإرسال) تُغلق أولاً، ثم المعاينة، ثم ما تحتها
    const top = $('#modals').lastElementChild;
    const printOpen = !$('#print-layer').hidden;
    if (top && (!printOpen || Number(getComputedStyle(top).zIndex) > 70)) {
      const x = top.querySelector('[data-close]');
      if (x) x.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return arm();
    }
    if (printOpen) { const c = $('#print-layer [data-pa=close]'); if (c) c.click(); return arm(); }
    if (top) { const x = top.querySelector('[data-close]'); if (x) x.click(); return arm(); }
    if (App.page !== 'dashboard') { await App.go('dashboard'); return arm(); }
    // على الرئيسية: الرجوع التالي يغلق البرنامج
  });

  /* ---------- تصغير صفحات المعاينة لعرض الشاشة ---------- */
  function fitSheets() {
    const layer = $('#print-layer');
    if (!layer || layer.hidden) return;
    const scroll = $('.print-scroll', layer);
    if (!scroll) return;
    $$('.sheet', scroll).forEach(s => {
      s.style.zoom = '';
      if (!small()) return;
      const avail = scroll.clientWidth - 16, w = s.offsetWidth;
      if (w > avail) s.style.zoom = (avail / w).toFixed(3);
    });
  }

  /* ---------- الجداول بطاقات: عنوان كل عمود يُنسخ إلى خاناته ---------- */
  function cardify() {
    if (!small()) return;
    for (const tb of $$('table.grid')) {
      const hr = tb.tHead && tb.tHead.rows[0];
      if (!hr) continue;
      const heads = [];
      for (const th of hr.cells) for (let k = 0; k < (th.colSpan || 1); k++) heads.push(k ? '' : th.textContent.trim());
      tb.classList.add('cards');
      for (const sec of [...tb.tBodies, tb.tFoot].filter(Boolean)) {
        for (const tr of sec.rows) {
          let i = 0;
          for (const td of tr.cells) {
            if (td.dataset.label == null) {
              if (td.colSpan > 1 || tr.cells.length === 1) { td.dataset.label = ''; td.classList.add('full'); }
              else td.dataset.label = heads[i] || '';
            }
            i += td.colSpan || 1;
          }
        }
      }
    }
  }
  let cardQueued = false;
  const queueCards = () => { if (!cardQueued) { cardQueued = true; requestAnimationFrame(() => { cardQueued = false; cardify(); }); } };

  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(queueCards).observe(document.body, { childList: true, subtree: true });
    $('#head').insertAdjacentHTML('afterbegin', `<button class="icon-btn" id="menuBtn" title="القائمة" aria-label="القائمة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>`);
    $('#shell').insertAdjacentHTML('afterend', `<div id="drawerShade"></div><nav id="tabbar">${TABS.map(t => `<button data-tab="${t[0]}">${icon(t[2])}<span>${t[1]}</span></button>`).join('')}<button data-tab="more"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg><span>المزيد</span></button></nav>`);
    $('#menuBtn').addEventListener('click', openDrawer);
    $('#drawerShade').addEventListener('click', closeDrawer);
    $('#tabbar').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      if (b.dataset.tab === 'more') return openDrawer();
      App.go(b.dataset.tab);
    });
    $('#nav').addEventListener('click', e => { if (e.target.closest('[data-go]')) closeDrawer(); });
    $('#logoutBtn').addEventListener('click', closeDrawer);

    const input = $('#gsearch input');
    if (input && small()) input.placeholder = 'بحث: عميل، فاتورة، عمل، مبلغ…';

    // كل انتقال: إغلاق القائمة وتحديث الشريط السفلي
    const go = App.go;
    App.go = async function (...a) {
      closeDrawer();
      const r = await go.apply(this, a);
      syncTabs();
      arm();
      if (small()) { const v = $('#view'); if (v) v.scrollTop = 0; }
      return r;
    };

    new MutationObserver(() => requestAnimationFrame(fitSheets)).observe($('#print-layer'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('resize', fitSheets);
  });

  /* ---------- العمل دون إنترنت ---------- */
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && !window.SHASHA_TEST && !native) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
