/* ui-wizard —— SBK 3.0 开屏动画与多步骤捏人 / 车卡 / 开局向导引擎。
   公开：SBK.ui.wizard(opts) → { open, close, values, setValues, step, reset, el, buildPrompt }。
   依赖 core.js 与 ui.js；可选 ui-feedback.js（toast / confirm sheet）与 core-store.js。
   坑：默认 display:none（靠 --on 显现），z-index=4200，overflow:clip，绝不代发消息。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-wizard.js before core'); return; }
  if (!SBK.claim('ui-wizard')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-wizard: ui.js missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;
  var CSS_ID = 'sbk-wiz-css';
  var CSS = [
    '.sbk-wiz{position:fixed;inset:0;z-index:4200;display:none;align-items:center;justify-content:center;padding:12px;background:rgba(8,9,14,.76);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);overflow:clip}',
    '.sbk-wiz--on{display:flex}',
    '.sbk-wiz__card{position:relative;width:min(680px,100%);max-height:min(88vh,780px);display:flex;flex-direction:column;border-radius:18px;border:1px solid color-mix(in srgb,var(--chat-accent) 30%,var(--sbk-line));background:var(--chat-surface);color:var(--chat-text);box-shadow:0 20px 60px rgba(0,0,0,.55);overflow:hidden}',
    '.sbk-wiz__sp{position:absolute;inset:0;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px 24px;text-align:center;background:radial-gradient(circle at 50% 25%,color-mix(in srgb,var(--chat-accent) 26%,var(--chat-surface)),var(--chat-bg) 72%)}',
    '.sbk-wiz__sp--on{display:flex}',
    '.sbk-wiz__eyebrow{font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--chat-accent)}',
    '.sbk-wiz__spti{font-size:24px;font-weight:800;letter-spacing:.06em;color:var(--chat-text);text-shadow:0 0 24px color-mix(in srgb,var(--chat-accent) 45%,transparent)}',
    '.sbk-wiz__splines{display:flex;flex-direction:column;gap:6px;max-width:440px;font-size:13px;line-height:1.65;color:var(--chat-text-muted)}',
    '.sbk-wiz__prog{width:min(240px,70%);height:3px;border-radius:99px;background:var(--sbk-track);overflow:hidden;margin-top:6px}',
    '.sbk-wiz__progi{height:100%;width:100%;background:var(--chat-accent);transform-origin:left;animation:sbkWizBar 2.5s linear forwards}',
    '@keyframes sbkWizBar{from{transform:scaleX(0)}to{transform:scaleX(1)}}',
    '.sbk-wiz__hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;border-bottom:1px solid var(--sbk-line);flex-shrink:0}',
    '.sbk-wiz__ti{font-size:15px;font-weight:700;color:var(--chat-text)}.sbk-wiz__sub{font-size:11.5px;color:var(--chat-text-muted)}',
    '.sbk-wiz__steps{display:flex;gap:6px;padding:9px 16px;border-bottom:1px solid var(--sbk-line);overflow-x:auto;scrollbar-width:none;flex-shrink:0}',
    '.sbk-wiz__steps::-webkit-scrollbar{display:none}',
    '.sbk-wiz__st,.sbk-wiz__pill,.sbk-wiz__opt{appearance:none;-webkit-appearance:none;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);font:inherit;cursor:pointer}',
    '.sbk-wiz__st{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;color:var(--chat-text-muted);font-size:11.5px;font-weight:600}',
    '.sbk-wiz__st--on{border-color:var(--chat-accent);background:var(--chat-accent);color:var(--sbk-on-accent)}',
    '.sbk-wiz__body{flex:1 1 auto;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}',
    '.sbk-wiz__fld{display:flex;flex-direction:column;gap:6px}',
    '.sbk-wiz__flbl{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:700;color:var(--chat-text)}',
    '.sbk-wiz__fhint{font-size:11px;font-weight:400;color:var(--chat-text-muted)}',
    '.sbk-wiz__in,.sbk-wiz__ta{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid var(--sbk-line);background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:13px;line-height:1.45}',
    '.sbk-wiz__ta{min-height:64px;resize:vertical}',
    '.sbk-wiz__pills{display:flex;flex-wrap:wrap;gap:6px}',
    '.sbk-wiz__pill{padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:500}',
    '.sbk-wiz__pill:hover,.sbk-wiz__opt:hover{border-color:var(--chat-accent)}',
    '.sbk-wiz__pill--on{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 18%,transparent);color:var(--chat-accent);font-weight:700}',
    '.sbk-wiz__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}',
    '.sbk-wiz__opt{display:flex;flex-direction:column;gap:3px;padding:9px 11px;text-align:left;border-radius:11px}',
    '.sbk-wiz__opt--on{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 16%,var(--sbk-lift))}',
    '.sbk-wiz__opth{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%}',
    '.sbk-wiz__optt{font-size:12.5px;font-weight:700;color:var(--chat-text)}',
    '.sbk-wiz__optb{padding:1px 6px;border-radius:999px;font-size:10px;background:var(--sbk-lift-2);color:var(--chat-text-muted)}',
    '.sbk-wiz__opt--on .sbk-wiz__optb{background:var(--chat-accent);color:var(--sbk-on-accent)}',
    '.sbk-wiz__optd{font-size:11.5px;line-height:1.45;color:var(--chat-text-muted)}',
    '.sbk-wiz__ft{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 16px;border-top:1px solid var(--sbk-line);flex-shrink:0}',
    '@media (max-width:520px){.sbk-wiz__grid{grid-template-columns:1fr}.sbk-wiz{padding:6px}.sbk-wiz__card{max-height:94vh;border-radius:14px}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, el = kit.childById(head, CSS_ID);
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function wizard(opts) {
    var o = opts || {};
    var steps = Array.isArray(o.steps) ? o.steps : [];
    var storeKey = String(o.storeKey || '_sbkWizard');
    var vals = {}, curStep = 0;
    var wrap = null, bodyEl = null, stepsEl = null, prevBtn = null, nextBtn = null, splashEl = null;
    var splashTimer = 0, splashPlayed = false, mounted = false;

    function initDefaults() {
      vals = {};
      steps.forEach(function (st) {
        (st.fields || []).forEach(function (f) {
          if (f.default !== undefined) vals[f.id] = Array.isArray(f.default) ? f.default.slice() : f.default;
          else if ((f.type === 'cards' && f.multiple) || f.type === 'toggles') vals[f.id] = [];
          else vals[f.id] = '';
        });
      });
      try {
        var doc = SBK.store && SBK.store.load ? SBK.store.load() : null;
        if (doc && doc[storeKey] && typeof doc[storeKey] === 'object') {
          Object.keys(doc[storeKey]).forEach(function (k) { vals[k] = doc[storeKey][k]; });
        }
      } catch (e) {}
    }

    function visible(f) {
      var sw = f.showWhen;
      if (!sw || typeof sw !== 'object') return true;
      if (sw.field && sw.eq !== undefined) {
        var g = vals[sw.field];
        return Array.isArray(sw.eq) ? sw.eq.indexOf(g) >= 0 : g === sw.eq;
      }
      var ks = Object.keys(sw), i, k, ex, got;
      for (i = 0; i < ks.length; i++) {
        k = ks[i]; ex = sw[k]; got = vals[k];
        if (Array.isArray(ex)) { if (ex.indexOf(got) < 0) return false; }
        else if (got !== ex) return false;
      }
      return true;
    }

    function optMeta(f, id) {
      var list = f.options || [], i, it;
      for (i = 0; i < list.length; i++) {
        it = typeof list[i] === 'string' ? { id: list[i], label: list[i] } : list[i];
        if ((it.id || it.label) === id) return it;
      }
      return null;
    }

    function toggleOption(f, opt) {
      var oid = opt.id || opt.label;
      var isMulti = f.type === 'toggles' || (f.type === 'cards' && f.multiple);
      if (!isMulti) { vals[f.id] = oid; drawStep(); return; }
      var arr = Array.isArray(vals[f.id]) ? vals[f.id].slice() : [];
      var idx = arr.indexOf(oid);
      if (idx >= 0) {
        arr.splice(idx, 1);
      } else {
        if (opt.exclusiveGroup) {
          var dropped = [];
          arr = arr.filter(function (exId) {
            var m = optMeta(f, exId);
            if (m && m.exclusiveGroup === opt.exclusiveGroup) { dropped.push(m.label || exId); return false; }
            return true;
          });
          if (dropped.length && SBK.ui && SBK.ui.toast) SBK.ui.toast('已自动关闭互斥项：' + dropped.join('、'), { tone: 'warn', duration: 2000 });
        }
        if (f.max && arr.length >= f.max) {
          if (SBK.ui && SBK.ui.toast) SBK.ui.toast('最多选择 ' + f.max + ' 项', { tone: 'warn', duration: 1800 });
          return;
        }
        arr.push(oid);
      }
      vals[f.id] = arr;
      drawStep();
    }

    function renderField(f) {
      var hd = h('div', { 'class': 'sbk-wiz__flbl' }, [
        h('span', null, String(f.label || f.id)),
        f.hint ? h('span', { 'class': 'sbk-wiz__fhint' }, String(f.hint)) : null
      ].filter(Boolean));
      var ctl;
      if (f.type === 'textarea') {
        ctl = h('textarea', { 'class': 'sbk-wiz__ta', placeholder: f.placeholder || '' }, '');
        ctl.value = String(vals[f.id] || '');
        ctl.addEventListener('input', function () { vals[f.id] = ctl.value; });
      } else if (f.type === 'pills') {
        ctl = h('div', { 'class': 'sbk-wiz__pills' }, (f.options || []).map(function (raw) {
          var opt = typeof raw === 'string' ? { id: raw, label: raw } : raw;
          var oid = opt.id || opt.label;
          return h('button', {
            type: 'button', 'class': 'sbk-wiz__pill' + (vals[f.id] === oid ? ' sbk-wiz__pill--on' : ''),
            onclick: function (e) { stop(e); toggleOption(f, opt); }
          }, String(opt.label || oid));
        }));
      } else if (f.type === 'cards' || f.type === 'toggles') {
        var curArr = Array.isArray(vals[f.id]) ? vals[f.id] : [];
        var isMulti = f.type === 'toggles' || !!f.multiple;
        ctl = h('div', { 'class': 'sbk-wiz__grid' }, (f.options || []).map(function (raw) {
          var opt = typeof raw === 'string' ? { id: raw, label: raw } : raw;
          var oid = opt.id || opt.label;
          var on = isMulti ? curArr.indexOf(oid) >= 0 : vals[f.id] === oid;
          var badge = opt.tag || (f.type === 'toggles' ? (on ? 'ON' : 'OFF') : (on ? '已选' : ''));
          var kids = [h('div', { 'class': 'sbk-wiz__opth' }, [
            h('span', { 'class': 'sbk-wiz__optt' }, String(opt.label || oid)),
            badge ? h('span', { 'class': 'sbk-wiz__optb' }, String(badge)) : null
          ].filter(Boolean))];
          if (opt.desc) kids.push(h('div', { 'class': 'sbk-wiz__optd' }, String(opt.desc)));
          return h('button', {
            type: 'button', 'class': 'sbk-wiz__opt' + (on ? ' sbk-wiz__opt--on' : ''),
            onclick: function (e) { stop(e); toggleOption(f, opt); }
          }, kids);
        }));
      } else {
        ctl = h('input', { type: 'text', 'class': 'sbk-wiz__in', placeholder: f.placeholder || '', value: String(vals[f.id] || '') });
        ctl.addEventListener('input', function () { vals[f.id] = ctl.value; });
      }
      return h('div', { 'class': 'sbk-wiz__fld' }, [hd, ctl]);
    }

    function drawStep() {
      if (!bodyEl || !stepsEl) return;
      while (stepsEl.firstChild) stepsEl.removeChild(stepsEl.firstChild);
      steps.forEach(function (st, idx) {
        stepsEl.appendChild(h('button', {
          type: 'button', 'class': 'sbk-wiz__st' + (idx === curStep ? ' sbk-wiz__st--on' : ''),
          onclick: function (e) { stop(e); curStep = idx; drawStep(); }
        }, (idx + 1) + '. ' + String(st.title || '步骤')));
      });
      while (bodyEl.firstChild) bodyEl.removeChild(bodyEl.firstChild);
      ((steps[curStep] && steps[curStep].fields) || []).forEach(function (f) {
        if (visible(f)) bodyEl.appendChild(renderField(f));
      });
      bodyEl.scrollTop = 0; bodyEl.scrollLeft = 0;
      if (prevBtn) prevBtn.style.visibility = curStep > 0 ? 'visible' : 'hidden';
      if (nextBtn) nextBtn.textContent = curStep >= steps.length - 1 ? (o.finishLabel || '生成开局草稿') : '下一步 ›';
    }

    function buildPrompt() {
      if (typeof o.formatPrompt === 'function') return String(o.formatPrompt(vals));
      var lines = [o.promptHeader || '【开局设定已确认】'];
      steps.forEach(function (st) {
        var sec = [];
        (st.fields || []).forEach(function (f) {
          if (!visible(f)) return;
          var v = vals[f.id];
          if (Array.isArray(v)) {
            if (!v.length) return;
            sec.push((f.label || f.id) + '：' + v.map(function (id) { var m = optMeta(f, id); return m ? (m.label || id) : id; }).join('、'));
          } else if (v !== undefined && v !== null && String(v).trim()) {
            var m2 = optMeta(f, v);
            sec.push((f.label || f.id) + '：' + (m2 ? (m2.label || v) : String(v).trim()));
          }
        });
        if (sec.length) lines.push('\n[' + String(st.title || '设定') + ']\n' + sec.join('\n'));
      });
      lines.push('\n' + (o.promptFooter || '请严格按以上设定与开局情景展开第一幕。'));
      return lines.join('\n');
    }

    function finish() {
      var patch = {}; patch[storeKey] = vals;
      try { if (SBK.store && SBK.store.merge) SBK.store.merge(patch); if (SBK.store && SBK.store.flush) SBK.store.flush(); } catch (e) {}
      var text = buildPrompt(), ok = false;
      try { if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.set) { SBK.sdk.input.set(text); ok = true; } } catch (e) {}
      close();
      if (typeof o.onFinish === 'function') { try { o.onFinish(vals, text, api); } catch (e) {} }
      if (SBK.ui && typeof SBK.ui.sheet === 'function') {
        SBK.ui.sheet({
          title: o.doneTitle || '开局草稿已就绪',
          message: (ok ? '已填入输入框，确认无误后发送即可开始：\n\n' : '请复制以下设定发送：\n\n') + text,
          actions: [{ label: '返回修改', onSelect: function () { open(false); } }, { label: '好的，去发送', tone: 'accent' }]
        });
      } else if (ok && SBK.ui && SBK.ui.toast) {
        SBK.ui.toast('开局草稿已填入输入框', { tone: 'ok' });
      }
    }

    function hideSplash() {
      if (splashTimer) { W.clearTimeout(splashTimer); splashTimer = 0; }
      if (splashEl) splashEl.setAttribute('class', 'sbk-wiz__sp');
    }

    function ensureMount() {
      if (mounted && wrap && wrap.parentNode) return;
      css(); initDefaults();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;
      var cardKids = [];
      if (o.splash && typeof o.splash === 'object') {
        var sp = o.splash, spKids = [];
        if (sp.eyebrow) spKids.push(h('div', { 'class': 'sbk-wiz__eyebrow' }, String(sp.eyebrow)));
        spKids.push(h('div', { 'class': 'sbk-wiz__spti' }, String(sp.title || o.title || '世界启动')));
        if (Array.isArray(sp.lines) && sp.lines.length) {
          spKids.push(h('div', { 'class': 'sbk-wiz__splines' }, sp.lines.map(function (ln) { return h('div', null, String(ln)); })));
        }
        spKids.push(h('div', { 'class': 'sbk-wiz__prog' }, [h('div', { 'class': 'sbk-wiz__progi' })]));
        spKids.push(h('button', { type: 'button', 'class': 'sbk-btn', onclick: function (e) { stop(e); hideSplash(); } }, String(sp.skipLabel || '跳过动画')));
        splashEl = h('div', { 'class': 'sbk-wiz__sp' }, spKids);
        cardKids.push(splashEl);
      }
      var hd = h('div', { 'class': 'sbk-wiz__hd' }, [
        h('div', null, [
          h('div', { 'class': 'sbk-wiz__ti' }, String(o.title || '开局向导')),
          o.subtitle ? h('div', { 'class': 'sbk-wiz__sub' }, String(o.subtitle)) : null
        ].filter(Boolean)),
        h('button', { type: 'button', 'class': 'sbk-x', onclick: function (e) { stop(e); close(); } }, '×')
      ]);
      stepsEl = h('div', { 'class': 'sbk-wiz__steps' });
      bodyEl = h('div', { 'class': 'sbk-wiz__body' });
      prevBtn = h('button', { type: 'button', 'class': 'sbk-btn', onclick: function (e) { stop(e); if (curStep > 0) { curStep--; drawStep(); } } }, '‹ 上一步');
      nextBtn = h('button', { type: 'button', 'class': 'sbk-btn sbk-btn--accent', onclick: function (e) { stop(e); if (curStep < steps.length - 1) { curStep++; drawStep(); } else finish(); } }, '下一步 ›');
      cardKids.push(hd, stepsEl, bodyEl, h('div', { 'class': 'sbk-wiz__ft' }, [prevBtn, nextBtn]));
      var card = h('div', { 'class': 'sbk-wiz__card' }, cardKids);
      armStop(card);
      wrap = h('div', { 'class': 'sbk-wiz' }, [card]);
      slot.appendChild(wrap);
      mounted = true;
      drawStep();
    }

    function open(playSplash) {
      ensureMount();
      if (!wrap) return api;
      wrap.setAttribute('class', 'sbk-wiz sbk-wiz--on');
      drawStep();
      if (splashEl && (playSplash === true || (playSplash !== false && !splashPlayed))) {
        splashPlayed = true;
        splashEl.setAttribute('class', 'sbk-wiz__sp sbk-wiz__sp--on');
        splashTimer = W.setTimeout(hideSplash, Math.max(600, Math.min(6000, Number(o.splash && o.splash.duration) || 2500)));
      } else hideSplash();
      return api;
    }

    function close() { hideSplash(); if (wrap) wrap.setAttribute('class', 'sbk-wiz'); return api; }

    var api = {
      el: function () { ensureMount(); return wrap; },
      open: open, close: close,
      values: function () { return Object.assign({}, vals); },
      setValues: function (next) { if (next && typeof next === 'object') Object.keys(next).forEach(function (k) { vals[k] = next[k]; }); drawStep(); return api; },
      step: function (idx) { if (typeof idx === 'number' && idx >= 0 && idx < steps.length) { curStep = idx; drawStep(); } return curStep; },
      reset: function () { initDefaults(); curStep = 0; drawStep(); return api; },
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
