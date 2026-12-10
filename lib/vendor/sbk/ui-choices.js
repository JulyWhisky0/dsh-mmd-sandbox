/* ui-choices —— SBK 3.0 行动选项栏：支持 <选项>/[选项] 块、[选项=标题|说明] 与 [短标题=正文] 行、
   多分组行动块（parseGroups）、追加草稿（sendMode:"append"）与列表底端吸底坞站（choices.dock）。
   公开：SBK.ui.choices(items, opts) 及 choices.parse / parseGroups / hydrate / dock / auto。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-choices.js loaded before core.js'); return; }
  if (!SBK.claim('ui-choices')) return;
  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-choices: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, CSS_ID = 'sbk-ch-css';
  var CSS = [
    '.sbk-ch{display:flex;flex-direction:column;gap:8px;margin-top:10px;padding:11px 12px;border:1px solid var(--sbk-line,var(--chat-border));border-radius:var(--sbk-radius,14px);background:linear-gradient(165deg,color-mix(in srgb,var(--chat-accent) 6%,var(--chat-surface)),var(--chat-surface) 55%);color:var(--chat-text);white-space:normal;box-shadow:0 4px 18px rgba(0,0,0,.18)}',
    '.sbk-ch__hd{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-ch__ti{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--chat-text-muted)}',
    '.sbk-ch__ti::before{content:"";width:3px;height:11px;border-radius:99px;background:var(--chat-accent)}',
    '.sbk-ch__tog{appearance:none;-webkit-appearance:none;padding:2px 9px;border:1px solid var(--sbk-line,var(--chat-border));border-radius:999px;background:var(--sbk-lift,rgba(255,255,255,.05));color:var(--chat-text-muted);font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-ch__list{display:flex;flex-direction:column;gap:6px}',
    '.sbk-ch--grid .sbk-ch__list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
    '.sbk-ch--collapsed .sbk-ch__list,.sbk-ch-dock--collapsed .sbk-ch-dock__bd{display:none}',
    '.sbk-ch__btn{appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:9px 11px;border:1px solid var(--sbk-line,var(--chat-border));border-radius:11px;background:var(--sbk-lift,rgba(255,255,255,.045));color:var(--chat-text);text-align:left;font:inherit;cursor:pointer;transition:transform .14s ease,border-color .16s ease,background .16s ease,box-shadow .16s ease}',
    '.sbk-ch__btn:hover{border-color:var(--chat-accent);background:var(--sbk-lift-2,rgba(255,255,255,.08));transform:translateY(-1px);box-shadow:0 4px 14px color-mix(in srgb,var(--chat-accent) 18%,transparent)}',
    '.sbk-ch__btn:active{transform:translateY(0);opacity:.86}',
    '.sbk-ch__btn--picked{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 15%,var(--sbk-lift,rgba(255,255,255,.05)))}',
    '.sbk-ch__key{flex:0 0 auto;min-width:24px;height:24px;padding:0 5px;border-radius:7px;background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent);font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;justify-content:center}',
    '.sbk-ch__btn--picked .sbk-ch__key{background:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-ch__col{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.sbk-ch__txt{font-size:13px;font-weight:600;line-height:1.35;color:var(--chat-text)}',
    '.sbk-ch__ds{font-size:11.5px;line-height:1.45;color:var(--chat-text-muted)}',
    '.sbk-ch__tag{flex:0 0 auto;padding:1px 7px;border-radius:999px;border:1px solid var(--sbk-line,var(--chat-border));color:var(--chat-text-muted);font-size:10.5px;white-space:nowrap}',
    '.sbk-ch__arr{flex:0 0 auto;font-size:16px;color:var(--chat-text-muted);opacity:.6;transition:transform .15s ease}',
    '.sbk-ch__btn:hover .sbk-ch__arr{color:var(--chat-accent);opacity:1;transform:translateX(2px)}',
    '.sbk-ch-dock{position:sticky;bottom:6px;z-index:20;margin:8px 0 2px;padding:8px 10px;border-radius:14px;border:1px solid var(--sbk-line,var(--chat-border));background:color-mix(in srgb,var(--chat-surface) 92%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:var(--chat-text);white-space:normal;box-shadow:0 6px 20px rgba(0,0,0,.22)}',
    '.sbk-ch-dock__bd{display:flex;flex-direction:column;gap:7px;margin-top:7px}',
    '.sbk-ch-dock__grp{display:flex;flex-direction:column;gap:5px}',
    '.sbk-ch-dock__gl{font-size:11px;font-weight:700;color:var(--chat-text-muted);letter-spacing:.03em}',
    '.sbk-ch-dock__pills{display:flex;flex-wrap:wrap;gap:6px}',
    '.sbk-ch-dock__pill{appearance:none;-webkit-appearance:none;padding:5px 10px;border-radius:999px;border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.06));color:var(--chat-text);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:border-color .15s ease,background .15s ease}',
    '.sbk-ch-dock__pill:hover{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 14%,transparent)}',
    '.sbk-ch-dock__pill--picked{border-color:var(--chat-accent);background:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '@media (max-width:420px){.sbk-ch--grid .sbk-ch__list{grid-template-columns:1fr}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
    return el;
  }
  function escRe(s) { return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function parseChoices(raw) {
    var text = String(raw || '').replace(/^\s*[<\[【][^>\]】=＝]+[>\]】]\s*|\s*[<\[【][\/／][^>\]】=＝]+[>\]】]\s*$/g, '');
    var lines = text.split(/\r?\n/), out = [], i, ln, bm, gm, k0, v0, parts, key, label, desc, send, tag;
    for (i = 0; i < lines.length; i++) {
      ln = lines[i].trim().replace(/^[-*+•]\s+/, '');
      if (!ln) continue;
      bm = /^\[(?:选项|行动|抉择)\s*[=＝]\s*([\s\S]+)\]$/.exec(ln);
      if (bm) { ln = bm[1].trim(); }
      else {
        gm = /^\[([^\[\]=＝]{1,24})\s*[=＝]\s*([\s\S]+)\]$/.exec(ln);
        if (gm) {
          k0 = gm[1].trim(); v0 = gm[2].trim();
          parts = v0.split(/[|｜]/).map(function (s) { return s.trim(); });
          out.push(parts.length >= 2
            ? { key: '', label: k0, desc: parts[0], send: parts[1] || parts[0], tag: parts[2] || '' }
            : { key: '', label: k0, desc: v0, send: v0 || k0, tag: '' });
          continue;
        }
      }
      parts = ln.split(/[|｜]/).map(function (s) { return s.trim(); });
      if (parts.length >= 3) { key = parts[0]; label = parts[1] || parts[0]; desc = ''; send = parts[2] || label; tag = parts[3] || ''; }
      else if (parts.length === 2) { key = ''; label = parts[0]; desc = parts[1]; send = parts[1] || parts[0]; tag = ''; }
      else {
        var m = /^([A-Za-z0-9]{1,3})[\.、:：)\]]\s*(.+)$/.exec(parts[0]);
        if (m) { key = m[1]; label = m[2]; desc = ''; send = m[2]; tag = ''; }
        else { key = ''; label = parts[0]; desc = ''; send = parts[0]; tag = ''; }
      }
      if (label) out.push({ key: key, label: label, desc: desc, send: send, tag: tag });
    }
    return out;
  }

  function normGroups(tags) {
    var src = Array.isArray(tags) && tags.length ? tags : ['玩家行动', 'NPC行动', '选项'], out = [], i, it;
    for (i = 0; i < src.length; i++) {
      it = src[i];
      if (typeof it === 'string' && it.trim()) out.push({ tag: it.trim(), label: it.trim(), tone: '' });
      else if (it && typeof it === 'object' && typeof it.tag === 'string' && it.tag.trim()) {
        out.push({ tag: it.tag.trim(), label: String(it.label || it.tag).trim(), tone: String(it.tone || '') });
      }
    }
    return out;
  }

  function parseGroups(raw, tags) {
    var text = String(raw || ''), defs = normGroups(tags), out = [], i, g, re, m, items, block;
    if (!text) return out;
    for (i = 0; i < defs.length; i++) {
      g = defs[i];
      re = new RegExp('[<\\[【]\\s*' + escRe(g.tag) + '\\s*[>\\]】]([\\s\\S]*?)[<\\[【]\\s*[\\/／]\\s*' + escRe(g.tag) + '\\s*[>\\]】]', 'g');
      block = '';
      while ((m = re.exec(text)) !== null) block = m[1];
      if (!block) continue;
      items = parseChoices(block);
      if (items.length) out.push({ tag: g.tag, label: g.label, tone: g.tone, items: items });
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
  function appendDraft(text, sep) {
    var S = SBK.sdk || {}, s = String(text || ''), glue = sep === undefined ? '\n' : String(sep);
    if (!s) return false;
    if (S.input && typeof S.input.add === 'function') {
      try {
        var cur = typeof S.input.get === 'function' ? String(S.input.get() || '').trim() : '';
        S.input.add((cur ? glue : '') + s); return true;
      } catch (e) { SBK.warn('choices: input.add failed', e && e.code); }
    }
    if (S.input && typeof S.input.get === 'function' && typeof S.input.set === 'function') {
      try {
        var prev = String(S.input.get() || '').trim();
        S.input.set(prev ? prev + glue + s : s); return true;
      } catch (e) { SBK.warn('choices: input append fallback failed', e && e.code); }
    }
    return fillDraft(s);
  }
  function sendNow(text) {
    var S = SBK.sdk || {};
    if (S.message && typeof S.message.send === 'function') {
      try { S.message.send(String(text)); return true; } catch (e) { SBK.warn('choices: message.send failed', e && e.code); }
    }
    return fillDraft(text);
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function applyPick(target, mode, sep) {
    if (mode === 'confirm' && SBK.ui && typeof SBK.ui.sheet === 'function') {
      SBK.ui.sheet({
        title: '确认发送行动', message: target,
        actions: [
          { label: '仅填入草稿', onSelect: function () { fillDraft(target); } },
          { label: '确认发送', tone: 'accent', onSelect: function () { sendNow(target); } }
        ]
      });
      return true;
    }
    var ok = mode === 'append' ? appendDraft(target, sep) : fillDraft(target);
    if (ok && SBK.ui && typeof SBK.ui.toast === 'function') {
      SBK.ui.toast(mode === 'append' ? '已追加到输入框' : '已填入输入框', { tone: 'info', duration: 1500 });
    }
    return ok;
  }

  function choices(items, opts) {
    css();
    var o = opts || {}, list = Array.isArray(items) ? items.slice() : parseChoices(items);
    var pending = false, collapsed = o.collapsed === true;
    var mode = o.sendMode === 'confirm' ? 'confirm' : (o.sendMode === 'append' ? 'append' : 'draft');
    var wrap = h('div', { 'class': 'sbk-ch' + (o.layout === 'grid' ? ' sbk-ch--grid' : '') + (collapsed ? ' sbk-ch--collapsed' : '') });
    var btns = [];

    if (o.title || o.collapsible) {
      var hdKids = [h('span', { 'class': 'sbk-ch__ti' }, String(o.title || '可选行动'))];
      if (o.collapsible) {
        var tog = h('button', {
          type: 'button', 'class': 'sbk-ch__tog',
          onclick: function (e) {
            stop(e); collapsed = !collapsed;
            wrap.setAttribute('class', 'sbk-ch' + (o.layout === 'grid' ? ' sbk-ch--grid' : '') + (collapsed ? ' sbk-ch--collapsed' : ''));
            tog.textContent = collapsed ? '展开' : '收起';
          }
        }, collapsed ? '展开' : '收起');
        hdKids.push(tog);
      }
      wrap.appendChild(h('div', { 'class': 'sbk-ch__hd' }, hdKids));
    }

    function pickItem(item, btn) {
      if (pending) return;
      pending = true; W.setTimeout(function () { pending = false; }, 350);
      for (var j = 0; j < btns.length; j++) btns[j].setAttribute('class', 'sbk-ch__btn');
      if (btn) btn.setAttribute('class', 'sbk-ch__btn sbk-ch__btn--picked');
      if (typeof o.onSelect === 'function') { try { o.onSelect(item); } catch (er) { SBK.warn('choices onSelect threw'); } return; }
      applyPick(item.send || item.label, mode, o.appendSeparator);
    }

    wrap.appendChild(h('div', { 'class': 'sbk-ch__list' }, list.map(function (item, idx) {
      var colKids = [h('span', { 'class': 'sbk-ch__txt' }, String(item.label))];
      if (item.desc) colKids.push(h('span', { 'class': 'sbk-ch__ds' }, String(item.desc)));
      var kids = [h('span', { 'class': 'sbk-ch__key' }, String(item.key || pad2(idx + 1))), h('span', { 'class': 'sbk-ch__col' }, colKids)];
      if (item.tag) kids.push(h('span', { 'class': 'sbk-ch__tag' }, String(item.tag)));
      kids.push(h('span', { 'class': 'sbk-ch__arr' }, '›'));
      var btn = h('button', { type: 'button', 'class': 'sbk-ch__btn' }, kids);
      btn.addEventListener('click', function (e) { stop(e); pickItem(item, btn); });
      btns.push(btn); return btn;
    })));
    return { el: function () { return wrap; }, count: function () { return list.length; }, items: function () { return list.slice(); } };
  }

  function dock(opts) {
    css();
    var o = opts || {}, defs = normGroups(o.groups || o.tags || (o.tag ? [o.tag] : null));
    var mode = o.sendMode === 'confirm' ? 'confirm' : (o.sendMode === 'draft' ? 'draft' : (o.sendMode === 'append' || defs.length > 1 ? 'append' : 'draft'));
    var collapsed = o.collapsed === true, lastGroups = [];
    var host = h('div', { 'class': 'sbk-ch-dock' + (collapsed ? ' sbk-ch-dock--collapsed' : ''), style: 'display:none' });
    var bd = h('div', { 'class': 'sbk-ch-dock__bd' });
    var tog = h('button', {
      type: 'button', 'class': 'sbk-ch__tog',
      onclick: function (e) {
        stop(e); collapsed = !collapsed;
        host.setAttribute('class', 'sbk-ch-dock' + (collapsed ? ' sbk-ch-dock--collapsed' : ''));
        tog.textContent = collapsed ? '展开' : '收起';
      }
    }, collapsed ? '展开' : '收起');
    var hdKids = [h('span', { 'class': 'sbk-ch__ti' }, String(o.title || '快捷行动'))];
    if (o.collapsible !== false) hdKids.push(tog);
    host.appendChild(h('div', { 'class': 'sbk-ch__hd' }, hdKids));
    host.appendChild(bd);

    function mount() {
      var target = o.container || (d.querySelector ? d.querySelector('[data-chat="list"]') : null);
      if (target && target.lastChild !== host) target.appendChild(host);
    }
    function clear() { lastGroups = []; while (bd.firstChild) bd.removeChild(bd.firstChild); host.style.display = 'none'; }
    function render(groups) {
      lastGroups = groups || [];
      while (bd.firstChild) bd.removeChild(bd.firstChild);
      if (!lastGroups.length) { host.style.display = 'none'; return 0; }
      lastGroups.forEach(function (g) {
        var pills = h('div', { 'class': 'sbk-ch-dock__pills' });
        g.items.forEach(function (item) {
          var b = h('button', { type: 'button', 'class': 'sbk-ch-dock__pill', title: item.desc || item.send || item.label }, String(item.label));
          b.addEventListener('click', function (e) {
            stop(e); b.setAttribute('class', 'sbk-ch-dock__pill sbk-ch-dock__pill--picked');
            if (typeof o.onSelect === 'function') { try { o.onSelect(item, g); } catch (er) { SBK.warn('choices.dock onSelect threw'); } return; }
            applyPick(item.send || item.label, mode, o.appendSeparator);
          });
          pills.appendChild(b);
        });
        bd.appendChild(h('div', { 'class': 'sbk-ch-dock__grp' }, (lastGroups.length > 1 || g.label) ? [h('div', { 'class': 'sbk-ch-dock__gl' }, g.label), pills] : [pills]));
      });
      host.style.display = ''; mount(); return lastGroups.length;
    }
    function update(text) { var parsed = parseGroups(text, defs); return parsed.length ? render(parsed) : 0; }
    var onMsg = function (p) { if (p && (!p.role || p.role === 'ai') && typeof p.content === 'string' && p.content) update(p.content); };
    SBK.on('mount', onMsg); SBK.on('done', onMsg); SBK.on('conversation:switch', clear);
    return { el: function () { return host; }, update: update, clear: clear, groups: function () { return lastGroups.slice(); } };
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

  choices.parse = parseChoices; choices.parseGroups = parseGroups; choices.hydrate = hydrate; choices.dock = dock;
  choices.auto = function (opts) {
    var o = opts || {};
    SBK.on('mount', function (p, root) { if (root) hydrate(root, o); });
    SBK.on('done', function (p, root) { if (root) hydrate(root, o); });
    if (o.dock === true || (Array.isArray(o.groups) && o.groups.length)) dock(o);
    return choices;
  };

  SBK.ui = SBK.ui || {}; SBK.ui.choices = choices;
  SBK.log('ui-choices 3.1 ready');
})(typeof window !== 'undefined' ? window : globalThis);
