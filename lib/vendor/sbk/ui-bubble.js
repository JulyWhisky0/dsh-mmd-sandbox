/* ui-bubble —— 锚在侧边按钮旁的弹窗气泡；dock 的第二种呈现面。
   公开：SBK.ui.bubble(opts) → { open, close, toggle, locate, setContent, destroy }。
   依赖 ui.js 的 place() 与 SBK.dom；由 ui-dock 按需创建。
   坑：place() 会写内联 visibility:hidden/display:block 且不还原，调用方必须显式恢复。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-bubble.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-bubble')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-bubble: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h;
  var injectCss = kit.injectCss, defer = kit.defer, armStop = kit.armStop;
  var place = kit.place, stop = kit.stop, headOf = kit.headOf, slotOf = kit.slotOf;

  var BB_ID = 'sbk-bb-css';
  /* 几何用 px：--rpx 固定 0.5px，气泡按 750 稿写会腰斩。字号沿用 --sbk-cfs-*。 */
  var BB_CSS = [
    '.sbk-bb{--sbk-cfs:15px;--sbk-cfs-sm:13px;--sbk-cfs-xs:12px;' +
      'position:fixed;z-index:var(--sbk-z-pop,3600);display:none;flex-direction:column;' +
      'width:var(--sbk-bb-w,278px);max-width:calc(100vw - 24px);' +
      'max-height:min(70vh,70dvh);overflow:hidden;' +
      'background:var(--chat-surface);color:var(--chat-text);' +
      'border:1px solid var(--chat-border);border-radius:14px;' +
      'box-shadow:var(--sbk-shadow,0 2px 12px rgba(0,0,0,.35));' +
      'font-size:var(--sbk-cfs-sm,13px);' +
      'opacity:0;transform:scale(.94);transform-origin:right center;' +
      'transition:opacity .16s ease,transform .18s ease}',
    '.sbk-bb--on{opacity:1;transform:scale(1)}',
    '.sbk-bb--l{transform-origin:left center}',

    '.sbk-bb>.sbk-pnl__hd{padding:10px 12px}',
    '.sbk-bb>.sbk-pnl__ti{font-size:var(--sbk-cfs,15px)}',
    '.sbk-bb__bd{flex:1 1 auto;min-height:0;overflow:auto;padding:12px;' +
      'scrollbar-width:thin;scrollbar-color:var(--chat-border) transparent}',
    '.sbk-bb__bd::-webkit-scrollbar{width:7px}',
    '.sbk-bb__bd::-webkit-scrollbar-thumb{background:var(--chat-border);border-radius:999px}',

    '.sbk-bb__tip{position:absolute;width:0;height:0;border:7px solid transparent}',
    '.sbk-bb--r .sbk-bb__tip{right:-14px;border-left-color:var(--chat-border)}',
    '.sbk-bb--l .sbk-bb__tip{left:-14px;border-right-color:var(--chat-border)}',
    '@media (prefers-reduced-motion:reduce){.sbk-bb{transition:none}}',

    '@media (max-width:420px){' +
      /* 窄屏必须解除 max-width：left/right 已约束宽度，残留的 calc(100vw - 24px) 会把气泡挤偏。 */
      '.sbk-bb{left:8px!important;right:8px!important;width:auto;max-width:none;' +
      'top:auto!important;bottom:10px;max-height:min(62vh,62dvh);' +
      'transform-origin:bottom center}' +
      '.sbk-bb__tip{display:none}}'
  ].join('');

  function bbCss() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1 && kids[i].id === BB_ID) { el = kids[i]; break; }
    }
    if (!el) { el = d.createElement('style'); el.id = BB_ID; head.appendChild(el); }
    if (el.textContent !== BB_CSS) el.textContent = BB_CSS;
    return el;
  }

  var reg = {};
  function bubble(opts) {
    var o = opts || {};
    var id = String(o.id || 'sbk-bubble');
    if (reg[id]) { SBK.warn('ui.bubble: id already mounted, returning existing: ' + id); return reg[id]; }
    var side = o.side === 'left' ? 'left' : 'right';
    var box = null, tip = null, built = false, dead = false, opened = false;
    var api, lastFocus = null;

    function anchorEl() {
      var a = o.anchor;
      if (typeof a === 'function') { try { a = a(); } catch (e) { a = null; } }
      return a && a.nodeType === 1 ? a : null;
    }
    function bodyNode() {
      var c = typeof o.content === 'function' ? o.content(api) : o.content;
      if (c && c.nodeType) return c;
      if (typeof c === 'string') return h('div', { 'class': 'sbk-pre' }, c);
      return h('div');
    }
    function build() {
      if (dead || built) return !dead;
      var slot = slotOf(side);
      if (!slot) { SBK.warn('ui.bubble: no mount point yet'); return false; }
      injectCss();
      bbCss();
      var kids = [];
      var hd = headOf(o.title, o.title && o.closeButton !== false, function () { api.close(); });
      if (hd) kids.push(hd);
      kids.push(h('div', { 'class': 'sbk-bb__bd' }, bodyNode()));
      tip = h('span', { 'class': 'sbk-bb__tip' });
      kids.push(tip);
      box = h('div', { 'class': 'sbk-bb sbk-bb--' + (side === 'left' ? 'l' : 'r') }, kids);
      if (o.width) box.style.setProperty('--sbk-bb-w', String(o.width));
      armStop(box);
      slot.appendChild(box);
      built = true;
      return true;
    }
    /* class 由状态整条重写，不做 += 或 replace 拼接：避免 --on 重复累积。 */
    var flipped = false;
    function paint() {
      if (!box) return;
      box.setAttribute('class', 'sbk-bb sbk-bb--' + (flipped ? 'l' : 'r') +
        (opened ? ' sbk-bb--on' : ''));
    }
    /* place() 横向优先贴锚点，放不下自动翻侧；翻侧后同步换 class，三角与缩放原点才指对。 */
    function locate() {
      var a = anchorEl();
      if (!a || !box) return;
      var ar = a.getBoundingClientRect();
      place(box, ar, { side: 'x', gap: 10 });
      var br = box.getBoundingClientRect();
      flipped = br.left > ar.left;
      /* place() 量尺寸时会写内联 visibility:hidden / display:block 且不还原；
   之后必须恢复 visibility:visible 与 display:flex，否则尺寸探针正常但屏幕空白。 */
      box.style.visibility = 'visible';
      box.style.display = 'flex';
      paint();
      if (tip) {
        var cy = ar.top + ar.height / 2 - br.top - 7;
        tip.style.top = Math.max(8, Math.min(cy, br.height - 22)) + 'px';
      }
    }
    function onEsc(e) {
      var k = e && e.key;
      if ((k === 'Escape' || k === 'Esc') && opened) api.close();
    }
    function onWin() { if (opened) locate(); }

    api = {
      el: function () { return box; },
      box: function () { return box; },
      opened: function () { return opened; },
      open: function () {
        if (dead) return api;
        if (!built) { defer(function () { if (!dead) { build(); api.open(); } }); return api; }
        if (opened) return api;
        try { lastFocus = d.activeElement || null; } catch (e) { lastFocus = null; }
        box.style.display = 'flex';
        opened = true;
        /* 先 locate() 再由 paint() 落打开态：缩放从锚点方向展开，不从旧位置漂移。 */
        locate();
        paint();
        try { d.addEventListener('keydown', onEsc, true); } catch (e) {}
        try { W.addEventListener('resize', onWin); } catch (e) {}
        var f = null;
        try { f = box.querySelectorAll('button,input,select,textarea,[tabindex]')[0]; } catch (e) {}
        if (f && f.focus) { try { f.focus(); } catch (e) {} }
        if (typeof o.onOpen === 'function') { try { o.onOpen(api); } catch (e) {} }
        return api;
      },
      close: function () {
        if (!built || !opened) { opened = false; return api; }
        opened = false;
        paint();
        box.style.display = 'none';
        try { d.removeEventListener('keydown', onEsc, true); } catch (e) {}
        try { W.removeEventListener('resize', onWin); } catch (e) {}
        if (lastFocus && typeof lastFocus.focus === 'function') {
          try { if (d.body && d.body.contains(lastFocus)) lastFocus.focus(); } catch (e) {}
        }
        lastFocus = null;
        if (typeof o.onClose === 'function') { try { o.onClose(api); } catch (e) {} }
        return api;
      },
      toggle: function () { return opened ? api.close() : api.open(); },
      locate: function () { locate(); return api; },
      setContent: function (c) {
        o.content = c;
        if (!built) return api;
        var bd = null;
        try { bd = box.querySelectorAll('.sbk-bb__bd')[0]; } catch (e) {}
        if (bd) { while (bd.firstChild) bd.removeChild(bd.firstChild); bd.appendChild(bodyNode()); }
        if (opened) locate();
        return api;
      },
      destroy: function () {
        SBK.off('mount', onMount);
        SBK.off('back', onBack);
        try { d.removeEventListener('keydown', onEsc, true); } catch (e) {}
        try { W.removeEventListener('resize', onWin); } catch (e) {}
        if (box && box.parentNode) box.parentNode.removeChild(box);
        box = tip = null; built = false; opened = false; dead = true; lastFocus = null;
        delete reg[id];
        return null;
      }
    };
    function onMount() { if (built && box && !box.parentNode) { built = false; build(); } }
    function onBack() { if (opened && o.closeOnBack !== false) api.close(); }
    reg[id] = api;
    SBK.on('mount', onMount);
    SBK.on('back', onBack);
    return api;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.bubble = bubble;
  SBK.log('ui-bubble ready (bubble)');
})(typeof window !== 'undefined' ? window : globalThis);
