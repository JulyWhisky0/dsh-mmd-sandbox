/* ui-roster —— SBK 3.0 角色 / NPC 花名册工坊（花名册管理、剧情自动收录、立绘联动、随机生成、自定义新建与一键召唤登场）。
   公开：SBK.ui.roster(opts) → { el, list, add, remove, roll, summon, capture, count }；SBK._rosterLookup(name)。
   依赖 core.js 与 ui.js；可选 ui-feedback.js（toast / sheet）与 core-store.js。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-roster.js loaded before core.js'); return; }
  if (!SBK.claim('ui-roster')) return;
  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-roster: SBK._uiKit missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, CSS_ID = 'sbk-ros-css';
  var CSS = [
    '.sbk-ros{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-ros__tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}',
    '.sbk-ros__tab,.sbk-ros__pill,.sbk-ros__mini,.sbk-ros__pick{appearance:none;-webkit-appearance:none;font:inherit;cursor:pointer}',
    '.sbk-ros__tab,.sbk-ros__pill,.sbk-ros__mini{border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text-muted);font-weight:600}',
    '.sbk-ros__tab{padding:6px 4px;border-radius:9px;font-size:12px}',
    '.sbk-ros__tab--on,.sbk-ros__mini--acc{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent)}',
    '.sbk-ros__pills{display:flex;flex-wrap:wrap;gap:6px}',
    '.sbk-ros__pill{padding:4px 11px;border-radius:999px;font-size:11.5px;color:var(--chat-text)}',
    '.sbk-ros__pill--on{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent)}',
    '.sbk-ros__in,.sbk-ros__ta{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:9px;border:1px solid var(--sbk-line);background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:12.5px}',
    '.sbk-ros__ta{min-height:52px;resize:vertical}',
    '.sbk-ros__card{display:flex;gap:10px;padding:9px;border-radius:11px;border:1px solid var(--sbk-line);background:var(--sbk-lift)}',
    '.sbk-ros__ava{flex:0 0 auto;width:54px;height:68px;border-radius:9px;overflow:hidden;position:relative;background:linear-gradient(145deg,color-mix(in srgb,var(--chat-accent) 26%,var(--chat-bg)),var(--chat-bg));display:flex;align-items:center;justify-content:center;color:var(--chat-accent);font-size:18px;font-weight:700}',
    '.sbk-ros__ava img,.sbk-ros__pick img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-ros__ava img{position:absolute;inset:0}.sbk-ros__ava--bad img{display:none}',
    '.sbk-ros__info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:4px}',
    '.sbk-ros__hd{display:flex;align-items:center;justify-content:space-between;gap:6px}',
    '.sbk-ros__nm{font-size:13.5px;font-weight:700;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-ros__tag{padding:1px 7px;border-radius:999px;font-size:10.5px;background:color-mix(in srgb,var(--chat-accent) 16%,transparent);color:var(--chat-accent);white-space:nowrap}',
    '.sbk-ros__meta{font-size:11.5px;line-height:1.45;color:var(--chat-text-muted)}',
    '.sbk-ros__acts{display:flex;flex-wrap:wrap;gap:5px;margin-top:3px}',
    '.sbk-ros__mini{padding:3px 9px;border-radius:7px;background:var(--chat-surface);color:var(--chat-text);font-size:11px}',
    '.sbk-ros__mini:hover{border-color:var(--chat-accent)}',
    '.sbk-ros__pgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}',
    '.sbk-ros__pick{padding:0;overflow:hidden;border-radius:9px;aspect-ratio:3/4;border:2px solid transparent;background:var(--sbk-lift);color:var(--chat-text-muted);font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center}',
    '.sbk-ros__pick--on{border-color:var(--chat-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--chat-accent) 30%,transparent);color:var(--chat-accent)}',
    '.sbk-ros__empty{text-align:center;padding:18px 10px;font-size:12px;color:var(--chat-text-muted)}'
  ].join('');

  function css() {
    var hd = d.head || d.documentElement, el = kit.childById ? kit.childById(hd, CSS_ID) : d.getElementById(CSS_ID);
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; hd.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); }
  function pick(a) { return a && a.length ? a[Math.floor(Math.random() * a.length)] : ''; }
  function btn(c, l, fn) { return h('button', { type: 'button', 'class': c, onclick: function (e) { stop(e); fn(); } }, l); }
  function toast(m, t) { if (SBK.ui && SBK.ui.toast) SBK.ui.toast(m, { tone: t || 'ok' }); }
  function dv(c, k) { return h('div', { 'class': c }, k); }
  function sp(c, x) { return h('span', { 'class': c }, x); }
  function inp(tp, ph, val) { return h('input', { type: tp, 'class': 'sbk-ros__in', placeholder: ph, value: val || '' }); }

  function roster(opts) {
    css();
    var o = opts || {}, sk = String(o.storeKey || '_sbkRoster'), rp = o.portraits;
    if (typeof rp === 'string') { try { rp = JSON.parse(rp); } catch (e) { rp = []; } }
    var ports = (Array.isArray(rp) ? rp : []).filter(function (p) { return p && p.src; });
    var pools = o.pools || {}, tps = Array.isArray(pools.types) && pools.types.length ? pools.types : [];
    var modes = Array.isArray(o.summonModes) && o.summonModes.length ? o.summonModes : ['街头偶遇', '敲门拜访', '工作对接', '私密邀约'];
    var list = (o.initial || []).filter(Boolean).map(function (c, i) { return Object.assign({ id: 'npc-' + i, favor: 20 }, c); });
    try { var doc = SBK.store && SBK.store.load ? SBK.store.load() : null; if (doc && Array.isArray(doc[sk])) list = doc[sk].slice(); } catch (e) {}

    var tab = 'list', q = '', rolled = null, cTp = tps[0] || '', cPt = '';
    var box = dv('sbk-ros'), bar = dv('sbk-ros__tabs'), pane = dv('sbk-col');
    box.appendChild(bar); box.appendChild(pane);

    function find(nm) {
      var n = String(nm || '').trim(), i;
      for (i = 0; n && i < list.length; i++) if (list[i] && list[i].name === n) return list[i];
      return null;
    }
    SBK._rosterLookup = find;

    function syncHero() {
      if (!d || !d.querySelectorAll) return;
      try {
        var hs = d.querySelectorAll('.sbk-hero'), i, hd, nm, av, rec, tx, im;
        for (i = 0; i < hs.length; i++) {
          hd = hs[i]; nm = hd.querySelector('.sbk-hero__nm'); av = hd.querySelector('.sbk-hero__ava');
          rec = nm && av ? find(nm.textContent) : null; if (!rec) continue;
          im = av.querySelector('img');
          if (rec.portrait && (!im || im.getAttribute('src') !== rec.portrait)) { clear(av); av.appendChild(h('img', { 'class': 'sbk-hero__img', src: rec.portrait, alt: rec.name })); }
          else if (!rec.portrait && im) { clear(av); av.textContent = String(rec.name || '?').charAt(0); }
          tx = hd.querySelector('.sbk-hero__txt');
          if (rec.role && tx && !hd.querySelector('.sbk-hero__sub')) tx.appendChild(h('div', { 'class': 'sbk-hero__sub' }, rec.role));
        }
      } catch (e) {}
    }

    function save() {
      var p = {}; p[sk] = list.slice();
      try { if (SBK.store && SBK.store.merge) SBK.store.merge(p); if (SBK.store && SBK.store.flush) SBK.store.flush(); } catch (e) {}
      syncHero();
    }

    function canAuto(tp, rl) {
      if (!ports.length || o.autoPortrait === false) return false;
      if (!o.autoPortraitType) return true;
      var w = String(o.autoPortraitType);
      return String(tp || '').indexOf(w) >= 0 || String(rl || '').indexOf(w) >= 0;
    }
    cPt = canAuto(cTp, '') ? ports[0].src : '';

    function nextPort(avoid) {
      if (!ports.length) return '';
      if (avoid) {
        var used = {}; list.forEach(function (c) { if (c.portrait) used[c.portrait] = 1; });
        var free = ports.filter(function (p) { return !used[p.src]; });
        if (free.length) return pick(free).src;
      }
      return pick(ports).src;
    }

    function parseId(s) {
      var ps = String(s || '').split(/[·・\/|,，]+/), tp = '', age = '', rs = [], i, p, m;
      for (i = 0; i < ps.length; i++) {
        p = ps[i].trim(); if (!p) continue;
        if (!tp && tps.indexOf(p) >= 0) { tp = p; continue; }
        m = /^(\d{2})岁?$/.exec(p); if (!age && m) { age = parseInt(m[1], 10); continue; }
        rs.push(p);
      }
      return { type: tp, age: age, role: rs.join(' · ') };
    }

    function capOne(st, fb) {
      if (!st || typeof st !== 'object') return false;
      var nf = st['姓名'] || st['角色'] || st['角色名'] || st['人物'];
      var nm = String(fb || (nf && (nf.raw || nf.value)) || '').trim();
      if (!nm || nm === '无') return false;
      var idf = st['身份'] || st['职业'] || st['定位'], pid = parseId(idf ? (idf.raw || idf.value || '') : '');
      var ff = st['好感'] || st['好感度'] || st['关系'];
      var fav = ff && typeof ff.value === 'number' && isFinite(ff.value) ? Math.round(ff.value) : null;
      var hit = find(nm);
      if (hit) {
        var ch = false;
        if (fav !== null && hit.favor !== fav) { hit.favor = fav; ch = true; }
        if (pid.type && !hit.type) { hit.type = pid.type; ch = true; }
        if (pid.age && !hit.age) { hit.age = pid.age; ch = true; }
        if (pid.role && !hit.role) { hit.role = pid.role; ch = true; }
        return ch;
      }
      list.unshift({
        id: 'npc-' + Date.now() + '-' + Math.floor(Math.random() * 999), name: nm,
        type: pid.type, age: pid.age, role: pid.role, trait: '', favor: fav !== null ? fav : 20,
        note: '剧情自动收录', portrait: canAuto(pid.type, pid.role) ? nextPort(true) : ''
      });
      return true;
    }

    function capture(text) {
      if (!text || !SBK.parse) return false;
      var ps; try { ps = SBK.parse(String(text)); } catch (e) { return false; }
      if (!ps || !ps.ok) return false;
      var ch = false;
      if (Array.isArray(ps.groups) && ps.groups.length) ps.groups.forEach(function (g) { if (capOne(g.state, g.name)) ch = true; });
      else if (ps.state && capOne(ps.state, '')) ch = true;
      if (ch) { save(); draw(); } else syncHero();
      return ch;
    }

    function rollNpc() {
      var nm = pick(pools.surnames || ['林', '苏', '沈', '顾', '夏', '白', '温', '许']) + pick(pools.givenNames || pools.names || ['清弦', '映雪', '晚画', '知夏', '凌微', '南音', '语汐', '若溪']);
      var rl = pick(pools.roles || ['职场高管', '邻居', '学姐', '私人医生', '会所调酒师', '自由摄影师']);
      var tr = pick(pools.traits || ['外冷内热·控制欲强', '温柔体贴·占有欲深', '慵懒随性·直球反差', '嘴硬心软·易害羞']);
      var tp = pick(tps.length ? tps : ['主要角色', '邂逅角色']);
      rolled = {
        id: 'npc-' + Date.now() + '-' + Math.floor(Math.random() * 999), name: nm, type: tp,
        age: 20 + Math.floor(Math.random() * 14), role: rl, trait: tr, favor: 20, note: '',
        portrait: canAuto(tp, rl) ? nextPort(true) : ''
      };
      return rolled;
    }

    function ava(c) {
      var ph = h('span', null, String(c.name || '?').charAt(0)), el = dv('sbk-ros__ava', [ph]);
      if (c.portrait) {
        var im = h('img', { src: c.portrait, alt: c.name || '' });
        im.addEventListener('load', function () { ph.style.display = 'none'; });
        im.addEventListener('error', function () { el.setAttribute('class', 'sbk-ros__ava sbk-ros__ava--bad'); ph.style.display = ''; });
        el.appendChild(im);
      }
      return el;
    }

    function pGrid(cur, onPick) {
      var pg = dv('sbk-ros__pgrid');
      pg.appendChild(btn('sbk-ros__pick' + (!cur ? ' sbk-ros__pick--on' : ''), '无立绘', function () { onPick(''); }));
      ports.forEach(function (p) {
        pg.appendChild(btn('sbk-ros__pick' + (cur === p.src ? ' sbk-ros__pick--on' : ''), [h('img', { src: p.src, alt: p.name || '' })], function () { onPick(p.src); }));
      });
      return pg;
    }

    function summon(c, mode) {
      var sc = mode || modes[0];
      var tx = '【NPC 登场指令：' + sc + '】\n姓名：' + c.name + (c.type ? ' · ' + c.type : '') + (c.age ? ' · ' + c.age + '岁' : '') + '\n' +
        (c.role ? '身份：' + c.role + '\n' : '') + (c.trait ? '特质：' + c.trait + '\n' : '') + (c.note ? '备注：' + c.note + '\n' : '') +
        '当前好感：' + (c.favor || 0) + '\n请自然安排她以「' + sc + '」方式登场互动。';
      try { if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.set) { SBK.sdk.input.set(tx); toast('已将「' + c.name + '」登场指令填入输入框'); return true; } } catch (e) {}
      return false;
    }

    function openSummon(c) {
      if (SBK.ui && SBK.ui.sheet) {
        SBK.ui.sheet({
          title: '召唤「' + c.name + '」登场', message: '选择登场方式（填入草稿，不代发）：',
          actions: modes.map(function (m, i) { return { label: m, tone: i === 0 ? 'accent' : '', onSelect: function () { summon(c, m); } }; })
        });
      } else summon(c, modes[0]);
    }

    function openPick(c, done) {
      if (!SBK.ui || !SBK.ui.sheet) { c.portrait = nextPort(false); save(); done(); return; }
      var ui = inp('url', '或粘贴自定义图片链接（https://…）', c.portrait), sh = null;
      sh = SBK.ui.sheet({
        title: '为「' + c.name + '」绑定立绘',
        content: dv('sbk-col', [pGrid(c.portrait, function (src) { c.portrait = src; save(); done(); if (sh) sh.close(); }), ui]),
        actions: [{ label: '取消' }, { label: '应用链接', tone: 'accent', onSelect: function () { c.portrait = ui.value.trim(); save(); done(); } }]
      });
    }

    function drawList() {
      var sIn = inp('search', '搜索姓名、身份或特质…', q), lb = dv('sbk-col');
      sIn.addEventListener('input', function () { q = sIn.value; body(); });
      pane.appendChild(sIn); pane.appendChild(lb);
      function body() {
        clear(lb);
        var qq = q.trim().toLowerCase(), shown = list.filter(function (c) {
          return !qq || [c.name, c.role, c.trait, c.type, c.note].join(' ').toLowerCase().indexOf(qq) >= 0;
        });
        if (!shown.length) {
          lb.appendChild(dv('sbk-ros__empty', o.autoCapture ? '暂未邂逅角色：推进剧情自动收录，或点「随机生成」「自定义」主动召唤' : '花名册暂无角色，可切到「随机生成」或「自定义」添加'));
          return;
        }
        shown.forEach(function (c) {
          var meta = [c.role, c.age ? c.age + '岁' : '', c.trait].filter(Boolean).join(' · ');
          lb.appendChild(dv('sbk-ros__card', [
            ava(c),
            dv('sbk-ros__info', [
              dv('sbk-ros__hd', [sp('sbk-ros__nm', c.name), sp('sbk-ros__tag', (c.type ? c.type + ' · ' : '') + '好感 ' + (c.favor || 0))]),
              meta ? dv('sbk-ros__meta', meta) : null,
              c.note ? dv('sbk-ros__meta', '备注：' + c.note) : null,
              dv('sbk-ros__acts', [
                btn('sbk-ros__mini sbk-ros__mini--acc', '召唤登场', function () { openSummon(c); }),
                btn('sbk-ros__mini', '换立绘', function () { openPick(c, body); }),
                btn('sbk-ros__mini', '+10', function () { c.favor = Math.min(100, (c.favor || 0) + 10); save(); body(); }),
                btn('sbk-ros__mini', '-10', function () { c.favor = Math.max(-100, (c.favor || 0) - 10); save(); body(); }),
                btn('sbk-ros__mini', '删除', function () { list = list.filter(function (x) { return x.id !== c.id; }); save(); body(); })
              ])
            ].filter(Boolean))
          ]));
        });
      }
      body();
    }

    function drawRoll() {
      if (!rolled) rollNpc();
      var c = rolled;
      pane.appendChild(dv('sbk-ros__card', [
        ava(c),
        dv('sbk-ros__info', [
          dv('sbk-ros__hd', [sp('sbk-ros__nm', c.name), sp('sbk-ros__tag', c.type + ' · ' + c.age + '岁')]),
          dv('sbk-ros__meta', c.role), dv('sbk-ros__meta', c.trait)
        ])
      ]));
      pane.appendChild(dv('sbk-ros__acts', [
        btn('sbk-btn', '重新 Roll', function () { rollNpc(); draw(); }),
        ports.length ? btn('sbk-btn', '换立绘', function () { c.portrait = nextPort(false); draw(); }) : null,
        btn('sbk-btn sbk-btn--accent', '收入花名册', function () { list.unshift(Object.assign({}, c)); save(); toast('已收入花名册：' + c.name); rolled = null; tab = 'list'; draw(); })
      ].filter(Boolean)));
    }

    function drawCustom() {
      var nm = inp('text', '角色姓名（必填）'), rl = inp('text', '身份 / 职业'), tr = inp('text', '性格与生活反差细节');
      var nt = h('textarea', { 'class': 'sbk-ros__ta', placeholder: '体态、敏感点或关系钩子（可选）' });
      pane.appendChild(nm);
      if (tps.length) {
        pane.appendChild(dv('sbk-ros__pills', tps.map(function (tp) {
          return btn('sbk-ros__pill' + (cTp === tp ? ' sbk-ros__pill--on' : ''), tp, function () { cTp = tp; if (!canAuto(tp, '')) cPt = ''; draw(); });
        })));
      }
      pane.appendChild(rl); pane.appendChild(tr); pane.appendChild(nt);
      if (ports.length) pane.appendChild(pGrid(cPt, function (src) { cPt = src; draw(); }));
      pane.appendChild(btn('sbk-btn sbk-btn--accent', '保存到花名册', function () {
        var v = nm.value.trim(); if (!v) { toast('请填写角色姓名', 'warn'); return; }
        list.unshift({ id: 'npc-' + Date.now(), name: v, type: cTp, role: rl.value.trim(), trait: tr.value.trim(), note: nt.value.trim(), favor: 20, portrait: cPt });
        save(); toast('已添加角色：' + v); tab = 'list'; draw();
      }));
    }

    function draw() {
      clear(bar);
      [['list', '花名册 (' + list.length + ')'], ['roll', '随机生成'], ['custom', '自定义']].forEach(function (t) {
        bar.appendChild(btn('sbk-ros__tab' + (tab === t[0] ? ' sbk-ros__tab--on' : ''), t[1], function () { tab = t[0]; draw(); }));
      });
      clear(pane);
      if (tab === 'list') drawList(); else if (tab === 'roll') drawRoll(); else drawCustom();
    }

    if (o.autoCapture) {
      var onM = function (m) { if (m && m.content) capture(m.content); };
      SBK.on('mount', onM); SBK.on('message:done', onM);
    }

    draw();
    return {
      el: function () { return box; }, list: function () { return list.slice(); }, count: function () { return list.length; },
      add: function (c) { if (c && c.name) { list.unshift(Object.assign({ id: 'npc-' + Date.now(), favor: 20 }, c)); save(); draw(); } },
      remove: function (id) { list = list.filter(function (x) { return x.id !== id; }); save(); draw(); },
      roll: rollNpc, summon: summon, capture: capture
    };
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.roster = roster;
  SBK.log('ui-roster ready');
})(typeof window !== 'undefined' ? window : globalThis);
