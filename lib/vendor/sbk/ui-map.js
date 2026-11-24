/* ui-map —— 交互地图：image 图片缩放/双指捏合/标记/多级 drill-down 与返回上级，以及 grid 文字格。
   公开：SBK.ui.map(opts) 与 SBK.ui.map.kinds()。
   依赖 core.js / ui.js；放置面由调用方决定。
   坑：缩放加在内层，标记自身反向 scale(1/z)，否则标记随图放大。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-map.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-map')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-map: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, clamp = kit.clamp;
  var CSS_ID = 'sbk-map-css';
  var CSS = [
    '.sbk-map{display:flex;flex-direction:column;gap:8px;min-width:0}',
    '.sbk-map__crumb{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--chat-text-muted)}',
    '.sbk-map__back{appearance:none;padding:3px 9px;border-radius:8px;border:1px solid var(--chat-border);background:var(--chat-surface);color:var(--chat-text);font:inherit;font-size:12px;cursor:pointer}',
    '.sbk-map__back:hover,.sbk-map__btn:hover{border-color:var(--chat-accent);color:var(--chat-accent)}',
    '.sbk-map__vp{position:relative;overflow:hidden;border:1px solid var(--chat-border);border-radius:10px;background:var(--chat-bg);height:var(--sbk-map-h,210px);touch-action:none;cursor:grab}',
    '.sbk-map__vp--drag{cursor:grabbing}',
    '.sbk-map__in{position:absolute;inset:0;transform-origin:0 0;will-change:transform}',
    '.sbk-map__img{width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;user-select:none}',
    '.sbk-map__pin{position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;padding:0;border-radius:50%;border:2px solid var(--sbk-on-accent,#fff);background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font:11px/1 inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.5);transform-origin:center}',
    '.sbk-map__pin:hover{filter:brightness(1.15)}',
    '.sbk-map__pin--here{background:var(--sbk-hp,#ff4d4f)}',
    '.sbk-map__pin--warn{background:var(--sbk-warn,#f59e0b)}',
    '.sbk-map__pin--love{background:var(--sbk-love,#f472b6)}',
    '.sbk-map__pin-b{position:absolute;top:-5px;right:-6px;min-width:14px;height:14px;padding:0 3px;border-radius:999px;background:var(--sbk-danger,#ef4444);color:#fff;font-size:9px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}',
    '.sbk-map__tip{position:absolute;max-width:74%;padding:7px 10px;border-radius:9px;background:var(--chat-more-item-bg,#2c2e32);border:1px solid var(--chat-accent);color:var(--chat-text);font-size:12px;line-height:1.45;box-shadow:var(--sbk-shadow,0 4px 18px rgba(0,0,0,.38));z-index:2;display:none}',
    '.sbk-map__tip--on{display:flex;flex-direction:column;gap:5px}',
    '.sbk-map__tip b{display:block;color:var(--chat-accent);font-size:13px}',
    '.sbk-map__tip-act{appearance:none;align-self:flex-start;margin-top:2px;padding:3px 9px;border-radius:7px;border:0;background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font:600 11px inherit;cursor:pointer}',
    '.sbk-map__bar{display:flex;align-items:center;gap:6px}',
    '.sbk-map__btn{width:30px;height:30px;padding:0;border-radius:8px;border:1px solid var(--chat-border);background:var(--chat-surface);color:var(--chat-text);font:15px/1 inherit;cursor:pointer}',
    '.sbk-map__z{color:var(--chat-text-muted);font-size:12px;font-variant-numeric:tabular-nums;min-width:38px;text-align:center}',
    '.sbk-map__where{flex:1;min-width:0;text-align:right;color:var(--chat-text-muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-map__grid{display:grid;gap:2px;padding:8px;border:1px solid var(--chat-border);border-radius:10px;background:var(--chat-bg);overflow:auto}',
    '.sbk-map__cell{aspect-ratio:1;min-width:18px;min-height:18px;padding:0;border:0;border-radius:4px;background:var(--sbk-lift,rgba(255,255,255,.05));color:var(--chat-text);font:13px/1 monospace;display:flex;align-items:center;justify-content:center;cursor:default}',
    '.sbk-map__cell--tap{cursor:pointer}.sbk-map__cell--tap:hover{background:var(--chat-border)}',
    '.sbk-map__cell--here{background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-weight:700}',
    '@media (max-width:420px){.sbk-map__vp{height:var(--sbk-map-h,176px)}}'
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

  var ZMIN = 1, ZMAX = 4;

  function imageMap(o) {
    var stack = [{
      name: String(o.title || '\u603b\u56fe'),
      src: o.src ? String(o.src) : '',
      marks: (o.marks || []).filter(function (m) { return m; }).slice()
    }];
    var z = 1, tx = 0, ty = 0, here = o.here ? String(o.here) : '';
    var img = null, inner = null, vp = null, tip = null, zTxt = null, whereTxt = null, crumbBar = null;
    var pins = [], api;

    function curLayer() { return stack[stack.length - 1]; }

    function applyTx() {
      if (!inner) return;
      var w = vp.clientWidth || 0, hh = vp.clientHeight || 0;
      var maxX = w * (z - 1), maxY = hh * (z - 1);
      tx = clamp(tx, -maxX, 0);
      ty = clamp(ty, -maxY, 0);
      inner.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + z + ')';
      for (var i = 0; i < pins.length; i++) pins[i].style.transform = 'scale(' + (1 / z) + ')';
      if (zTxt) zTxt.textContent = z.toFixed(1) + '\u00d7';
    }

    function zoom(next, ox, oy) {
      var prev = z;
      z = clamp(next, ZMIN, ZMAX);
      if (z === prev) return;
      var w = vp.clientWidth || 0, hh = vp.clientHeight || 0;
      var cx = ox === undefined ? w / 2 : ox, cy = oy === undefined ? hh / 2 : oy;
      tx = cx - (cx - tx) * (z / prev);
      ty = cy - (cy - ty) * (z / prev);
      applyTx();
    }

    function hideTip() { if (tip) tip.setAttribute('class', 'sbk-map__tip'); }

    function renderCrumb() {
      if (!crumbBar) return;
      while (crumbBar.firstChild) crumbBar.removeChild(crumbBar.firstChild);
      if (stack.length <= 1) { crumbBar.style.display = 'none'; return; }
      crumbBar.style.display = 'flex';
      var backBtn = h('button', { type: 'button', 'class': 'sbk-map__back', onclick: function (e) { stop(e); popLayer(); } }, '\u2039 \u8fd4\u56de\u4e0a\u7ea7');
      crumbBar.appendChild(backBtn);
      crumbBar.appendChild(h('span', null, stack.map(function (l) { return l.name; }).join(' \u203a ')));
    }

    function renderLayer() {
      var layer = curLayer();
      hideTip();
      if (img) {
        if (layer.src) { img.setAttribute('src', layer.src); img.style.display = 'block'; }
        else img.style.display = 'none';
      }
      for (var i = 0; i < pins.length; i++) if (pins[i].parentNode) pins[i].parentNode.removeChild(pins[i]);
      pins = layer.marks.map(function (m) {
        var isHere = here && String(m.name) === here;
        var toneCls = m.tone === 'warn' ? ' sbk-map__pin--warn' : (m.tone === 'love' ? ' sbk-map__pin--love' : '');
        var kids = [String(m.icon === undefined ? '' : m.icon)];
        if (m.badge !== undefined && m.badge !== null && m.badge !== '') {
          kids.push(h('span', { 'class': 'sbk-map__pin-b' }, String(m.badge)));
        }
        var b = h('button', {
          type: 'button',
          'class': 'sbk-map__pin' + toneCls + (isHere ? ' sbk-map__pin--here' : ''),
          title: String(m.name === undefined ? '' : m.name)
        }, kids);
        b.style.left = (parseFloat(m.x) || 0) + '%';
        b.style.top = (parseFloat(m.y) || 0) + '%';
        b.addEventListener('click', function (e) { stop(e); showTip(m); });
        inner.appendChild(b);
        return b;
      });
      z = 1; tx = 0; ty = 0;
      applyTx();
      renderCrumb();
    }

    function pushLayer(m) {
      stack.push({
        name: String(m.name || '\u5b50\u5730\u56fe'),
        src: String(m.map),
        marks: Array.isArray(m.marks) ? m.marks.filter(function (x) { return x; }).slice() : []
      });
      renderLayer();
    }

    function popLayer() {
      if (stack.length <= 1) return false;
      stack.pop();
      renderLayer();
      return true;
    }

    function showTip(m) {
      if (!tip) return;
      var kids = [h('b', null, String(m.name === undefined ? '' : m.name))];
      if (m.desc) kids.push(h('span', null, String(m.desc)));
      var actLabel = m.actionLabel || (typeof o.onAction === 'function' ? (o.actionLabel || '\u524d\u5f80') : '');
      if (actLabel && typeof o.onAction === 'function') {
        kids.push(h('button', {
          type: 'button', 'class': 'sbk-map__tip-act',
          onclick: function (ev) { stop(ev); try { o.onAction(m, api); } catch (er) { SBK.warn('map onAction threw'); } }
        }, String(actLabel)));
      }
      while (tip.firstChild) tip.removeChild(tip.firstChild);
      for (var i = 0; i < kids.length; i++) tip.appendChild(kids[i]);
      tip.setAttribute('class', 'sbk-map__tip sbk-map__tip--on');
      var px = (parseFloat(m.x) || 0) / 100, py = (parseFloat(m.y) || 0) / 100;
      var w = vp.clientWidth || 0, hh = vp.clientHeight || 0;
      var vx = px * w * z + tx, vy = py * hh * z + ty;
      tip.style.left = clamp(vx + 14, 6, Math.max(6, w - 120)) + 'px';
      tip.style.top = clamp(vy - 8, 6, Math.max(6, hh - 40)) + 'px';
      if (typeof o.onSelect === 'function') { try { o.onSelect(m, api); } catch (e) {} }
      if (m.map) pushLayer(m);
    }

    function build() {
      css();
      crumbBar = h('div', { 'class': 'sbk-map__crumb' });
      inner = h('div', { 'class': 'sbk-map__in' });
      img = h('img', { 'class': 'sbk-map__img', alt: '', draggable: 'false' });
      inner.appendChild(img);
      tip = h('div', { 'class': 'sbk-map__tip' });
      vp = h('div', { 'class': 'sbk-map__vp' }, [inner, tip]);
      if (o.height) vp.style.setProperty('--sbk-map-h', String(o.height));

      /* 单指拖拽 + 双指捏合缩放 */
      var ptrs = {}, on = false, sx = 0, sy = 0, ox = 0, oy = 0, moved = false, pid = null, pinchDist = 0;
      function pKeys() { return Object.keys(ptrs); }
      function dist2(a, b) { return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)); }
      vp.addEventListener('pointerdown', function (e) {
        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ks = pKeys();
        if (ks.length === 2) {
          on = false;
          pinchDist = dist2(ptrs[ks[0]], ptrs[ks[1]]);
          return;
        }
        if (z <= 1) return;
        on = true; moved = false; sx = e.clientX; sy = e.clientY; ox = tx; oy = ty; pid = e.pointerId;
        try { vp.setPointerCapture(pid); } catch (er) {}
        vp.setAttribute('class', 'sbk-map__vp sbk-map__vp--drag');
      });
      vp.addEventListener('pointermove', function (e) {
        if (ptrs[e.pointerId]) ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ks = pKeys();
        if (ks.length === 2 && pinchDist > 0) {
          var a = ptrs[ks[0]], b = ptrs[ks[1]], nd = dist2(a, b);
          var r = vp.getBoundingClientRect();
          zoom(z * (nd / pinchDist), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
          pinchDist = nd;
          stop(e);
          return;
        }
        if (!on) return;
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) moved = true;
        if (!moved) return;
        tx = ox + dx; ty = oy + dy;
        applyTx();
        stop(e);
      });
      function up(e) {
        if (e) delete ptrs[e.pointerId];
        if (pKeys().length < 2) pinchDist = 0;
        if (!on) return;
        on = false;
        try { vp.releasePointerCapture(pid); } catch (er) {}
        vp.setAttribute('class', 'sbk-map__vp');
      }
      vp.addEventListener('pointerup', up);
      vp.addEventListener('pointercancel', up);

      if (o.wheel !== false) {
        try {
          vp.addEventListener('wheel', function (e) {
            if (e.preventDefault) e.preventDefault();
            var r = vp.getBoundingClientRect();
            zoom(z + (e.deltaY > 0 ? -0.25 : 0.25), e.clientX - r.left, e.clientY - r.top);
          }, { passive: false });
        } catch (er) {}
      }
      vp.addEventListener('click', function (e) {
        if (e.target === vp || e.target === inner || e.target === img) hideTip();
      });

      var zo = h('button', { type: 'button', 'class': 'sbk-map__btn', title: '\u7f29\u5c0f', onclick: function (e) { stop(e); zoom(z - 0.5); } }, '\u2212');
      var zi = h('button', { type: 'button', 'class': 'sbk-map__btn', title: '\u653e\u5927', onclick: function (e) { stop(e); zoom(z + 0.5); } }, '+');
      var rs = h('button', { type: 'button', 'class': 'sbk-map__btn', title: '\u590d\u4f4d', onclick: function (e) { stop(e); z = 1; tx = ty = 0; applyTx(); hideTip(); } }, '\u25a1');
      zTxt = h('span', { 'class': 'sbk-map__z' }, '1.0\u00d7');
      whereTxt = h('span', { 'class': 'sbk-map__where' }, here);
      var box = h('div', { 'class': 'sbk-map' }, [crumbBar, vp, h('div', { 'class': 'sbk-map__bar' }, [zo, zi, rs, zTxt, whereTxt])]);
      renderLayer();
      return box;
    }

    var el = build();
    api = {
      el: function () { return el; },
      kind: function () { return 'image'; },
      zoom: function (v) { if (v === undefined) return z; zoom(v); return z; },
      reset: function () { z = 1; tx = ty = 0; applyTx(); hideTip(); return api; },
      pins: function () { return pins.slice(); },
      back: popLayer,
      depth: function () { return stack.length; },
      path: function () { return stack.map(function (l) { return l.name; }); },
      setMarks: function (next) { curLayer().marks = (next || []).filter(Boolean).slice(); renderLayer(); return api; },
      addMark: function (m) { if (m) { curLayer().marks.push(m); renderLayer(); } return api; },
      removeMark: function (name) {
        var key = String(name || '');
        curLayer().marks = curLayer().marks.filter(function (m) { return String(m.name || '') !== key; });
        renderLayer();
        return api;
      },
      focus: function (name) {
        here = name ? String(name) : '';
        if (whereTxt) whereTxt.textContent = here;
        var ms = curLayer().marks;
        for (var i = 0; i < ms.length; i++) {
          var isHere = here && String(ms[i].name) === here;
          var tc = ms[i].tone === 'warn' ? ' sbk-map__pin--warn' : (ms[i].tone === 'love' ? ' sbk-map__pin--love' : '');
          pins[i].setAttribute('class', 'sbk-map__pin' + tc + (isHere ? ' sbk-map__pin--here' : ''));
          if (isHere) showTip(ms[i]);
        }
        return api;
      },
      here: function () { return here; }
    };
    return api;
  }

  function gridMap(o) {
    css();
    var rows = (o.rows || []).filter(function (r) { return r !== undefined && r !== null; });
    var here = o.here ? String(o.here) : '';
    var cells = [], api;
    var matrix = rows.map(function (r) {
      if (typeof r === 'string') return r.split('').map(function (ch) { return { t: ch }; });
      return (r || []).map(function (c) { return (c && typeof c === 'object') ? c : { t: String(c == null ? '' : c) }; });
    });
    var wide = 0;
    matrix.forEach(function (r) { if (r.length > wide) wide = r.length; });
    var box = h('div', { 'class': 'sbk-map' });
    var g = h('div', { 'class': 'sbk-map__grid' });
    g.style.gridTemplateColumns = 'repeat(' + (wide || 1) + ', minmax(18px, 1fr))';
    matrix.forEach(function (r, ri) {
      r.forEach(function (c, ci) {
        var tap = typeof o.onSelect === 'function', isHere = here && c.name && String(c.name) === here;
        var cell = h('button', {
          type: 'button',
          'class': 'sbk-map__cell' + (tap ? ' sbk-map__cell--tap' : '') + (isHere ? ' sbk-map__cell--here' : ''),
          title: c.name ? String(c.name) : ''
        }, String(c.t == null ? '' : c.t));
        if (c.color) cell.style.background = String(c.color);
        if (tap) cell.addEventListener('click', function (e) { stop(e); try { o.onSelect(c, { row: ri, col: ci }, api); } catch (er) { SBK.warn('map onSelect threw'); } });
        cells.push({ el: cell, c: c });
        g.appendChild(cell);
      });
    });
    box.appendChild(g);
    var whereTxt = null;
    if (o.showWhere !== false) {
      whereTxt = h('span', { 'class': 'sbk-map__where' }, here);
      box.appendChild(h('div', { 'class': 'sbk-map__bar' }, [whereTxt]));
    }
    api = {
      el: function () { return box; },
      kind: function () { return 'grid'; },
      cells: function () { return cells.map(function (x) { return x.el; }); },
      focus: function (name) {
        here = name ? String(name) : '';
        if (whereTxt) whereTxt.textContent = here;
        cells.forEach(function (x) {
          var isHere = here && x.c.name && String(x.c.name) === here;
          var cl = x.el.getAttribute('class').replace(/\s*sbk-map__cell--here/g, '');
          x.el.setAttribute('class', cl + (isHere ? ' sbk-map__cell--here' : ''));
        });
        return api;
      },
      here: function () { return here; }
    };
    return api;
  }

  function map(opts) {
    var o = opts || {};
    var kind = o.kind === 'grid' ? 'grid' : (o.kind === 'image' ? 'image' : (o.rows ? 'grid' : 'image'));
    if (kind === 'grid') return gridMap(o);
    if (!o.src) SBK.warn('ui.map: kind=image without src — only marks will render');
    return imageMap(o);
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.map = map;
  SBK.ui.map.kinds = function () { return ['image', 'grid']; };
  SBK.log('ui-map ready (map)');
})(typeof window !== 'undefined' ? window : globalThis);
