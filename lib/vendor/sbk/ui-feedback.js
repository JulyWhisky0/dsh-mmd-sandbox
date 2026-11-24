/* ui-feedback —— 轻提示 toast 与底部操作表/确认层 sheet。
   公开：SBK.ui.toast(msg, opts) / SBK.ui.sheet(opts)。
   依赖 core.js 与 ui.js；层级严格落在作者安全带（3500–7999）。
   坑：不依赖平台私有类名，不写自定义 data-* / aria-* 属性。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-feedback.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-feedback')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-feedback: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, slotOf = kit.slotOf, armStop = kit.armStop;
  var CSS_ID = 'sbk-fb-css';
  var CSS = [
    '.sbk-toast-wrap{position:fixed;left:50%;bottom:calc(82px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);' +
      'z-index:3800;display:flex;flex-direction:column-reverse;align-items:center;gap:6px;' +
      'pointer-events:none;max-width:min(88vw,340px)}',
    '.sbk-toast{display:inline-flex;align-items:center;gap:7px;padding:7px 14px;border-radius:999px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));' +
      'background:var(--chat-surface);color:var(--chat-text);font-size:12.5px;line-height:1.4;' +
      'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);' +
      'box-shadow:var(--sbk-shadow,0 8px 24px rgba(0,0,0,.38));pointer-events:none;' +
      'opacity:0;transform:translateY(6px);transition:opacity .16s ease,transform .18s ease}',
    '.sbk-toast::before{content:"";width:6px;height:6px;border-radius:99px;flex-shrink:0;background:var(--chat-accent)}',
    '.sbk-toast--on{opacity:1;transform:translateY(0)}',
    '.sbk-toast--ok::before{background:var(--sbk-sp,#4ade80)}',
    '.sbk-toast--warn::before{background:var(--sbk-warn,#f59e0b)}',
    '.sbk-toast--danger::before{background:var(--sbk-danger,#ef4444)}',
    '.sbk-toast--info::before{background:var(--chat-accent)}',
    '.sbk-sh-wrap{position:fixed;inset:0;z-index:3700;display:flex;align-items:flex-end;' +
      'justify-content:center;padding:12px}',
    '.sbk-sh-mask{position:absolute;inset:0;background:rgba(0,0,0,.5)}',
    '.sbk-sh{position:relative;z-index:1;width:min(440px,100%);max-height:78vh;' +
      'display:flex;flex-direction:column;gap:10px;padding:14px 16px;' +
      'border:1px solid var(--chat-border);border-radius:16px;' +
      'background:var(--chat-surface);color:var(--chat-text);' +
      'box-shadow:var(--sbk-shadow,0 4px 18px rgba(0,0,0,.45));overflow:auto}',
    '.sbk-sh__hd{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-sh__ti{font-size:15px;font-weight:600;color:var(--chat-text)}',
    '.sbk-sh__bd{font-size:13px;line-height:1.6;color:var(--chat-text-muted);white-space:pre-wrap}',
    '.sbk-sh__acts{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding-top:4px}',
    '.sbk-sh__btn{appearance:none;-webkit-appearance:none;min-height:36px;padding:6px 14px;' +
      'border-radius:10px;border:1px solid var(--chat-border);background:var(--chat-input-bg);' +
      'color:var(--chat-text);font:inherit;font-size:13px;cursor:pointer}',
    '.sbk-sh__btn:hover{border-color:var(--chat-accent)}',
    '.sbk-sh__btn--accent{background:var(--chat-accent);border-color:var(--chat-accent);' +
      'color:var(--sbk-on-accent,#fff);font-weight:600}',
    '.sbk-sh__btn--danger{background:rgba(239,68,68,.16);border-color:var(--sbk-danger,#ef4444);' +
      'color:var(--sbk-danger,#ef4444);font-weight:600}',
    '@media (prefers-reduced-motion:reduce){.sbk-toast{transition:none}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
    return el;
  }

  var wrapEl = null;
  function toastHost() {
    var slot = slotOf('right') || d.body || d.documentElement;
    if (!slot) return null;
    if (wrapEl && wrapEl.parentNode) return wrapEl;
    wrapEl = h('div', { id: 'sbk-toast-wrap', 'class': 'sbk-toast-wrap' });
    slot.appendChild(wrapEl);
    return wrapEl;
  }

  var TONES = { ok: 1, warn: 1, danger: 1, info: 1 };
  var activeToasts = [];
  function toast(message, opts) {
    css();
    var o = typeof opts === 'string' ? { tone: opts } : (opts || {});
    var host = toastHost();
    if (!host) return null;
    while (activeToasts.length >= 2) {
      var old = activeToasts.shift();
      if (old) old(true);
    }
    var tone = TONES[o.tone] ? o.tone : 'info';
    var ms = typeof o.duration === 'number' && o.duration > 0 ? o.duration : 2400;
    var node = h('div', { 'class': 'sbk-toast sbk-toast--' + tone }, String(message === undefined ? '' : message));
    host.appendChild(node);
    W.setTimeout(function () { if (!closed) node.setAttribute('class', 'sbk-toast sbk-toast--' + tone + ' sbk-toast--on'); }, 16);
    var closed = false;
    var timer = 0;
    function dismiss(immediate) {
      if (closed) return;
      closed = true;
      if (timer) W.clearTimeout(timer);
      var idx = activeToasts.indexOf(dismiss);
      if (idx >= 0) activeToasts.splice(idx, 1);
      if (immediate) {
        if (node.parentNode) node.parentNode.removeChild(node);
        return;
      }
      node.setAttribute('class', 'sbk-toast sbk-toast--' + tone);
      W.setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 200);
    }
    activeToasts.push(dismiss);
    timer = W.setTimeout(dismiss, ms);
    return { el: function () { return node; }, close: function () { dismiss(false); } };
  }

  function sheet(opts) {
    css();
    var o = opts || {};
    var slot = slotOf('right') || d.body || d.documentElement;
    if (!slot) { SBK.warn('ui.sheet: no mount point'); return null; }
    var lastFocus = null;
    try { lastFocus = d.activeElement || null; } catch (e) {}
    var closed = false, api;

    function close() {
      if (closed) return api;
      closed = true;
      try { d.removeEventListener('keydown', onEsc, true); } catch (e) {}
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { if (d.body && d.body.contains(lastFocus)) lastFocus.focus(); } catch (e) {}
      }
      if (typeof o.onClose === 'function') { try { o.onClose(api); } catch (e) {} }
      return api;
    }
    function onEsc(e) {
      if (e && (e.key === 'Escape' || e.key === 'Esc')) close();
    }

    var kids = [];
    if (o.title || o.closeButton !== false) {
      var hdKids = [h('div', { 'class': 'sbk-sh__ti' }, String(o.title || ''))];
      if (o.closeButton !== false) {
        hdKids.push(h('button', { type: 'button', 'class': 'sbk-x', onclick: function (e) { stop(e); close(); } }, '\u00d7'));
      }
      kids.push(h('div', { 'class': 'sbk-sh__hd' }, hdKids));
    }
    if (o.content && o.content.nodeType) kids.push(h('div', { 'class': 'sbk-sh__bd' }, o.content));
    else if (o.message || typeof o.content === 'string') {
      kids.push(h('div', { 'class': 'sbk-sh__bd' }, String(o.message !== undefined ? o.message : o.content)));
    }
    var acts = Array.isArray(o.actions) ? o.actions : [];
    if (acts.length) {
      var btns = acts.map(function (a) {
        var cls = 'sbk-sh__btn' + (a.tone === 'accent' ? ' sbk-sh__btn--accent' : (a.tone === 'danger' ? ' sbk-sh__btn--danger' : ''));
        return h('button', {
          type: 'button', 'class': cls,
          onclick: function (e) {
            stop(e);
            if (typeof a.onSelect === 'function') { try { a.onSelect(api, a); } catch (er) { SBK.warn('sheet action threw'); } }
            if (a.keepOpen !== true) close();
          }
        }, String(a.label || ''));
      });
      kids.push(h('div', { 'class': 'sbk-sh__acts' }, btns));
    }
    var box = h('div', { 'class': 'sbk-sh' }, kids);
    armStop(box);
    var mask = h('div', { 'class': 'sbk-sh-mask', onclick: function (e) { stop(e); if (o.maskClose !== false) close(); } });
    var wrap = h('div', { 'class': 'sbk-sh-wrap' }, [mask, box]);
    slot.appendChild(wrap);
    try { d.addEventListener('keydown', onEsc, true); } catch (e) {}

    api = { el: function () { return wrap; }, box: function () { return box; }, close: close, closed: function () { return closed; } };
    return api;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.toast = toast;
  SBK.ui.sheet = sheet;
  SBK.log('ui-feedback ready (toast, sheet)');
})(typeof window !== 'undefined' ? window : globalThis);
