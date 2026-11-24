/* protocol —— SBK 3.0 数据协议解析：XML <状态> + [键=值] 与传统 [状态] + 键:值 双语法统一解析。
   公开：SBK.parse(text) 及 parse.block / wrap / config / pattern / value / struct / choiceItem。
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

  /* 3.0 上限放宽至 1200 字：完整保留部位描写、内心独白与回合总结，不再在 200 字腰斩。 */
  var MAXV = 1200;
  var MAXN = 32;
  var MAXK = 40;

  var OB = '[<\\[【]';
  var CB = '[>\\]】]';
  var NAME = '状态';

  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function src(name, cap) {
    var n = esc(name);
    var b = OB + '\\s*' + n + '\\s*' + CB + '([\\s\\S]*?)' + OB + '\\s*[\\/／]\\s*' + n + '\\s*' + CB;
    return cap ? '(' + b + ')' : b;
  }
  function block(name) { return new RegExp(src(name, false), 'g'); }
  function opener(name) { return new RegExp(OB + '\\s*' + esc(name) + '\\s*' + CB, 'g'); }

  function config(o) {
    if (o && typeof o === 'object') {
      var n = o.block || o.name;
      if (typeof n === 'string' && n) NAME = n.replace(/^[<\[【\/]+|[>\]】]+$/g, '') || NAME;
    }
    return { block: NAME, pattern: pattern(true) };
  }

  /* 推荐匹配式同时捕获 <状态>…</状态>、[状态]…[/状态]、【状态】…【/状态】。 */
  function pattern(cap) { return '/' + src(NAME, !!cap) + '/g'; }

  var FW = { '：': ':', '，': ',', '、': ',', '＝': '=', '／': '/', '％': '%', '－': '-', '＋': '+', '（': '(', '）': ')', '｜': '|', '\u3000': ' ' };
  function norm(s) {
    return String(s)
      .replace(/[：，、＝／％－＋（）｜\u3000]/g, function (c) { return FW[c]; })
      .replace(/[\uff10-\uff19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); });
  }
  function normDigits(s) {
    return String(s)
      .replace(/[／％－＋（）]/g, function (c) { return FW[c]; })
      .replace(/[\uff10-\uff19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); });
  }

  function stripDelta(t) {
    var m = /^([\s\S]+?)\s*(?:\(\s*([+-]\d+(?:\.\d+)?)\s*\)|\s+([+-]\d+(?:\.\d+)?))$/.exec(t);
    if (!m) return { base: t, delta: null };
    var d = num(m[2] !== undefined ? m[2] : m[3]);
    return d === null ? { base: t, delta: null } : { base: m[1].trim(), delta: d };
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
    SBK.warn('protocol: value truncated to ' + MAXV + ' chars');
    return t.slice(0, MAXV);
  }
  function split(s) {
    var out = [], a = String(s).split(','), i, t;
    for (i = 0; i < a.length; i++) { t = a[i].trim(); if (t) out.push(t); }
    if (out.length > MAXN) { SBK.warn('protocol: list clipped to ' + MAXN); out = out.slice(0, MAXN); }
    return out;
  }

  function bars(s) {
    var a = String(s).split('/');
    if (a.length !== 2) return null;
    var x = num(a[0]), y = num(a[1]);
    return x === null || y === null ? null : { value: x, max: y };
  }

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
      ci = ss.indexOf(':');
      if (ci >= 0) { v = ss.slice(0, ci).trim(); note = ss.slice(ci + 1).trim(); }
      else { v = ss.trim(); note = ''; }
      if (!k || !v) return null;
      out.push({ name: k, value: v, note: note });
      if (out.length >= MAXN) break;
    }
    return out.length ? out : null;
  }

  function toPath(t, min) {
    if (/[|:=]/.test(t)) return null;
    var sep = t.indexOf('·') >= 0 && t.indexOf('-') < 0 ? '·' : '-';
    var a = t.split(sep), out = [], i, s, allNum = true;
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

  /* gauge：数值|描述、数值/上限|描述、数值% (+变化)|描述。
     保留描述段的原始中文标点，不经 norm() 破坏排版。 */
  function toGauge(origRaw, loose) {
    var raw = cut(origRaw);
    var m = /^([^|｜]+)[|｜]([\s\S]+)$/.exec(raw);
    if (!m) {
      if (!loose) return null;
      var sd0 = stripDelta(normDigits(raw).trim());
      var b0 = bars(sd0.base);
      if (b0) return { value: b0.value, max: b0.max, unit: '', delta: sd0.delta, desc: '' };
      var p0 = /^([+-]?[\d.]+)\s*%$/.exec(sd0.base);
      if (p0 && num(p0[1]) !== null) return { value: num(p0[1]), max: 100, unit: '%', delta: sd0.delta, desc: '' };
      var n0 = num(sd0.base);
      if (n0 !== null) return { value: n0, max: 100, unit: '', delta: sd0.delta, desc: '' };
      return null;
    }
    var head = normDigits(m[1]).trim();
    var desc = m[2].trim();
    if (!head) return null;
    var sd = stripDelta(head);
    var bt = sd.base;
    var sl = bars(bt);
    if (sl) return { value: sl.value, max: sl.max, unit: '', delta: sd.delta, desc: desc };
    var pc = /^([+-]?[\d.]+)\s*%$/.exec(bt);
    if (pc && num(pc[1]) !== null) return { value: num(pc[1]), max: 100, unit: '%', delta: sd.delta, desc: desc };
    var n = num(bt);
    if (n !== null) return { value: n, max: 100, unit: '%', delta: sd.delta, desc: desc };
    return null;
  }

  function toLevel(t, loose) {
    var i = t.indexOf('|');
    if (i < 0) return loose ? { name: t, value: null, max: null } : null;
    var name = t.slice(0, i).trim(), b = bars(t.slice(i + 1).trim());
    if (!name) return null;
    if (!b) return loose ? { name: name, value: null, max: null } : null;
    return { name: name, value: b.value, max: b.max };
  }

  function toStats(t, min) {
    if (t.indexOf('|') >= 0) return null;
    var a = split(t);
    if (a.length < 2) a = t.split(/\s+/);
    return pairs(a, min);
  }

  function toKvlist(t, min) {
    if (t.indexOf('|') < 0 && (min || 2) > 1) return null;
    return pairs(t.split('|'), min);
  }

  /* 选项行解析：支持 标题|副标题说明 / 编号|标题|填入文本|标签 / 纯文本。 */
  function choiceItem(raw) {
    var s = cut(raw).replace(/^[-*+•]\s+/, '');
    if (!s) return null;
    var parts = s.split(/[|｜]/), i, p = [];
    for (i = 0; i < parts.length; i++) p.push(parts[i].trim());
    if (p.length >= 3) {
      return { key: p[0], label: p[1] || p[0], desc: '', send: p[2] || p[1] || p[0], tag: p[3] || '' };
    }
    if (p.length === 2) {
      return { key: '', label: p[0], desc: p[1], send: p[0] + (p[1] ? '：' + p[1] : ''), tag: '' };
    }
    var m = /^([A-Za-z0-9]{1,3})[\.、:：)\]]\s*(.+)$/.exec(p[0]);
    if (m) return { key: m[1], label: m[2], desc: '', send: m[2], tag: '' };
    return { key: '', label: p[0], desc: '', send: p[0], tag: '' };
  }

  /* 短标签判定：过滤掉带句号/感叹/长句的中文叙述，防止把一段正文切成标签胶囊。 */
  function looksLikeTags(orig, items) {
    if (items.length < 2) return false;
    if (/[。！？…♡♥]/.test(orig)) return false;
    for (var i = 0; i < items.length; i++) {
      if (items[i].length > 16) return false;
    }
    return true;
  }

  function value(raw) {
    var orig = cut(raw === null || raw === undefined ? '' : raw);
    if (!orig) return { type: 'empty', value: '', raw: '' };

    /* 优先识别 gauge（38|详细描写），在 norm() 之前保留中文标点。 */
    var gg = toGauge(orig, false);
    if (gg) {
      var gr = { type: 'gauge', value: gg.value, max: gg.max, unit: gg.unit, desc: gg.desc, raw: orig };
      if (gg.delta !== null && gg.delta !== undefined) gr.delta = gg.delta;
      return gr;
    }

    var t = norm(orig), i, m;
    var sd = stripDelta(t);
    var bt = sd.base;
    var n = num(bt);
    if (n !== null) {
      var nr = { type: 'num', value: n, raw: orig };
      if (sd.delta !== null) nr.delta = sd.delta;
      return nr;
    }
    var pc = /^([+-]?[\d.]+)\s*%$/.exec(bt);
    if (pc && num(pc[1]) !== null) {
      var pr = { type: 'bar', value: num(pc[1]), max: 100, unit: '%', raw: orig };
      if (sd.delta !== null) pr.delta = sd.delta;
      return pr;
    }
    var sl = bars(bt);
    if (sl) {
      var br = { type: 'bar', value: sl.value, max: sl.max, raw: orig };
      if (sd.delta !== null) br.delta = sd.delta;
      return br;
    }

    var lv = toLevel(t);
    if (lv) return { type: 'level', value: lv, raw: orig };
    var kv = toKvlist(t);
    if (kv) return { type: 'kvlist', value: kv, raw: orig };
    var stt = toStats(t);
    if (stt) return { type: 'stats', value: stt, raw: orig };

    var items = split(t), ent = [], plain = 0, v;
    for (i = 0; i < items.length; i++) {
      m = /^([\s\S]+?)\s*=\s*([\s\S]+)$/.exec(items[i]);
      v = m ? num(m[2]) : null;
      if (m && v !== null) ent.push({ name: m[1].trim(), value: v });
      else plain++;
    }
    if (ent.length && ent.length >= plain) return { type: 'entities', value: ent, raw: orig };
    if (looksLikeTags(orig, items)) return { type: 'tags', value: items, raw: orig };

    var ph = toPath(orig);
    if (ph && !/[，。！？…♡]/.test(orig) && orig.length <= 60) return { type: 'path', value: ph, raw: orig };
    return { type: 'text', value: orig, raw: orig };
  }

  function struct(type, raw) {
    var orig = cut(raw === null || raw === undefined ? '' : raw);
    if (!orig) return null;
    if (type === 'gauge') return toGauge(orig, true);
    var t = norm(orig);
    if (type === 'path') return toPath(orig, 1) || toPath(t, 1);
    if (type === 'level') return toLevel(t, 1);
    if (type === 'stats') return toStats(t, 1);
    if (type === 'kvlist') return toKvlist(t, 1);
    return null;
  }

  var HERO_KEYS = { '姓名': 1, '角色': 1, '角色名': 1, '人物': 1 };
  var GLOBAL_KEYS = { '轮次': 1, '回合': 1, '时间': 1, '地点': 1, '位置': 1, '天气': 1, '总结': 1, '摘要': 1, '概要': 1, '回顾': 1, '规则': 1, '法则': 1, '模组': 1, 'Mod': 1, 'mod': 1, 'MOD': 1, '选项': 1, '行动': 1, '抉择': 1 };

  /* 逐行解析：同时支持 [键=值]（保留完整中文标点，支持空值 [规则=]）与传统 键: 值。 */
  function lines(body, out, order, bad, multi, groups) {
    var raw = String(body).split(/\r?\n/), i, line, trimmed, bm, ci, k, rawVal, fv;
    var curGroup = null;
    for (i = 0; i < raw.length; i++) {
      line = raw[i];
      trimmed = line.trim();
      if (!trimmed) continue;

      k = ''; rawVal = '';
      bm = /^\[([^\]\n=＝]{1,40})\s*[=＝]\s*([\s\S]*)\]$/.exec(trimmed);
      if (bm) {
        k = bm[1].trim();
        rawVal = bm[2].trim();
      } else {
        var cleaned = trimmed.replace(/^[-*+•]\s+/, '');
        var mColon = /^([^:：]+)[:：]([\s\S]*)$/.exec(cleaned);
        if (!mColon) { bad.push(trimmed); continue; }
        k = mColon[1].trim().replace(/^[*_`#]+|[*_`#]+$/g, '').trim();
        rawVal = mColon[2].trim();
      }
      if (!k) { bad.push(trimmed); continue; }
      if (k.length > MAXK) k = k.slice(0, MAXK);

      try { fv = value(rawVal); }
      catch (e) { bad.push(trimmed); continue; }

      if (HERO_KEYS[k]) {
        if (fv.type === 'path' || fv.type === 'tags') fv = { type: 'text', value: fv.raw, raw: fv.raw };
        if (fv.value) {
          curGroup = { name: String(fv.raw || fv.value), key: k, state: {}, order: [], multi: {} };
          groups.push(curGroup);
        }
      }
      if (curGroup && !GLOBAL_KEYS[k]) {
        if (!Object.prototype.hasOwnProperty.call(curGroup.state, k)) {
          curGroup.order.push(k);
          curGroup.state[k] = fv;
        } else {
          if (!curGroup.multi[k]) curGroup.multi[k] = [curGroup.state[k]];
          curGroup.multi[k].push(fv);
          curGroup.state[k] = fv;
        }
      }

      if (!Object.prototype.hasOwnProperty.call(out, k)) {
        order.push(k);
        out[k] = fv;
      } else {
        if (!multi[k]) multi[k] = [out[k]];
        multi[k].push(fv);
        /* 重复键（如多条 [选项=...]）保留完整列表，供 choices / checklist 渲染。 */
        var list = multi[k];
        out[k] = { type: fv.type, value: fv.value, raw: fv.raw, items: list.slice() };
      }
    }
  }

  /* 兜底提取裸 [键=值] 块（防平台剥壳删掉 <状态> 后，读 textContent 路径仍能完整解析）。 */
  function extractBareBracketBlock(text) {
    var arr = String(text).split(/\r?\n/), kept = [], rest = [], i, s, hit = 0;
    for (i = 0; i < arr.length; i++) {
      s = arr[i].trim();
      if (/^\[[^\]\n=＝]{1,40}\s*[=＝][\s\S]*\]$/.test(s)) {
        kept.push(s);
        hit++;
      } else {
        rest.push(arr[i]);
      }
    }
    return hit ? { body: kept.join('\n'), rest: rest.join('\n') } : null;
  }

  function parseBlock(text, blockName) {
    var tag = typeof blockName === 'string' && blockName.trim()
      ? blockName.replace(/^[<\[【\/]+|[>\]】]+$/g, '').trim() : NAME;
    if (typeof text !== 'string' || !text || !tag) return null;
    var re = block(tag), bodies = [], m;
    while ((m = re.exec(text)) !== null) {
      bodies.push(m[1]);
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    var cleaned;
    if (bodies.length) {
      cleaned = text.replace(block(tag), '');
    } else {
      var op = opener(tag), o = op.exec(text);
      if (o) {
        SBK.warn('protocol: closing tag missing for <' + tag + '>, parsing to end of text');
        bodies.push(text.slice(o.index + o[0].length));
        cleaned = text.slice(0, o.index);
      } else {
        var bare = extractBareBracketBlock(text);
        if (!bare) return null;
        bodies.push(bare.body);
        cleaned = bare.rest;
      }
    }
    var state = {}, order = [], bad = [], multi = {}, groups = [], i;
    for (i = 0; i < bodies.length; i++) lines(bodies[i], state, order, bad, multi, groups);
    if (bad.length) SBK.warn('protocol: ' + bad.length + ' line(s) skipped', bad.slice(0, 3).join(' | '));
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');
    return {
      tag: tag, bodies: bodies, state: state, order: order,
      multi: multi, groups: groups, cleanedText: cleaned, skipped: bad
    };
  }

  function parse(text) {
    var r = parseBlock(text, NAME);
    return r ? {
      state: r.state, order: r.order, multi: r.multi, groups: r.groups,
      cleanedText: r.cleanedText, skipped: r.skipped
    } : null;
  }

  function wrap(body, blockName) {
    var tag = typeof blockName === 'string' && blockName.trim() ? blockName.trim() : NAME;
    return '[' + tag + ']\n' + String(body) + '\n[/' + tag + ']';
  }

  parse.block = parseBlock;
  parse.wrap = wrap;
  parse.config = config;
  parse.pattern = pattern;
  parse.value = value;
  parse.struct = struct;
  parse.choiceItem = choiceItem;
  SBK.parse = parse;
  SBK.log('protocol 3.0 ready, block=' + NAME);
})(typeof window !== 'undefined' ? window : globalThis);
