/* theme —— 主题三层合成与偏好持久化。
   公开：SBK.theme（apply/register/prefs/start/mode/onChange）与 SBK._themeKit。
   依赖：core.js，须早于 theme-panel.js。
   坑：只有本文件写主题 <style>，静态 sbk-css 不得再带主题覆写。
*/
(function (W) {
 'use strict';
 var SBK = W.SBK;
 if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] theme.js loaded before core.js'); return; }
 if (!SBK.claim('theme')) return;

 var d = W.document;
 var STYLE_ID = 'sbk-theme-vars';

 /* 平台 29 个颜色变量定义在 [data-theme=dark|light]；没有 :root 定义，覆盖 :root 不生效。
   --chat-viewport-height 写在 root 内联 style；--rpx 是尺寸基准，只读不写。 */
 /* 语义 token → 平台 --chat-* 的唯一注册表，保持纯 JSON，build_sbk.py 直接读取。
   VARS 从它去重派生，不依赖构建注入。 */
 var MAP = {
  "bg":"bg", "surface":"surface", "panel":"surface", "text":"text", "muted":"text-muted",
  "border":"border", "accent":"accent", "primary":"accent",
  "userBubble":"bubble-user-bg", "aiBubble":"bubble-ai-bg", "bubbleText":"bubble-text",
  "sharePick":"share-pick-bg", "composerBg":"composer-bg", "composerText":"composer-text",
  "shortcutBg":"shortcut-bg", "shortcutText":"shortcut-text", "inputBg":"input-bg", "inputText":"input-text",
  "inputPlaceholder":"input-placeholder", "inputBorder":"input-border",
  "modalBg":"modal-bg", "modalSurface":"modal-surface", "modalText":"modal-text", "modalMuted":"modal-muted",
  "modalAccent":"modal-accent", "modalInputBg":"modal-input-bg", "modalInputText":"modal-input-text",
  "modalCancelBg":"modal-cancel-bg", "modalBtnBg":"modal-btn-bg", "modalBtnBorder":"modal-btn-border",
  "moreItemBg":"more-item-bg"
 };
 var VARS = [];
 Object.keys(MAP).forEach(function (k) { if (VARS.indexOf(MAP[k]) < 0) VARS.push(MAP[k]); });

 function toVar(k) {
  if (k.indexOf('--') === 0) return k;
  if (MAP[k]) return '--chat-' + MAP[k];
  if (VARS.indexOf(k) >= 0) return '--chat-' + k;

  return '--sbk-' + k.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
 }

 function hasOwn(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

 /* SBK 私有令牌白名单，只收 base.css 真正消费的名字。
   不收 --sbk-z-panel/--sbk-z-pop（层级属结构约定）与 --sbk-tone（hud 逐条 bar 局部赋值）。 */
 var SBK_OK = {
  'gap': 1, 'pad': 1, 'radius': 1,
  'fs': 1, 'fs-sm': 1, 'fs-xs': 1, 'lh': 1,
  'on-accent': 1,
  'shadow': 1, 'lift': 1, 'lift-2': 1, 'line': 1, 'track': 1, 'ball': 1, 'drw-w': 1,
  'glow': 1, 'hp': 1, 'mp': 1, 'sp': 1, 'xp': 1,
  'love': 1, 'warn': 1, 'danger': 1, 'info': 1
 };

 /* 危险值闸门：} { ; </style </script url( @import expression( javascript:。
   合法值 #hex / rgba() / calc() / 阴影列表都不含这些。 */
 var DANGER = /\}|\{|;|<\/style|<\/script|url\s*\(|@import|expression\s*\(|javascript\s*:/i;


 function okToken(k) {
  if (typeof k !== 'string' || !k) return false;
  if (hasOwn(PAGE, k)) return true;
  if (k.indexOf('--chat-') === 0) return VARS.indexOf(k.slice(7)) >= 0;
  if (k.indexOf('--sbk-') === 0) return SBK_OK[k.slice(6)] === 1;
  if (k.indexOf('--') === 0) return false;
  if (hasOwn(MAP, k)) return true;
  if (VARS.indexOf(k) >= 0) return true;
  return SBK_OK[k.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()] === 1;
 }

 /* 页面级属性要 !important：平台在 [data-chat=root] 上写内联 background-image，内联优先于选择器。
   全基座只有这里加 !important；只改 --chat-bg 换不掉背景图。 */
 var PAGE = {
  pageBg: 'background-color', pageBgImage: 'background-image',
  pageBgSize: 'background-size', pageBgPosition: 'background-position',
  pageBgRepeat: 'background-repeat'
 };

 function decls(tokens) {
  var out = '', k, v, prop;
  for (k in tokens) {
   if (!hasOwn(tokens, k)) continue;
   if (!okToken(k)) { SBK.warn('bad token: ' + k); continue; }
   v = tokens[k];
   if (v === null || v === undefined || v === '') continue;
   v = String(v);

   if (DANGER.test(v)) { SBK.warn('bad token value: ' + k); continue; }
   prop = PAGE[k];
   if (prop) { out += prop + ':' + v + ' !important;'; continue; }
   out += toVar(k) + ':' + v + ';';
  }
  return out;
 }

 /* 平台令牌写在 [data-theme=dark] (0,1,0)，与 [data-chat=root] 同一个 div。
   [data-chat="root"][data-theme="dark"] 得 (0,2,0)，无需 !important；只写 :root 无效。 */
 function sel(mode) { return '[data-chat="root"][data-theme="' + mode + '"]'; }

 function styleNode() {

  var root = d.head || d.documentElement, kids = root.childNodes, i, el;
  for (i = 0; i < kids.length; i++) if (kids[i] && kids[i].nodeType === 1 && kids[i].id === STYLE_ID) return kids[i];
  el = d.createElement('style');
  el.id = STYLE_ID;
  root.appendChild(el);
  return el;
 }

 var current = null;

 var pc = { title: '\u9605\u8bfb\u8bbe\u7f6e', width: '', staticHostStyles: false };
 function configure(opt) {
  if (opt) {
   if (opt.title) pc.title = String(opt.title);
   if (opt.width) pc.width = String(opt.width);
   if (hasOwn(opt, 'staticHostStyles')) pc.staticHostStyles = opt.staticHostStyles === true;
  }
  return { title: pc.title, width: pc.width, staticHostStyles: pc.staticHostStyles };
 }

 /* 单一运行时所有权：只有本文件写主题 <style>；静态 sbk-css 只装 base.css 骨架。
   作者基线由 boot 载荷下发，与 preset、overrides 合成同一个 <style>。 */
 var ab = null;
 var nf = false;
 var started = false;


 function write(tokens, extraCss) {
  var node = styleNode(), css = '', dark, light;
  if (!tokens) {

   node.textContent = '';
   current = null;
   SBK.emit('theme', mode());
   return;
  }
  if (tokens.dark || tokens.light) { dark = tokens.dark; light = tokens.light; }
  else { dark = tokens; light = tokens; }
  if (dark) css += sel('dark') + '{' + decls(dark) + '}';
  if (light) css += sel('light') + '{' + decls(light) + '}';
  if (typeof extraCss === 'string' && extraCss) css += extraCss;
  node.textContent = css;
  current = { dark: dark || null, light: light || null };
  SBK.emit('theme', mode());
 }

 /* 一套模式的 {tokens,tune} 归一化。扁平写法全当 tokens；tune 保留结构化数字，
   供 prefs.get 回读 fontSize/lineHeight/opacity，不反解析 CSS。 */
 function pack2(o, safe) {
  var r = { tokens: {}, tune: {} }, k, v;
  if (!o || typeof o !== 'object') return r;
  function put(t, k, v) {
   var bad = t === 'tokens' ? !okToken(k) || v === null || v === undefined || v === '' || DANGER.test(String(v)) : !FMAP[k] || !okField(k, v);
   if (safe && bad) { SBK.warn('bad author ' + t + ': ' + k); return; }
   r[t][k] = v;
  }
  if (hasOwn(o, 'tokens') || hasOwn(o, 'tune')) {
   if (o.tokens && typeof o.tokens === 'object') {
    for (k in o.tokens) if (hasOwn(o.tokens, k)) put('tokens', k, o.tokens[k]);
   }
   if (o.tune && typeof o.tune === 'object') {
    for (k in o.tune) if (hasOwn(o.tune, k)) put('tune', k, o.tune[k]);
   }
   return r;
  }
  for (k in o) if (hasOwn(o, k)) { v = o[k]; put('tokens', k, v); }
  return r;
 }

 /* 把包拆成 dark/light 两套。缺一侧不补另一侧：补出来会让浅色显示深色配色，更难发现。 */
 function spread(def) {
  if (!def || typeof def !== 'object') return null;
  if (hasOwn(def, 'dark') || hasOwn(def, 'light')) {
   return { dark: pack2(def.dark, true), light: pack2(def.light, true) };
  }
  var one = pack2(def, true);
  return { dark: one, light: one };
 }

 /* apply(x) 设作者基线，不是最终覆写；基线之上再叠 preset 与玩家 overrides。
   参数：扁平 {bg:'#111'}、{dark,light}、boot 信封 {v:2,base,presets,preset}、null/'native'。 */
 function apply(x) {
  if (!x || x === 'native') { nf = true; boot1(); render(); return; }
  if (typeof x === 'object' && x.v === 2 && (hasOwn(x, 'base') || hasOwn(x, 'presets'))) {
   envelope(x);
   return;
  }
  nf = false;
  ab = spread(x);
  boot1();
  render();
 }

 /* boot 信封：core.js 只做 if (o.theme) apply(o.theme)，风格包与默认包名搭这趟车进来。
   信封带 v:2 与 base/presets 判别键，与扁平写法不混。 */
 function envelope(e) {
  var k, ps = e.presets, wasStarted = started;
  configure({ staticHostStyles: e.staticHostStyles === true });
  if (ps && typeof ps === 'object') {
   for (k in ps) if (hasOwn(ps, k)) regOne(k, ps[k]);
  }
  nf = false;
  ab = hasOwn(e, 'base') && e.base ? spread(e.base) : null;

  if (!wasStarted && typeof e.preset === 'string' && e.preset && hasOwn(PRESETS, e.preset)) {
   presetName = e.preset;
  }
  boot1();
  render();
 }


 function boot1() {
  if (started) return false;
  started = true;
  load();
  return true;
 }


 function mode() {
  var root = d.querySelector('[data-chat="root"]');
  var v = root && root.getAttribute ? root.getAttribute('data-theme') : null;
  return v === 'light' ? 'light' : 'dark';
 }

 function onChange(fn) {
  if (typeof fn !== 'function') return function () {};
  SBK.on('theme', fn);
  try { fn(mode()); } catch (e) { SBK.warn('theme.onChange initial call threw'); }
  return function () { SBK.off('theme', fn); };
 }


 var DARK = {
  bg: '#17181a', surface: '#1e1f24', text: '#fff', muted: '#c5c5c5',
  border: '#333', accent: '#ff6d97',
  userBubble: '#17181a', aiBubble: '#17181a', bubbleText: '#fff',
  inputBg: '#1e1f24', inputText: '#fff', shortcutText: '#fff',
  moreItemBg: 'var(--chat-modal-surface)', sharePick: '#2c2e32',
  composerBg: '#17181a', composerText: '#fff', shortcutBg: '#2c2e32',
  inputPlaceholder: '#c5c5c5', inputBorder: '#ff6d97',
  modalBg: '#17181a', modalSurface: '#2c2e32', modalText: '#fff', modalMuted: '#c5c5c5',
  modalAccent: '#ff6d97', modalInputBg: '#1e1f24', modalInputText: '#fff',
  modalCancelBg: '#ffb7cc', modalBtnBg: '#33353b', modalBtnBorder: 'transparent'
 };

 /* 合成：resolved(mode) = preset[mode] + overrides[mode]。
   坑：preset 默认只存在源码，绝不写入偏好；写回默认值时删除 override，否则玩家旧存档钉死旧默认。 */


 var PRESETS = {};
 var presetName = '';

 /* 包名 1..32 字符：中日韩汉字、ASCII 字母数字、空格、_、-。
   会进 <option>、存档与 select.value，不放引号/尖括号/反斜杠。 */
 var NAME_OK = /^[0-9A-Za-z_\-\u3040-\u30ff\u4e00-\u9fa5][0-9A-Za-z_\- \u3040-\u30ff\u4e00-\u9fa5]{0,31}$/;


 function regOne(name, def) {
  var norm, m, i, t, k, v, n, mode2 = ['dark', 'light'];
  function bad(s) { SBK.warn('bad preset: ' + s); return false; }
  if (typeof name !== 'string' || !NAME_OK.test(name)) {
   return bad('bad preset name ' + JSON.stringify(name));
   }
  if (!def || typeof def !== 'object') {
   return bad(name + ' needs an object');
   }
  if (!hasOwn(def, 'dark') || !hasOwn(def, 'light') || !def.dark || !def.light) {

   return bad(name + ' needs dark/light');
   }
  norm = { dark: pack2(def.dark), light: pack2(def.light) };
  for (i = 0; i < 2; i++) {
   m = mode2[i];
   t = norm[m].tokens;
   n = 0;
   for (k in t) {
    if (!hasOwn(t, k)) continue;
    n++;
    if (!okToken(k)) {
     return bad(name + '.' + m + ' unknown token ' + k);
    }
    v = t[k];
    if (v === null || v === undefined || v === '') {
     return bad(name + '.' + m + '.' + k + ' is empty');
    }
    if (DANGER.test(String(v))) {
     return bad(name + '.' + m + '.' + k + ' has dangerous value');
    }
    }
   if (!n) {
    return bad(name + '.' + m + ' has no tokens');
    }

   t = norm[m].tune;
   for (k in t) {
    if (!hasOwn(t, k)) continue;
    if (!FMAP[k] || !okField(k, t[k])) {
     return bad(name + '.' + m + '.tune.' + k + ' invalid');
     }
    }
   }
  PRESETS[name] = norm;

  if (started && name === presetName) render();
  return true;
  }

 /* 玩家微调字段表是控件清单唯一真源；没有日间/夜间/原生三按钮，平台深浅色作者写不动。
   fontSize 写 CSS px 真值，rpx 等比缩放会让小屏不可读、宽屏破版。 */

 var FIELDS = [
  { key: 'fontSize', label: '字号', kind: 'int', min: 12, max: 22, step: 1, def: 14, unit: 'px', tone: 'fs' },
  { key: 'lineHeight', label: '行距', kind: 'num', min: 1.1, max: 2.6, step: 0.1, def: 1.5, tone: 'lh' },
  { key: 'textColor', label: '正文色', kind: 'color', tone: 'text' },
  { key: 'accentColor', label: '强调色', kind: 'color', tone: 'accent' },
  { key: 'aiBubbleColor', label: '气泡色', kind: 'color', tone: 'aiBubble' },
  { key: 'opacity', label: '气泡透明度', kind: 'int', min: 40, max: 100, step: 1, def: 100, unit: '%', tone: null }
 ];
 var FMAP = {};
 (function () { for (var i = 0; i < FIELDS.length; i++) FMAP[FIELDS[i].key] = FIELDS[i]; })();


 var HEX = /^#[0-9a-fA-F]{6}$/;
 function okField(k, v) {
  var f = FMAP[k];
  if (!f) return false;
  if (f.kind === 'color') return typeof v === 'string' && HEX.test(v);
  if (typeof v !== 'number' || !isFinite(v)) return false;
  if (f.kind === 'int' && v !== Math.floor(v)) return false;
  return v >= f.min && v <= f.max;
 }


 var SCHEMA = 2;
 var prefs = { v: SCHEMA, preset: '', on: true, ov: { dark: {}, light: {} } };

 /* v1 的 fontSize 是 rpx，不能直接当 px；按 1rpx≈0.5px 换算后夹取进 12..22。
   与 okField 的越界即拒不同，迁移是换算 + 夹取。 */
 var V1_RPX_PER_PX = 2;
 function migrateFontSize(v) {
  var f = FMAP.fontSize, n;
  if (typeof v !== 'number' || !isFinite(v)) return null;
  n = Math.round(v / V1_RPX_PER_PX);
  if (n < f.min) n = f.min;
  if (n > f.max) n = f.max;
  return n;
  }

 /* 偏好挂在状态仓保留字段 _sbkTheme：与业务存档同文档、同一次 800ms 合并写，不抢 key。
   坑：不另写一套存储；hud.pick 把 _ 前缀键视为内部字段，不会进状态面板。 */
 var SKEY = '_sbkTheme';

 function sane(raw) {

  var p = { v: SCHEMA, preset: '', on: true, ov: { dark: {}, light: {} } }, i, m, src, dst, k, n, v;
  if (!raw || typeof raw !== 'object') return p;

  var ver = typeof raw.v === 'number' && isFinite(raw.v) ? raw.v : 1;
  if (typeof raw.preset === 'string' && hasOwn(PRESETS, raw.preset)) p.preset = raw.preset;
  if (typeof raw.on === 'boolean') p.on = raw.on;
  for (i = 0; i < 2; i++) {
   m = i ? 'light' : 'dark';
   src = raw.ov && typeof raw.ov === 'object' ? raw.ov[m] : null;
   if (!src || typeof src !== 'object') continue;
   dst = p.ov[m];

   for (n = 0; n < FIELDS.length; n++) {
    k = FIELDS[n].key;
    if (!hasOwn(src, k)) continue;
    v = src[k];

    if (ver < 2 && k === 'fontSize') {
     v = migrateFontSize(v);
     if (v === null) { SBK.warn('bad pref: ' + m + '.' + k); continue; }
     SBK.log('theme pref migrated: ' + m + '.fontSize ' + src[k] + 'rpx → ' + v + 'px');
    }
    if (okField(k, v)) dst[k] = v;
    else SBK.warn('bad pref: ' + m + '.' + k);
   }
  }
  return p;
 }

 function hex2rgb(v) {
  return parseInt(v.slice(1, 3), 16) + ',' + parseInt(v.slice(3, 5), 16) + ',' + parseInt(v.slice(5, 7), 16);
 }

 /* 三层合成：author base → preset → per-mode overrides。preset 与 base 每次现取，只有 overrides 落盘。 */

 /* 不含 overrides 的基线令牌；set 的「等于默认即删除」与 prefs.get 共用这份真源。 */
 function baseOf(m, part) {
  var out = {}, i, srcs = [], p = PRESETS[presetName], k, t;
  if (ab && ab[m]) srcs.push(ab[m][part]);
  if (p && p[m]) srcs.push(p[m][part]);
  for (i = 0; i < srcs.length; i++) {
   t = srcs[i];
   if (t) for (k in t) if (hasOwn(t, k)) out[k] = t[k];
  }
  return out;
 }
 function baseline(m) { return baseOf(m, 'tokens'); }


 function tuneOf(m) { return baseOf(m, 'tune'); }

 /* 默认值比较：颜色大小写归一后比；数字按 step/2 容差，避免浮点噪声让 override 删不掉。 */
 function sameAsDefault(k, v, m) {
  var f = FMAP[k], d = defaultOf(k, m);
  if (!f || d === undefined || d === '') return false;
  if (f.kind === 'color') return String(v).toLowerCase() === String(d).toLowerCase();
  if (typeof v !== 'number' || typeof d !== 'number') return false;
  return Math.abs(v - d) < (f.step || 1) / 2;
 }


 function defaultOf(k, m) {
  var f = FMAP[k], v;
  if (!f) return undefined;
  if (f.kind === 'color') {
   v = baseline(m)[f.tone];
   return HEX.test(String(v || '')) ? String(v).toLowerCase() : '';
   }
  v = tuneOf(m)[k];
  return okField(k, v) ? v : f.def;
  }


 function resolve(m) {
  var out = baseline(m), ov = prefs.ov[m] || {}, tune = tuneOf(m), i, f, v, c, op;
  for (i = 0; i < FIELDS.length; i++) {
   f = FIELDS[i];
   if (f.key === 'opacity') continue;
   v = hasOwn(ov, f.key) ? ov[f.key] : tune[f.key];
   if (f.kind === 'color') { if (hasOwn(ov, f.key)) out[f.tone] = ov[f.key]; continue; }
   if (!okField(f.key, v)) continue;

   out[f.tone] = f.unit === 'px' ? v + 'px' : v;
  }

  op = hasOwn(ov, 'opacity') ? ov.opacity : tune.opacity;
  if (okField('opacity', op) && op !== 100) {
   c = hasOwn(ov, 'aiBubbleColor') ? ov.aiBubbleColor : baseline(m).aiBubble;
   if (HEX.test(String(c || ''))) out.aiBubble = 'rgba(' + hex2rgb(c) + ',' + (op / 100) + ')';
  }
  return out;
 }

 /* 字号/行距桥必须同时作用 .sbk-host 与 .sbk-snap：后者不是前者后代，只桥一处气泡内面板不动。
   坑：选择器带 [data-chat=root] 得 (0,2,0)，无需 !important。 */
 var BRIDGE = '[data-chat="root"] .sbk-host,[data-chat="root"] .sbk-snap' +
  '{font-size:var(--sbk-fs,14px);line-height:var(--sbk-lh,1.5)}';

 /* 唯一落地口：nf 或停用美化写真 native，否则合成三层。 */
 function render() {

  // 单一所有权兑现：静态 sbk-css 里没有主题覆写，清空 <style> 真的回到平台配色。
  if (nf || !prefs.on) { write(null); return; }
  write({ dark: resolve('dark'), light: resolve('light') }, BRIDGE);
 }
 function applyPrefs() { render(); }

 function persist() {
  /* 主题只写 _sbkTheme 顶层键，用 store.merge 与业务 save 合并，不覆盖整份文档。 */
  var p = pack();
  try {
   SBK.state.patch(p);
   if (SBK.store && typeof SBK.store.merge === 'function') SBK.store.merge(p);
   else SBK.warn('theme prefs: store.merge unavailable');
  } catch (e) { SBK.warn('theme persist failed', e && e.message); }
 }
 function pack() { var o = {}; o[SKEY] = prefs; return o; }

 function load() {
  /* 坑：瘦预览下 save.get/save.keys 同步抛；store.load 已兜一层，这里再兜，取不到就回默认。 */
  var doc = null;
  try { doc = SBK.store.load(); } catch (e) { SBK.warn('theme load failed; defaults', e && (e.code || e.message)); }
  prefs = sane(doc && typeof doc === 'object' ? doc[SKEY] : null);
  if (prefs.preset) presetName = prefs.preset;
  return prefs;
 }


 var prefsApi = {
  fields: function () { return FIELDS.slice(); },
  field: function (k) { return FMAP[k] || null; },
  presets: function () { return Object.keys(PRESETS); },
  preset: function (name) {
   if (name === undefined) return presetName;
   if (name && !hasOwn(PRESETS, name)) { SBK.warn('unknown preset: ' + name); return presetName; }
   presetName = name || '';
   prefs.preset = presetName;
   applyPrefs(); persist();
   return presetName;
    },
  enabled: function (v) {
   if (v === undefined) return prefs.on;
   prefs.on = !!v;
   /* 重新开启必须清掉 nf 并恢复 author base/preset/overrides，否则停在 native 是假恢复。 */
   if (prefs.on) nf = false;
   render(); persist();
   return prefs.on;
    },
  get: function (k, m) {
   /* 回读顺序：override → resolved preset/base → 字段默认；数字从 tune 取。 */
   var mm = m || mode(), ov = prefs.ov[mm] || {}, f = FMAP[k];
   if (hasOwn(ov, k)) return ov[k];
   if (!f) return undefined;
   return defaultOf(k, mm);
    },
  /* set：写回值等于不含当前 override 的默认值时删除该 override，避免字段钉死。 */
  set: function (k, v, m) {
   var mm = m || mode(), f = FMAP[k];
   if (!f) { SBK.warn('unknown theme pref: ' + k); return false; }
   if (!okField(k, v)) { SBK.warn('invalid theme pref value rejected: ' + k + '=' + v); return false; }
   prefs.ov[mm] = prefs.ov[mm] || {};
   if (sameAsDefault(k, v, mm)) delete prefs.ov[mm][k];
   else prefs.ov[mm][k] = f.kind === 'color' ? String(v).toLowerCase() : v;
   render(); persist();
   return true;
    },
  /* reset 只删当前模式的 overrides，另一侧不动。 */
  reset: function (m) {
   var mm = m || mode();
   prefs.ov[mm] = {};
   applyPrefs(); persist();
  },
  /* resetAll 清两套 overrides，保留 preset 与 on。 */
  resetAll: function () {
   prefs.ov = { dark: {}, light: {} };
   applyPrefs(); persist();
  },
  load: load,
  resolved: function (m) { return resolve(m || mode()); },
  raw: function () { return sane(prefs); },
 };

 SBK.theme = {
  apply: apply,
  /* register 支持单包与批量；只登记不生效，生效用 prefs.preset 或 boot 信封。
   校验不通过不注册并返回 false。 */
  register: function (name, def) {
   var out, k;
   if (name && typeof name === 'object') {
    out = {};
    for (k in name) if (hasOwn(name, k)) out[k] = regOne(k, name[k]);
    return out;
   }
   return regOne(name, def);
    },
  prefs: prefsApi,
  /* start = 读存档 + 合成 + 落地；只写 head 里的 <style>，不碰气泡/功能栏。 */
  start: function (name, opt) {
   /* start 幂等：第二次不重新读档，不用入参顶掉玩家已生效的包名，不空 resolve 覆盖。 */
   configure(opt);
   var first = boot1();
   if (typeof name === 'string' && name && !presetName && hasOwn(PRESETS, name)) {

    presetName = name;
    prefs.preset = name;
   }
   if (first || !current) render();
   return prefsApi;
    },
  mode: mode,
  onChange: onChange,
  vars: function () { return VARS.slice(); },
  tokens: MAP,
  page: PAGE,
  base: function () { var r = {}, k; for (k in DARK) r[k] = DARK[k]; return r; },
  current: function () { return current; },
  /* author() 回读作者基线浅副本，便于自查主题所有权。 */
  author: function () {
   var r = {}, i, m = ['dark', 'light'], k, s;
   if (!ab) return null;
   for (i = 0; i < 2; i++) {
    s = ab[m[i]];
    if (!s) continue;
    r[m[i]] = { tokens: {}, tune: {} };
    for (k in s.tokens) if (hasOwn(s.tokens, k)) r[m[i]].tokens[k] = s.tokens[k];
    for (k in s.tune) if (hasOwn(s.tune, k)) r[m[i]].tune[k] = s.tune[k];
   }
   return r;
  },
  reset: function () { apply(null); },
  /* styleId 用于断言产物里只有本文件这一个主题 <style>。 */
  styleId: STYLE_ID
 };
 /* theme-panel 只经 _themeKit 取字段快照、刷新订阅与抽屉配置；偏好读写走公开 API。 */
 SBK._themeKit = {
  configure: configure,
  onChange: onChange
 };
 SBK.log('theme ready');
})(typeof window !== 'undefined' ? window : globalThis);
