/* theme-panel —— SBK 3.0 主题偏好面板：可视化风格包卡片、开关滑块与微调控件。
   公开：扩展 SBK.theme.prefs 的 form / panel / pane / toggle / open / close。
   依赖 theme.js，晚于它装载；只通过 SBK._themeKit 取状态。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] theme-panel.js loaded before core.js'); return; }
  if (!SBK.claim('theme-panel')) return;

  var d = W.document;
  var prefs = SBK.theme && SBK.theme.prefs;
  var kit = SBK._themeKit;
  if (!prefs || !kit || typeof kit.configure !== 'function' || typeof kit.onChange !== 'function') {
    SBK.warn('theme-panel.js needs theme.js');
    return;
  }

  var SET_ID = 'sbk-set-css';
  var SET_CSS = [
    '.sbk-set{display:flex;flex-direction:column;gap:12px}',
    '.sbk-set__hd{font-size:11px;font-weight:700;letter-spacing:.05em;color:var(--chat-text-muted);margin-bottom:4px}',
    '.sbk-set__swatches{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
    '.sbk-set__sw{appearance:none;-webkit-appearance:none;display:flex;align-items:center;justify-content:space-between;gap:6px;' +
      'padding:8px 10px;border-radius:10px;border:1px solid var(--sbk-line,var(--chat-border));' +
      'background:var(--sbk-lift,rgba(255,255,255,.045));color:var(--chat-text);font:600 12px/1.3 inherit;cursor:pointer;transition:all .15s ease}',
    '.sbk-set__sw:hover{border-color:var(--chat-accent)}',
    '.sbk-set__sw--on{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 16%,var(--sbk-lift,rgba(255,255,255,.05)));color:var(--chat-accent)}',
    '.sbk-set__dot{width:8px;height:8px;border-radius:99px;background:var(--chat-border);flex-shrink:0}',
    '.sbk-set__sw--on .sbk-set__dot{background:var(--chat-accent);box-shadow:0 0 8px var(--chat-accent)}',
    '.sbk-set__row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:38px;' +
      'padding:4px 0;border-bottom:1px solid var(--sbk-line,rgba(255,255,255,.06))}',
    '.sbk-set__row:last-child{border-bottom:0}',
    '.sbk-set__label{flex:1 1 auto;min-width:0;color:var(--chat-text-muted,#c5c5c5);font-size:12.5px}',
    '.sbk-set__note{font-size:11.5px;color:var(--chat-text-muted);line-height:1.5}',
    '.sbk-set__ctl{flex:0 0 auto;display:flex;align-items:center;gap:8px}',
    '.sbk-set__ctl input{color-scheme:inherit;background:var(--chat-input-bg,#1e1f24);color:var(--chat-input-text,#fff);' +
      'border:1px solid var(--sbk-line,var(--chat-border));border-radius:8px;font:inherit;font-size:12.5px;padding:4px 8px}',
    '.sbk-set__ctl input[type="number"]{width:68px;text-align:right}',
    '.sbk-set__ctl input[type="color"]{width:38px;height:28px;padding:2px;cursor:pointer}',
    '.sbk-set__ctl input[type="range"]{width:104px;padding:0;border:0;background:transparent;accent-color:var(--chat-accent)}',
    '.sbk-set__ctl input[type="checkbox"]{width:18px;height:18px;accent-color:var(--chat-accent,#ff6d97);cursor:pointer}',
    '.sbk-set__out{min-width:38px;text-align:right;font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--chat-text,#fff)}',
    '.sbk-set__grp{padding:6px 10px;border-radius:11px;background:var(--sbk-lift,rgba(255,255,255,.04));border:1px solid var(--sbk-line,var(--chat-border))}',
    '.sbk-set__grp--off{opacity:.5}.sbk-set__grp--off .sbk-set__ctl{pointer-events:none}',
    '.sbk-set__act{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding-top:4px}'
  ].join('');

  function setCss() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1 && kids[i].id === SET_ID) { el = kids[i]; break; }
    }
    if (!el) { el = d.createElement('style'); el.id = SET_ID; head.appendChild(el); }
    if (el.textContent !== SET_CSS) el.textContent = SET_CSS;
    return el;
  }

  var H = SBK.dom.h;
  var HEX = /^#[0-9a-fA-F]{6}$/;
  function row(label, ctl) {
    return H('div', { 'class': 'sbk-set__row' }, [
      H('div', { 'class': 'sbk-set__label' }, label),
      H('div', { 'class': 'sbk-set__ctl' }, ctl)
    ]);
  }

  function fieldRow(f, ctls) {
    var el, out = null;
    if (f.kind === 'color') el = H('input', { type: 'color' });
    else if (f.unit === '%') {
      el = H('input', { type: 'range', min: f.min, max: f.max, step: f.step });
      out = H('span', { 'class': 'sbk-set__out' });
    } else {
      el = H('input', { type: 'number', min: f.min, max: f.max, step: f.step });
      el.setAttribute('inputmode', f.kind === 'int' ? 'numeric' : 'decimal');
    }
    function readout() { if (out) out.textContent = el.value + '%'; }
    function fill() {
      var v = prefs.get(f.key);
      if (f.kind === 'color') el.value = HEX.test(String(v || '')) ? v : '#000000';
      else el.value = String(v === undefined || v === null ? f.def : v);
      readout();
    }
    function commit() {
      var v = f.kind === 'color' ? String(el.value) : parseFloat(el.value);
      if (!prefs.set(f.key, v)) fill();
      else readout();
    }
    el.addEventListener('change', commit);
    if (out) el.addEventListener('input', readout);
    ctls.push({ el: el, fill: fill });
    return row(f.label, out ? [el, out] : el);
  }

  var syncForms = [];
  function syncAll() {
    for (var i = syncForms.length - 1; i >= 0; i--) {
      var rec = syncForms[i];
      if (rec.box && rec.box.isConnected === false) { syncForms.splice(i, 1); continue; }
      try { rec.refresh(); } catch (e) {}
    }
  }

  function form() {
    setCss();
    var box = H('div', { 'class': 'sbk-set' }), ctls = [], list, fields, i, swBtns = [], grp, r1, r2;
    list = prefs.presets();
    if (list.length) {
      var swWrap = H('div', { 'class': 'sbk-set__swatches' });
      var allNames = [''].concat(list);
      for (i = 0; i < allNames.length; i++) {
        (function (nm) {
          var b = H('button', {
            type: 'button', 'class': 'sbk-set__sw',
            onclick: function () { prefs.preset(nm); refresh(); }
          }, [H('span', null, nm || '\u9ed8\u8ba4'), H('span', { 'class': 'sbk-set__dot' })]);
          swBtns.push({ name: nm, el: b });
          swWrap.appendChild(b);
        })(allNames[i]);
      }
      box.appendChild(H('div', null, [H('div', { 'class': 'sbk-set__hd' }, '\u98ce\u683c\u5305'), swWrap]));
    }

    var cb = H('input', { type: 'checkbox', onchange: function () { prefs.enabled(cb.checked); refresh(); } });
    var scopeLabel = H('span'), scopeNote = H('div', { 'class': 'sbk-set__note' });
    box.appendChild(row(scopeLabel, cb));
    box.appendChild(scopeNote);

    grp = H('div', { 'class': 'sbk-set__grp' });
    fields = prefs.fields();
    for (i = 0; i < fields.length; i++) grp.appendChild(fieldRow(fields[i], ctls));
    box.appendChild(grp);

    r1 = H('button', { type: 'button', 'class': 'sbk-btn', onclick: function () { prefs.reset(); refresh(); } }, '\u6062\u590d\u5f53\u524d\u9ed8\u8ba4');
    r2 = H('button', { type: 'button', 'class': 'sbk-btn', onclick: function () { prefs.resetAll(); refresh(); } }, '\u5168\u90e8\u91cd\u7f6e');
    box.appendChild(H('div', { 'class': 'sbk-set__act' }, [r1, r2]));

    function refresh() {
      var j, curP = prefs.preset();
      var hostSkin = kit.configure().staticHostStyles;
      scopeLabel.textContent = hostSkin ? '\u542f\u7528\u9605\u8bfb\u4e3b\u9898' : '\u542f\u7528\u7f8e\u5316\uff08\u5173\u95ed\uff1d\u8ddf\u968f\u5e73\u53f0\uff09';
      scopeNote.textContent = hostSkin ? '\u5173\u95ed\u540e\u9605\u8bfb\u914d\u8272\u8ddf\u968f\u5e73\u53f0\uff1b\u5bbf\u4e3b\u76ae\u80a4\u4e0d\u53d7\u6b64\u5f00\u5173\u63a7\u5236\u3002' : '';
      scopeNote.style.display = hostSkin ? '' : 'none';
      cb.checked = prefs.enabled();
      for (j = 0; j < swBtns.length; j++) {
        swBtns[j].el.setAttribute('class', 'sbk-set__sw' + (swBtns[j].name === curP ? ' sbk-set__sw--on' : ''));
        swBtns[j].el.disabled = !prefs.enabled();
      }
      for (j = 0; j < ctls.length; j++) {
        ctls[j].fill();
        ctls[j].el.disabled = !prefs.enabled();
      }
      grp.setAttribute('class', 'sbk-set__grp' + (prefs.enabled() ? '' : ' sbk-set__grp--off'));
      r1.disabled = !prefs.enabled();
    }
    refresh();
    syncForms.push({ box: box, refresh: refresh });
    return box;
  }

  var setNode = null;
  function setPanel() {
    if (setNode) return setNode;
    var mk = SBK.ui && SBK.ui.panel;
    if (typeof mk !== 'function') { SBK.warn('theme.prefs.panel needs SBK.ui.panel'); return null; }
    var cfg = kit.configure();
    setNode = mk({
      id: 'sbk-set', side: 'right', mode: 'drawer', drag: false,
      title: cfg.title, width: cfg.width || undefined,
      content: function () { return form(); }
    });
    var b = setNode.ball();
    if (b) b.style.display = 'none';
    return setNode;
  }

  kit.onChange(syncAll);
  prefs.form = form;
  prefs.panel = setPanel;
  prefs.pane = form;
  prefs.toggle = function () { var p = setPanel(); if (p) p.toggle(); return p; };
  prefs.open = function () { var p = setPanel(); if (p) p.open(); return p; };
  prefs.close = function () { if (setNode) setNode.close(); return setNode; };
  SBK.log('theme-panel 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
