/* ui-inject —— 自动注入：开关 + 输入框，启用时把内容追加到发送前的草稿。
   公开：SBK.ui.inject(opts) → { el, panel, hooks, enabled, text, payload, apply, setAuto, destroy }。
   依赖 core.js / ui.js；必须由作者显式挂载，不自动启动。
   坑：平台没有 before-send 事件，只能拦发送手势；时序需真机验证，setAuto(false) 为退路。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-inject.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-inject')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-inject: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop;
  var CSS_ID = 'sbk-inj-css';
  var STORE_KEY = '_sbkInject';
  var CSS = [
    '.sbk-inj{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-inj__row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px}',
    '.sbk-inj__lbl{color:var(--chat-text);font-size:var(--sbk-cfs-sm,13px);font-weight:600}',
    '.sbk-inj__note{margin:0;color:var(--chat-text-muted);font-size:var(--sbk-cfs-xs,12px);line-height:1.5}',
    /* 用 checkbox 保留语义与键盘可达；平台删 aria-*，状态靠颜色与滑块位置两重线索。 */
    '.sbk-inj__sw{position:relative;flex-shrink:0;width:46px;height:26px;display:inline-block}',
    '.sbk-inj__sw input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;' +
      'opacity:0;cursor:pointer;z-index:2}',
    '.sbk-inj__sw span{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:999px;' +
      'background:var(--chat-border);transition:background .18s ease;pointer-events:none}',
    '.sbk-inj__sw span::after{content:"";position:absolute;left:3px;top:3px;width:20px;height:20px;' +
      'border-radius:50%;background:var(--chat-surface);box-shadow:0 1px 3px rgba(0,0,0,.4);' +
      'transition:transform .18s ease}',
    '.sbk-inj__sw input:checked + span{background:var(--chat-accent)}',
    '.sbk-inj__sw input:checked + span::after{transform:translateX(20px)}',
    '.sbk-inj__sw input:focus-visible + span{outline:2px solid var(--chat-accent);outline-offset:2px}',
    '.sbk-inj__ta{width:100%;box-sizing:border-box;min-height:88px;resize:vertical;' +
      'padding:8px 10px;border:1px solid var(--chat-border);border-radius:10px;' +
      'background:var(--chat-input-bg);color:var(--chat-input-text);' +
      'font-family:inherit;font-size:var(--sbk-cfs-sm,13px);line-height:1.5}',
    '.sbk-inj__ta::placeholder{color:var(--chat-input-placeholder)}',
    '.sbk-inj__ta:focus{outline:none;border-color:var(--chat-input-border)}',
    '.sbk-inj--off .sbk-inj__ta{opacity:.55}',
    '.sbk-inj__foot{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-inj__cnt{color:var(--chat-text-muted);font-size:var(--sbk-cfs-xs,12px);font-variant-numeric:tabular-nums}',
    '.sbk-inj__pos{display:inline-flex;gap:4px}',
    '.sbk-inj__posb{appearance:none;-webkit-appearance:none;padding:2px 8px;border-radius:999px;' +
      'border:1px solid var(--chat-border);background:transparent;color:var(--chat-text-muted);' +
      'font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-inj__posb--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-weight:600}',
    '.sbk-inj__pre{display:flex;flex-wrap:wrap;gap:5px}',
    '.sbk-inj__chip{appearance:none;-webkit-appearance:none;padding:3px 9px;border-radius:999px;' +
      'border:1px solid var(--chat-border);background:var(--sbk-lift,rgba(255,255,255,.05));' +
      'color:var(--chat-text);font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-inj__chip:hover{border-color:var(--chat-accent)}'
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

  var injApi = null;
  function inject(opts) {
    var o = opts || {};
    if (injApi) { SBK.warn('ui.inject: already created, returning existing'); return injApi; }

    var maxLen = typeof o.maxLength === 'number' && o.maxLength > 0 ? o.maxLength : 500;
    var auto = o.auto !== false;
    var sep = typeof o.separator === 'string' ? o.separator : '\n';
    /* 长度归一唯一入口 clamp()：构造参数、输入、程序性赋值都必须过，避免绕过 maxLength。 */
    function clamp(v) {
      var s = v === undefined || v === null ? '' : String(v);
      return s.length > maxLen ? s.slice(0, maxLen) : s;
    }
    var on = !!o.enabled, text = clamp(o.text);
    var pos = o.position === 'prefix' ? 'prefix' : 'suffix';
    var presets = Array.isArray(o.presets) ? o.presets.filter(function (p) { return p && p.text; }) : [];
    var loaded = false, hooked = false, busy = false;
    var cb = null, ta = null, box = null, cnt = null, preBtn = null, sufBtn = null;

    /* 读档：store 降级链是 save → cache → 内存；save.get 在瘦预览会同步抛，这里再兜一层。 */
    function load() {
      if (loaded) return;
      loaded = true;
      var doc_ = null;
      try { doc_ = SBK.store.load(); } catch (e) { doc_ = null; }
      var v = doc_ && doc_[STORE_KEY];
      if (!v || typeof v !== 'object') return;
      if (typeof v.on === 'boolean') on = v.on;
      if (v.pos === 'prefix' || v.pos === 'suffix') pos = v.pos;
      /* 存档也过 clamp：作者调小 maxLength 后，老存档里的长值不能绕过新上限。 */
      if (typeof v.text === 'string') text = clamp(v.text);
    }
    function persist() {
      var patch = {};
      patch[STORE_KEY] = { on: on, text: text, pos: pos };
      try { SBK.store.merge(patch); } catch (e) { SBK.warn('ui.inject: persist failed'); }
    }

    /* payload()/apply() 可能先于面板建立被调用，必须先 load()，否则读不到玩家设置。 */
    function payload() { load(); return on && text ? text : ''; }

    /* 捕获阶段挂 document：平台收窄 querySelector，addEventListener 不受影响；busy 去重一次发送。 */
    function appendNow() {
      var add = payload();
      if (!add || busy) return false;
      var cur = '';
      try { cur = SBK.sdk.input.get() || ''; } catch (e) { cur = ''; }
      if (!cur) return false;
      if (cur.indexOf(add) >= 0) return false;
      busy = true;
      try { SBK.sdk.input.set(pos === 'prefix' ? (add + sep + cur) : (cur + sep + add)); }
      catch (e) {
        /* IME 组合期 input.set 会抛 INVALID_ARGS；此时不能改草稿。 */
        SBK.warn('ui.inject: input.set refused (IME composing?), skipping this turn',
                 e && e.code);
        busy = false;
        return false;
      }
      W.setTimeout(function () { busy = false; }, 0);
      return true;
    }
    function onDocDown(e) {
      if (!auto) return;
      var t = e && e.target;
      try {
        while (t && t.nodeType === 1) {
          if (t.getAttribute && t.getAttribute('data-chat') === 'send') { appendNow(); return; }
          t = t.parentNode;
        }
      } catch (er) {}
    }
    function onDocKey(e) {
      if (!auto) return;
      if (!e || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      var t = e.target;
      try {
        if (!t || !t.getAttribute) return;
        var inInput = t.getAttribute('data-chat') === 'input' ||
          (t.closest && t.closest('[data-chat="input"]'));
        if (inInput) appendNow();
      } catch (er) {}
    }
    function hooks() {
      if (hooked || !auto) return injApi;
      hooked = true;

      try { d.addEventListener('click', onDocDown, true); } catch (e) {}
      try { d.addEventListener('keydown', onDocKey, true); } catch (e) {}
      return injApi;
    }

    function sync() {
      if (!box) return;
      box.setAttribute('class', 'sbk-inj' + (on ? '' : ' sbk-inj--off'));
      if (cb) cb.checked = on;
      if (ta) ta.value = text;
      if (cnt) cnt.textContent = text.length + ' / ' + maxLen;
      if (preBtn) preBtn.setAttribute('class', 'sbk-inj__posb' + (pos === 'prefix' ? ' sbk-inj__posb--on' : ''));
      if (sufBtn) sufBtn.setAttribute('class', 'sbk-inj__posb' + (pos === 'suffix' ? ' sbk-inj__posb--on' : ''));
    }

    function panel() {
      if (box) return box;
      css();
      load();
      cb = h('input', { type: 'checkbox', onchange: function () {
        on = !!cb.checked; persist(); sync();
      } });
      ta = h('textarea', {
        'class': 'sbk-inj__ta', rows: 4,
        placeholder: o.placeholder || '\u4f8b\uff1a\uff08\u4fdd\u6301\u7b2c\u4e09\u4eba\u79f0\u53d9\u8ff0\uff09',
        oninput: function () {
          text = clamp(ta.value);
          if (ta.value !== text) ta.value = text;
          if (cnt) cnt.textContent = text.length + ' / ' + maxLen;
        },

        onchange: function () { text = clamp(ta.value); persist(); sync(); }
      });
      cnt = h('span', { 'class': 'sbk-inj__cnt' });
      preBtn = h('button', { type: 'button', 'class': 'sbk-inj__posb', onclick: function (e) { stop(e); pos = 'prefix'; persist(); sync(); } }, '\u524d\u7f6e');
      sufBtn = h('button', { type: 'button', 'class': 'sbk-inj__posb', onclick: function (e) { stop(e); pos = 'suffix'; persist(); sync(); } }, '\u540e\u7f6e');
      var kids = [
        h('p', { 'class': 'sbk-inj__note' },
          o.note || '\u5f00\u542f\u540e\uff0c\u4e0b\u65b9\u5185\u5bb9\u4f1a\u5728\u4f60\u53d1\u9001\u6d88\u606f\u65f6' +
                    '\u81ea\u52a8\u62fc\u63a5\u5230\u6d88\u606f\u4e00\u8d77\u53d1\u51fa\u3002'),
        h('div', { 'class': 'sbk-inj__row' }, [
          h('span', { 'class': 'sbk-inj__lbl' }, o.label || '\u542f\u7528\u6ce8\u5165'),
          h('label', { 'class': 'sbk-inj__sw' }, [cb, h('span')])
        ])
      ];
      if (presets.length) {
        kids.push(h('div', { 'class': 'sbk-inj__pre' }, presets.map(function (pr) {
          return h('button', {
            type: 'button', 'class': 'sbk-inj__chip',
            onclick: function (e) { stop(e); text = clamp(pr.text); on = true; persist(); sync(); }
          }, String(pr.label || pr.text).slice(0, 18));
        })));
      }
      kids.push(ta);
      kids.push(h('div', { 'class': 'sbk-inj__foot' }, [h('div', { 'class': 'sbk-inj__pos' }, [preBtn, sufBtn]), cnt]));
      box = h('div', { 'class': 'sbk-inj' }, kids);
      sync();
      hooks();
      return box;
    }

    injApi = {
      el: panel,
      panel: panel,
      hooks: hooks,
      /* setter 也先 load()：否则首次 panel() 的 load 会把作者在面板前写入的值覆盖回存档。 */
      enabled: function (v) {
        load();
        if (v === undefined) return on;
        on = !!v; persist(); sync(); return on;
      },
      position: function (v) {
        load();
        if (v === undefined) return pos;
        if (v === 'prefix' || v === 'suffix') { pos = v; persist(); sync(); }
        return pos;
      },
      text: function (v) {
        load();
        if (v === undefined) return text;
        text = clamp(v); persist(); sync(); return text;
      },
      payload: payload,
      /* apply()：手动追加一次，不依赖手势拦截；setAuto(false) 时的公开出口。 */
      apply: appendNow,
      setAuto: function (v) {
        auto = !!v;
        if (!auto && hooked) {
          try { d.removeEventListener('click', onDocDown, true); } catch (e) {}
          try { d.removeEventListener('keydown', onDocKey, true); } catch (e) {}
          hooked = false;
        } else if (auto) hooks();
        return auto;
      },
      destroy: function () {
        try { d.removeEventListener('click', onDocDown, true); } catch (e) {}
        try { d.removeEventListener('keydown', onDocKey, true); } catch (e) {}
        hooked = false; box = cb = ta = cnt = null; injApi = null;
        return null;
      }
    };
    return injApi;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.inject = inject;
  SBK.log('ui-inject ready (inject)');
})(typeof window !== 'undefined' ? window : globalThis);
