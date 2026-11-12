/* protocol —— 数据协议解析：块标记、标点归一化、值分类与逐行解析。
   公开：SBK.parse(text) 及 parse.value / struct / pattern / config / wrap。
   依赖 core.js；经典脚本 IIFE，无外部依赖。
   坑：g 标记的 RegExp 带 lastIndex，跨调用共享会漏匹配；每次现造。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] protocol.js loaded before core.js');
    return;
  }
  if (!SBK.claim('protocol')) return;

  /* 解析上限：单值 200 字符、条目 24、键名 40。超长输出在源头截断，避免整条规则因预算回滚。 */
  var MAXV = 200;
  var MAXN = 24;
  var MAXK = 40;

  /* 块标记同时接受 [状态]、【状态】、<状态>。平台剥壳会删掉 <状态> 标签本身，
   从气泡 textContent 读回的裸行只能用方括号；wrap() 负责补标记。 */
  var OB = '[<\\[【]';
  var CB = '[>\\]】]';
  var NAME = '状态';

  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function src(name, cap) {
    var n = esc(name);
    // 块内换行必须 [\s\S]*?：.*? 会在第一个换行处断掉。
    var b = OB + '\\s*' + n + '\\s*' + CB + '([\\s\\S]*?)' + OB + '\\s*[\\/／]\\s*' + n + '\\s*' + CB;
    return cap ? '(' + b + ')' : b;
  }
  // g 标记的 RegExp 带 lastIndex 状态，跨调用共享会漏匹配；每次现造。
  function block(name) { return new RegExp(src(name, false), 'g'); }
  function opener(name) { return new RegExp(OB + '\\s*' + esc(name) + '\\s*' + CB, 'g'); }

  function config(o) {
    if (o && typeof o === 'object') {
      var n = o.block || o.name;
      if (typeof n === 'string' && n) NAME = n.replace(/^[<\[【\/]+|[>\]】]+$/g, '') || NAME;
    }
    return { block: NAME, pattern: pattern(true) };
  }

  /* 推荐匹配式统一为 /…/g；cap=true 时整块进 $1，供 .sbk-snap--raw 壳使用。
   标记至少 6 字符，不会匹配空串。 */
  function pattern(cap) { return '/' + src(NAME, !!cap) + '/g'; }

  /* 归一化：全角标点与数字统一成半角；｜ 折成 |，中文输入法常吐全角竖线。 */

  var FW = { '：': ':', '，': ',', '、': ',', '＝': '=', '／': '/', '％': '%', '－': '-', '｜': '|', '\u3000': ' ' };
  function norm(s) {
    return String(s)
      .replace(/[：，、＝／％－｜\u3000]/g, function (c) { return FW[c]; })
      .replace(/[\uff10-\uff19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); });
  }

  function num(s) {
    var t = String(s).trim();
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    var v = parseFloat(t);
    return isFinite(v) ? v : null;
  }
  function cut(s) {
    var t = String(s).trim();
    if (t.length <= MAXV) return t;
    SBK.warn('protocol: value truncated to ' + MAXV + ' chars (§5.2 output budget)');
    return t.slice(0, MAXV);
  }
  function split(s) {
    var out = [], a = String(s).split(','), i, t;
    for (i = 0; i < a.length; i++) { t = a[i].trim(); if (t) out.push(t); }
    if (out.length > MAXN) { SBK.warn('protocol: list clipped to ' + MAXN); out = out.slice(0, MAXN); }
    return out;
  }

  /* 四个结构解析器的共同纪律：结构不完整就返回 null，由调用方降级为 text。 */


  function bars(s) {
    var a = String(s).split('/');
    if (a.length !== 2) return null;
    var x = num(a[0]), y = num(a[1]);
    return x === null || y === null ? null : { value: x, max: y };
  }

  /* 键:值[:说明] 列表：sep 分项、min 最少项；任一项不合规就整体返回 null。 */
  function pairs(items, min) {
    var out = [], i, t, ci, k, v, note, ss;
    if (!items || items.length < (min || 2)) return null;
    for (i = 0; i < items.length; i++) {
      t = String(items[i]).trim();
      if (!t) return null;
      ci = t.indexOf(':');
      if (ci <= 0 || ci === t.length - 1) return null;
      k = t.slice(0, ci).trim();
      ss = t.slice(ci + 1);
      // 只切第一个冒号；说明段可继续含冒号。
      ci = ss.indexOf(':');
      if (ci >= 0) { v = ss.slice(0, ci).trim(); note = ss.slice(ci + 1).trim(); }
      else { v = ss.trim(); note = ''; }
      if (!k || !v) return null;
      out.push({ name: k, value: v, note: note });
      if (out.length >= MAXN) break;
    }
    return out.length ? out : null;
  }

  // path：段内禁 | : =，也不接受全数字段，避免把日期/编号当层级。
  function toPath(t, min) {
    if (/[|:=]/.test(t)) return null;
    var a = t.split('-'), out = [], i, s, allNum = true;
    if (a.length < (min || 2)) return null;
    for (i = 0; i < a.length; i++) {
      s = a[i].trim();
      if (!s) return null;
      if (num(s) === null) allNum = false;
      out.push(s);
      if (out.length >= MAXN) break;
    }

    return allNum ? null : out;
  }

  // level：右段必须是 a/b 纯数字；否则不是等级。
  function toLevel(t, loose) {
    var i = t.indexOf('|');
    if (i < 0) return loose ? { name: t, value: null, max: null } : null;
    var name = t.slice(0, i).trim(), b = bars(t.slice(i + 1).trim());
    if (!name) return null;
    if (!b) return loose ? { name: name, value: null, max: null } : null;
    return { name: name, value: b.value, max: b.max };
  }

  // stats：先按逗号分项，再按空白分项。
  function toStats(t, min) {
    if (t.indexOf('|') >= 0) return null;
    var a = split(t);
    if (a.length < 2) a = t.split(/\s+/);
    return pairs(a, min);
  }

  // kvlist：| 分项，值可带 :说明。
  function toKvlist(t, min) {
    if (t.indexOf('|') < 0 && (min || 2) > 1) return null;
    return pairs(t.split('|'), min);
  }

  /* 判定顺序即优先级；每档结构完整才认，失败一路降级到 text。 */
  function value(raw) {
    var t = cut(norm(raw)), i, m;
    if (!t) return { type: 'text', value: '', raw: t };
    var n = num(t);
    if (n !== null) return { type: 'num', value: n, raw: t };
    var pc = /^([+-]?[\d.]+)\s*%$/.exec(t);
    if (pc && num(pc[1]) !== null) return { type: 'bar', value: num(pc[1]), max: 100, unit: '%', raw: t };


    var sl = bars(t);
    if (sl) return { type: 'bar', value: sl.value, max: sl.max, raw: t };
    /* 结构类型排在 bar 之后、entities/tags 之前：先保住 84/100 的 bar，
   再让 键:值 先于 tags 被识别；entities 用 名=数，不与之冲突。 */
    var lv = toLevel(t);
    if (lv) return { type: 'level', value: lv, raw: t };
    var kv = toKvlist(t);
    if (kv) return { type: 'kvlist', value: kv, raw: t };
    var stt = toStats(t);
    if (stt) return { type: 'stats', value: stt, raw: t };

    var items = split(t), ent = [], plain = 0, v;
    for (i = 0; i < items.length; i++) {
      m = /^([\s\S]+?)\s*=\s*([\s\S]+)$/.exec(items[i]);
      v = m ? num(m[2]) : null;
      if (m && v !== null) ent.push({ name: m[1].trim(), value: v });
      else plain++;
    }
    if (ent.length && ent.length >= plain) return { type: 'entities', value: ent, raw: t };
    if (items.length > 1) return { type: 'tags', value: items, raw: t };

    var ph = toPath(t);
    if (ph) return { type: 'path', value: ph, raw: t };
    return { type: 'text', value: t, raw: t };
  }

  /* 强制 type 复用同一批解析器；loose=1 放宽最少项数，并按作者意图尽量渲染。 */
  function struct(type, raw) {
    var t = cut(norm(raw === null || raw === undefined ? '' : raw));
    if (!t) return null;
    if (type === 'path') return toPath(t, 1);
    if (type === 'level') return toLevel(t, 1);
    if (type === 'stats') return toStats(t, 1);
    if (type === 'kvlist') return toKvlist(t, 1);
    return null;
  }

  /* 逐行解析只在第一个冒号处切分；单行失败跳过并计数，不影响整块。 */
  function lines(body, out, order, bad) {
    var raw = String(body).split(/\r?\n/), i, ln, ci, k, fv;
    for (i = 0; i < raw.length; i++) {
      ln = norm(raw[i]).trim();
      if (!ln) continue;

      ln = ln.replace(/^[-*+•]\s+/, '');
      ci = ln.indexOf(':');
      if (ci <= 0) { bad.push(raw[i].trim()); continue; }
      k = ln.slice(0, ci).trim().replace(/^[*_`#]+|[*_`#]+$/g, '').trim();
      if (!k) { bad.push(raw[i].trim()); continue; }
      if (k.length > MAXK) k = k.slice(0, MAXK);
      try { fv = value(ln.slice(ci + 1)); }
      catch (e) { bad.push(raw[i].trim()); continue; }

      if (!Object.prototype.hasOwnProperty.call(out, k)) order.push(k);
      out[k] = fv;
    }
  }

  /* SBK.parse(text)：解析 AI 正文中的状态块，返回 { state, order, cleanedText, skipped }；
   没有块时返回 null。 */
  function parse(text) {
    if (typeof text !== 'string' || !text) return null;
    var re = block(NAME), bodies = [], m;
    while ((m = re.exec(text)) !== null) {
      bodies.push(m[1]);
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    var cleaned;
    if (bodies.length) {
      cleaned = text.replace(block(NAME), '');
    } else {
      // 兜底：模型漏了闭合标记时，取开标记之后的全部内容。
      var op = opener(NAME), o = op.exec(text);
      if (!o) return null;
      SBK.warn('protocol: closing tag missing, parsing to end of text');
      bodies.push(text.slice(o.index + o[0].length));
      cleaned = text.slice(0, o.index);
    }
    var state = {}, order = [], bad = [], i;
    for (i = 0; i < bodies.length; i++) lines(bodies[i], state, order, bad);
    if (bad.length) SBK.warn('protocol: ' + bad.length + ' line(s) skipped', bad.slice(0, 3).join(' | '));
    // 收尾空行压成一个：气泡用 white-space:pre-line，多余空行会撑高。
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');
    return { state: state, order: order, cleanedText: cleaned, skipped: bad };
  }

  /* wrap(body)：给裸块体补方括号标记；方括号不会被平台剥壳。 */
  function wrap(body) { return '[' + NAME + ']\n' + String(body) + '\n[/' + NAME + ']'; }

  parse.wrap = wrap;
  parse.config = config;
  parse.pattern = pattern;
  parse.value = value;
  parse.struct = struct;
  SBK.parse = parse;
  SBK.log('protocol ready, block=' + NAME);
})(typeof window !== 'undefined' ? window : globalThis);
