/* ui-dock —— 侧边图标导轨 + 两种呈现面（drawer / bubble）+ 可选 ui-nav。
   公开：SBK.ui.dock(opts) → { el, tabs, open, close, entries, setTabs, addTab, removeTab, hasRole, count, destroy }。
   依赖 ui.js；ui-icon / ui-fan / ui-nav 可选，缺失时降级。
   坑：页签表是共享单例，构造参数 / setTabs / entries / addTab 都必须过 settings 唯一性去重。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-dock.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-dock')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-dock: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h;
  var injectCss = kit.injectCss, childById = kit.childById, defer = kit.defer;
  var armStop = kit.armStop, slotOf = kit.slotOf, stop = kit.stop, clamp = kit.clamp;
  var viewRect = kit.viewRect;


  function iconNode(name) {
    if (SBK.ui && typeof SBK.ui.icon === 'function') return SBK.ui.icon(name);

    SBK.warn('ui.dock: ui-icon.js missing, falling back to a text glyph');
    return h('span', { 'class': 'sbk-ico' }, '\u2699');
  }
  function iconNames() {
    return (SBK.ui && typeof SBK.ui.icons === 'function') ? SBK.ui.icons() : [];
  }

  var DOCK_ID = 'sbk-dock-css';
  /* 几何一律 px：--rpx 固定 0.5px，46rpx 只有 23px，低于 44px 可点区，页签会细成竖线。 */
  var DOCK_CSS = [
    '.sbk-dk{position:fixed;top:44%;z-index:var(--sbk-z-panel,3520);pointer-events:none;' +
      'display:flex;flex-direction:column;gap:6px;font-size:13px;line-height:1.15}',
    '.sbk-dk--r{right:0;align-items:flex-end}.sbk-dk--l{left:0;align-items:flex-start}.sbk-dk *{box-sizing:border-box}',
    '.sbk-dk__tab{position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:40px;padding:0;' +
      'border:1px solid var(--sbk-line,var(--chat-border));background:color-mix(in srgb,var(--chat-surface) 84%,transparent);' +
      'color:var(--chat-text-muted);opacity:.88;backdrop-filter:blur(16px) saturate(130%);' +
      'box-shadow:0 6px 18px rgba(0,0,0,.22),inset 0 1px 0 color-mix(in srgb,var(--chat-text) 14%,transparent);' +
      'pointer-events:auto;cursor:pointer;appearance:none;font-family:inherit;-webkit-tap-highlight-color:transparent;' +
      'transition:transform .18s ease,opacity .16s ease,color .16s ease,border-color .16s ease,background .16s ease}',
    '.sbk-dk--r .sbk-dk__tab{border-right:0;border-radius:12px 0 0 12px}.sbk-dk--l .sbk-dk__tab{border-left:0;border-radius:0 12px 12px 0}',
    '.sbk-dk__tab:hover{opacity:1;color:var(--chat-text);border-color:var(--chat-accent)}',
    '.sbk-dk--r .sbk-dk__tab:hover{transform:translateX(-2px)}.sbk-dk--l .sbk-dk__tab:hover{transform:translateX(2px)}',
    '.sbk-dk__tab--on{opacity:1;color:var(--chat-accent);border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 14%,var(--chat-surface))}',
    '.sbk-dk__tab:focus-visible{outline:2px solid var(--chat-accent);outline-offset:2px}',
    '.sbk-dk__bdg{position:absolute;top:3px;right:3px;min-width:14px;height:14px;padding:0 3px;' +
      'border-radius:999px;background:var(--sbk-danger,#ef4444);color:#fff;font-size:9px;font-weight:700;' +
      'display:inline-flex;align-items:center;justify-content:center;pointer-events:none;line-height:1}',
    '.sbk-dk__bdg--dot{min-width:8px;width:8px;height:8px;padding:0}',
    '@media (max-width:560px),(pointer:coarse) and (max-width:760px){' +
      '.sbk-dk{top:auto;bottom:112px;gap:6px}.sbk-dk__tab{width:40px;height:42px;opacity:.92}' +
      '.sbk-dk__tab .sbk-ico{width:19px;height:19px}}',
    '@media (orientation:landscape) and (max-height:520px){.sbk-dk{top:36%}}',
    '@media (prefers-reduced-motion:reduce){.sbk-dk__tab{transition:none}}'
  ].join('');

  function dockCss() {
    var head = d.head || d.documentElement, el = head && childById(head, DOCK_ID);
    if (!head) return null;
    if (!el) { el = d.createElement('style'); el.id = DOCK_ID; head.appendChild(el); }
    if (el.textContent !== DOCK_CSS) el.textContent = DOCK_CSS;
    return el;
  }


  function fanPlace(nodes, tabRect, side) {
    if (SBK.ui && SBK.ui.fan && typeof SBK.ui.fan.place === 'function') {
      return SBK.ui.fan.place(nodes, tabRect, side);
    }

    SBK.warn('ui.dock: ui-fan.js missing, falling back to a plain vertical column');
    var n = nodes.length, cy = tabRect.top + tabRect.height / 2;
    for (var i = 0; i < n; i++) {
      var el = nodes[i];
      el.style.position = 'fixed';
      el.style.left = Math.max(6, tabRect.left - 130) + 'px';
      el.style.top = (cy + (i - (n - 1) / 2) * 48 - 22) + 'px';
    }
  }

  var dockApi = null;
  function dock(a, b) {
    var pre = a && a.nodeType === 1 ? a : null;
    var o = (pre ? b : a) || {};
    /* 导轨共享：重复 dock() 必须合并页签，不能直接返回旧实例丢掉调用方 tabs。 */
    if (dockApi) {
      var add = (o.tabs && o.tabs.length) ? o.tabs
        : ((o.icon || o.panes || o.entries || o.onSelect) ? [o] : []);
      for (var ai = 0; ai < add.length; ai++) dockApi.addTab(add[ai]);
      return dockApi;
    }

    var side = o.side === 'left' ? 'left' : 'right';
    var id = String(o.id || 'sbk-dock');
    var wrap = null, built = false;
    var specs = [], tabs = [];
    /* tabs 是页签唯一真源；只有 o 带页签定义字段时才播种，否则空轨等 addTab。 */
    var seed = (o.icon || o.panes || o.entries || o.onSelect || o.surface) ? [{
      icon: o.icon || 'gear', label: o.label || '\u8bbe\u7f6e', role: o.role,
      surface: o.surface, panes: o.panes, entries: o.entries, onSelect: o.onSelect,
      active: o.active, width: o.width
    }] : [];

    var rawTabs = dedupe((o.tabs && o.tabs.length) ? o.tabs.slice() : seed);


    function normTabs(raw) {
      return raw.filter(function (t) { return t; }).map(function (t) {
        var panes = (t.panes || []).filter(function (p) { return p; });
        var entries = (t.entries || []).filter(function (e) { return e; });
        var surf = t.surface === 'bubble' ? 'bubble' : (t.surface === 'drawer' ? 'drawer' : null);
        /* entries 只有 1 项时降级为直达 action，不铺扇形；≥2 项才 fan。 */
        if (entries.length === 1 && !panes.length) {
          var only = entries[0];
          return { icon: t.icon, label: t.label || only.label, kind: 'action', role: t.role,
                   onSelect: only.onSelect, active: only.active || t.active, raw: t };
        }
        if (entries.length > 1) {
          return { icon: t.icon, label: t.label, kind: 'fan', entries: entries,
                   role: t.role, active: t.active, raw: t };
        }
        if (panes.length) {
          return { icon: t.icon, label: t.label, kind: surf || 'drawer', panes: panes,
                   role: t.role, width: t.width, active: t.active, raw: t };
        }
        return { icon: t.icon, label: t.label, kind: 'action', role: t.role,
                 onSelect: t.onSelect, active: t.active, raw: t };
      });
    }

    /* role:'settings' 全局唯一；drawer / bubble 页签都可以有多枚。 */
    function hasRole(r) {
      for (var i = 0; i < rawTabs.length; i++) if (rawTabs[i] && rawTabs[i].role === r) return i;
      return -1;
    }
    /* settings 去重必须在所有写 rawTabs 的入口执行：构造参数、setTabs、entries、addTab。 */
    function dedupe(list) {
      var out = [], seen = false, i, t;
      for (i = 0; i < (list || []).length; i++) {
        t = list[i];
        if (!t) continue;
        if (t.role === 'settings') {
          if (seen) { SBK.warn('ui.dock: duplicate settings tab dropped'); continue; }
          seen = true;
        }
        out.push(t);
      }
      return out;
    }
    function addTab(spec) {
      if (!spec) return null;
      if (spec.role === 'settings' && hasRole('settings') >= 0) {
        SBK.warn('ui.dock: duplicate settings tab ignored');
        return null;
      }
      rawTabs.push(spec);
      if (built) { built = false; build(); }
      return dockApi;
    }
    function removeTab(sel) {
      var i = typeof sel === 'number' ? sel : hasRole(String(sel));
      if (i < 0 || i >= rawTabs.length) return dockApi;
      var st = tabs[i];
      if (st && st.sf && typeof st.sf.destroy === 'function') { try { st.sf.destroy(); } catch (e) {} }
      rawTabs.splice(i, 1);
      if (built) { built = false; build(); }
      return dockApi;
    }

    /* 呈现面懒建：装载期建面会把主题读档（save.get 可能同步抛）牵进启动路径。 */
    function surfaceOf(st) {
      if (st.sf) return st.sf;

      var content = function () {
        var mk = SBK.ui && SBK.ui.nav;
        if (typeof mk !== 'function') {
          SBK.warn('ui.dock: ui-nav.js missing, rendering the first pane only');
          var c = st.panes[0] && st.panes[0].content;
          if (typeof c === 'function') { try { c = c(); } catch (e) { c = null; } }
          return c && c.nodeType ? c : h('div', { 'class': 'sbk-pane' });
        }
        st.nav = mk(st.panes, {});
        return st.nav.el();
      };
      if (st.kind === 'bubble') {
        if (!SBK.ui || typeof SBK.ui.bubble !== 'function') {
          SBK.warn('ui.dock: surface=bubble needs ui-bubble.js, falling back to drawer');
          st.kind = 'drawer';
        } else {
          st.sf = SBK.ui.bubble({
            id: id + '-bb-' + st.i, side: side, title: st.label,
            anchor: function () { return st.btn; }, content: content, width: st.width,
            onClose: function () { mark(); }
          });
          return st.sf;
        }
      }
      var mk = SBK.ui && SBK.ui.panel;
      if (typeof mk !== 'function') { SBK.warn('ui.dock: SBK.ui.panel missing'); return null; }
      st.sf = mk({
        id: id + '-dw-' + st.i, side: side, mode: 'drawer', drag: false,
        title: st.label, width: st.width, content: content,
        onClose: function () { mark(); }
      });
      var ball = st.sf.ball && st.sf.ball();
      if (ball) ball.style.display = 'none';
      return st.sf;
    }

    function anyOpen() {
      for (var i = 0; i < tabs.length; i++) {
        var st = tabs[i];
        if (st.fanOn) return st;
        if (st.sf && typeof st.sf.opened === 'function' && st.sf.opened()) return st;
      }
      return null;
    }

    function mark() {
      for (var i = 0; i < tabs.length; i++) {
        var st = tabs[i], on = false;
        if (st.fanOn) on = true;
        else if (st.sf && typeof st.sf.opened === 'function') on = st.sf.opened();
        else if (typeof st.active === 'function') { try { on = !!st.active(); } catch (e) { on = false; } }
        if (st.btn) st.btn.setAttribute('class', 'sbk-dk__tab' + (on ? ' sbk-dk__tab--on' : ''));
      }
    }

    function closeFan(st) {
      if (!st || !st.fanOn) return;
      st.fanOn = false;
      for (var i = 0; i < st.opts.length; i++) st.opts[i].setAttribute('class', 'sbk-dk__opt');
      mark();
    }
    function closeAll(except) {
      for (var i = 0; i < tabs.length; i++) {
        var st = tabs[i];
        if (st === except) continue;
        closeFan(st);
        if (st.sf && typeof st.sf.close === 'function' && st.sf.opened && st.sf.opened()) st.sf.close();
      }
    }
    function openFan(st) {
      closeAll(st);
      if (!st.opts) buildFan(st);
      st.fanOn = true;
      fanPlace(st.opts, st.btn.getBoundingClientRect(), side);
      for (var i = 0; i < st.opts.length; i++) st.opts[i].setAttribute('class', 'sbk-dk__opt sbk-dk__opt--on');
      mark();
    }
    function buildFan(st) {
      st.opts = st.entries.map(function (it) {
        var el = h('button', { type: 'button', 'class': 'sbk-dk__opt' },
          String(it.label === undefined ? '' : it.label));
        el.addEventListener('click', function (e) {
          stop(e);
          if (typeof it.onSelect === 'function') {
            try { it.onSelect(dockApi, it); } catch (er) { SBK.warn('dock entry threw'); }
          }
          if (it.keepOpen !== true) closeFan(st);
          mark();
        });
        return el;
      });

      for (var i = 0; i < st.opts.length; i++) wrap.appendChild(st.opts[i]);
    }

    function hit(st) {
      if (st.kind === 'fan') { st.fanOn ? closeFan(st) : openFan(st); return; }
      if (st.kind === 'action') {
        closeAll(null);
        if (typeof st.onSelect === 'function') {
          try { st.onSelect(dockApi, st.raw); } catch (e) { SBK.warn('dock tab onSelect threw'); }
        }
        mark();
        return;
      }

      var sf = surfaceOf(st);
      if (!sf) return;
      var was = typeof sf.opened === 'function' && sf.opened();
      if (was) { sf.close(); mark(); return; }
      closeAll(st);
      sf.open();
      mark();
    }

    /* 导轨垂直居中只改 top，不能用 transform:translateY(-50%)：那会让 fixed 扇形相对导轨定位。 */
    function centre() {
      if (!wrap) return;
      var v = viewRect(), hgt = 0;
      try { hgt = wrap.getBoundingClientRect().height; } catch (e) {}
      if (!hgt) return;
      var top = v.t + (v.h - hgt) / 2;

      var lo = v.t + 48, hi = v.t + v.h - hgt - 96;
      wrap.style.top = clamp(top, lo, Math.max(lo, hi)) + 'px';
    }

    function build() {
      if (built) return true;
      var slot = pre || slotOf(side);
      if (!slot) { SBK.warn('ui.dock: no mount point yet'); return false; }
      injectCss();
      dockCss();
      /* 重建前必须先销毁旧呈现面：抽屉/气泡挂在 slot 而非 wrap 内，只清 wrap 会留下关不掉的面。 */
      for (var oi = 0; oi < tabs.length; oi++) {
        var ot = tabs[oi];
        if (!ot) continue;
        if (ot.sf && typeof ot.sf.destroy === 'function') { try { ot.sf.destroy(); } catch (e) {} }
        ot.sf = null; ot.nav = null;

        if (ot.opts) {
          for (var oj = 0; oj < ot.opts.length; oj++) {
            var op = ot.opts[oj];
            if (op && op.parentNode) op.parentNode.removeChild(op);
          }
          ot.opts = null;
        }
        ot.fanOn = false;
      }
      specs = normTabs(rawTabs);
      wrap = childById(slot, id);
      if (wrap) { while (wrap.firstChild) wrap.removeChild(wrap.firstChild); }
      else { wrap = h('div', { id: id }); slot.appendChild(wrap); }
      wrap.setAttribute('class', 'sbk-dk sbk-dk--' + (side === 'left' ? 'l' : 'r'));
      tabs = specs.map(function (sp, i) {
        var st = {
          i: i, icon: sp.icon, label: sp.label, kind: sp.kind, panes: sp.panes,
          entries: sp.entries, onSelect: sp.onSelect, active: sp.active, role: sp.role,
          width: sp.width, raw: sp.raw, sf: null, opts: null, fanOn: false, nav: null
        };
        st.badge = sp.raw && sp.raw.badge !== undefined ? sp.raw.badge : null;
        st.btn = h('button', {
          type: 'button', 'class': 'sbk-dk__tab', title: sp.label || ''
        }, [iconNode(sp.icon)]);
        paintBadge(st);
        st.btn.addEventListener('click', function (e) { stop(e); hit(st); });

        if (o.hoverOpen !== false) {
          st.btn.addEventListener('mouseenter', function () {
            if (st.kind !== 'fan' || st.fanOn) return;
            if (W.matchMedia && W.matchMedia('(hover:hover)').matches) openFan(st);
          });
        }
        wrap.appendChild(st.btn);
        return st;
      });
      armStop(wrap);
      mark();
      centre();
      built = true;
      return true;
    }

    /* 点 dock 外收起：捕获阶段挂 document；抽屉/气泡内部点击排除。 */
    function onDoc(e) {
      var t = e && e.target;
      try {
        if (t && wrap && wrap.contains(t)) return;
        while (t && t !== d.body) {
          if (t.classList && (t.classList.contains('sbk-drw') || t.classList.contains('sbk-pop') ||
                              t.classList.contains('sbk-bb'))) return;
          t = t.parentNode;
        }
      } catch (er) {}
      for (var i = 0; i < tabs.length; i++) closeFan(tabs[i]);
    }
    function onMount() { if (built && wrap && !wrap.parentNode) { built = false; build(); } }
    function onBack() { for (var i = 0; i < tabs.length; i++) closeFan(tabs[i]); }
    function reflow() {
      centre();
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i].fanOn) fanPlace(tabs[i].opts, tabs[i].btn.getBoundingClientRect(), side);
      }
    }

    function paintBadge(st) {
      if (!st || !st.btn) return;
      if (st.bdgEl && st.bdgEl.parentNode) st.bdgEl.parentNode.removeChild(st.bdgEl);
      st.bdgEl = null;
      var v = st.badge;
      if (v === null || v === undefined || v === false || v === '' || v === 0) return;
      var isDot = v === true;
      var txt = isDot ? '' : (typeof v === 'number' && v > 99 ? '99+' : String(v));
      st.bdgEl = h('span', { 'class': 'sbk-dk__bdg' + (isDot ? ' sbk-dk__bdg--dot' : '') }, txt);
      st.btn.appendChild(st.bdgEl);
    }
    function setBadge(sel, val) {
      var idx = typeof sel === 'number' ? sel : hasRole(String(sel));
      if (idx < 0 || idx >= rawTabs.length) return dockApi;
      rawTabs[idx].badge = val;
      if (tabs[idx]) { tabs[idx].badge = val; paintBadge(tabs[idx]); }
      return dockApi;
    }

    dockApi = {
      el: function () { return wrap; },
      tabs: function () { return tabs.slice(); },
      tabAt: function (i) { return tabs[i] || null; },
      icons: iconNames,
      opened: function () { return !!anyOpen(); },
      sync: function () { mark(); return dockApi; },
      open: function (i) { var st = tabs[i || 0]; if (st) hit(st); return dockApi; },
      close: function () { closeAll(null); mark(); return dockApi; },
      setBadge: setBadge,

      entries: function (list) {
        if (!list) return specs.slice();
        rawTabs = dedupe([{ icon: o.icon || 'gear', label: o.label || '\u8bbe\u7f6e',
                            role: o.role, entries: list }]);
        if (built) { built = false; build(); }
        return dockApi;
      },

      setTabs: function (list) {
        if (!list) return specs.slice();
        rawTabs = dedupe(list.slice());
        if (built) { built = false; build(); }
        return dockApi;
      },

      addTab: addTab,
      removeTab: removeTab,
      hasRole: function (r) { return hasRole(String(r)) >= 0; },
      count: function () { return rawTabs.length; },
      destroy: function () {
        SBK.off('mount', onMount);
        SBK.off('back', onBack);
        try { d.removeEventListener('click', onDoc, true); } catch (e) {}
        try { W.removeEventListener('resize', reflow); } catch (e) {}
        for (var i = 0; i < tabs.length; i++) {
          if (tabs[i].sf && typeof tabs[i].sf.destroy === 'function') tabs[i].sf.destroy();
        }
        if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
        wrap = null; tabs = []; specs = []; built = false; dockApi = null;
        return null;
      }
    };
    defer(build);
    SBK.on('mount', onMount);
    SBK.on('back', onBack);
    try { d.addEventListener('click', onDoc, true); } catch (e) {}
    try { W.addEventListener('resize', reflow); } catch (e) {}
    return dockApi;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.dock = dock;
  /* 不在这里导出 SBK.ui.icon/icons：晚装载会覆盖 ui-icon.js 的真实现。 */
  SBK.log('ui-dock ready (dock, icon)');
})(typeof window !== 'undefined' ? window : globalThis);
