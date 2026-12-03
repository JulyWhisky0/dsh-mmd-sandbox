/* ui-phone —— SBK 3.0 现代手机外壳组件（双主题原生 + 状态栏/灵动岛/时钟/壁纸/宫格桌面 + 子 APP 注册路由）。
   公开：SBK.ui.phone(opts) / SBK.ui.phone.app(id, def) / SBK.ui.phone.apps()。
   依赖 core.js、ui.js 与 ui-phone-kit.js；可选 ui-icon.js、core-store.js 及按需加载的子模块 ui-phone-*.js。
   坑：严格 0 innerHTML；绝不向 h() 传 role / aria / data 属性；绝不代发消息。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone.js before core'); return; }
  if (!SBK.claim('ui-phone')) return;

  var kit = SBK._uiKit, pk = SBK._phoneKit;
  if (!kit || !pk) { SBK.warn('ui-phone: ui.js or ui-phone-kit.js missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;
  var ico = pk.ico, btn = pk.btn, clr = pk.clr, safeUrl = pk.safeUrl, empty = pk.empty, cloneJson = pk.cloneJson;
  var REGISTRY = {};

  function phone(opts) {
    var o = opts || {};
    var storeKey = String(o.storeKey || '_sbkPhone');
    var lkey = 'sbk.phone.' + storeKey;
    var appsCfg = o.apps && typeof o.apps === 'object' ? o.apps : {};
    var state = {}, nav = [{ app: 'home' }];
    var wrap = null, scrEl = null, wallEl = null, viewEl = null, tmEl = null, toastEl = null, toastT = 0, isOpen = false;
    var saveT = 0;

    function loadState() {
      var initBal = appsCfg.wallet && appsCfg.wallet.balance !== undefined ? Number(appsCfg.wallet.balance) : 0;
      var clk = pk.parseClock(o.time, o.date);
      var s = {
        time: clk.time, date: clk.date, weather: String(o.weather || ''),
        wallpaper: String(o.wallpaper || ''), balance: isFinite(initBal) ? initBal : 0,
        cart: [], orders: [], sent: {}, read: {}, newsRead: {}, extraMsgs: [], extraNews: [],
        shopItems: null, lastTrack: 0, shuffle: false, repeatOne: false
      };
      var stored = null;
      try { var doc = SBK.store && SBK.store.load ? SBK.store.load() : null; if (doc && doc[storeKey]) stored = doc[storeKey]; } catch (e) {}
      if (!stored) { try { var raw = W.localStorage && W.localStorage.getItem(lkey); if (raw) stored = JSON.parse(raw); } catch (e) {} }
      if (stored && typeof stored === 'object') {
        ['time', 'date', 'weather', 'wallpaper'].forEach(function (k) { if (typeof stored[k] === 'string') s[k] = stored[k]; });
        if (typeof stored.balance === 'number' && isFinite(stored.balance)) s.balance = stored.balance;
        if (Array.isArray(stored.cart)) s.cart = cloneJson(stored.cart, []);
        if (Array.isArray(stored.orders)) s.orders = cloneJson(stored.orders, []);
        if (stored.sent && typeof stored.sent === 'object') s.sent = cloneJson(stored.sent, {});
        if (stored.read && typeof stored.read === 'object') s.read = cloneJson(stored.read, {});
        if (stored.newsRead && typeof stored.newsRead === 'object') s.newsRead = cloneJson(stored.newsRead, {});
        if (typeof stored.lastTrack === 'number') s.lastTrack = stored.lastTrack;
        if (stored.shuffle === true) s.shuffle = true;
        if (stored.repeatOne === true) s.repeatOne = true;
      }
      state = s;
    }

    function save(now) {
      if (saveT) { W.clearTimeout(saveT); saveT = 0; }
      var write = function () {
        var snap = {
          time: state.time, date: state.date, weather: state.weather, wallpaper: state.wallpaper,
          balance: state.balance, cart: state.cart, orders: state.orders, sent: state.sent,
          read: state.read, newsRead: state.newsRead, lastTrack: state.lastTrack,
          shuffle: !!state.shuffle, repeatOne: !!state.repeatOne
        };
        try {
          if (SBK.store && SBK.store.merge) {
            var p = {}; p[storeKey] = snap; SBK.store.merge(p);
            if (now && SBK.store.flush) SBK.store.flush();
          }
        } catch (e) {}
        try { if (W.localStorage) W.localStorage.setItem(lkey, JSON.stringify(snap)); } catch (e) {}
      };
      if (now) write(); else saveT = W.setTimeout(write, 260);
    }

    function enabledIds() {
      var order = Array.isArray(o.appOrder) ? o.appOrder : Object.keys(appsCfg);
      var out = [], seen = {};
      order.forEach(function (id) {
        if (seen[id] || !appsCfg[id] || !REGISTRY[id] || REGISTRY[id].hidden) return;
        seen[id] = 1; out.push(id);
      });
      Object.keys(appsCfg).forEach(function (id) {
        if (seen[id] || !appsCfg[id] || !REGISTRY[id] || REGISTRY[id].hidden) return;
        seen[id] = 1; out.push(id);
      });
      return out;
    }

    function makeCtx() {
      return {
        opts: o, appsCfg: appsCfg, state: state, save: save, toast: toast, go: go, back: back,
        render: render, appShell: appShell, close: close, setWallpaper: setWallpaper,
        setTime: setTime, setWeather: setWeather, setBalance: setBalance,
        notifyBadge: notifyBadge, kit: phone._kit, phoneApi: api
      };
    }

    function badgeCount() {
      var n = 0, ctx = makeCtx();
      enabledIds().forEach(function (id) {
        var def = REGISTRY[id];
        if (def && typeof def.badge === 'function') { try { n += Math.max(0, Number(def.badge(ctx)) || 0); } catch (e) {} }
      });
      return n;
    }

    function notifyBadge() {
      var n = badgeCount();
      if (typeof o.onBadge === 'function') { try { o.onBadge(n, api); } catch (e) {} }
      if (isOpen && nav.length === 1 && viewEl) render();
      return n;
    }

    function applyWall() {
      if (!wallEl) return;
      var u = state.wallpaper;
      if (safeUrl(u)) {
        wallEl.style.backgroundImage = 'url("' + u.replace(/["\\]/g, '') + '")';
        wallEl.setAttribute('class', 'sbk-ph__wall sbk-ph__wall--on');
      } else {
        wallEl.style.backgroundImage = '';
        wallEl.setAttribute('class', 'sbk-ph__wall');
      }
    }

    function setWallpaper(src) { state.wallpaper = String(src || ''); save(true); applyWall(); return api; }
    function setTime(t, dt) {
      if (t !== undefined) {
        var pt = pk.parseClock(t, dt);
        state.time = pt.time;
        if (dt !== undefined || /^\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{1,2}:\d{2}/.test(String(t))) state.date = pt.date;
      } else if (dt !== undefined) {
        state.date = String(dt);
      }
      save(false); if (tmEl) tmEl.textContent = state.time; if (isOpen) render(); return api;
    }
    function setWeather(w) { state.weather = String(w || ''); save(false); if (isOpen) render(); return api; }
    function setBalance(v) { var n = Number(v); if (isFinite(n)) { state.balance = n; save(true); if (isOpen) render(); } return api; }
    function toast(msg) {
      if (!toastEl) return;
      toastEl.textContent = String(msg || '');
      toastEl.setAttribute('class', 'sbk-ph__toast sbk-ph__toast--on');
      if (toastT) W.clearTimeout(toastT);
      toastT = W.setTimeout(function () { if (toastEl) toastEl.setAttribute('class', 'sbk-ph__toast'); }, 2200);
    }

    function appShell(title, rightActs) {
      var acts = h('div', { 'class': 'sbk-ph-hact' }, rightActs || []);
      var hd = h('div', { 'class': 'sbk-ph-hd' }, [
        btn('sbk-ph-hbtn', [ico('back', '‹')], back, '返回'),
        h('div', { 'class': 'sbk-ph-hti' }, String(title || '')),
        acts
      ]);
      var body = h('div', { 'class': 'sbk-ph-bd' });
      var appWrap = h('div', { 'class': 'sbk-ph-app' }, [hd, body]);
      viewEl.appendChild(appWrap);
      return { wrap: appWrap, head: hd, body: body, acts: acts };
    }

    function renderHome() {
      var home = h('div', { 'class': 'sbk-ph-home' }, [
        h('div', { 'class': 'sbk-ph-clk' }, state.time),
        h('div', { 'class': 'sbk-ph-dt' }, state.date),
        state.weather ? h('div', { 'class': 'sbk-ph-wth' }, [h('span', { 'class': 'sbk-ph-wth__d' }), h('span', null, state.weather)]) : null
      ].filter(Boolean));
      var ctx = makeCtx(), grid = h('div', { 'class': 'sbk-ph-grid' });
      enabledIds().forEach(function (id) {
        var def = REGISTRY[id], cfg = appsCfg[id] && typeof appsCfg[id] === 'object' ? appsCfg[id] : {};
        var bVal = typeof def.badge === 'function' ? (Number(def.badge(ctx)) || 0) : 0;
        var nm = String(cfg.title || def.defaultTitle || id);
        var ic = String(cfg.icon || def.defaultIcon || 'spark');
        grid.appendChild(btn('sbk-ph-tile', [
          h('div', { 'class': 'sbk-ph-ico' }, [ico(ic, nm.charAt(0))]),
          h('span', { 'class': 'sbk-ph-nm' }, nm),
          bVal > 0 ? h('span', { 'class': 'sbk-ph-bdg' }, bVal > 99 ? '99+' : String(bVal)) : null
        ].filter(Boolean), function () { go({ app: id }); }));
      });
      if (!grid.firstChild) home.appendChild(empty('未配置可用子应用'));
      else home.appendChild(grid);
      viewEl.appendChild(home);
    }

    function render() {
      if (!viewEl) return;
      clr(viewEl);
      var r = nav[nav.length - 1] || { app: 'home' };
      if (scrEl) scrEl.setAttribute('class', 'sbk-ph__scr' + (r.app === 'home' ? ' sbk-ph__scr--home' : ''));
      if (tmEl) tmEl.textContent = state.time;
      if (r.app === 'home') { renderHome(); return; }
      var def = REGISTRY[r.app];
      if (!def || typeof def.render !== 'function') { nav = [{ app: 'home' }]; if (scrEl) scrEl.setAttribute('class', 'sbk-ph__scr sbk-ph__scr--home'); renderHome(); return; }
      def.render(makeCtx(), r);
    }

    function go(route) { nav.push(route && typeof route === 'object' ? route : { app: String(route || 'home') }); render(); return api; }
    function back() { if (nav.length > 1) { nav.pop(); render(); return true; } return false; }

    function build() {
      if (wrap && wrap.parentNode) return;
      pk.css();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;
      wallEl = h('div', { 'class': 'sbk-ph__wall' });
      tmEl = h('span', { 'class': 'sbk-ph__tm' }, state.time);
      viewEl = h('div', { 'class': 'sbk-ph__view' });
      toastEl = h('div', { 'class': 'sbk-ph__toast' });
      scrEl = h('div', { 'class': 'sbk-ph__scr sbk-ph__scr--home' }, [
        wallEl,
        h('span', { 'class': 'sbk-ph__isl' }),
        h('div', { 'class': 'sbk-ph__st' }, [
          tmEl,
          h('span', { 'class': 'sbk-ph__st-i' }, [ico('signal', ''), ico('wifi', ''), ico('battery', '')])
        ]),
        viewEl,
        btn('sbk-ph__hbar', null, function () { nav = [{ app: 'home' }]; render(); }, '返回主屏'),
        toastEl
      ]);
      var dev = h('div', { 'class': 'sbk-ph__dev' }, [scrEl, btn('sbk-ph__x', '×', close, '收起')]);
      armStop(dev);
      wrap = h('div', { 'class': 'sbk-ph' });
      var stage = h('div', { 'class': 'sbk-ph__stage', onclick: function (e) { stop(e); close(); } });
      wrap.appendChild(stage);
      wrap.appendChild(dev);
      slot.appendChild(wrap);
      applyWall();
    }

    function onEsc(e) {
      if (!isOpen || !e || e.key !== 'Escape') return;
      stop(e);
      if (!back()) close();
    }

    function open(route) {
      loadState();
      build();
      if (!wrap) return api;
      isOpen = true;
      nav = route ? [{ app: 'home' }, typeof route === 'object' ? route : { app: String(route) }] : [{ app: 'home' }];
      applyWall();
      render();
      wrap.setAttribute('class', 'sbk-ph sbk-ph--on');
      notifyBadge();
      try { d.addEventListener('keydown', onEsc, true); } catch (e) {}
      return api;
    }

    function close() {
      isOpen = false;
      save(true);
      if (wrap) wrap.setAttribute('class', 'sbk-ph');
      try { d.removeEventListener('keydown', onEsc, true); } catch (e) {}
      return api;
    }

    var api = {
      open: open, close: close, opened: function () { return isOpen; },
      go: go, back: back, current: function () { return nav[nav.length - 1] || { app: 'home' }; },
      setTime: setTime, setWeather: setWeather, setWallpaper: setWallpaper, setBalance: setBalance,
      addMessage: function (m) { if (m && typeof m === 'object') { state.extraMsgs.push(m); if (isOpen) render(); notifyBadge(); } return api; },
      pushNews: function (n) { if (n && typeof n === 'object') { state.extraNews.unshift(n); if (isOpen) render(); notifyBadge(); } return api; },
      setShop: function (items) { state.shopItems = Array.isArray(items) ? items : null; if (isOpen) render(); return api; },
      badgeCount: badgeCount, state: function () { return state; },
      el: function () { build(); return wrap; },
      destroy: function () { close(); if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); wrap = null; }
    };

    loadState();
    SBK.on('switch', function () { loadState(); if (isOpen) render(); notifyBadge(); });
    return api;
  }

  phone.app = function (id, def) { if (id && def) REGISTRY[id] = def; return REGISTRY[id] || null; };
  phone.apps = function () { return Object.keys(REGISTRY); };
  phone._kit = pk;

  SBK.ui = SBK.ui || {};
  SBK.ui.phone = phone;
  SBK.log('ui-phone 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
