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
    /* 控件需要两条出口都能点时，同时给 on（函数，仅 toDom）与 oc（内联 onclick 字符串）。
   坑：属性值不能出现 ]> / --> / --!>，否则整条属性被删，且早于 forceKeepAttr。 */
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
  var TONES = { hp: 1, mp: 1, sp: 1, xp: 1 };

  /* 中文关键词按数组顺序取首个子串命中。「体力」默认归 hp（旧资产最常见写法），要 sp 可调表或显式 tone。 */
  var TONE_HINTS = [
    ['血量', 'hp'], ['生命', 'hp'], ['气血', 'hp'], ['血条', 'hp'], ['体力', 'hp'], ['血', 'hp'],
    ['灵力', 'mp'], ['法力', 'mp'], ['魔力', 'mp'], ['魔法', 'mp'], ['内力', 'mp'],
    ['真气', 'mp'], ['查克拉', 'mp'], ['精神', 'mp'],
    ['精力', 'sp'], ['耐力', 'sp'], ['饱食', 'sp'], ['饥饿', 'sp'], ['斗志', 'sp'],
    ['经验', 'xp'], ['修为', 'xp'], ['熟练', 'xp'], ['成长', 'xp']
  ];


  /* 英文分两档：长词可子串匹配；hp/mp/sp 这类短码必须整词匹配，否则 temperature/speed 会被误染色。 */
  var EN_WORD = [
    ['health', 'hp'], ['vitality', 'hp'], ['blood', 'hp'],
    ['mana', 'mp'], ['magic', 'mp'], ['spirit', 'mp'],
    ['stamina', 'sp'], ['energy', 'sp'], ['endurance', 'sp'], ['satiety', 'sp'], ['hunger', 'sp'],
    ['experience', 'xp'], ['proficiency', 'xp']
  ];
  var EN_CODE = { hp: 'hp', mp: 'mp', sp: 'sp', xp: 'xp', exp: 'xp', ep: 'sp' };


  function toneByKey(key) {
    var s = String(key == null ? '' : key), low = s.toLowerCase(), i, toks, t;
    for (i = 0; i < TONE_HINTS.length; i++) if (s.indexOf(TONE_HINTS[i][0]) >= 0) return TONE_HINTS[i][1];
    for (i = 0; i < EN_WORD.length; i++) if (low.indexOf(EN_WORD[i][0]) >= 0) return EN_WORD[i][1];
    toks = low.split(/[^a-z0-9]+/);
    for (i = 0; i < toks.length; i++) {
      t = toks[i];
      if (t && Object.prototype.hasOwnProperty.call(EN_CODE, t)) return EN_CODE[t];
    }
    return '';
  }

  /* 显式 tone 优先于 key 推断，且只对 bar 生效。section 只认显式 tone，不按组名猜色；非法 tone 告警并忽略。 */
  function toneOf(type, key, def) {
    var t = def && def.tone;
    if (t !== undefined && t !== null && t !== '') {
      t = String(t).toLowerCase();
      if (Object.prototype.hasOwnProperty.call(TONES, t)) return t;
      SBK.warn('hud: unknown tone ' + JSON.stringify(def.tone) + ' on ' +
        (type === 'section' ? 'section' : 'field') + ' ' +
        JSON.stringify(String(key)) + ', ignored (valid: hp|mp|sp|xp)');
      return '';
    }
    return type === 'bar' ? toneByKey(key) : '';
  }
  var TYPES = {
    bar: function (f) {

      var mx = normMax(f.max);
      var v = isNum(f.value) ? f.value : 0;
      var p = pct(v, mx === undefined ? 100 : mx);
      var tx = f.unit === '%' ? v + '%' : (mx === undefined ? String(v) : v + '/' + mx);

      return row(f.label, [
        {
          t: 'div', c: 'sbk-bar sbk-grow' + (f.tone ? ' sbk-bar--' + f.tone : ''),
          k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + p.toFixed(1) + '%' }]
        },
        val(tx)
      ]);
    },

    num: function (f) { return row(f.label, [val((isNum(f.value) ? String(f.value) : txt(f.value)) + (f.unit || ''), 1)]); },
    text: function (f) { return row(f.label, [val(txt(f.value), 1)]); },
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
      k.push({
        t: 'div', c: 'sbk-row', k: [
          { t: 'span', c: 'sbk-val sbk-grow', x: txt(v.name) },
          { t: 'span', c: 'sbk-label', x: hasXp ? v.value + '/' + v.max : '' }
        ]
      });
      if (hasXp) k.push({ t: 'div', c: 'sbk-bar sbk-bar--xp', k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + pct(v.value, v.max).toFixed(1) + '%' }] });
      return row(f.label, [{ t: 'div', c: 'sbk-col sbk-grow sbk-level', k: k }]);
    },

    stats: function (f) {
      var a = Array.isArray(f.value) ? f.value : [], k = [], i, e;
      for (i = 0; i < a.length; i++) {
        e = a[i] || {};
        k.push({
          t: 'span', c: 'sbk-chip sbk-stat', k: [
            { t: 'span', c: 'sbk-label', x: txt(e.name) },
            tip(txt(e.value), txt(e.note), 'sbk-val')
          ]
        });
      }
      return { t: 'div', c: 'sbk-row sbk-row--wrap', k: (f.label ? [{ t: 'span', c: 'sbk-label', x: f.label }] : []).concat(k) };
    },

    kvlist: function (f) {
      var a = Array.isArray(f.value) ? f.value : [], k = [], i, e;
      for (i = 0; i < a.length; i++) {
        e = a[i] || {};
        k.push({ t: 'div', c: 'sbk-row sbk-kv', k: [{ t: 'span', c: 'sbk-label', x: txt(e.name) }, tip(txt(e.value), txt(e.note), 'sbk-val sbk-grow')] });
      }
      if (f.label) k.unshift({ t: 'span', c: 'sbk-label', x: f.label });
      return { t: 'div', c: 'sbk-col', k: k };
    },
    entities: function (f) {

      var k = [], a = Array.isArray(f.value) ? f.value : [], i, e, v, top = 0;
      var mx = normMax(f.max);
      for (i = 0; i < a.length; i++) { v = Number(a[i] && a[i].value); if (isFinite(v) && v > top) top = v; }
      if (!(top > 0)) top = 1;
      for (i = 0; i < a.length; i++) {
        e = a[i] || {};
        v = numOr0(e.value);
        k.push(row(txt(e.name), [
          { t: 'div', c: 'sbk-bar sbk-grow', k: [{ t: 'div', c: 'sbk-bar__fill', s: 'width:' + pct(v, mx === undefined ? top : mx).toFixed(1) + '%' }] },
          val(String(v))
        ]));
      }
      if (f.label) k.unshift({ t: 'span', c: 'sbk-label', x: f.label });
      return { t: 'div', c: 'sbk-col', k: k };
    },
    /* time/summary/turn 三个纯展示控件共用纪律：零本地业务状态、双出口同一份 vnode、值经 txt() 压短文本。
   不做关键词猜测，模型写什么就显示什么。 */

    time: function (f) {
      var s = txt(f.value).replace(/\s+/g, ' ').trim(), i, k;
      if (!s) return null;
      i = s.indexOf(' ');
      k = i > 0
        ? [{ t: 'span', c: 'sbk-time__d', x: s.slice(0, i) }, { t: 'span', c: 'sbk-time__t', x: s.slice(i + 1) }]
        : [{ t: 'span', c: 'sbk-time__t', x: s }];
      return row(f.label, [{ t: 'span', c: 'sbk-time', k: k }]);
    },

    summary: function (f) {
      var s = txt(f.value).trim(), k;
      if (!s) return null;
      k = [{ t: 'div', c: 'sbk-sum', x: s }];
      if (f.label) k.unshift({ t: 'span', c: 'sbk-label', x: f.label });
      return { t: 'div', c: 'sbk-col sbk-sum-w', k: k };
    },

    turn: function (f) {
      var s = txt(f.value).replace(/\s+/g, ' ').trim();
      if (!s) return null;
      return row(f.label, [{ t: 'span', c: 'sbk-turn', x: s }]);
    }
  };
  /* 内置类型快照在 TYPES 定义后立即取；之后注册的自定义控件不进表，normTyped 只归一化内置类型。 */
  var BUILTIN = {};
  (function () { for (var k in TYPES) if (has(TYPES, k)) BUILTIN[k] = 1; })();
  var unknownSeen = {};

  /* schema = {title?, fields?: [{key,label?,type?,max?,unit?,tone?} | '键名'], extra?:true}。
   fields 缺省按模型输出顺序全渲染；没有 persist 键。 */

  /* 结构类型强制适配走 SBK.parse.struct，与自动推断共用同一批解析器，不在这里自己 split。
   解析失败返回 null，下面按类型给安全空值。 */
  var STRUCT = { path: 1, level: 1, stats: 1, kvlist: 1 };
  function fit(type, v, raw) {
    var re;
    if (STRUCT[type]) {

      if (type === 'level' ? (v && typeof v === 'object' && !Array.isArray(v)) : Array.isArray(v)) return v;
      re = SBK.parse.struct ? SBK.parse.struct(type, raw === undefined ? v : raw) : null;
      if (re) return re;
      SBK.warn('hud: cannot coerce value to ' + type + ', rendering empty shell');
      return type === 'level' ? { name: typeof v === 'string' ? v : String(raw === undefined ? '' : raw), value: null, max: null } : [];
    }
    if (type === 'tags') return Array.isArray(v) ? v : (re = SBK.parse.value(raw), Array.isArray(re.value) ? re.value : [String(v)]);

    if (type === 'entities') {
      if (!Array.isArray(v)) return [];
      if (allPairs(v) && v.length) {
        re = [];
        for (var ei = 0; ei < v.length; ei++) re.push({ name: String(v[ei].name), value: numOr0(v[ei].value) });
        return re;
      }
      if (!v.length) return [];
      SBK.warn('hud: cannot coerce value to entities (need [{name,value}]), rendering empty shell');
      return [];
    }
    if (type === 'bar' || type === 'num') {
      if (typeof v === 'number') return v;
      re = SBK.parse.value(raw);
      return typeof re.value === 'number' ? re.value : 0;
    }

    if (typeof v === 'string') return v;
    if (Array.isArray(v)) {
      re = [];
      for (var ti = 0; ti < v.length; ti++) re.push(txt(v[ti]));
      return re.join(', ');
    }
    return raw === undefined ? txt(v) : txt(raw);
  }
  /* 直喂的数组/对象先按形状识别，能采成就合成结构化描述对象，对不上返回 null 交回 parse.value。
   坑：绝不 String(数组/对象)，会得到 '[object Object]' 并漏进 DOM。 */
  function allPrim(a) {
    for (var i = 0; i < a.length; i++) if (a[i] !== null && typeof a[i] === 'object') return false;
    return true;
  }

  function allPairs(a) {
    var i, e;
    for (i = 0; i < a.length; i++) {
      e = a[i];
      if (!e || typeof e !== 'object' || Array.isArray(e) || e.name === undefined) return false;
    }
    return true;
  }
  function allNumVal(a) {
    for (var i = 0; i < a.length; i++) if (typeof a[i].value !== 'number') return false;
    return true;
  }

  function numOr0(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  /* 任意值 → 安全短文本：null/undefined 得 ''，对象取 raw/name/value 首个可读原始值，仍无则 ''。 */
  function txt(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return isFinite(v) ? String(v) : '';
    if (typeof v !== 'object') return String(v);
    if (typeof v.raw === 'string' && v.raw) return v.raw;
    if (v.name !== undefined && typeof v.name !== 'object') return txt(v.name);
    if (v.value !== undefined && typeof v.value !== 'object') return txt(v.value);
    return '';
  }

  /* typed 与 untyped 值汇到同一个归一化出口：按最终 type 收敛形状。
   形状不合给空壳 + 告警，绝不把 NaN/undefined/'[object Object]' 送进 DOM。 */
  function normTyped(type, v, max) {
    var i, e, out;
    if (type === 'entities') {
      if (!Array.isArray(v)) return [];
      out = [];
      for (i = 0; i < v.length; i++) {
        e = v[i];
        if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
        out.push({ name: txt(e.name), value: numOr0(e.value) });
      }
      if (out.length !== v.length) {
        SBK.warn('hud: entities entries need {name,value}; ' + (v.length - out.length) +
          ' malformed entry(ies) dropped');
      }
      return out;
    }
    if (type === 'stats' || type === 'kvlist') {
      if (!Array.isArray(v)) return [];
      out = [];
      for (i = 0; i < v.length; i++) {
        e = v[i];
        if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
        out.push({ name: txt(e.name), value: txt(e.value), note: txt(e.note) });
      }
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
    if (type === 'bar' || type === 'num') return numOr0(v);

    return txt(v);
  }

  function normMax(m) { var n = Number(m); return isFinite(n) && n !== 0 ? n : undefined; }

  /* 结构化入参合成与 parse.value 同形的 {type,value,max?,unit?}，下游无需知道值来自文本还是直喂。 */
  function direct(want, v) {
    var i, e, out;
    if (v === null || v === undefined || typeof v !== 'object') return null;

    if (Array.isArray(v)) {

      if (want === 'tags' || want === 'path' || (!want && allPrim(v))) {
        if (!allPrim(v)) return null;
        out = [];
        for (i = 0; i < v.length; i++) out.push(String(v[i]));
        return { type: want === 'path' ? 'path' : 'tags', value: out };
      }
      if (!allPairs(v)) return null;

      if (want === 'entities' || (!want && allNumVal(v))) {
        out = [];
        for (i = 0; i < v.length; i++) out.push({ name: txt(v[i].name), value: numOr0(v[i].value) });
        return { type: 'entities', value: out };
      }

      if (want === 'stats' || want === 'kvlist' || !want) {
        out = [];
        for (i = 0; i < v.length; i++) {
          e = v[i];
          out.push({ name: txt(e.name), value: txt(e.value), note: txt(e.note) });
        }
        return { type: want === 'kvlist' ? 'kvlist' : 'stats', value: out };
      }
      return null;
    }


    if (v.name !== undefined && (want === 'level' || !want || want === 'bar')) {
      if (want === 'bar' && !isNum(v.value)) return null;
      if (want !== 'bar') {
        return { type: 'level', value: {
          name: txt(v.name),
          value: isNum(v.value) ? v.value : null,
          max: isNum(v.max) ? v.max : null } };
      }
    }
    if (isNum(v.value)) {


      if (isNum(v.max) && v.max !== 0) return { type: 'bar', value: v.value, max: v.max, unit: v.unit };
      if (want === 'bar') return { type: 'bar', value: v.value, unit: v.unit };
      return { type: 'num', value: v.value, unit: v.unit };
    }
    return null;
  }

  function cell(key, raw, def) {
    def = def || {};
    var f = raw, d;

    if (!f || typeof f !== 'object' || !f.type) {
      d = direct(def.type, f);
      f = d || SBK.parse.value(f === undefined || f === null ? '' : f);
    }
    var ty = def.type || f.type;
    /* 未知 type 在运行时收口：告警一次并把 type 改成 text，避免下游按不认识的类型归一化。
   告警按 type 名去重，state 每轮重跑不会刷屏。 */
    if (ty && !has(TYPES, ty) && ty !== 'section') {
      if (!unknownSeen[ty]) {
        unknownSeen[ty] = 1;
        SBK.warn('hud: unknown type ' + JSON.stringify(ty) + ' on field ' + JSON.stringify(String(key)) +
          ', rendered as text (valid: ' + hud.types().join('|') + '). ' +
          'Register custom widgets with SBK.ui.hud.type(name, fn).');
      }
      ty = 'text';
    }
    var mx = normMax(def.max !== undefined ? def.max : f.max);


    if (ty === 'bar' && mx === undefined) mx = 100;

    /* 值的最终形态：按需 fit() 后无条件过 normTyped()；自定义控件不在内置表内，保留原值。 */
    var raw2 = ty === f.type ? f.value : fit(ty, f.value, f.raw);
    return {
      key: key, label: def.label === undefined ? key : def.label,
      type: ty, value: has(BUILTIN, ty) ? normTyped(ty, raw2, mx) : raw2,
      max: mx, unit: def.unit || f.unit, tone: toneOf(ty, key, def), opt: def
    };
  }
  function pick(state, schema, order) {
    var sc = schema || {}, out = [], seen = {}, defs = sc.fields, i, d, k;
    if (defs && defs.length) {
      for (i = 0; i < defs.length; i++) {
        d = typeof defs[i] === 'string' ? { key: defs[i] } : (defs[i] || {});
        /* 坑：section 是版面声明不是数据字段（无 key、state 无值），必须在两道跳过之前放行，否则分组出不来。 */

        if (d.type === 'section') {
          out.push({ type: 'section', label: d.label || '', tone: toneOf('section', d.label || '', d), opt: d });
          continue;
        }
        k = d.key;
        if (!k) continue;
        seen[k] = 1;

        if (!Object.prototype.hasOwnProperty.call(state, k)) continue;
        out.push(cell(k, state[k], d));
      }
      if (sc.extra !== true) return out;
    }
    var ord = order && order.length ? order : Object.keys(state);
    for (i = 0; i < ord.length; i++) {
      k = ord[i];
      if (seen[k] || k.charAt(0) === '_') continue;
      if (!Object.prototype.hasOwnProperty.call(state, k)) continue;
      out.push(cell(k, state[k], null));
    }
    return out;
  }
  /* SBK.ui.hud 只保留控件注册表与告警壳；须先于 hud-render.js 挂载。
   render 经 SBK._hudKit 取同一份 TYPES，不复制控件表。 */
  function hud() {
    SBK.warn('SBK.ui.hud is removed in 2.0 (it put a data panel in the toolbar, which duplicated ' +
      'the in-bubble panel). Use SBK.ui.snapshot.auto(schema) for the status panel, ' +
      'SBK.pinned(keys) for a single-line toolbar strip, or SBK.ui.chrome() for toolbar entries. ' +
      'SBK.ui.hud.type() still works for registering custom widgets.');
    return {
      el: function () { return null; },
      render: function () {},
      feed: function () { return false; },
      mount: function () { return false; }
    };
  }
  hud.type = function (name, fn) { if (name && typeof fn === 'function') TYPES[String(name)] = fn; return hud; };
  hud.types = function () { return Object.keys(TYPES); };

  SBK.ui = SBK.ui || {};
  SBK.ui.hud = hud;

  SBK._hudKit = { TYPES: TYPES, PANEL: PANEL, SNAP: SNAP, pick: pick, toDom: toDom, toHtml: toHtml };
  SBK.log('hud ready, types=' + hud.types().join(','));
})(typeof window !== 'undefined' ? window : globalThis);
