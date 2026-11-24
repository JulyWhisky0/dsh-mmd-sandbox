/* ui-choices —— SBK 3.0 气泡内行动选项栏：支持 <选项> / [选项] 块与 [选项=标题|说明] 行，渲染精致双行交互卡片。
   公开：SBK.ui.choices(items, opts) 及 choices.parse / choices.hydrate / choices.auto。
   依赖 core.js 与 ui.js；可选 ui-feedback.js（toast / confirm sheet）。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-choices.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-choices')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-choices: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop;
  var CSS_ID = 'sbk-ch-css';
  var CSS = [
    '.sbk-ch{display:flex;flex-direction:column;gap:8px;margin-top:10px;padding:11px 12px;' +
      'border:1px solid var(--sbk-line,var(--chat-border));border-radius:var(--sbk-radius,14px);' +
      'background:linear-gradient(165deg,color-mix(in srgb,var(--chat-accent) 6%,var(--chat-surface)),var(--chat-surface) 55%);' +
      'color:var(--chat-text);white-space:normal;box-shadow:0 4px 18px rgba(0,0,0,.18)}',
    '.sbk-ch__hd{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-ch__ti{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--chat-text-muted)}',
    '.sbk-ch__ti::before{content:"";width:3px;height:11px;border-radius:99px;background:var(--chat-accent)}',
    '.sbk-ch__tog{appearance:none;-webkit-appearance:none;padding:2px 9px;border:1px solid var(--sbk-line,var(--chat-border));' +
      'border-radius:999px;background:var(--sbk-lift,rgba(255,255,255,.05));color:var(--chat-text-muted);font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-ch__list{display:flex;flex-direction:column;gap:6px}',
    '.sbk-ch--grid .sbk-ch__list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
    '.sbk-ch--collapsed .sbk-ch__list{display:none}',
    '.sbk-ch__btn{appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:10px;width:100%;min-height:42px;' +
      'padding:9px 11px;border:1px solid var(--sbk-line,var(--chat-border));border-radius:11px;' +
      'background:var(--sbk-lift,rgba(255,255,255,.045));color:var(--chat-text);text-align:left;font:inherit;cursor:pointer;' +
      'transition:transform .14s ease,border-color .16s ease,background .16s ease,box-shadow .16s ease}',
    '.sbk-ch__btn:hover{border-color:var(--chat-accent);background:var(--sbk-lift-2,rgba(255,255,255,.08));transform:translateY(-1px);' +
      'box-shadow:0 4px 14px color-mix(in srgb,var(--chat-accent) 18%,transparent)}',
    '.sbk-ch__btn:active{transform:translateY(0);opacity:.86}',
    '.sbk-ch__btn--picked{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 15%,var(--sbk-lift,rgba(255,255,255,.05)))}',
    '.sbk-ch__key{flex:0 0 auto;min-width:24px;height:24px;padding:0 5px;border-radius:7px;' +
      'background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent);font-size:11px;font-weight:700;' +
      'font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;justify-content:center}',
    '.sbk-ch__btn--picked .sbk-ch__key{background:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-ch__col{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.sbk-ch__txt{font-size:13px;font-weight:600;line-height:1.35;color:var(--chat-text)}',
    '.sbk-ch__ds{font-size:11.5px;line-height:1.45;color:var(--chat-text-muted)}',
    '.sbk-ch__tag{flex:0 0 auto;padding:1px 7px;border-radius:999px;border:1px solid var(--sbk-line,var(--chat-border));color:var(--chat-text-muted);font-size:10.5px;white-space:nowrap}',
    '.sbk-ch__arr{flex:0 0 auto;font-size:16px;color:var(--chat-text-muted);opacity:.6;transition:transform .15s ease}',
    '.sbk-ch__btn:hover .sbk-ch__arr{color:var(--chat-accent);opacity:1;transform:translateX(2px)}',
    '@media (max-width:420px){.sbk-ch--grid .sbk-ch__list{grid-template-columns:1fr}}'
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

  function parseChoices(raw) {
    var text = String(raw || '').replace(/^\s*[<\[【][^>\]】]+[>\]】]\s*|\s*[<\[【][\/／][^>\]】]+[>\]】]\s*$/g, '');
    var lines = text.split(/\r?\n/), out = [], i, ln, bm, parts, key, label, desc, send, tag;
    for (i = 0; i < lines.length; i++) {
      ln = lines[i].trim().replace(/^[-*+•]\s+/, '');
      if (!ln) continue;
      bm = /^\[(?:选项|行动|抉择)\s*[=＝]\s*([\s\S]+)\]$/.exec(ln);
      if (bm) ln = bm[1].trim();
      parts = ln.split(/[|｜]/).map(function (s) { return s.trim(); });
      if (parts.length >= 3) {
        key = parts[0]; label = parts[1] || parts[0]; desc = ''; send = parts[2] || label; tag = parts[3] || '';
      } else if (parts.length === 2) {
        key = ''; label = parts[0]; desc = parts[1]; send = parts[1] || parts[0]; tag = '';
      } else {
        var m = /^([A-Za-z0-9]{1,3})[\.、:：)\]]\s*(.+)$/.exec(parts[0]);
        if (m) { key = m[1]; label = m[2]; desc = ''; send = m[2]; tag = ''; }
        else { key = ''; label = parts[0]; desc = ''; send = parts[0]; tag = ''; }
      }
      if (label) out.push({ key: key, label: label, desc: desc, send: send, tag: tag });
    }
    return out;
  }

  function fillDraft(text) {
    var S = SBK.sdk || {};
    if (S.input && typeof S.input.set === 'function') {
      try { S.input.set(String(text)); return true; } catch (e) { SBK.warn('choices: input.set failed', e && e.code); }
    }
    return false;
  }
  function sendNow(text) {
    var S = SBK.sdk || {};
    if (S.message && typeof S.message.send === 'function') {
      try { S.message.send(String(text)); return true; } catch (e) { SBK.warn('choices: message.send failed', e && e.code); }
    }
    return fillDraft(text);
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function choices(items, opts) {
    css();
    var o = opts || {};
    var list = Array.isArray(items) ? items.slice() : parseChoices(items);
    var pending = false;
    var collapsed = o.collapsed === true;
    var mode = o.sendMode === 'confirm' ? 'confirm' : 'draft';
    var cls = 'sbk-ch' + (o.layout === 'grid' ? ' sbk-ch--grid' : '') + (collapsed ? ' sbk-ch--collapsed' : '');
    var wrap = h('div', { 'class': cls });
    var btns = [];

    if (o.title || o.collapsible) {
      var hdKids = [h('span', { 'class': 'sbk-ch__ti' }, String(o.title || '\u53ef\u9009\u884c\u52a8'))];
      if (o.collapsible) {
        var tog = h('button', {
          type: 'button', 'class': 'sbk-ch__tog',
          onclick: function (e) {
            stop(e);
            collapsed = !collapsed;
            wrap.setAttribute('class', 'sbk-ch' + (o.layout === 'grid' ? ' sbk-ch--grid' : '') + (collapsed ? ' sbk-ch--collapsed' : ''));
            tog.textContent = collapsed ? '\u5c55\u5f00' : '\u6536\u8d77';
          }
        }, collapsed ? '\u5c55\u5f00' : '\u6536\u8d77');
        hdKids.push(tog);
      }
      wrap.appendChild(h('div', { 'class': 'sbk-ch__hd' }, hdKids));
    }

    function pickItem(item, btn) {
      if (pending) return;
      pending = true;
      W.setTimeout(function () { pending = false; }, 350);
      for (var j = 0; j < btns.length; j++) btns[j].setAttribute('class', 'sbk-ch__btn');
      if (btn) btn.setAttribute('class', 'sbk-ch__btn sbk-ch__btn--picked');
      if (typeof o.onSelect === 'function') {
        try { o.onSelect(item); } catch (er) { SBK.warn('choices onSelect threw'); }
        return;
      }
      var target = item.send || item.label;
      if (mode === 'confirm' && SBK.ui && typeof SBK.ui.sheet === 'function') {
        SBK.ui.sheet({
          title: '\u786e\u8ba4\u53d1\u9001\u884c\u52a8', message: target,
          actions: [
            { label: '\u4ec5\u586b\u5165\u8349\u7a3f', onSelect: function () { fillDraft(target); } },
            { label: '\u786e\u8ba4\u53d1\u9001', tone: 'accent', onSelect: function () { sendNow(target); } }
          ]
        });
        return;
      }
      var ok = fillDraft(target);
      if (ok && SBK.ui && typeof SBK.ui.toast === 'function') {
        SBK.ui.toast('\u5df2\u586b\u5165\u8f93\u5165\u6846', { tone: 'info', duration: 1500 });
      }
    }

    var listBox = h('div', { 'class': 'sbk-ch__list' }, list.map(function (item, idx) {
      var colKids = [h('span', { 'class': 'sbk-ch__txt' }, String(item.label))];
      if (item.desc) colKids.push(h('span', { 'class': 'sbk-ch__ds' }, String(item.desc)));
      var kids = [
        h('span', { 'class': 'sbk-ch__key' }, String(item.key || pad2(idx + 1))),
        h('span', { 'class': 'sbk-ch__col' }, colKids)
      ];
      if (item.tag) kids.push(h('span', { 'class': 'sbk-ch__tag' }, String(item.tag)));
      kids.push(h('span', { 'class': 'sbk-ch__arr' }, '\u203a'));
      var btn = h('button', { type: 'button', 'class': 'sbk-ch__btn' }, kids);
      btn.addEventListener('click', function (e) { stop(e); pickItem(item, btn); });
      btns.push(btn);
      return btn;
    }));
    wrap.appendChild(listBox);
    return { el: function () { return wrap; }, count: function () { return list.length; }, items: function () { return list.slice(); } };
  }

  function hydrate(root, opts) {
    var nodes = SBK.dom.all(root, '.sbk-choices--raw'), i, n, parsed, ui;
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.getAttribute('class').indexOf('sbk-choices--done') >= 0) continue;
      parsed = parseChoices(n.textContent);
      if (!parsed.length) { n.setAttribute('class', 'sbk-snap sbk-choices--raw sbk-choices--done'); continue; }
      ui = choices(parsed, opts);
      while (n.firstChild) n.removeChild(n.firstChild);
      n.appendChild(ui.el());
      n.setAttribute('class', 'sbk-snap sbk-choices--raw sbk-choices--done');
    }
    return nodes.length;
  }

  choices.parse = parseChoices;
  choices.hydrate = hydrate;
  choices.auto = function (opts) {
    SBK.on('mount', function (p, root) { if (root) hydrate(root, opts); });
    SBK.on('done', function (p, root) { if (root) hydrate(root, opts); });
    return choices;
  };

  SBK.ui = SBK.ui || {};
  SBK.ui.choices = choices;
  SBK.log('ui-choices 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
