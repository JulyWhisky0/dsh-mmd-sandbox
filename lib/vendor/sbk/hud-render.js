/* hud-render —— SBK 3.0 状态面板渲染壳、基础扩展控件、智能提头与多角色页签。
   公开：SBK.ui.snapshot(state, schema) 及 snapshot.hydrate / snapshot.auto / snapshot.skins。
   依赖 hud.js 的 SBK._hudKit；富控件与 6 套皮肤由 hud-rich.js 注册扩展。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] hud-render.js loaded before core.js');
    return;
  }
  if (!SBK.claim('hud-render')) return;
  var kit = SBK._hudKit;
  if (!kit || !kit.TYPES || !kit.pick || !kit.PANEL || !kit.SNAP || !kit.toDom || !kit.toHtml) {
    SBK.warn('hud-render.js loaded before hud.js');
    return;
  }

  var TYPES = kit.TYPES, PANEL = kit.PANEL, SNAP = kit.SNAP;
  var pick = kit.pick, toDom = kit.toDom, toHtml = kit.toHtml;
  var row = kit.row, val = kit.val, txt = kit.txt, isNum = kit.isNum, normMax = kit.normMax, deltaBadge = kit.deltaBadge;
  var SKINS = { glass: 1, velvet: 1, editorial: 1, cyber: 1, rpg: 1, minimal: 1 };
  var RATING_ICONS = { star: ['\u2605', '\u2606'], heart: ['\u2665', '\u2661'], dot: ['\u25cf', '\u25cb'] };

  TYPES.time = function (f) {
    var s = txt(f.value).replace(/\s+/g, ' ').trim(), i, k;
    if (!s) return null;
    i = s.indexOf(' ');
    k = i > 0 ? [{ t: 'span', c: 'sbk-time__d', x: s.slice(0, i) }, { t: 'span', c: 'sbk-time__t', x: s.slice(i + 1) }] : [{ t: 'span', c: 'sbk-time__t', x: s }];
    return row(f.label, [{ t: 'span', c: 'sbk-time', k: k }]);
  };
  TYPES.summary = function (f) {
    var s = txt(f.value).trim(), k;
    if (!s) return null;
    k = [{ t: 'div', c: 'sbk-sum', x: s }];
    if (f.label) k.unshift({ t: 'div', c: 'sbk-sum__hd', x: f.label });
    return { t: 'div', c: 'sbk-col sbk-sum-w', k: k };
  };
  TYPES.turn = function (f) {
    var s = txt(f.value).replace(/\s+/g, ' ').trim();
    return s ? row(f.label, [{ t: 'span', c: 'sbk-turn', x: s }]) : null;
  };
  TYPES.rating = function (f) {
    var mx = Math.max(1, Math.min(10, Math.round(normMax(f.max) || 5)));
    var v = Math.max(0, Math.min(mx, Math.round(isNum(f.value) ? f.value : 0)));
    var pair = RATING_ICONS[(f.opt && f.opt.icon) || 'star'] || RATING_ICONS.star;
    var icons = [], i;
    for (i = 0; i < mx; i++) icons.push({ t: 'span', c: i < v ? 'sbk-rating__on' : 'sbk-rating__off', x: i < v ? pair[0] : pair[1] });
    var kids = [{ t: 'span', c: 'sbk-rating' + (f.tone ? ' sbk-tone--' + f.tone : ''), k: icons }, val(v + '/' + mx)];
    var db = deltaBadge ? deltaBadge(f.delta) : null;
    if (db) kids.push(db);
    return row(f.label, kids);
  };
  TYPES.meter = function (f) {
    var mx = Math.max(1, Math.min(12, Math.round(normMax(f.max) || 5)));
    var v = Math.max(0, Math.min(mx, Math.round(isNum(f.value) ? f.value : 0)));
    var segs = [], i;
    for (i = 0; i < mx; i++) segs.push({ t: 'span', c: 'sbk-meter__seg' + (i < v ? ' sbk-meter__seg--on' : '') });
    var kids = [{ t: 'div', c: 'sbk-meter' + (f.tone ? ' sbk-tone--' + f.tone : ''), k: segs }, val(v + '/' + mx)];
    var db = deltaBadge ? deltaBadge(f.delta) : null;
    if (db) kids.push(db);
    return row(f.label, kids);
  };
  TYPES.detail = function (f) {
    var s = txt(f.value).trim();
    if (!s) return null;
    return { t: 'details', c: 'sbk-detail', k: [{ t: 'summary', c: 'sbk-detail__sum', x: f.label || '\u8be6\u60c5' }, { t: 'div', c: 'sbk-detail__body', x: s }] };
  };
  if (kit.BUILTIN) {
    kit.BUILTIN.time = 1; kit.BUILTIN.summary = 1; kit.BUILTIN.turn = 1;
    kit.BUILTIN.rating = 1; kit.BUILTIN.meter = 1; kit.BUILTIN.detail = 1;
  }

  var TOG_JS = "event.stopPropagation();var p=this.closest('.sbk-snap');" +
    "if(!p)return;var c=p.classList.toggle('sbk-snap--collapsed');" +
    "this.textContent=c?'\\u5c55\\u5f00':'\\u6536\\u8d77';";
  function togFn(ev) {
    try {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var p = this.closest ? this.closest('.sbk-snap') : null;
      if (!p) return;
      var c = p.classList.toggle('sbk-snap--collapsed');
      this.textContent = c ? '\u5c55\u5f00' : '\u6536\u8d77';
    } catch (e) {}
  }

  var META_LOC_KEYS = { '地点': 1, '位置': 1, '场景': 1, '时间': 1 };

  function pushGrouped(target, list, gaugeGrid) {
    var i, f, fn, node, gBuf = [];
    function flushG() {
      if (!gBuf.length) return;
      if (gBuf.length === 1) target.push(gBuf[0]);
      else target.push({ t: 'div', c: 'sbk-gauges' + (gaugeGrid ? ' sbk-gauges--grid' : ''), k: gBuf.slice() });
      gBuf = [];
    }
    for (i = 0; i < list.length; i++) {
      f = list[i];
      fn = TYPES[f.type] || TYPES.text;
      node = null;
      try { node = fn(f); } catch (e) { SBK.warn('hud: renderer threw for ' + f.key); }
      if (!node) continue;
      if (f.type === 'gauge') gBuf.push(node);
      else { flushG(); target.push(node); }
    }
    flushG();
  }

  function tree(state, schema, order) {
    var sc = schema || {};
    var fs = pick(state, sc, order);
    var hasExplicitFields = Array.isArray(sc.fields) && sc.fields.length > 0;
    var gaugeGrid = sc.gaugeLayout === 'grid';

    var headTitle = sc.title || '', headTurn = '', headMeta = [], rest = [], i, f;
    if (!hasExplicitFields) {
      for (i = 0; i < fs.length; i++) {
        f = fs[i];
        if (!headTurn && f.type === 'turn') { headTurn = (f.label ? f.label + ' ' : '') + txt(f.value); continue; }
        if (META_LOC_KEYS[f.key] && f.type !== 'gauge' && f.type !== 'bar' && headMeta.length < 2) {
          var mv = Array.isArray(f.value) ? f.value.join(' \u00b7 ') : txt(f.value);
          if (mv) { headMeta.push(mv); continue; }
        }
        rest.push(f);
      }
      fs = rest;
    }

    var body = [], cur = null, curMeta = null, loose = [];
    function flushLoose() {
      if (!loose.length) return;
      pushGrouped(body, loose, gaugeGrid);
      loose = [];
    }
    function flush() {
      if (cur && cur.length) {
        var nodes = [];
        pushGrouped(nodes, cur, gaugeGrid);
        if (nodes.length) {
          if (curMeta && curMeta.opt && curMeta.opt.collapsible) {
            body.push({
              t: 'details', open: curMeta.opt.collapsed !== true,
              c: 'sbk-sect sbk-sect--fold' + (curMeta.tone ? ' sbk-tone--' + curMeta.tone : ''),
              k: [{ t: 'summary', c: 'sbk-label sbk-sect__t', x: curMeta.label || '\u8be6\u60c5' }, { t: 'div', c: 'sbk-col sbk-sect__in', k: nodes }]
            });
          } else {
            var k = curMeta && curMeta.label ? [{ t: 'div', c: 'sbk-label sbk-sect__t', x: curMeta.label }].concat(nodes) : nodes;
            body.push({ t: 'div', c: PANEL + ' sbk-sect' + (curMeta && curMeta.tone ? ' sbk-tone--' + curMeta.tone : ''), k: k });
          }
        }
      }
      cur = null; curMeta = null;
    }
    for (i = 0; i < fs.length; i++) {
      f = fs[i];
      if (f.type === 'section') { flushLoose(); flush(); cur = []; curMeta = f; continue; }
      if (cur) cur.push(f); else loose.push(f);
    }
    flushLoose();
    flush();

    if (!body.length && !headTurn && !headMeta.length) return [];

    var collapsible = !!(sc.collapsible === true || sc.collapsed === true || (!hasExplicitFields && (headTurn || headMeta.length)));
    var collapsed = sc.collapsed === true;
    if (!(collapsible || headTitle || headTurn || headMeta.length)) return body;

    var leftKids = [];
    if (headTitle) leftKids.push({ t: 'div', c: 'sbk-label sbk-title', x: headTitle });
    if (headMeta.length) leftKids.push({ t: 'div', c: 'sbk-snap__meta', x: headMeta.join(' \u00b7 ') });
    if (!leftKids.length) leftKids.push({ t: 'div', c: 'sbk-label sbk-title', x: '\u72b6\u6001' });

    var rightKids = [];
    if (headTurn) rightKids.push({ t: 'span', c: 'sbk-turn', x: headTurn });
    if (collapsible) rightKids.push({ t: 'button', c: 'sbk-snap__tog', x: collapsed ? '\u5c55\u5f00' : '\u6536\u8d77', on: togFn, oc: TOG_JS });

    return [
      { t: 'div', c: 'sbk-snap__hd', k: [{ t: 'div', c: 'sbk-snap__hdl', k: leftKids }, { t: 'div', c: 'sbk-snap__hdr', k: rightKids }] },
      { t: 'div', c: 'sbk-snap__body', k: body }
    ];
  }

  function skinClass(schema) {
    var sk = schema && typeof schema.skin === 'string' ? schema.skin.trim().toLowerCase() : 'glass';
    return ' sbk-skin--' + (SKINS[sk] ? sk : 'glass');
  }

  function snapshot(state, schema) {
    var st = state, ord = null;
    if (st && typeof st === 'object' && st.state && typeof st.state === 'object') { ord = st.order; st = st.state; }
    if (!st || typeof st !== 'object') return '';
    var kids = tree(st, schema || {}, ord), s = '', i;
    for (i = 0; i < kids.length; i++) s += toHtml(kids[i]);
    if (!s) return '';
    var colCls = (schema && schema.collapsed === true) ? ' sbk-snap--collapsed' : '';
    return '<div class="' + SNAP + ' ' + PANEL + skinClass(schema) + colCls + '">' + s + '</div>';
  }

  function mountMultiChar(box, r, schema) {
    var groups = r.groups, active = 0, i, globals = {}, gOrder = [], k;
    for (i = 0; i < r.order.length; i++) {
      k = r.order[i];
      var inAny = false;
      for (var g = 0; g < groups.length; g++) {
        if (Object.prototype.hasOwnProperty.call(groups[g].state, k)) { inAny = true; break; }
      }
      if (!inAny) { globals[k] = r.state[k]; gOrder.push(k); }
    }
    var tabBar = SBK.dom.h('div', { 'class': 'sbk-tabs' });
    var paneHost = SBK.dom.h('div', { 'class': 'sbk-col' });
    var btns = [];
    function drawChar(idx) {
      active = idx;
      for (var b = 0; b < btns.length; b++) btns[b].setAttribute('class', 'sbk-tab' + (b === active ? ' sbk-tab--on' : ''));
      while (paneHost.firstChild) paneHost.removeChild(paneHost.firstChild);
      var merged = {}, mOrder = [], j, gr = groups[active];
      for (j = 0; j < gOrder.length; j++) {
        var gk = gOrder[j];
        if (gk === '\u8f6e\u6b21' || gk === '\u56de\u5408' || gk === '\u5730\u70b9' || gk === '\u4f4d\u7f6e' || gk === '\u65f6\u95f4') {
          merged[gk] = globals[gk]; mOrder.push(gk);
        }
      }
      for (j = 0; j < gr.order.length; j++) { merged[gr.order[j]] = gr.state[gr.order[j]]; mOrder.push(gr.order[j]); }
      for (j = 0; j < gOrder.length; j++) {
        if (!Object.prototype.hasOwnProperty.call(merged, gOrder[j])) { merged[gOrder[j]] = globals[gOrder[j]]; mOrder.push(gOrder[j]); }
      }
      var kids = tree(merged, schema || {}, mOrder);
      for (j = 0; j < kids.length; j++) paneHost.appendChild(toDom(kids[j]));
    }
    for (i = 0; i < groups.length; i++) {
      (function (idx) {
        var btn = SBK.dom.h('button', {
          type: 'button', 'class': 'sbk-tab' + (idx === 0 ? ' sbk-tab--on' : ''),
          onclick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); drawChar(idx); }
        }, groups[idx].name);
        btns.push(btn);
        tabBar.appendChild(btn);
      })(i);
    }
    box.appendChild(tabBar);
    box.appendChild(paneHost);
    drawChar(0);
  }

  function hydrate(root, schema) {
    if (SBK._ensureRichCss) SBK._ensureRichCss();
    var nodes = SBK.dom.all(root, '.sbk-snap--raw'), i, n, r, kids, box, j;
    var skCls = skinClass(schema);
    var colCls = (schema && schema.collapsed === true) ? ' sbk-snap--collapsed' : '';
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.getAttribute('class').indexOf('sbk-snap--done') >= 0) continue;
      var tx = n.textContent;
      r = SBK.parse(tx);
      if (!r || !r.order.length) {
        if (SBK.parse && typeof SBK.parse.wrap === 'function') {
          var w = SBK.parse(SBK.parse.wrap(tx));
          if (w && w.order.length) r = w;
        }
      }
      if (!r || !r.order.length) { n.setAttribute('class', SNAP + ' sbk-pre sbk-snap--raw sbk-snap--done'); continue; }
      while (n.firstChild) n.removeChild(n.firstChild);
      box = SBK.dom.h('div', { 'class': PANEL + ' sbk-snap__in' });
      if (r.groups && r.groups.length >= 2) mountMultiChar(box, r, schema);
      else {
        kids = tree(r.state, schema || {}, r.order);
        for (j = 0; j < kids.length; j++) box.appendChild(toDom(kids[j]));
      }
      n.appendChild(box);
      n.setAttribute('class', SNAP + skCls + ' sbk-snap--raw sbk-snap--done' + colCls);
    }
    return nodes.length;
  }

  snapshot.hydrate = hydrate;
  snapshot.skins = function () { return Object.keys(SKINS); };
  snapshot.auto = function (schema) {
    SBK.on('mount', function (p, root) { if (root) hydrate(root, schema); });
    SBK.on('done', function (p, root) { if (root) hydrate(root, schema); });
    return snapshot;
  };

  SBK.ui = SBK.ui || {};
  SBK.ui.snapshot = snapshot;
  SBK.log('hud-render 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
