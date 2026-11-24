/* hud —— 状态数据渲染器与控件注册表。
   公开：SBK.ui.hud.type() 与 SBK._hudKit。
   依赖：core.js，须早于 hud-render.js。
   坑：snapshot 走字符串出口，toHtml 不能使用 SBK.dom.h。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] hud.js loaded before core.js');
    return;
  }
  if (!SBK.claim('hud')) return;

  /* vnode = {t,c,s,x,k}；toDom 建 DOM，toHtml 拼字符串，两条出口共用同一份结构。 */
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function esc(s) {
    // 把 > 也转义：属性值或文本命中 ]> 会让整条属性被净化删除。
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toDom(v) {
    var a = {};
    if (v.c) a['class'] = v.c;
    if (v.s) a.style = v.s;
    if (v.src) { a.src = v.src; a.alt = ''; }
    if (v.open) a.open = true;
    if ((v.t || '').toLowerCase() === 'button') a.type = 'button';
    if (v.on) a.onclick = v.on;
    var kids = v.k ? v.k.map(toDom) : null;
    return SBK.dom.h(v.t || 'div', a, v.x !== undefined ? String(v.x) : kids);
  }
  function toHtml(v) {
    var t = v.t || 'div', s = '<' + t;
    if (String(t).toLowerCase() === 'button') s += ' type="button"';
    if (v.c) s += ' class="' + esc(v.c) + '"';
    if (v.s) s += ' style="' + esc(v.s) + '"';
    if (v.src) s += ' src="' + esc(v.src) + '" alt=""';
    if (v.open) s += ' open';
    if (v.oc) s += ' onclick="' + esc(v.oc) + '"';
    s += '>';
    if (v.x !== undefined) s += esc(v.x);
    else if (v.k) for (var i = 0; i < v.k.length; i++) s += toHtml(v.k[i]);
    return s + '</' + t + '>';
  }


  function row(label, kids) {
    var k = [];
    if (label) k.push({ t: 'span', c: 'sbk-label', x: label });
    return { t: 'div', c: 'sbk-row', k: k.concat(kids) };
  }
  function val(x, grow) { return { t: 'span', c: 'sbk-val' + (grow ? ' sbk-grow' : ''), x: x }; }

  /* 面板类名单一真相源：snapshot 根用 sbk-snap sbk-card sbk-col，hydrate 内层用 sbk-card sbk-col。
   两路必须从同一处取；.sbk-snap 负责重置气泡 opacity 与 white-space，漂移会烂排版。 */
  var PANEL = 'sbk-card sbk-col';
  var SNAP = 'sbk-snap';

  /* tooltip 用点击 toggle：移动端 webview 没有 hover。
   触发器用原生 button；stopPropagation 防止掀起气泡菜单；显隐写内联 style，不依赖类名。 */
  var TT_JS = "event.stopPropagation();var b = this.nextElementSibling;" +
    "if (b) b.style.display = b.style.display === 'block' ? 'none' : 'block';";
  function ttFn(ev) {
    try {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var b = this.nextElementSibling;
      if (b) b.style.display = b.style.display === 'block' ? 'none' : 'block';
    } catch (e) {}
  }

  function tip(text, note, cls) {
    var c = cls || 'sbk-val';
    if (!note) return { t: 'span', c: c, x: text };
    return {
      t: 'span', c: 'sbk-tt', k: [
        { t: 'button', c: c + ' sbk-tt__hit', x: text, on: ttFn, oc: TT_JS },
        { t: 'span', c: 'sbk-tt__box', s: 'display:none', x: note }
      ]
    };
  }

  /* 控件表 f = {key,label,type,value,max,unit,opt}；SBK.ui.hud.type 可注册自定义控件。
   配色只用 var(--chat-*)，随平台深浅色切换。 */
  /* pct 收口 NaN/Infinity/undefined：NaN 比较恒 false、toFixed 产出 'NaN'，会写出 width:NaN%。
   两个入参都先收敛成有限数。 */
  function pct(v, m) {
    var x = Number(v), y = Number(m);
    if (!isFinite(x)) x = 0;
    if (!isFinite(y) || y <= 0) return 0;
    return Math.max(0, Math.min(100, x / y * 100));
  }

  /* 语义色：字段 → tone，bar 槽加 .sbk-bar--<tone>。
   坑：只能走 class；作者自写 data-* 会被平台净化删除。 */
  var TONES = { hp: 1, mp: 1, sp: 1, xp: 1, love: 1, warn: 1, danger: 1, info: 1 };
  var TONE_MAP = {
    hp: '血量 生命 气血 血条 体力 血 health vitality blood',
    mp: '灵力 法力 魔力 魔法 内力 真气 查克拉 精神 mana magic spirit',
    sp: '精力 耐力 饱食 饥饿 斗志 stamina energy endurance satiety hunger',
    xp: '经验 修为 熟练 成长 experience proficiency',
    love: '好感 亲密 信赖 心动 爱意 羁绊 affection romance trust bond',
    warn: '警戒 压力 理智 焦虑 污染 sanity stress alert',
    danger: '危险 威胁 敌意 腐蚀 黑化 danger threat corruption',
    info: '情报 线索 进度 progress clue'
  };
  var EN_CODE = { hp: 'hp', mp: 'mp', sp: 'sp', xp: 'xp', exp: 'xp', ep: 'sp', san: 'warn', love: 'love' };

  function toneByKey(key) {
    var s = String(key == null ? '' : key), low = s.toLowerCase(), t, words, i, toks;
    for (t in TONE_MAP) {
      if (!has(TONE_MAP, t)) continue;
      words = TONE_MAP[t].split(' ');
      for (i = 0; i < words.length; i++) if (low.indexOf(words[i]) >= 0) return t;
    }
    toks = low.split(/[^a-z0-9]+/);
    for (i = 0; i < toks.length; i++) if (toks[i] && has(EN_CODE, toks[i])) return EN_CODE[toks[i]];
    return '';
  }

  function toneOf(type, key, def) {
    var t = def && def.tone;
    if (t !== undefined && t !== null && t !== '') {
      t = String(t).toLowerCase();
      if (has(TONES, t)) return t;
      SBK.warn('hud: unknown tone ' + JSON.stringify(def.tone) + ' on ' + String(key));
      return '';
    }
    return type === 'bar' ? toneByKey(key) : '';
  }
  function deltaBadge(d) {
    if (!isNum(d) || d === 0) return null;
    var up = d > 0;
    return { t: 'span', c: 'sbk-delta ' + (up ? 'sbk-delta--up' : 'sbk-delta--down'), x: (up ? '+' : '') + String(d) };
  }
  var TYPES = {
    bar: function (f) {
      var mx = normMax(f.max), v = isNum(f.value) ? f.value : 0, p = pct(v, mx === undefined ? 100 : mx);
      var tx = f.unit === '%' ? v + '%' : (mx === undefined ? String(v) : v + '/' + mx);
      var kids = [{ t: 'div', c: 'sbk-bar sbk-grow' + (f.tone ? ' sbk-bar--' + f.tone : ''), k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + p.toFixed(1) + '%' }] }, val(tx)];
      var db = deltaBadge(f.delta);
      if (db) kids.push(db);
      return row(f.label, kids);
    },
    num: function (f) {
      var kids = [val((isNum(f.value) ? String(f.value) : txt(f.value)) + (f.unit || ''), 1)];
      var db = deltaBadge(f.delta);
      if (db) kids.push(db);
      return row(f.label, kids);
    },
    text: function (f) {
      var s = txt(f.value);
      if (f.label && s.length > 22) return { t: 'div', c: 'sbk-note', k: [{ t: 'span', c: 'sbk-note__k', x: f.label }, { t: 'div', c: 'sbk-note__v', x: s }] };
      return row(f.label, [val(s, 1)]);
    },
    tags: function (f) {
      var k = [], a = Array.isArray(f.value) ? f.value : [], i;
      for (i = 0; i < a.length; i++) k.push({ t: 'span', c: 'sbk-chip', x: txt(a[i]) });
      return { t: 'div', c: 'sbk-row sbk-row--wrap', k: (f.label ? [{ t: 'span', c: 'sbk-label', x: f.label }] : []).concat(k) };
    },
    path: function (f) {
      var a = Array.isArray(f.value) ? f.value : [], k = [], i;
      for (i = 0; i < a.length; i++) {
        if (i) k.push({ t: 'span', c: 'sbk-arrow', x: '\u203A' });
        k.push({ t: 'span', c: 'sbk-chip sbk-crumb', x: txt(a[i]) });
      }
      return { t: 'div', c: 'sbk-row sbk-row--wrap', k: (f.label ? [{ t: 'span', c: 'sbk-label', x: f.label }] : []).concat(k) };
    },
    level: function (f) {
      var v = f.value && typeof f.value === 'object' ? f.value : {}, k = [];
      var hasXp = isNum(v.value) && isNum(v.max) && v.max > 0;
      k.push({ t: 'div', c: 'sbk-row', k: [{ t: 'span', c: 'sbk-val sbk-grow', x: txt(v.name) }, { t: 'span', c: 'sbk-label', x: hasXp ? v.value + '/' + v.max : '' }] });
      if (hasXp) k.push({ t: 'div', c: 'sbk-bar sbk-bar--xp', k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + pct(v.value, v.max).toFixed(1) + '%' }] });
      return row(f.label, [{ t: 'div', c: 'sbk-col sbk-grow sbk-level', k: k }]);
    },
    stats: function (f) {
      var a = Array.isArray(f.value) ? f.value : [], k = [], i, e;
      for (i = 0; i < a.length; i++) { e = a[i] || {}; k.push({ t: 'span', c: 'sbk-chip sbk-stat', k: [{ t: 'span', c: 'sbk-label', x: txt(e.name) }, tip(txt(e.value), txt(e.note), 'sbk-val')] }); }
      return { t: 'div', c: 'sbk-row sbk-row--wrap', k: (f.label ? [{ t: 'span', c: 'sbk-label', x: f.label }] : []).concat(k) };
    },
    kvlist: function (f) {
      var a = Array.isArray(f.value) ? f.value : [], k = [], i, e;
      for (i = 0; i < a.length; i++) { e = a[i] || {}; k.push({ t: 'div', c: 'sbk-row sbk-kv', k: [{ t: 'span', c: 'sbk-label', x: txt(e.name) }, tip(txt(e.value), txt(e.note), 'sbk-val sbk-grow')] }); }
      if (f.label) k.unshift({ t: 'span', c: 'sbk-label', x: f.label });
      return { t: 'div', c: 'sbk-col', k: k };
    },
    entities: function (f) {
      var k = [], a = Array.isArray(f.value) ? f.value : [], i, e, v, top = 0, mx = normMax(f.max);
      for (i = 0; i < a.length; i++) { v = Number(a[i] && a[i].value); if (isFinite(v) && v > top) top = v; }
      if (!(top > 0)) top = 1;
      for (i = 0; i < a.length; i++) {
        e = a[i] || {}; v = numOr0(e.value);
        k.push(row(txt(e.name), [{ t: 'div', c: 'sbk-bar sbk-grow', k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + pct(v, mx === undefined ? top : mx).toFixed(1) + '%' }] }, val(String(v))]));
      }
      if (f.label) k.unshift({ t: 'span', c: 'sbk-label', x: f.label });
      return { t: 'div', c: 'sbk-col', k: k };
    }
  };
  var BUILTIN = {};
  (function () { for (var k in TYPES) if (has(TYPES, k)) BUILTIN[k] = 1; })();
  var unknownSeen = {};
  var STRUCT = { path: 1, level: 1, stats: 1, kvlist: 1 };
  function fit(type, v, raw) {
    var re, ei, ti;
    if (STRUCT[type]) {
      if (type === 'level' ? (v && typeof v === 'object' && !Array.isArray(v)) : Array.isArray(v)) return v;
      re = SBK.parse.struct ? SBK.parse.struct(type, raw === undefined ? v : raw) : null;
      if (re) return re;
      return type === 'level' ? { name: typeof v === 'string' ? v : String(raw === undefined ? '' : raw), value: null, max: null } : [];
    }
    if (type === 'tags') {
      if (Array.isArray(v)) return v;
      var ts = String(raw === undefined ? v : raw).split(/[,，、]/), out = [];
      for (ei = 0; ei < ts.length; ei++) { var s = ts[ei].trim(); if (s) out.push(s); }
      return out;
    }
    if (type === 'entities') {
      if (!Array.isArray(v) || !v.length || !allPairs(v)) return [];
      for (re = [], ei = 0; ei < v.length; ei++) re.push({ name: String(v[ei].name), value: numOr0(v[ei].value) });
      return re;
    }
    if (type === 'bar' || type === 'num' || type === 'rating' || type === 'meter') {
      if (typeof v === 'number') return v;
      re = SBK.parse.value(raw);
      return typeof re.value === 'number' ? re.value : 0;
    }
    if (typeof v === 'string') return v;
    if (typeof raw === 'string' && raw) return raw;
    if (Array.isArray(v)) {
      for (re = [], ti = 0; ti < v.length; ti++) re.push(txt(v[ti]));
      return re.join(', ');
    }
    return raw === undefined ? txt(v) : txt(raw);
  }
  function allPrim(a) { for (var i = 0; i < a.length; i++) if (a[i] !== null && typeof a[i] === 'object') return false; return true; }
  function allPairs(a) { for (var i = 0; i < a.length; i++) if (!a[i] || typeof a[i] !== 'object' || Array.isArray(a[i]) || a[i].name === undefined) return false; return true; }
  function allNumVal(a) { for (var i = 0; i < a.length; i++) if (typeof a[i].value !== 'number') return false; return true; }
  function numOr0(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function txt(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return isFinite(v) ? String(v) : '';
    if (typeof v !== 'object') return String(v);
    if (typeof v.raw === 'string' && v.raw) return v.raw;
    if (v.name !== undefined && typeof v.name !== 'object') return txt(v.name);
    if (v.value !== undefined && typeof v.value !== 'object') return txt(v.value);
    return '';
  }
  function normTyped(type, v) {
    var i, e, out;
    if (type === 'entities') {
      if (!Array.isArray(v)) return [];
      out = [];
      for (i = 0; i < v.length; i++) { e = v[i]; if (e && typeof e === 'object' && !Array.isArray(e)) out.push({ name: txt(e.name), value: numOr0(e.value) }); }
      return out;
    }
    if (type === 'stats' || type === 'kvlist') {
      if (!Array.isArray(v)) return [];
      out = [];
      for (i = 0; i < v.length; i++) { e = v[i]; if (e && typeof e === 'object' && !Array.isArray(e)) out.push({ name: txt(e.name), value: txt(e.value), note: txt(e.note) }); }
      return out;
    }
    if (type === 'tags' || type === 'path') {
      if (!Array.isArray(v)) return [];
      out = [];
      for (i = 0; i < v.length; i++) out.push(txt(v[i]));
      return out;
    }
    if (type === 'level') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return { name: txt(v), value: null, max: null };
      return { name: txt(v.name), value: isNum(v.value) ? v.value : null, max: isNum(v.max) ? v.max : null };
    }
    if (type === 'bar' || type === 'num' || type === 'rating' || type === 'meter') return numOr0(v);
    return txt(v);
  }
  function normMax(m) { var n = Number(m); return isFinite(n) && n !== 0 ? n : undefined; }
  function direct(want, v) {
    var i, e, out;
    if (v === null || v === undefined || typeof v !== 'object') return null;
    if (Array.isArray(v)) {
      if (want === 'tags' || want === 'path' || (!want && allPrim(v))) {
        if (!allPrim(v)) return null;
        for (out = [], i = 0; i < v.length; i++) out.push(String(v[i]));
        return { type: want === 'path' ? 'path' : 'tags', value: out };
      }
      if (!allPairs(v)) return null;
      if (want === 'entities' || (!want && allNumVal(v))) {
        for (out = [], i = 0; i < v.length; i++) out.push({ name: txt(v[i].name), value: numOr0(v[i].value) });
        return { type: 'entities', value: out };
      }
      if (want === 'stats' || want === 'kvlist' || !want) {
        for (out = [], i = 0; i < v.length; i++) { e = v[i]; out.push({ name: txt(e.name), value: txt(e.value), note: txt(e.note) }); }
        return { type: want === 'kvlist' ? 'kvlist' : 'stats', value: out };
      }
      return null;
    }
    if (v.name !== undefined && (want === 'level' || !want || want === 'bar')) {
      if (want === 'bar' && !isNum(v.value)) return null;
      if (want !== 'bar') return { type: 'level', value: { name: txt(v.name), value: isNum(v.value) ? v.value : null, max: isNum(v.max) ? v.max : null } };
    }
    if (isNum(v.value)) {
      if (isNum(v.max) && v.max !== 0) return { type: 'bar', value: v.value, max: v.max, unit: v.unit };
      if (want === 'bar') return { type: 'bar', value: v.value, unit: v.unit };
      return { type: 'num', value: v.value, unit: v.unit };
    }
    return null;
  }

  var SEMANTIC_TYPES = {
    '轮次': 'turn', '回合': 'turn',
    '姓名': 'hero', '角色': 'hero', '角色名': 'hero', '人物': 'hero',
    '好感': 'bar', '好感度': 'bar',
    '内心': 'quote', '心声': 'quote', '独白': 'quote', '心理': 'quote',
    '总结': 'summary', '摘要': 'summary', '概要': 'summary', '回顾': 'summary',
    '选项': 'choices', '行动': 'choices', '抉择': 'choices',
    '规则': 'checklist', '法则': 'checklist', '模组': 'checklist', 'Mod': 'checklist', 'mod': 'checklist', 'MOD': 'checklist'
  };

  function cell(key, raw, def) {
    def = def || {};
    var f = raw, d;
    if (!f || typeof f !== 'object' || !f.type) {
      d = direct(def.type, f);
      f = d || SBK.parse.value(f === undefined || f === null ? '' : f);
    }
    if (f.type === 'empty' && !def.keepEmpty) return null;
    var autoTy = (!def.type && has(SEMANTIC_TYPES, key) && has(TYPES, SEMANTIC_TYPES[key])) ? SEMANTIC_TYPES[key] : '';
    var ty = def.type || (f.type === 'gauge' && has(TYPES, 'gauge') ? 'gauge' : (autoTy || f.type));
    if (ty && !has(TYPES, ty) && ty !== 'section' && ty !== 'grid') {
      if (!unknownSeen[ty]) {
        unknownSeen[ty] = 1;
        SBK.warn('hud: unknown type ' + JSON.stringify(ty) + ' on ' + String(key) + ', using text');
      }
      ty = 'text';
    }
    var mx = normMax(def.max !== undefined ? def.max : f.max);
    if ((ty === 'bar' || ty === 'gauge') && mx === undefined) mx = 100;
    var raw2 = (ty === f.type || ty === 'gauge' || ty === 'choices' || ty === 'checklist') ? f.value : fit(ty, f.value, f.raw);
    return {
      key: key, label: def.label === undefined ? key : def.label,
      type: ty, value: has(BUILTIN, ty) ? normTyped(ty, raw2, mx) : raw2,
      max: mx, unit: def.unit || f.unit, delta: isNum(f.delta) ? f.delta : undefined,
      desc: f.desc !== undefined ? f.desc : undefined,
      items: Array.isArray(f.items) ? f.items : undefined,
      raw: f.raw,
      tone: toneOf(ty === 'gauge' ? 'bar' : ty, key, def), opt: def
    };
  }
  function pick(state, schema, order) {
    var sc = schema || {}, out = [], seen = {}, defs = sc.fields, i, d, k, c, gi, gk, tiles;
    if (defs && defs.length) {
      for (i = 0; i < defs.length; i++) {
        d = typeof defs[i] === 'string' ? { key: defs[i] } : (defs[i] || {});
        if (d.type === 'section') {
          out.push({ type: 'section', label: d.label || '', tone: toneOf('section', d.label || '', d), opt: d });
          continue;
        }
        if (d.type === 'grid' && Array.isArray(d.keys)) {
          tiles = [];
          for (gi = 0; gi < d.keys.length; gi++) {
            gk = typeof d.keys[gi] === 'string' ? d.keys[gi] : (d.keys[gi] && d.keys[gi].key);
            if (!gk) continue;
            seen[gk] = 1;
            if (!has(state, gk)) continue;
            c = cell(gk, state[gk], typeof d.keys[gi] === 'object' ? d.keys[gi] : null);
            if (c) tiles.push(c);
          }
          if (tiles.length) out.push({ type: 'grid', key: '_grid_' + i, label: d.label || '', value: tiles, opt: d });
          continue;
        }
        k = d.key;
        if (!k) continue;
        seen[k] = 1;
        if (!has(state, k)) continue;
        c = cell(k, state[k], d);
        if (c) out.push(c);
      }
      if (sc.extra !== true) return out;
    }
    var ord = order && order.length ? order : Object.keys(state);
    for (i = 0; i < ord.length; i++) {
      k = ord[i];
      if (seen[k] || k.charAt(0) === '_') continue;
      if (!has(state, k)) continue;
      c = cell(k, state[k], null);
      if (c) out.push(c);
    }
    return out;
  }
  function hud() {
    SBK.warn('SBK.ui.hud removed; use SBK.ui.snapshot.auto or SBK.pinned');
    return { el: function () { return null; }, render: function () {}, feed: function () { return false; }, mount: function () { return false; } };
  }
  hud.type = function (name, fn) { if (name && typeof fn === 'function') TYPES[String(name)] = fn; return hud; };
  hud.types = function () { return Object.keys(TYPES); };

  SBK.ui = SBK.ui || {};
  SBK.ui.hud = hud;

  SBK._hudKit = { TYPES: TYPES, BUILTIN: BUILTIN, PANEL: PANEL, SNAP: SNAP, pick: pick, toDom: toDom, toHtml: toHtml, row: row, val: val, txt: txt, isNum: isNum, normMax: normMax, deltaBadge: deltaBadge, pct: pct, esc: esc };
  SBK.log('hud ready, types=' + hud.types().join(','));
})(typeof window !== 'undefined' ? window : globalThis);
