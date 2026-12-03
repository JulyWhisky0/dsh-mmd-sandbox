/* ui-wizard —— SBK 3.0 多步向导 & Flow-Sheet 单页车卡引擎（向后兼容 steps，支持 sheet / 随机 / 级联 / 实时草稿）。
   公开：SBK.ui.wizard(opts) → { open, close, values, setValues, step, reset, randomize, el, buildPrompt }。
   依赖 core.js、ui.js 与 ui-wizard-fields.js；可选 ui-splash.js / ui-icon.js / ui-feedback.js / core-store.js。
   坑：默认 display:none（--on 显现），Esc 可关；绝不自动发送消息，仅写 sdk.input.set。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-wizard.js before core'); return; }
  if (!SBK.claim('ui-wizard')) return;

  var kit = SBK._uiKit, wf = SBK._wizKit;
  if (!kit || !wf) { SBK.warn('ui-wizard: ui.js or ui-wizard-fields.js missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;

  function btn(cls, kids, fn, title) {
    var attr = { type: 'button', 'class': cls, onclick: function (e) { stop(e); fn(); } };
    if (title) attr.title = title;
    return h('button', attr, kids);
  }

  function wizard(opts) {
    var o = opts || {};
    var layout = (o.layout === 'sheet' || (!Array.isArray(o.steps) && Array.isArray(o.fields))) ? 'sheet' : 'steps';
    var headerFields = Array.isArray(o.headerFields) ? o.headerFields : [];
    var sections = [];
    if (Array.isArray(o.steps) && o.steps.length) {
      sections = o.steps.slice();
    } else if (Array.isArray(o.fields)) {
      var secMap = {};
      o.fields.forEach(function (f) {
        if (!f) return;
        var nm = String(f.section || '');
        if (!secMap[nm]) { secMap[nm] = { title: nm, fields: [] }; sections.push(secMap[nm]); }
        secMap[nm].fields.push(f);
      });
    }

    var liveOn = o.liveOutput !== undefined ? !!o.liveOutput : (layout === 'sheet');
    var storeKey = String(o.storeKey || '_sbkWizard');
    var vals = {}, curStep = 0, mounted = false, isOpen = false, wantOpen = false, outDirty = false;
    var splashInst = null, splashPlayed = false, fbEl = null, fbTimer = 0;
    var wrap = null, hdRow = null, bodyEl = null, stepsEl = null, prevBtn = null, nextBtn = null, outTa = null, regenBtn = null;

    function allFields() {
      var list = headerFields.slice();
      sections.forEach(function (st) { (st.fields || []).forEach(function (f) { if (f) list.push(f); }); });
      return list;
    }
    function sync() { wf.reconcile(allFields(), vals); }
    function clearEl(el) { while (el.firstChild) el.removeChild(el.firstChild); }
    function toastWarn(msg, dur) { if (SBK.ui && SBK.ui.toast) SBK.ui.toast(msg, { tone: 'warn', duration: dur || 1800 }); }
    function initDefaults() {
      vals = {}; outDirty = false;
      allFields().forEach(function (f) {
        vals[f.id] = f.default !== undefined ? wf.cloneVal(f.default) : (wf.isMulti(f) ? [] : '');
      });
      try {
        var doc = SBK.store && SBK.store.load ? SBK.store.load() : null;
        if (doc && doc[storeKey] && typeof doc[storeKey] === 'object') {
          Object.keys(doc[storeKey]).forEach(function (k) { vals[k] = wf.cloneVal(doc[storeKey][k]); });
        }
      } catch (e) {}
      sync();
    }
    function syncLiveOut() {
      if (!liveOn || !outTa) return;
      if (regenBtn) regenBtn.style.display = outDirty ? '' : 'none';
      if (!outDirty) outTa.value = buildPrompt();
    }
    function toggleOption(f, opt) {
      var oid = wf.optId(opt);
      if (!wf.isMulti(f)) {
        vals[f.id] = oid;
        wf.applyBind(opt, vals);
      } else {
        var arr = Array.isArray(vals[f.id]) ? vals[f.id].slice() : [], idx = arr.indexOf(oid);
        if (idx >= 0) {
          arr.splice(idx, 1);
        } else {
          if (opt.exclusiveGroup) {
            var dropped = [];
            arr = arr.filter(function (exId) {
              var m = wf.optMeta(f, exId);
              if (m && m.exclusiveGroup === opt.exclusiveGroup) { dropped.push(m.label || exId); return false; }
              return true;
            });
            if (dropped.length) toastWarn('已自动关闭互斥项：' + dropped.join('、'), 2000);
          }
          if (f.max && arr.length >= f.max) { toastWarn('最多选择 ' + f.max + ' 项'); return; }
          arr.push(oid);
          wf.applyBind(opt, vals);
        }
        vals[f.id] = arr;
      }
      sync();
      redraw(false);
    }

    function randomizeField(f) {
      if (!f || !wf.visible(f, vals)) return;
      if (f.type === 'number') {
        var lo = f.randomMin !== undefined ? Number(f.randomMin) : (f.min !== undefined ? Number(f.min) : 1);
        var hi = Math.max(lo, f.randomMax !== undefined ? Number(f.randomMax) : (f.max !== undefined ? Number(f.max) : 100));
        vals[f.id] = lo + Math.floor(Math.random() * (hi - lo + 1));
      } else if (!f.type || f.type === 'text') {
        var pool = Array.isArray(f.namePool) && f.namePool.length ? f.namePool : null;
        if (pool) vals[f.id] = String(pool[Math.floor(Math.random() * pool.length)]);
      } else if (f.type === 'pills' || f.type === 'cards' || f.type === 'toggles') {
        var opts = wf.filteredOptions(f, vals), clean = opts.filter(function (op) { return !op.input; });
        var cand = clean.length ? clean : opts;
        if (!cand.length) return;
        if (!wf.isMulti(f)) {
          var pick = cand[Math.floor(Math.random() * cand.length)];
          vals[f.id] = wf.optId(pick);
          wf.applyBind(pick, vals);
        } else {
          var cap = Math.min(f.max || 2, Math.max(1, Math.min(2, cand.length)));
        var shuf = cand.slice().sort(function () { return Math.random() - 0.5; }), out = [], usedEx = {};
        for (var i = 0; i < shuf.length && out.length < cap; i++) {
          var it = shuf[i];
          if (it.exclusiveGroup && usedEx[it.exclusiveGroup]) continue;
          if (it.exclusiveGroup) usedEx[it.exclusiveGroup] = 1;
          out.push(wf.optId(it)); wf.applyBind(it, vals);
        }
        vals[f.id] = out;
      } } sync(); }
    function randomizeAll() {
      allFields().forEach(function (f) { if (wf.visible(f, vals) && (wf.isRandomizable(f) || (f.options && f.options.length))) randomizeField(f); });
      outDirty = false; redraw(false);
    }

    function fieldCtx(compact) {
      return { vals: vals, compact: compact, onToggle: toggleOption, onRandom: function (f) { randomizeField(f); redraw(false); }, onInput: syncLiveOut };
    }

    function buildPrompt() {
      if (typeof o.formatPrompt === 'function') return String(o.formatPrompt(vals));
      var lines = [o.promptHeader || '【开局设定已确认】'];
      function fmt(f) {
        if (!wf.visible(f, vals)) return null;
        var v = vals[f.id], cust = String(vals[f.id + '_custom'] || '').trim(), lbl = f.label || f.id;
        if (Array.isArray(v)) {
          if (!v.length) return null;
          return lbl + '：' + v.map(function (id) {
            var m = wf.optMeta(f, id), t = m ? (m.label || id) : id;
            return (m && m.input && cust) ? (t + '：' + cust) : t;
          }).join('、');
        }
        if (v !== undefined && v !== null && String(v).trim()) {
          var m2 = wf.optMeta(f, v), s = m2 ? (m2.label || v) : String(v).trim();
          if (m2 && m2.input && cust) s = s + '（' + cust + '）';
          else if (f.type === 'number' && f.unit) s += String(f.unit);
          return lbl + '：' + s;
        }
        return null;
      }
      var hSec = headerFields.map(fmt).filter(Boolean);
      if (hSec.length) lines.push('\n[基础设定]\n' + hSec.join('\n'));
      sections.forEach(function (st) {
        var sec = (st.fields || []).map(fmt).filter(Boolean);
        if (sec.length) lines.push('\n' + (st.title ? '[' + st.title + ']\n' : '') + sec.join('\n'));
      });
      lines.push('\n' + (o.promptFooter || '请严格按以上设定与开局情景展开第一幕。'));
      return lines.join('\n');
    }

    function drawHeaderFields() {
      if (!hdRow) return;
      clearEl(hdRow);
      var cnt = 0, ctx = fieldCtx(true);
      headerFields.forEach(function (f) { if (wf.visible(f, vals)) { hdRow.appendChild(wf.renderField(f, ctx)); cnt++; } });
      hdRow.style.display = cnt ? 'flex' : 'none';
    }
    function drawBody(resetScroll) {
      if (!bodyEl) return;
      var savedTop = resetScroll ? 0 : bodyEl.scrollTop, ctx = fieldCtx(false);
      clearEl(bodyEl);
      if (layout === 'steps' && stepsEl) {
        clearEl(stepsEl);
        sections.forEach(function (st, idx) {
          stepsEl.appendChild(btn('sbk-wiz__st' + (idx === curStep ? ' sbk-wiz__st--on' : ''),
            (idx + 1) + '. ' + String(st.title || '步骤'), function () { curStep = idx; redraw(true); }));
        });
        ((sections[curStep] && sections[curStep].fields) || []).forEach(function (f) {
          if (wf.visible(f, vals)) bodyEl.appendChild(wf.renderField(f, ctx));
        });
        if (prevBtn) prevBtn.style.visibility = curStep > 0 ? 'visible' : 'hidden';
        if (nextBtn) nextBtn.textContent = curStep >= sections.length - 1 ? (o.finishLabel || '生成开局草稿') : '下一步 ›';
      } else {
        sections.forEach(function (st) {
          var vis = (st.fields || []).filter(function (f) { return wf.visible(f, vals); });
          if (!vis.length) return;
          var kids = st.title ? [h('div', { 'class': 'sbk-wiz__secti' }, String(st.title))] : [];
          vis.forEach(function (f) { kids.push(wf.renderField(f, ctx)); });
          bodyEl.appendChild(h('div', { 'class': 'sbk-wiz__sec' }, kids));
        });
      }
      if (liveOn) {
        if (!outTa) {
          outTa = h('textarea', { 'class': 'sbk-wiz__out', rows: '5' }, '');
          outTa.addEventListener('input', function () { outDirty = true; if (regenBtn) regenBtn.style.display = ''; });
        }
        if (!regenBtn) regenBtn = btn('sbk-wiz__dice', [wf.ico('refresh', '↻'), h('span', null, '重新生成')], function () { outDirty = false; syncLiveOut(); });
        syncLiveOut();
        bodyEl.appendChild(h('div', { 'class': 'sbk-wiz__outsec' }, [
          h('div', { 'class': 'sbk-wiz__flbl' }, [h('span', null, '开局设定预览（可直接编辑）'), regenBtn]),
          outTa
        ]));
      }
      bodyEl.scrollTop = savedTop;
    }

    function redraw(resetScroll) { drawHeaderFields(); drawBody(resetScroll); }
    function finish() {
      var patch = {}; patch[storeKey] = vals;
      try { if (SBK.store && SBK.store.merge) SBK.store.merge(patch); if (SBK.store && SBK.store.flush) SBK.store.flush(); } catch (e) {}
      var text = (liveOn && outTa && outTa.value.trim()) ? outTa.value : buildPrompt(), ok = false;
      try { if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.set) { SBK.sdk.input.set(text); ok = true; } } catch (e) {}
      close();
      if (typeof o.onFinish === 'function') { try { o.onFinish(vals, text, api); } catch (e) {} }
      if (SBK.ui && typeof SBK.ui.sheet === 'function') {
        SBK.ui.sheet({ title: o.doneTitle || '开局草稿已就绪', message: (ok ? '已填入输入框，确认无误后发送即可开始：\n\n' : '请复制以下设定发送：\n\n') + text,
          actions: [{ label: '返回修改', onSelect: function () { open(false); } }, { label: '好的，去发送', tone: 'accent' }] });
      } else if (ok && SBK.ui && SBK.ui.toast) { SBK.ui.toast('开局草稿已填入输入框', { tone: 'ok' }); }
    }
    function hideFb() { if (fbTimer) { W.clearTimeout(fbTimer); fbTimer = 0; } if (fbEl && fbEl.parentNode) fbEl.parentNode.removeChild(fbEl); fbEl = null; }
    function onEsc(e) { if (isOpen && e && e.key === 'Escape') { stop(e); close(); } }
    function showCard() {
      ensureMount(); if (!wrap) return; isOpen = true;
      wrap.setAttribute('class', 'sbk-wiz sbk-wiz--on'); redraw(false);
      try { d.addEventListener('keydown', onEsc, true); } catch (e) {}
    }

    function ensureMount() {
      if (mounted && wrap && wrap.parentNode) return;
      wf.css(); initDefaults();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;
      var anyDice = o.randomAll === true || (o.randomAll !== false && allFields().some(wf.isRandomizable));
      var hd = h('div', { 'class': 'sbk-wiz__hd' }, [
        h('div', null, [h('div', { 'class': 'sbk-wiz__ti' }, String(o.title || '开局向导')), o.subtitle ? h('div', { 'class': 'sbk-wiz__sub' }, String(o.subtitle)) : null].filter(Boolean)),
        h('div', { 'class': 'sbk-wiz__hact' }, [
          anyDice ? btn('sbk-wiz__dice', [wf.ico('dice', '🎲'), h('span', null, '随机全部')], randomizeAll, '随机全部') : null,
          btn('sbk-x', '×', close)
        ].filter(Boolean))
      ]);
      hdRow = h('div', { 'class': 'sbk-wiz__hrow' });
      bodyEl = h('div', { 'class': 'sbk-wiz__body' });
      var kids = [hd, hdRow];
      if (layout === 'steps') { stepsEl = h('div', { 'class': 'sbk-wiz__steps' }); kids.push(stepsEl); }
      kids.push(bodyEl);
      if (layout === 'sheet') {
        kids.push(h('div', { 'class': 'sbk-wiz__jumps' }, [
          btn('sbk-wiz__jbtn', [wf.ico('up', '↑')], function () { if (bodyEl) bodyEl.scrollTop = 0; }, '回到顶部'),
          btn('sbk-wiz__jbtn', [wf.ico('down', '↓')], function () { if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight; }, '滑到底部')
        ]));
        kids.push(h('div', { 'class': 'sbk-wiz__ft' }, [
          h('div', { 'class': 'sbk-wiz__ftl' }, [btn('sbk-btn', String(o.resetLabel || '重置'), function () { api.reset(); }), anyDice ? btn('sbk-btn', '随机', randomizeAll) : null].filter(Boolean)),
          btn('sbk-btn sbk-btn--accent', String(o.finishLabel || '填入输入框'), finish)
        ]));
      } else {
        prevBtn = btn('sbk-btn', '‹ 上一步', function () { if (curStep > 0) { curStep--; redraw(true); } });
        nextBtn = btn('sbk-btn sbk-btn--accent', '下一步 ›', function () { if (curStep < sections.length - 1) { curStep++; redraw(true); } else finish(); });
        kids.push(h('div', { 'class': 'sbk-wiz__ft' }, [prevBtn, nextBtn]));
      }
      var card = h('div', { 'class': 'sbk-wiz__card' }, kids);
      armStop(card);
      wrap = h('div', { 'class': 'sbk-wiz' }, [card]);
      slot.appendChild(wrap); mounted = true; redraw(true);
    }
    function open(playSplash) {
      ensureMount();
      if (!wrap) return api;
      var wantSplash = o.splash && typeof o.splash === 'object' && (playSplash === true || (playSplash !== false && !splashPlayed));
      if (wantSplash) {
        splashPlayed = true; wantOpen = true;
        if (SBK.ui && typeof SBK.ui.splash === 'function') {
          if (!splashInst) splashInst = SBK.ui.splash(Object.assign({}, o.splash, { autoOpen: false, onClose: function () { if (wantOpen) showCard(); } }));
          splashInst.open(true);
          return api;
        }
        showCard();
        var sp = o.splash, dur = sp.duration ? Math.max(600, Math.min(15000, Number(sp.duration) || 2500)) : 2500;
        hideFb();
        fbEl = h('div', { 'class': 'sbk-wiz__spfb' }, [
          sp.eyebrow ? h('div', { 'class': 'sbk-wiz__secti' }, String(sp.eyebrow)) : null,
          h('div', { 'class': 'sbk-wiz__ti' }, String(sp.title || o.title || '世界启动')),
          btn('sbk-btn', String(sp.skipLabel || sp.ctaLabel || '跳过动画'), hideFb)
        ].filter(Boolean));
        wrap.firstChild.appendChild(fbEl);
        fbTimer = W.setTimeout(hideFb, dur);
        return api;
      }
      wantOpen = false;
      if (splashInst && splashInst.opened && splashInst.opened()) splashInst.close();
      wantOpen = true; showCard();
      return api;
    }

    function close() {
      wantOpen = false; isOpen = false; hideFb();
      if (splashInst && splashInst.opened && splashInst.opened()) splashInst.close();
      if (wrap) wrap.setAttribute('class', 'sbk-wiz');
      try { d.removeEventListener('keydown', onEsc, true); } catch (e) {}
      return api;
    }

    var api = {
      el: function () { ensureMount(); return wrap; },
      open: open, close: close,
      values: function () { return Object.assign({}, vals); },
      setValues: function (next) {
        if (next && typeof next === 'object') Object.keys(next).forEach(function (k) { vals[k] = wf.cloneVal(next[k]); });
        sync(); outDirty = false; redraw(false); return api;
      },
      step: function (idx) { if (typeof idx === 'number' && idx >= 0 && idx < sections.length) { curStep = idx; redraw(true); } return curStep; },
      reset: function () {
        vals = {}; outDirty = false;
        allFields().forEach(function (f) { vals[f.id] = f.default !== undefined ? wf.cloneVal(f.default) : (wf.isMulti(f) ? [] : ''); });
        sync(); curStep = 0; redraw(true); return api;
      },
      randomize: function () { ensureMount(); randomizeAll(); return api; },
      buildPrompt: buildPrompt
    };

    if (o.autoOpen === true) {
      var openedOnce = false;
      SBK.on('mount', function () { if (openedOnce) return; openedOnce = true; W.setTimeout(function () { open(true); }, 60); });
    }
    return api;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.wizard = wizard;
  SBK.log('ui-wizard 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
