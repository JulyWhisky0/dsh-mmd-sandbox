/* ui-ledger —— SBK 3.0 多页签账本面板（背包物品 / 人物关系网 / 任务与事件日志）。
   公开：SBK.ui.ledger(opts) → { el, setItems, setRelations, setQuests, tab }。
   依赖 core.js 与 ui.js；可选 ui-feedback.js。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-ledger.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-ledger')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-ledger: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop;
  var CSS_ID = 'sbk-ldg-css';
  var CSS = [
    '.sbk-ldg{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-ldg__tabs{display:flex;gap:5px}',
    '.sbk-ldg__tab{appearance:none;-webkit-appearance:none;flex:1 1 0;padding:6px 4px;border-radius:9px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.04));' +
      'color:var(--chat-text-muted);font:600 12px/1.3 inherit;cursor:pointer}',
    '.sbk-ldg__tab--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-ldg__item{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:9px 11px;border-radius:11px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.045))}',
    '.sbk-ldg__txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
    '.sbk-ldg__nm{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:var(--chat-text)}',
    '.sbk-ldg__ds{font-size:11.5px;line-height:1.5;color:var(--chat-text-muted)}',
    '.sbk-ldg__qty{padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:700;font-variant-numeric:tabular-nums;' +
      'background:color-mix(in srgb,var(--chat-accent) 16%,transparent);color:var(--chat-accent)}',
    '.sbk-ldg__st{padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:600;white-space:nowrap}',
    '.sbk-ldg__st--active{background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent)}',
    '.sbk-ldg__st--done{background:rgba(74,222,128,.16);color:var(--sbk-sp,#4ade80)}',
    '.sbk-ldg__st--fail{background:rgba(248,113,113,.16);color:var(--sbk-hp,#f87171)}',
    '.sbk-ldg__rel{display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:11px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.045))}',
    '.sbk-ldg__relh{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-ldg__empty{text-align:center;padding:18px 8px;font-size:12px;color:var(--chat-text-muted)}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function ledger(opts) {
    css();
    var o = opts || {};
    var items = Array.isArray(o.items) ? o.items.slice() : [];
    var relations = Array.isArray(o.relations) ? o.relations.slice() : [];
    var quests = Array.isArray(o.quests) ? o.quests.slice() : [];
    var activeTab = o.defaultTab || (items.length ? 'items' : (relations.length ? 'relations' : 'quests'));

    var box = h('div', { 'class': 'sbk-ldg' });
    var tabsEl = h('div', { 'class': 'sbk-ldg__tabs' });
    var bodyEl = h('div', { 'class': 'sbk-col' });
    box.appendChild(tabsEl);
    box.appendChild(bodyEl);

    function useItem(it) {
      var text = it.useText || ('\u4f7f\u7528\u7269\u54c1\u300c' + it.name + '\u300d');
      try {
        if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.set) {
          SBK.sdk.input.set(String(text));
          if (SBK.ui && SBK.ui.toast) SBK.ui.toast('\u5df2\u586b\u5165\uff1a' + text, { tone: 'info', duration: 1500 });
        }
      } catch (e) {}
    }

    function draw() {
      var tabDefs = [
        ['items', (o.itemsLabel || '\u80cc\u5305') + (items.length ? ' (' + items.length + ')' : '')],
        ['relations', (o.relationsLabel || '\u5173\u7cfb') + (relations.length ? ' (' + relations.length + ')' : '')],
        ['quests', (o.questsLabel || '\u4efb\u52a1') + (quests.length ? ' (' + quests.length + ')' : '')]
      ];
      while (tabsEl.firstChild) tabsEl.removeChild(tabsEl.firstChild);
      tabDefs.forEach(function (t) {
        tabsEl.appendChild(h('button', {
          type: 'button', 'class': 'sbk-ldg__tab' + (activeTab === t[0] ? ' sbk-ldg__tab--on' : ''),
          onclick: function (e) { stop(e); activeTab = t[0]; draw(); }
        }, t[1]));
      });

      while (bodyEl.firstChild) bodyEl.removeChild(bodyEl.firstChild);
      if (activeTab === 'items') {
        if (!items.length) { bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__empty' }, '\u80cc\u5305\u7a7a\u7a7a\u5982\u4e5f')); return; }
        items.forEach(function (it) {
          var left = h('div', { 'class': 'sbk-ldg__txt' }, [
            h('div', { 'class': 'sbk-ldg__nm' }, [
              h('span', null, String(it.name || '')),
              it.qty !== undefined ? h('span', { 'class': 'sbk-ldg__qty' }, '\u00d7' + it.qty) : null
            ].filter(Boolean)),
            it.desc ? h('div', { 'class': 'sbk-ldg__ds' }, String(it.desc)) : null
          ].filter(Boolean));
          var right = it.usable !== false
            ? h('button', { type: 'button', 'class': 'sbk-btn', onclick: function (e) { stop(e); useItem(it); } }, String(it.actionLabel || '\u4f7f\u7528'))
            : null;
          bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__item' }, [left, right].filter(Boolean)));
        });
        return;
      }
      if (activeTab === 'relations') {
        if (!relations.length) { bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__empty' }, '\u6682\u65e0\u4eba\u7269\u5173\u7cfb\u8bb0\u5f55')); return; }
        relations.forEach(function (r) {
          var v = Number(r.value) || 0, mx = Number(r.max) || 100;
          var pct = Math.max(0, Math.min(100, v / mx * 100));
          bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__rel' }, [
            h('div', { 'class': 'sbk-ldg__relh' }, [
              h('span', { 'class': 'sbk-ldg__nm' }, String(r.name || '')),
              h('span', { 'class': 'sbk-ldg__qty' }, (r.stage ? r.stage + ' \u00b7 ' : '') + v + '/' + mx)
            ]),
            h('div', { 'class': 'sbk-bar sbk-bar--love' }, [h('div', { 'class': 'sbk-bar__fill', style: 'width:' + pct.toFixed(1) + '%' })]),
            r.note ? h('div', { 'class': 'sbk-ldg__ds' }, String(r.note)) : null
          ].filter(Boolean)));
        });
        return;
      }
      if (!quests.length) { bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__empty' }, '\u6682\u65e0\u8fdb\u884c\u4e2d\u7684\u4efb\u52a1\u6216\u4e8b\u4ef6')); return; }
      quests.forEach(function (q) {
        var st = q.status === 'done' ? 'done' : (q.status === 'fail' ? 'fail' : 'active');
        var stLabel = st === 'done' ? '\u5df2\u5b8c\u6210' : (st === 'fail' ? '\u5df2\u5931\u8d25' : '\u8fdb\u884c\u4e2d');
        bodyEl.appendChild(h('div', { 'class': 'sbk-ldg__item' }, [
          h('div', { 'class': 'sbk-ldg__txt' }, [
            h('div', { 'class': 'sbk-ldg__nm' }, String(q.title || q.name || '')),
            q.desc ? h('div', { 'class': 'sbk-ldg__ds' }, String(q.desc)) : null
          ].filter(Boolean)),
          h('span', { 'class': 'sbk-ldg__st sbk-ldg__st--' + st }, stLabel)
        ]));
      });
    }

    draw();
    return {
      el: function () { return box; },
      tab: function (t) { if (t === 'items' || t === 'relations' || t === 'quests') { activeTab = t; draw(); } return activeTab; },
      setItems: function (next) { items = Array.isArray(next) ? next.slice() : []; draw(); },
      setRelations: function (next) { relations = Array.isArray(next) ? next.slice() : []; draw(); },
      setQuests: function (next) { quests = Array.isArray(next) ? next.slice() : []; draw(); }
    };
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.ledger = ledger;
  SBK.log('ui-ledger 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
