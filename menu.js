/* menu.js — compact View menu (added 2026-12-14) [Claude]
   The other scripts keep adding their own View entries as before (dashboard.js, calls.js, rpnl.js,
   clientrep.js, clientview.js, schedules.js, analyzer.js …). This file runs last and regroups them:
   look-alike views share one View entry, and a sub-tab bar under the top bar switches between them.
   Nothing is removed: every panel stays reachable, and any entry not listed in GROUPS is kept as is.
   Accumulation & Exit moves from View to the Generate list (it is a one-stock report).
   A Back button returns to the previous view. To add a view to a group, add its panel id below. */
(function () {
  'use strict';
  if (window.JC_LEAN) {
    /* report window / client embed: no View menu changes; only hide the Generate entry whose panel is not loaded */
    document.addEventListener('DOMContentLoaded', function () { var o = document.querySelector('#rptSel option[value="deliv"]'); if (o && !window.JCDeliv) o.remove(); });
    return;
  }
  var $ = function (id) { return document.getElementById(id); };
  /* order = order in the View menu; label = View entry; ids = panels in the group (sub-tabs) */
  var GROUPS = [
    /* Step 2 (2026-12-14): Calls and Scheduled Reports live inside the Dashboard as sub-tabs.
       home = the tab the View entry opens; seps = a divider is drawn before these sub-tabs. */
    { key: 'dash', label: "📊 Joshi's Dashboard", ids: ['pDash', 'pCalls', 'pRecs', 'pRpnl', 'pSchedBoard'], prefix: 'pS_', home: 'pDash', seps: { pCalls: 1, pSchedBoard: 1 } },
    { key: 'rep', label: '📈 Stock Report', ids: ['pSummary', 'pIntraday', 'pSwing', 'pLong'] },
    { key: 'client', label: '📋 Client Reports', ids: ['pClient', 'pClientView'] },
    { key: 'up', label: 'Results Week', ids: ['pUpcoming'], single: true },
    { key: 'watch', label: '★ Watchlists', ids: ['pWatch'], single: true },
    { key: 'an', label: '🧮 Data Analyzer', ids: ['pAn'], single: true }
  ];
  var SHORT = {
    pDash: '📊 Dashboard',
    pSummary: '⚡ Quick Summary', pIntraday: 'Intraday', pSwing: 'Short Term', pLong: 'Long Term',
    pCalls: "🎯 Today's Calls", pRecs: '📒 Our Recommendations', pRpnl: '📊 Radar P&L',
    pClient: '📋 Morning / Closing', pClientView: '📄 Client Stock View', pSchedBoard: '🗓 Schedule Board',
    pDeliv: '📦 Accumulation & Exit'
  };
  var GEN_ONLY = { pDeliv: 1 }; /* opened from Generate, not listed in View */
  var store = {}, order = [], last = {}, hist = [], cur = null, busy = false, obs = null;

  function groupOf(id) {
    for (var i = 0; i < GROUPS.length; i++) { var g = GROUPS[i]; if (g.ids.indexOf(id) >= 0 || (g.prefix && id.indexOf(g.prefix) === 0)) return g; }
    return null;
  }
  function members(g) {
    var m = g.ids.filter(function (id) { return store[id]; });
    if (g.prefix) order.forEach(function (id) { if (id.indexOf(g.prefix) === 0 && m.indexOf(id) < 0) m.push(id); });
    return m;
  }
  function label(id) { return SHORT[id] || (store[id] ? store[id].textContent.trim() : id); }

  /* collect every View entry (also ones added later), then rebuild the select with one entry per group */
  function rebuild() {
    var sel = $('viewSel'); if (!sel || busy) return;
    busy = true; if (obs) obs.disconnect();
    try {
      [].slice.call(sel.querySelectorAll('option')).forEach(function (o) {
        if (!o.value || o.value.indexOf('g:') === 0) return;
        if (!store[o.value]) order.push(o.value);
        store[o.value] = o;
      });
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      var used = {};
      GROUPS.forEach(function (g) {
        var m = members(g); if (!m.length) return;
        m.forEach(function (id) { used[id] = 1; });
        if (g.single && m.length === 1) { var o0 = store[m[0]]; if (m[0] !== 'pUpcoming') o0.textContent = g.label; sel.appendChild(o0); return; }
        var o = document.createElement('option'); o.value = 'g:' + g.key; o.textContent = g.label + ' ▸'; sel.appendChild(o);
      });
      order.forEach(function (id) { if (!used[id] && !GEN_ONLY[id]) sel.appendChild(store[id]); });
      syncSel(cur || window.__curTab || 'pSummary');
    } finally {
      busy = false; if (obs) obs.observe(sel, { childList: true, subtree: true });
    }
  }
  function syncSel(id) {
    var sel = $('viewSel'); if (!sel) return;
    var g = groupOf(id), v = g && !(g.single && members(g).length === 1) ? 'g:' + g.key : id;
    if ([].some.call(sel.options, function (o) { return o.value === v; })) sel.value = v; else sel.selectedIndex = -1;
  }

  /* sub-tab bar + Back */
  function bar() {
    var b = $('jcSub'); if (b) return b;
    var st = document.createElement('style');
    st.textContent = '#jcSub{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 2px}#jcSub:empty{display:none}' +
      '#jcSub button{border:1px solid #c3cde6;background:linear-gradient(180deg,#fff,#eef2fb);color:var(--navy);border-radius:9px;padding:5px 12px;font-weight:800;font-size:12.5px;cursor:pointer;box-shadow:0 2px 0 #c3cde6}' +
      '#jcSub button:active{transform:translateY(1px);box-shadow:0 1px 0 #c3cde6}#jcSub button.on{background:linear-gradient(180deg,#24458f,#14306e);color:#fff;border-color:#14306e;box-shadow:0 2px 0 #0b1d47}' +
      '#jcSub .bk{background:#fff7e0;border-color:#e6c36a;box-shadow:0 2px 0 #e6c36a;color:#7a5200}#jcSub .sep{width:1px;height:20px;background:#dde3f0;margin:0 2px}' +
      'html.embed #jcSub,html.lean #jcSub{display:none}@media print{#jcSub{display:none}}';
    document.head.appendChild(st);
    b = document.createElement('div'); b.id = 'jcSub';
    var tb = document.querySelector('.topbar'); tb.parentNode.insertBefore(b, tb.nextSibling);
    b.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.classList.contains('bk')) { back(); return; }
      window.showTab(t.getAttribute('data-t'));
    });
    return b;
  }
  function paintSub(id) {
    var b = bar(), g = groupOf(id), h = '';
    if (hist.length) h += '<button class="bk" title="Back to the previous view">◀ Back</button>';
    var m = g ? members(g) : [];
    if (m.length > 1 || (!g && GEN_ONLY[id])) {
      if (h) h += '<span class="sep"></span>';
      (m.length > 1 ? m : [id]).forEach(function (x, i) { if (i && g && g.seps && g.seps[x]) h += '<span class="sep"></span>'; h += '<button data-t="' + x + '"' + (x === id ? ' class="on"' : '') + '>' + esc(label(x)) + '</button>'; });
    }
    b.innerHTML = h;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function back() {
    var id = hist.pop(); if (!id) return;
    go(id, true);
  }

  var base = null;
  function go(id, fromBack) {
    if (typeof id === 'string' && id.indexOf('g:') === 0) {
      var key = id.slice(2), g = GROUPS.filter(function (x) { return x.key === key; })[0];
      id = (g && g.home) || last[key] || (g ? members(g)[0] : null) || 'pSummary';
    }
    if (!fromBack && cur && cur !== id) { hist.push(cur); if (hist.length > 20) hist.shift(); }
    cur = id; var g2 = groupOf(id); if (g2) last[g2.key] = id;
    base(id);
    syncSel(id); paintSub(id);
  }
  function wrap() {
    if (typeof window.showTab !== 'function' || window.showTab.__jcm) return;
    var inner = window.showTab;
    /* if another script wrapped showTab after us, keep its wrapper and pass group ids through ours */
    base = function (id) { inner(id); };
    var w = function (id) { go(id, false); }; w.__jcm = 1; window.showTab = w;
  }

  /* Accumulation & Exit from the Generate list */
  function wrapGenerate() {
    var rs = $('rptSel'); if (!rs) return;
    var o = rs.querySelector('option[value="deliv"]');
    if (!window.JCDeliv) { if (o) o.remove(); return; }
    var orig = window.runSelected; if (typeof orig !== 'function' || orig.__jcm) return;
    var w = function () {
      if (rs.value === 'deliv') {
        var s = ($('symbolInput').value || '').trim().toUpperCase().replace(/^BSE:/, '');
        if (s) window.JCDeliv.run(s);
        window.showTab('pDeliv'); return;
      }
      return orig.apply(this, arguments);
    };
    w.__jcm = 1; window.runSelected = w;
  }

  function start() {
    var sel = $('viewSel'); if (!sel) return;
    wrap(); wrapGenerate();
    cur = window.__curTab || 'pSummary';
    obs = new MutationObserver(function () { if (!busy) setTimeout(rebuild, 0); });
    rebuild(); paintSub(cur);
    /* scripts that wrap showTab later (e.g. outlook.js) call through ours; re-check once in case one replaced it */
    setTimeout(function () { if (!window.showTab.__jcm) wrapOuter(window.showTab); }, 4000);
  }
  function wrapOuter(outer) {
    /* a later wrapper replaced ours: route group ids through it so their extras still run */
    var w = function (id) {
      if (typeof id === 'string' && id.indexOf('g:') === 0) { var key = id.slice(2), g = GROUPS.filter(function (x) { return x.key === key; })[0]; id = (g && g.home) || last[key] || (g ? members(g)[0] : 'pSummary'); }
      outer(id);
    };
    w.__jcm = 1; window.showTab = w;
  }
  /* exposed so schedules.js can still put today's ✓ / ✗ marks on the scheduled-report labels */
  window.JCMenu = { opt: function (id) { return store[id] || null; }, refresh: function () { paintSub(cur); }, rebuild: rebuild };

  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
