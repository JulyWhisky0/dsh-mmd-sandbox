/* hud-rich —— SBK 3.0 富状态控件与 6 套视觉皮肤（hero / gauge / quote / choices / checklist / grid + 多角色页签样式）。
   依赖 core.js 与 hud.js；自动挂入 SBK._hudKit.TYPES 并在挂载时懒注入样式。
   坑：顶层不碰 DOM，样式注入放在 mount/done 或渲染函数调用内。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] hud-rich.js loaded before core.js');
    return;
  }
  if (!SBK.claim('hud-rich')) return;
  var kit = SBK._hudKit;
  if (!kit || !kit.TYPES) { SBK.warn('hud-rich.js loaded before hud.js'); return; }

  var d = W.document, TYPES = kit.TYPES, txt = kit.txt, isNum = kit.isNum, normMax = kit.normMax, deltaBadge = kit.deltaBadge;
  var pct = kit.pct || function (v, m) {
    var x = Number(v), y = Number(m);
    if (!isFinite(x) || !isFinite(y) || y <= 0) return 0;
    return Math.max(0, Math.min(100, x / y * 100));
  };

  var CSS_ID = 'sbk-rich-css';
  var CSS = [
    '.sbk-hero{display:flex;align-items:center;gap:11px;padding:9px 11px;border-radius:12px;background:linear-gradient(120deg,color-mix(in srgb,var(--chat-accent) 14%,transparent),var(--sbk-lift));border:1px solid color-mix(in srgb,var(--chat-accent) 22%,var(--sbk-line))}',
    '.sbk-hero__ava{flex:0 0 auto;width:40px;height:40px;border-radius:12px;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--chat-accent),color-mix(in srgb,var(--chat-accent) 55%,#111));color:var(--sbk-on-accent);font-size:17px;font-weight:700;box-shadow:0 3px 12px color-mix(in srgb,var(--chat-accent) 32%,transparent)}',
    '.sbk-hero__img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-hero__txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.sbk-hero__nm{font-size:15px;font-weight:700;color:var(--chat-text);line-height:1.25}',
    '.sbk-hero__sub{font-size:11.5px;color:var(--chat-text-muted)}',
    '.sbk-hero__bdg{flex:0 0 auto;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent)}',
    '.sbk-gauges{display:flex;flex-direction:column;gap:7px}',
    '.sbk-gauges--grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}',
    '.sbk-g{display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:11px;background:var(--sbk-lift);border:1px solid var(--sbk-line);transition:border-color .16s ease}',
    '.sbk-g--low{--sbk-tone:var(--sbk-info)}',
    '.sbk-g--mid{--sbk-tone:var(--chat-accent)}',
    '.sbk-g--high{--sbk-tone:var(--sbk-love);border-color:color-mix(in srgb,var(--sbk-love) 34%,var(--sbk-line));background:linear-gradient(155deg,color-mix(in srgb,var(--sbk-love) 9%,transparent),var(--sbk-lift))}',
    '.sbk-g__hd{display:flex;align-items:center;gap:8px}',
    '.sbk-g__lbl{flex:0 0 auto;min-width:34px;font-size:12.5px;font-weight:700;color:var(--chat-text);letter-spacing:.02em}',
    '.sbk-g__bar{height:7px}',
    '.sbk-g__num{flex:0 0 auto;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--sbk-tone,var(--chat-accent)) 16%,transparent);color:var(--sbk-tone,var(--chat-accent))}',
    '.sbk-g__desc{font-size:12.5px;line-height:1.62;color:var(--chat-text);opacity:.9;padding-top:2px;word-break:break-word}',
    '.sbk-g__fold{margin-top:1px}.sbk-g__ftog{font-size:11.5px;color:var(--chat-text-muted);cursor:pointer;list-style:none}',
    '.sbk-qt{position:relative;display:flex;flex-direction:column;gap:5px;padding:10px 13px;border-radius:12px;background:linear-gradient(135deg,color-mix(in srgb,var(--sbk-tone,var(--chat-accent)) 12%,transparent),var(--sbk-lift));border:1px solid color-mix(in srgb,var(--sbk-tone,var(--chat-accent)) 24%,var(--sbk-line));border-left:3px solid var(--sbk-tone,var(--chat-accent))}',
    '.sbk-qt__hd{display:flex;align-items:center;gap:5px}',
    '.sbk-qt__mark{font-family:Georgia,serif;font-size:18px;line-height:1;color:var(--sbk-tone,var(--chat-accent));opacity:.85}',
    '.sbk-qt__lbl{font-size:11px;font-weight:700;letter-spacing:.06em;color:var(--sbk-tone,var(--chat-accent))}',
    '.sbk-qt__txt{font-size:13px;line-height:1.68;color:var(--chat-text);white-space:pre-wrap;word-break:break-word}',
    '.sbk-ic{display:flex;flex-direction:column;gap:6px;padding-top:2px}',
    '.sbk-ic__hd{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.05em;color:var(--chat-text-muted)}',
    '.sbk-ic__hd::before{content:"";width:3px;height:11px;border-radius:99px;background:var(--chat-accent)}',
    '.sbk-ic__list{display:flex;flex-direction:column;gap:6px}',
    '.sbk-ic--grid .sbk-ic__list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
    '.sbk-ic__btn{appearance:none;-webkit-appearance:none;width:100%;display:flex;align-items:center;gap:10px;padding:9px 11px;text-align:left;border-radius:11px;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);font:inherit;cursor:pointer;transition:transform .14s ease,border-color .16s ease,background .16s ease,box-shadow .16s ease}',
    '.sbk-ic__btn:hover{border-color:var(--chat-accent);background:var(--sbk-lift-2);transform:translateY(-1px);box-shadow:0 4px 14px color-mix(in srgb,var(--chat-accent) 18%,transparent)}',
    '.sbk-ic__btn:active{transform:translateY(0);opacity:.88}',
    '.sbk-ic__btn--picked{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 15%,var(--sbk-lift))}',
    '.sbk-ic__idx{flex:0 0 auto;min-width:24px;height:24px;padding:0 5px;border-radius:7px;background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent);font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;justify-content:center}',
    '.sbk-ic__btn--picked .sbk-ic__idx{background:var(--chat-accent);color:var(--sbk-on-accent)}',
    '.sbk-ic__col{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.sbk-ic__ti{font-size:13px;font-weight:600;color:var(--chat-text);line-height:1.35}',
    '.sbk-ic__ds{font-size:11.5px;color:var(--chat-text-muted);line-height:1.45}',
    '.sbk-ic__tag{flex:0 0 auto;padding:1px 7px;border-radius:999px;border:1px solid var(--sbk-line);font-size:10.5px;color:var(--chat-text-muted);white-space:nowrap}',
    '.sbk-ic__arr{flex:0 0 auto;font-size:16px;color:var(--chat-text-muted);opacity:.65;transition:transform .15s ease}',
    '.sbk-ic__btn:hover .sbk-ic__arr{color:var(--chat-accent);opacity:1;transform:translateX(2px)}',
    '.sbk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:6px}',
    '.sbk-tile{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border-radius:10px;background:var(--sbk-lift);border:1px solid var(--sbk-line)}',
    '.sbk-tile__k{font-size:10.5px;color:var(--chat-text-muted)}',
    '.sbk-tile__v{font-size:12.5px;font-weight:600;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-rules{display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
    '.sbk-rules__list{display:flex;flex-wrap:wrap;gap:5px}',
    '.sbk-rule-pill{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--chat-accent) 12%,transparent);border:1px solid color-mix(in srgb,var(--chat-accent) 26%,transparent);color:var(--chat-text);font-size:11px}',
    '.sbk-rule-pill::before{content:"";width:5px;height:5px;border-radius:99px;background:var(--chat-accent)}',
    '@media (max-width:480px){.sbk-gauges--grid,.sbk-ic--grid .sbk-ic__list{grid-template-columns:1fr}}'
  ].join('');

  function ensureCss() {
    if (!d) return;
    var head = d.head || d.documentElement;
    if (!head) return;
    var kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }
  SBK._ensureRichCss = ensureCss;

  var pickPending = false;
  function execChoice(btn, text, sendMode) {
    if (pickPending) return;
    pickPending = true;
    W.setTimeout(function () { pickPending = false; }, 320);
    try {
      var list = btn && btn.parentNode ? btn.parentNode.children : null;
      if (list) {
        for (var i = 0; i < list.length; i++) {
          var cls = list[i].getAttribute ? (list[i].getAttribute('class') || '') : '';
          if (cls.indexOf('sbk-ic__btn') >= 0) list[i].setAttribute('class', cls.replace(/\s*sbk-ic__btn--picked/g, ''));
        }
      }
      if (btn) btn.setAttribute('class', (btn.getAttribute('class') || 'sbk-ic__btn') + ' sbk-ic__btn--picked');
    } catch (e) {}
    var S = SBK.sdk || {};
    function fill() {
      if (S.input && typeof S.input.set === 'function') {
        try {
          S.input.set(String(text));
          if (SBK.ui && typeof SBK.ui.toast === 'function') SBK.ui.toast('\u5df2\u586b\u5165\u8f93\u5165\u6846', { tone: 'info', duration: 1500 });
          return true;
        } catch (e) { SBK.warn('hud choice input.set failed', e && e.code); }
      }
      return false;
    }
    if (sendMode === 'confirm' && SBK.ui && typeof SBK.ui.sheet === 'function') {
      SBK.ui.sheet({
        title: '\u786e\u8ba4\u53d1\u9001\u884c\u52a8', message: String(text),
        actions: [
          { label: '\u4ec5\u586b\u5165\u8349\u7a3f', onSelect: fill },
          {
            label: '\u786e\u8ba4\u53d1\u9001', tone: 'accent',
            onSelect: function () {
              if (S.message && typeof S.message.send === 'function') { try { S.message.send(String(text)); return; } catch (e) {} }
              fill();
            }
          }
        ]
      });
      return;
    }
    fill();
  }
  SBK._pickChoice = execChoice;

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function initialOf(name) { var s = String(name || '?').trim(); return s ? s.charAt(0) : '?'; }
  function heatClass(p) { return p >= 70 ? ' sbk-g--high' : (p >= 35 ? ' sbk-g--mid' : ' sbk-g--low'); }

  function parseChoiceEntries(f) {
    var list = Array.isArray(f.items) && f.items.length ? f.items : [{ raw: f.raw !== undefined ? f.raw : f.value }];
    var out = [], i, item, raw, parsed;
    for (i = 0; i < list.length; i++) {
      item = list[i];
      raw = item && typeof item === 'object' ? (item.raw !== undefined ? item.raw : txt(item)) : txt(item);
      if (!raw || !String(raw).trim()) continue;
      parsed = (SBK.parse && typeof SBK.parse.choiceItem === 'function')
        ? SBK.parse.choiceItem(raw)
        : (function () { var ps = String(raw).split(/[|｜]/); return { key: '', label: (ps[0] || '').trim(), desc: (ps[1] || '').trim(), send: String(raw).trim(), tag: '' }; })();
      if (parsed && parsed.label) out.push(parsed);
    }
    return out;
  }

  TYPES.hero = function (f) {
    ensureCss();
    var name = txt(f.value).trim();
    if (!name) return null;
    var opt = f.opt || {};
    var matched = typeof SBK._rosterLookup === 'function' ? SBK._rosterLookup(name) : null;
    var avaUrl = opt.avatar || (matched && matched.portrait) || '';
    var subTx = opt.subtitle || (matched && matched.role) || '';
    var bdgTx = opt.badge || (matched && matched.type) || '';
    var avaNode = avaUrl
      ? { t: 'span', c: 'sbk-hero__ava', k: [{ t: 'img', c: 'sbk-hero__img', src: String(avaUrl) }] }
      : { t: 'span', c: 'sbk-hero__ava', x: initialOf(name) };
    var info = [{ t: 'div', c: 'sbk-hero__nm', x: name }];
    if (subTx) info.push({ t: 'div', c: 'sbk-hero__sub', x: String(subTx) });
    var kids = [avaNode, { t: 'div', c: 'sbk-hero__txt', k: info }];
    if (bdgTx) kids.push({ t: 'span', c: 'sbk-hero__bdg', x: String(bdgTx) });
    return { t: 'div', c: 'sbk-hero', k: kids };
  };

  TYPES.gauge = function (f) {
    ensureCss();
    var v = isNum(f.value) ? f.value : 0, mx = normMax(f.max);
    if (mx === undefined) mx = 100;
    var p = pct(v, mx);
    var numTx = (f.unit === '%' || (mx === 100 && !(f.opt && f.opt.showMax))) ? (v + '%') : (v + '/' + mx);
    var desc = f.desc !== undefined ? String(f.desc).trim() : '';
    var cardTone = f.tone ? (' sbk-tone--' + f.tone) : heatClass(p);
    var barTone = f.tone ? (' sbk-bar--' + f.tone) : '';
    var hdKids = [
      { t: 'span', c: 'sbk-g__lbl', x: f.label || f.key },
      { t: 'div', c: 'sbk-bar sbk-g__bar' + barTone, k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + p.toFixed(1) + '%' }] },
      { t: 'span', c: 'sbk-g__num', x: numTx }
    ];
    var db = deltaBadge ? deltaBadge(f.delta) : null;
    if (db) hdKids.push(db);
    var kids = [{ t: 'div', c: 'sbk-g__hd', k: hdKids }];
    if (desc) {
      if (f.opt && f.opt.collapsible) {
        kids.push({ t: 'details', c: 'sbk-g__fold', k: [{ t: 'summary', c: 'sbk-g__ftog', x: '\u67e5\u770b\u72b6\u6001\u63cf\u5199' }, { t: 'div', c: 'sbk-g__desc', x: desc }] });
      } else {
        kids.push({ t: 'div', c: 'sbk-g__desc', x: desc });
      }
    }
    return { t: 'div', c: 'sbk-g' + cardTone, k: kids };
  };

  TYPES.quote = function (f) {
    ensureCss();
    var s = txt(f.value).trim();
    if (!s) return null;
    var kids = [];
    if (f.label) kids.push({ t: 'div', c: 'sbk-qt__hd', k: [{ t: 'span', c: 'sbk-qt__mark', x: '\u201c' }, { t: 'span', c: 'sbk-qt__lbl', x: f.label }] });
    kids.push({ t: 'div', c: 'sbk-qt__txt', x: s });
    return { t: 'div', c: 'sbk-qt' + (f.tone ? ' sbk-tone--' + f.tone : ''), k: kids };
  };

  TYPES.checklist = function (f) {
    ensureCss();
    var items = [], i, raw, parts, j, s;
    var src = Array.isArray(f.items) && f.items.length ? f.items : [{ raw: f.raw !== undefined ? f.raw : txt(f.value) }];
    for (i = 0; i < src.length; i++) {
      raw = src[i] && typeof src[i] === 'object' ? (src[i].raw !== undefined ? src[i].raw : txt(src[i])) : txt(src[i]);
      parts = String(raw || '').split(/[,，、;；|｜]/);
      for (j = 0; j < parts.length; j++) { s = parts[j].trim(); if (s) items.push(s); }
    }
    if (!items.length) return null;
    var pills = [];
    for (i = 0; i < items.length; i++) pills.push({ t: 'span', c: 'sbk-rule-pill', x: items[i] });
    return { t: 'div', c: 'sbk-rules', k: (f.label ? [{ t: 'span', c: 'sbk-label', x: f.label }] : []).concat([{ t: 'div', c: 'sbk-rules__list', k: pills }]) };
  };

  TYPES.choices = function (f) {
    ensureCss();
    var list = parseChoiceEntries(f);
    if (!list.length) return null;
    var sendMode = (f.opt && f.opt.sendMode === 'confirm') ? 'confirm' : 'draft';
    var btns = [], i, it, sendStr, oc, inner, textCol;
    for (i = 0; i < list.length; i++) {
      it = list[i];
      sendStr = it.send || it.label;
      textCol = [{ t: 'span', c: 'sbk-ic__ti', x: it.label }];
      if (it.desc) textCol.push({ t: 'span', c: 'sbk-ic__ds', x: it.desc });
      inner = [{ t: 'span', c: 'sbk-ic__idx', x: it.key || pad2(i + 1) }, { t: 'span', c: 'sbk-ic__col', k: textCol }];
      if (it.tag) inner.push({ t: 'span', c: 'sbk-ic__tag', x: it.tag });
      inner.push({ t: 'span', c: 'sbk-ic__arr', x: '\u203a' });
      oc = "event.stopPropagation();if(window.SBK&&SBK._pickChoice)SBK._pickChoice(this," +
        JSON.stringify(sendStr).replace(/</g, '\\u003c') + "," + JSON.stringify(sendMode) + ");";
      btns.push({
        t: 'button', c: 'sbk-ic__btn', k: inner, oc: oc,
        on: (function (txtVal, sm) {
          return function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); execChoice(this, txtVal, sm); };
        })(sendStr, sendMode)
      });
    }
    var hd = f.label ? [{ t: 'div', c: 'sbk-ic__hd', x: f.label }] : [];
    return { t: 'div', c: 'sbk-ic' + (f.opt && f.opt.layout === 'grid' ? ' sbk-ic--grid' : ''), k: hd.concat([{ t: 'div', c: 'sbk-ic__list', k: btns }]) };
  };

  TYPES.grid = function (f) {
    ensureCss();
    var list = Array.isArray(f.value) ? f.value : [], tiles = [], i, c, vStr;
    for (i = 0; i < list.length; i++) {
      c = list[i];
      vStr = Array.isArray(c.value) ? c.value.join(' \u00b7 ') : txt(c.value);
      if (!vStr) continue;
      tiles.push({ t: 'div', c: 'sbk-tile', k: [{ t: 'span', c: 'sbk-tile__k', x: c.label || c.key }, { t: 'span', c: 'sbk-tile__v', x: vStr }] });
    }
    return tiles.length ? { t: 'div', c: 'sbk-grid', k: tiles } : null;
  };

  if (kit.BUILTIN) { kit.BUILTIN.hero = 1; kit.BUILTIN.quote = 1; }
  SBK.on('mount', ensureCss);
  SBK.log('hud-rich 3.0 ready (6 skins, hero/gauge/quote/choices/checklist/grid)');
})(typeof window !== 'undefined' ? window : globalThis);
