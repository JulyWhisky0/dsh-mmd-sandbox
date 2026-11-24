/* ui-codex —— 人物图鉴/档案：4 种版式 + 搜索/标签筛选 + 未解锁剪影态 + 富详情抽屉 + 动态刷新。
   公开：SBK.ui.codex(opts) 与 SBK.ui.codex.layouts()。
   依赖 ui.js；nav 版式另需 ui-nav.js。
   坑：图片错误只走 addEventListener('error')，不写 onerror 属性。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-codex.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-codex')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-codex: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;
  var CSS_ID = 'sbk-cdx-css';
  var LAYOUTS = { single: 1, double: 1, nav: 1, swipe: 1 };
  var CSS = [
    '.sbk-cdx{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-cdx__bar-top{display:flex;flex-direction:column;gap:6px}',
    '.sbk-cdx__search{width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--chat-border);' +
      'border-radius:8px;background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:12px}',
    '.sbk-cdx__filters{display:flex;flex-wrap:wrap;gap:5px}',
    '.sbk-cdx__flt{appearance:none;-webkit-appearance:none;padding:3px 9px;border-radius:999px;' +
      'border:1px solid var(--chat-border);background:transparent;color:var(--chat-text-muted);' +
      'font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-cdx__flt--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-weight:600}',
    '.sbk-cdx__grid{display:grid;gap:10px;min-width:0}',
    '.sbk-cdx--single .sbk-cdx__grid{grid-template-columns:1fr}',
    '.sbk-cdx--double .sbk-cdx__grid{grid-template-columns:1fr 1fr}',
    '.sbk-cdx__c{display:flex;gap:10px;min-width:0;padding:8px;border:1px solid var(--chat-border);' +
      'border-radius:10px;background:var(--sbk-lift,rgba(255,255,255,.05));text-align:left;' +
      'font-family:inherit;color:var(--chat-text);cursor:default;transition:border-color .16s ease}',
    '.sbk-cdx__c--tap{cursor:pointer}',
    '.sbk-cdx__c--tap:hover{border-color:var(--chat-accent)}',
    '.sbk-cdx__c--lock{opacity:.58;border-style:dashed}',
    '.sbk-cdx--double .sbk-cdx__c{flex-direction:column;gap:6px;align-items:stretch}',
    '.sbk-cdx__ava{flex-shrink:0;width:56px;height:56px;border-radius:8px;overflow:hidden;' +
      'background:var(--chat-border);display:flex;align-items:center;justify-content:center}',
    '.sbk-cdx--double .sbk-cdx__ava{width:100%;height:96px}',
    '.sbk-cdx__ava img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-cdx__ava--bad img{display:none}',
    '.sbk-cdx__ini{color:var(--chat-text-muted);font-size:18px;font-weight:600}',
    '.sbk-cdx__txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
    '.sbk-cdx__nm{color:var(--chat-text);font-size:var(--sbk-cfs-sm,13px);font-weight:600;' +
      'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-cdx__ds{color:var(--chat-text-muted);font-size:var(--sbk-cfs-xs,12px);line-height:1.5}',
    '.sbk-cdx__tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}',
    '.sbk-cdx__tag{padding:1px 7px;border:1px solid var(--chat-border);border-radius:999px;' +
      'color:var(--chat-text-muted);font-size:11px}',
    '.sbk-cdx__strip{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;' +
      'scrollbar-width:none;-webkit-overflow-scrolling:touch}',
    '.sbk-cdx__strip::-webkit-scrollbar{display:none}',
    '.sbk-cdx__slide{flex:0 0 100%;scroll-snap-align:center;display:flex;flex-direction:column;gap:8px;min-width:0}',
    '.sbk-cdx__big{width:100%;height:190px;border-radius:10px;overflow:hidden;' +
      'background:var(--chat-border);display:flex;align-items:center;justify-content:center}',
    '.sbk-cdx__big img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-cdx__big--bad img{display:none}',
    '.sbk-cdx__bar{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-cdx__nav{flex-shrink:0;width:32px;height:32px;padding:0;border-radius:50%;' +
      'border:1px solid var(--chat-border);background:var(--chat-surface);color:var(--chat-text);' +
      'font-family:inherit;font-size:15px;line-height:1;cursor:pointer}',
    '.sbk-cdx__nav:hover{border-color:var(--chat-accent);color:var(--chat-accent)}',
    '.sbk-cdx__pos{color:var(--chat-text-muted);font-size:var(--sbk-cfs-xs,12px);font-variant-numeric:tabular-nums}',
    '.sbk-cdx__empty{color:var(--chat-text-muted);font-size:var(--sbk-cfs-sm,13px);padding:12px;text-align:center}',
    '.sbk-cdx-ov{position:fixed;inset:0;z-index:3720;display:flex;align-items:center;justify-content:center;padding:14px}',
    '.sbk-cdx-ov__mask{position:absolute;inset:0;background:rgba(0,0,0,.6)}',
    '.sbk-cdx-ov__box{position:relative;z-index:1;width:min(420px,100%);max-height:84vh;overflow:auto;' +
      'padding:14px;border:1px solid var(--chat-border);border-radius:14px;background:var(--chat-surface);' +
      'color:var(--chat-text);display:flex;flex-direction:column;gap:10px;box-shadow:var(--sbk-shadow,0 4px 18px rgba(0,0,0,.45))}',
    '.sbk-cdx-ov__hd{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-cdx-ov__img{width:100%;max-height:280px;border-radius:10px;overflow:hidden;background:var(--chat-border);' +
      'display:flex;align-items:center;justify-content:center}',
    '.sbk-cdx-ov__img img{width:100%;max-height:280px;object-fit:cover;display:block}',
    '.sbk-cdx-ov__meta{display:flex;flex-wrap:wrap;gap:6px}',
    '.sbk-cdx-ov__bio{font-size:13px;line-height:1.65;color:var(--chat-text);white-space:pre-wrap}',
    '@media (max-width:420px){.sbk-cdx--double .sbk-cdx__grid{grid-template-columns:1fr}' +
      '.sbk-cdx--double .sbk-cdx__c{flex-direction:row}.sbk-cdx--double .sbk-cdx__ava{width:56px;height:56px}' +
      '.sbk-cdx__big{height:150px}}'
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

  function initial(name) {
    var s = String(name || '?').replace(/^\s+/, '');
    return s ? s.charAt(0) : '?';
  }

  function avatar(e, cls) {
    var locked = e.locked === true;
    var kids = [h('span', { 'class': 'sbk-cdx__ini' }, locked ? '?' : initial(e.name))];
    var boxCls = cls;
    if (!locked && e.image) {
      var img = h('img', { src: String(e.image), alt: '', loading: 'lazy' });
      img.addEventListener('error', function () {
        if (bx) bx.setAttribute('class', boxCls + ' ' + boxCls.split(' ')[0] + '--bad');
      });
      kids.unshift(img);
    }
    var bx = h('div', { 'class': boxCls }, kids);
    return bx;
  }

  function tagRow(e) {
    var list = (e.tags || []).filter(function (x) { return x; });
    if (!list.length) return null;
    return h('div', { 'class': 'sbk-cdx__tags' }, list.map(function (x) {
      return h('span', { 'class': 'sbk-cdx__tag' }, String(x));
    }));
  }

  function codex(opts) {
    var o = opts || {};
    var allEntries = (o.entries || []).filter(function (e) { return e; }).map(function (e) { return Object.assign({}, e); });
    var layout = LAYOUTS[o.layout] ? o.layout : 'single';
    var onPick = typeof o.onSelect === 'function' ? o.onSelect : null;
    var wantDetail = o.detail !== false;
    var query = '', activeTag = '', navRef = null, swipeIdx = 0, detailOv = null;
    css();

    var box = h('div', { 'class': 'sbk-cdx sbk-cdx--' + layout });
    var controlsHost = h('div', { 'class': 'sbk-cdx__bar-top' });
    var bodyHost = h('div', { 'class': 'sbk-cdx__body' });
    box.appendChild(controlsHost);
    box.appendChild(bodyHost);

    function closeDetail() {
      if (detailOv && detailOv.parentNode) detailOv.parentNode.removeChild(detailOv);
      detailOv = null;
    }

    function openDetail(e) {
      if (!e || e.locked === true) return;
      closeDetail();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;
      var kids = [
        h('div', { 'class': 'sbk-cdx-ov__hd' }, [
          h('strong', null, String(e.name || '')),
          h('button', { type: 'button', 'class': 'sbk-x', onclick: function (ev) { stop(ev); closeDetail(); } }, '\u00d7')
        ])
      ];
      if (e.image) kids.push(avatar(e, 'sbk-cdx-ov__img'));
      var tg = tagRow(e);
      if (tg) kids.push(tg);
      if (e.meta && typeof e.meta === 'object') {
        var mk = Object.keys(e.meta);
        if (mk.length) {
          kids.push(h('div', { 'class': 'sbk-cdx-ov__meta' }, mk.map(function (k) {
            return h('span', { 'class': 'sbk-cdx__tag' }, k + ': ' + String(e.meta[k]));
          })));
        }
      }
      var bio = e.detail || e.bio || e.desc || '';
      if (bio) kids.push(h('div', { 'class': 'sbk-cdx-ov__bio' }, String(bio)));
      var cardBox = h('div', { 'class': 'sbk-cdx-ov__box' }, kids);
      armStop(cardBox);
      var mask = h('div', { 'class': 'sbk-cdx-ov__mask', onclick: function (ev) { stop(ev); closeDetail(); } });
      detailOv = h('div', { 'class': 'sbk-cdx-ov' }, [mask, cardBox]);
      slot.appendChild(detailOv);
    }

    function filtered() {
      var q = query.trim().toLowerCase();
      return allEntries.filter(function (e) {
        if (activeTag) {
          var tags = (e.tags || []).map(function (x) { return String(x); });
          if (tags.indexOf(activeTag) < 0) return false;
        }
        if (q) {
          if (e.locked === true) return false;
          var hay = [e.name, e.desc, e.bio, e.detail, e.category, (e.tags || []).join(' ')].join(' ').toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });
    }

    function card(e) {
      var locked = e.locked === true;
      var txtKids = [h('div', { 'class': 'sbk-cdx__nm' }, locked ? (e.lockedName || '???') : String(e.name === undefined ? '' : e.name))];
      var desc = locked ? (e.lockedHint || '\u5c1a\u672a\u89e3\u9501') : e.desc;
      if (desc) txtKids.push(h('div', { 'class': 'sbk-cdx__ds' }, String(desc)));
      if (!locked) {
        var tg = tagRow(e);
        if (tg) txtKids.push(tg);
      }
      var kids = [avatar(e, 'sbk-cdx__ava'), h('div', { 'class': 'sbk-cdx__txt' }, txtKids)];
      var clickable = !locked && (!!onPick || wantDetail);
      if (!clickable) return h('div', { 'class': 'sbk-cdx__c' + (locked ? ' sbk-cdx__c--lock' : '') }, kids);
      var b = h('button', { type: 'button', 'class': 'sbk-cdx__c sbk-cdx__c--tap' }, kids);
      b.addEventListener('click', function (ev) {
        stop(ev);
        if (onPick) { try { onPick(e, api); } catch (er) { SBK.warn('codex onSelect threw'); } }
        else if (wantDetail) openDetail(e);
      });
      return b;
    }

    function grid(list) {
      if (!list.length) return h('div', { 'class': 'sbk-cdx__empty' }, '\u6682\u65e0\u5339\u914d\u8bcd\u6761');
      return h('div', { 'class': 'sbk-cdx__grid' }, list.map(card));
    }

    function drawControls() {
      while (controlsHost.firstChild) controlsHost.removeChild(controlsHost.firstChild);
      if (!o.searchable && !o.filterable) { controlsHost.style.display = 'none'; return; }
      controlsHost.style.display = '';
      if (o.searchable) {
        var inp = h('input', {
          type: 'search', 'class': 'sbk-cdx__search',
          placeholder: o.searchPlaceholder || '\u641c\u7d22\u8bcd\u6761\u2026',
          value: query
        });
        inp.addEventListener('input', function () { query = inp.value; drawBody(); });
        controlsHost.appendChild(inp);
      }
      if (o.filterable) {
        var tags = [], seen = {};
        allEntries.forEach(function (e) {
          if (e.locked) return;
          (e.tags || []).forEach(function (t) {
            var s = String(t || '').trim();
            if (s && !seen[s]) { seen[s] = 1; tags.push(s); }
          });
        });
        if (tags.length) {
          var row = h('div', { 'class': 'sbk-cdx__filters' });
          var mkBtn = function (label, val) {
            var b = h('button', {
              type: 'button',
              'class': 'sbk-cdx__flt' + (activeTag === val ? ' sbk-cdx__flt--on' : ''),
              onclick: function (ev) { stop(ev); activeTag = val; drawControls(); drawBody(); }
            }, label);
            row.appendChild(b);
          };
          mkBtn('\u5168\u90e8', '');
          for (var i = 0; i < tags.length; i++) mkBtn(tags[i], tags[i]);
          controlsHost.appendChild(row);
        }
      }
    }

    function drawBody() {
      while (bodyHost.firstChild) bodyHost.removeChild(bodyHost.firstChild);
      navRef = null;
      var list = filtered();
      if (layout === 'nav') {
        var order = [], bag = {};
        list.forEach(function (e) {
          var k = e.category ? String(e.category) : '\u672a\u5206\u7c7b';
          if (!bag[k]) { bag[k] = []; order.push(k); }
          bag[k].push(e);
        });
        var mk = SBK.ui && SBK.ui.nav;
        if (typeof mk !== 'function') {
          SBK.warn('ui.codex: layout=nav needs ui-nav.js, falling back to a flat grid');
          bodyHost.appendChild(grid(list));
        } else {
          navRef = mk(order.map(function (k) {
            return { label: k, content: function () { return grid(bag[k]); } };
          }), {});
          bodyHost.appendChild(navRef.el());
        }
        return;
      }
      if (layout === 'swipe') {
        if (!list.length) { bodyHost.appendChild(h('div', { 'class': 'sbk-cdx__empty' }, '\u6682\u65e0\u8bcd\u6761')); return; }
        swipeIdx = 0;
        var strip = h('div', { 'class': 'sbk-cdx__strip' }, list.map(function (e) {
          var locked = e.locked === true;
          var kids = [avatar(e, 'sbk-cdx__big'),
                      h('div', { 'class': 'sbk-cdx__nm' }, locked ? (e.lockedName || '???') : String(e.name === undefined ? '' : e.name))];
          var desc = locked ? (e.lockedHint || '\u5c1a\u672a\u89e3\u9501') : e.desc;
          if (desc) kids.push(h('div', { 'class': 'sbk-cdx__ds' }, String(desc)));
          if (!locked) { var tg = tagRow(e); if (tg) kids.push(tg); }
          return h('div', { 'class': 'sbk-cdx__slide' }, kids);
        }));
        var pos = h('span', { 'class': 'sbk-cdx__pos' });
        function show(i) {
          swipeIdx = i < 0 ? 0 : (i >= list.length ? list.length - 1 : i);
          pos.textContent = (swipeIdx + 1) + ' / ' + list.length;
          try {
            var w = strip.clientWidth || 0;
            if (typeof strip.scrollTo === 'function') strip.scrollTo({ left: swipeIdx * w, behavior: 'smooth' });
            else strip.scrollLeft = swipeIdx * w;
          } catch (e) {}
        }
        var prev = h('button', { type: 'button', 'class': 'sbk-cdx__nav' }, '\u2039');
        var next = h('button', { type: 'button', 'class': 'sbk-cdx__nav' }, '\u203a');
        prev.addEventListener('click', function (e) { stop(e); show(swipeIdx - 1); });
        next.addEventListener('click', function (e) { stop(e); show(swipeIdx + 1); });
        bodyHost.appendChild(strip);
        bodyHost.appendChild(h('div', { 'class': 'sbk-cdx__bar' }, [prev, pos, next]));
        show(0);
        api.show = show;
        return;
      }
      bodyHost.appendChild(grid(list));
    }

    var api = {
      el: function () { return box; },
      layout: function () { return layout; },
      count: function () { return allEntries.length; },
      index: function () { return swipeIdx; },
      nav: function () { return navRef; },
      categories: function () {
        var order = [], seen = {};
        allEntries.forEach(function (e) {
          var k = e.category ? String(e.category) : '\u672a\u5206\u7c7b';
          if (!seen[k]) { seen[k] = 1; order.push(k); }
        });
        return order;
      },
      setEntries: function (next) {
        allEntries = (next || []).filter(function (e) { return e; }).map(function (e) { return Object.assign({}, e); });
        drawControls();
        drawBody();
        return api;
      },
      unlock: function (nameOrId) {
        var key = String(nameOrId || ''), changed = false;
        for (var i = 0; i < allEntries.length; i++) {
          if (String(allEntries[i].id || '') === key || String(allEntries[i].name || '') === key) {
            if (allEntries[i].locked) { allEntries[i].locked = false; changed = true; }
          }
        }
        if (changed) { drawControls(); drawBody(); }
        return changed;
      },
      filter: function (q, tag) {
        if (q !== undefined) query = String(q || '');
        if (tag !== undefined) activeTag = String(tag || '');
        drawControls();
        drawBody();
        return api;
      },
      openDetail: openDetail,
      closeDetail: closeDetail
    };

    drawControls();
    drawBody();
    return api;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.codex = codex;
  SBK.ui.codex.layouts = function () { return ['single', 'double', 'nav', 'swipe']; };
  SBK.log('ui-codex ready (codex)');
})(typeof window !== 'undefined' ? window : globalThis);
