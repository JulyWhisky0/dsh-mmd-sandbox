/* ui-mods —— SBK 3.0 世界 Mod / 规则热控开关台（分组、互斥自动切换、存档持久化与一键同步输入框）。
   公开：SBK.ui.mods(opts) → { el, active, isOn, set, toggle, promptText, syncToInput, reset, onChange }。
   依赖 core.js 与 ui.js；可选 ui-feedback.js 与 core-store.js。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-mods.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-mods')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-mods: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop;
  var CSS_ID = 'sbk-mods-css';
  var CSS = [
    '.sbk-mods{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-mods__top{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-mods__stat{font-size:12px;color:var(--chat-text-muted)}',
    '.sbk-mods__stat b{color:var(--chat-accent);font-variant-numeric:tabular-nums}',
    '.sbk-mods__grp{display:flex;flex-direction:column;gap:6px}',
    '.sbk-mods__gti{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.05em;color:var(--chat-text-muted)}',
    '.sbk-mods__gti::before{content:"";width:3px;height:11px;border-radius:99px;background:var(--chat-accent)}',
    '.sbk-mods__item{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:9px 11px;' +
      'border-radius:11px;border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.045));' +
      'cursor:pointer;text-align:left;width:100%;font:inherit;color:var(--chat-text);transition:border-color .15s ease,background .15s ease}',
    '.sbk-mods__item:hover{border-color:var(--chat-accent)}',
    '.sbk-mods__item--on{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 14%,var(--sbk-lift,rgba(255,255,255,.05)))}',
    '.sbk-mods__txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
    '.sbk-mods__nm{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;font-weight:700;color:var(--chat-text)}',
    '.sbk-mods__tag{padding:1px 6px;border-radius:999px;font-size:10px;font-weight:600;background:var(--sbk-lift-2,rgba(255,255,255,.08));color:var(--chat-text-muted)}',
    '.sbk-mods__ds{font-size:11.5px;line-height:1.48;color:var(--chat-text-muted)}',
    '.sbk-mods__sw{flex:0 0 auto;width:36px;height:20px;border-radius:999px;position:relative;margin-top:2px;' +
      'background:var(--sbk-track,rgba(255,255,255,.15));transition:background .16s ease}',
    '.sbk-mods__sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;' +
      'background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .16s ease}',
    '.sbk-mods__item--on .sbk-mods__sw{background:var(--chat-accent)}',
    '.sbk-mods__item--on .sbk-mods__sw::after{transform:translateX(16px)}',
    '.sbk-mods__ta{width:100%;box-sizing:border-box;min-height:60px;resize:vertical;padding:8px 10px;border-radius:10px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:12.5px}',
    '.sbk-mods__acts{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;padding-top:4px}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function mods(opts) {
    css();
    var o = opts || {};
    var storeKey = String(o.storeKey || '_sbkMods');
    var defs = (o.items || []).filter(function (x) { return x && (x.id || x.label); }).map(function (x) {
      return {
        id: String(x.id || x.label),
        label: String(x.label || x.id),
        desc: x.desc ? String(x.desc) : '',
        tag: x.tag ? String(x.tag) : '',
        group: x.group ? String(x.group) : '',
        exclusiveGroup: x.exclusiveGroup ? String(x.exclusiveGroup) : '',
        def: x.default === true
      };
    });
    var state = {}, customRule = '', listeners = [];
    defs.forEach(function (m) { state[m.id] = m.def; });
    try {
      var doc = SBK.store && SBK.store.load ? SBK.store.load() : null;
      var sv = doc && doc[storeKey];
      if (sv && typeof sv === 'object') {
        if (sv.flags && typeof sv.flags === 'object') {
          Object.keys(sv.flags).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(state, k)) state[k] = !!sv.flags[k]; });
        }
        if (typeof sv.custom === 'string') customRule = sv.custom;
      }
    } catch (e) {}

    var box = h('div', { 'class': 'sbk-mods' });
    var statEl = h('div', { 'class': 'sbk-mods__stat' });
    var listHost = h('div', { 'class': 'sbk-col' });
    var ta = null;

    function persist() {
      var patch = {};
      patch[storeKey] = { flags: Object.assign({}, state), custom: customRule };
      try {
        if (SBK.store && SBK.store.merge) SBK.store.merge(patch);
        if (SBK.store && SBK.store.flush) SBK.store.flush();
      } catch (e) {}
      listeners.forEach(function (fn) { try { fn(active(), customRule); } catch (er) {} });
    }

    function active() {
      return defs.filter(function (m) { return !!state[m.id]; });
    }

    function set(id, on) {
      var target = null;
      for (var i = 0; i < defs.length; i++) if (defs[i].id === id) { target = defs[i]; break; }
      if (!target) return false;
      var next = !!on;
      if (next && target.exclusiveGroup) {
        var dropped = [];
        defs.forEach(function (other) {
          if (other.id !== target.id && other.exclusiveGroup === target.exclusiveGroup && state[other.id]) {
            state[other.id] = false;
            dropped.push(other.label);
          }
        });
        if (dropped.length && SBK.ui && SBK.ui.toast) {
          SBK.ui.toast('\u5df2\u81ea\u52a8\u5173\u95ed\u4e92\u65a5 Mod\uff1a' + dropped.join('\u3001'), { tone: 'warn', duration: 2000 });
        }
      }
      state[target.id] = next;
      persist();
      draw();
      return next;
    }

    function promptText() {
      var onList = active();
      var lines = [o.syncHeader || '\u3010\u4e16\u754c Mod \u70ed\u66f4\u65b0\u3011'];
      if (onList.length) {
        lines.push('\u5f53\u524d\u5df2\u542f\u7528\uff1a' + onList.map(function (m) { return m.label + (m.desc ? '\uff08' + m.desc + '\uff09' : ''); }).join('\uff1b'));
      } else {
        lines.push('\u5f53\u524d\u672a\u542f\u7528\u4efb\u4f55\u7279\u6b8a Mod\uff08\u6309\u9ed8\u8ba4\u4e16\u754c\u89c2\u8fd0\u884c\uff09\u3002');
      }
      if (customRule.trim()) lines.push('\u8865\u5145\u79c1\u8bbe\uff1a' + customRule.trim());
      return lines.join('\n');
    }

    function syncToInput() {
      var txt = promptText();
      try {
        if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.set) {
          var cur = '';
          try { cur = SBK.sdk.input.get() || ''; } catch (e) {}
          SBK.sdk.input.set(cur ? (cur + '\n\n' + txt) : txt);
          if (SBK.ui && SBK.ui.toast) SBK.ui.toast('\u5df2\u540c\u6b65 ' + active().length + ' \u9879 Mod \u5230\u8f93\u5165\u6846', { tone: 'ok' });
          return true;
        }
      } catch (e) {}
      return false;
    }

    function draw() {
      var actCount = active().length;
      while (statEl.firstChild) statEl.removeChild(statEl.firstChild);
      statEl.appendChild(h('span', null, '\u5df2\u542f\u7528 '));
      statEl.appendChild(h('b', null, String(actCount)));
      statEl.appendChild(h('span', null, ' / ' + defs.length + ' \u9879'));

      while (listHost.firstChild) listHost.removeChild(listHost.firstChild);
      var groups = [], bag = {};
      defs.forEach(function (m) {
        var g = m.group || '';
        if (!bag[g]) { bag[g] = []; groups.push(g); }
        bag[g].push(m);
      });
      groups.forEach(function (gName) {
        var kids = [];
        if (gName) kids.push(h('div', { 'class': 'sbk-mods__gti' }, gName));
        bag[gName].forEach(function (m) {
          var on = !!state[m.id];
          var nmKids = [h('span', null, m.label)];
          if (m.tag) nmKids.push(h('span', { 'class': 'sbk-mods__tag' }, m.tag));
          var txtKids = [h('div', { 'class': 'sbk-mods__nm' }, nmKids)];
          if (m.desc) txtKids.push(h('div', { 'class': 'sbk-mods__ds' }, m.desc));
          var btn = h('button', {
            type: 'button', 'class': 'sbk-mods__item' + (on ? ' sbk-mods__item--on' : ''),
            onclick: function (e) { stop(e); set(m.id, !state[m.id]); }
          }, [h('div', { 'class': 'sbk-mods__txt' }, txtKids), h('span', { 'class': 'sbk-mods__sw' })]);
          kids.push(btn);
        });
        listHost.appendChild(h('div', { 'class': 'sbk-mods__grp' }, kids));
      });
      if (ta) ta.value = customRule;
    }

    var resetBtn = h('button', {
      type: 'button', 'class': 'sbk-btn',
      onclick: function (e) { stop(e); defs.forEach(function (m) { state[m.id] = false; }); customRule = ''; persist(); draw(); }
    }, '\u5168\u90e8\u5173\u95ed');
    var syncBtn = h('button', {
      type: 'button', 'class': 'sbk-btn sbk-btn--accent',
      onclick: function (e) { stop(e); syncToInput(); }
    }, '\u540c\u6b65\u5230\u8f93\u5165\u6846');

    box.appendChild(h('div', { 'class': 'sbk-mods__top' }, [statEl]));
    box.appendChild(listHost);
    if (o.allowCustom !== false) {
      ta = h('textarea', { 'class': 'sbk-mods__ta', placeholder: o.customPlaceholder || '\u8865\u5145\u81ea\u5b9a\u4e49\u4e16\u754c\u89c4\u5219\u6216\u79c1\u8bbe\uff08\u53ef\u9009\uff09\u2026' });
      ta.addEventListener('change', function () { customRule = ta.value; persist(); });
      box.appendChild(ta);
    }
    box.appendChild(h('div', { 'class': 'sbk-mods__acts' }, [resetBtn, syncBtn]));
    draw();

    return {
      el: function () { return box; },
      active: active,
      isOn: function (id) { return !!state[id]; },
      set: set,
      toggle: function (id) { return set(id, !state[id]); },
      promptText: promptText,
      syncToInput: syncToInput,
      reset: function () { defs.forEach(function (m) { state[m.id] = m.def; }); customRule = ''; persist(); draw(); },
      onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
    };
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.mods = mods;
  SBK.log('ui-mods 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
