/* ui-wizard-fields —— SBK 3.0 向导字段引擎：样式、显隐条件、级联过滤、联动绑定、提示抽屉与控件渲染。
   公开：SBK._wizKit（内部门面，供 ui-wizard.js 消费）。
   依赖 core.js 与 ui.js；须早于 ui-wizard.js 装载。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-wizard-fields.js before core'); return; }
  if (!SBK.claim('ui-wizard-fields')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-wizard-fields: ui.js missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop;
  var CSS_ID = 'sbk-wiz-css';
  var CSS = [
    '.sbk-wiz{position:fixed;inset:0;z-index:4200;display:none;align-items:center;justify-content:center;padding:12px;background:rgba(8,9,14,.74);backdrop-filter:blur(14px);overflow:clip}.sbk-wiz--on{display:flex}',
    '.sbk-wiz__card{position:relative;width:min(760px,100%);max-height:min(90vh,820px);display:flex;flex-direction:column;border-radius:18px;border:1px solid color-mix(in srgb,var(--chat-accent) 28%,var(--sbk-line));background:radial-gradient(circle at 18% 0%,color-mix(in srgb,var(--chat-accent) 9%,transparent),transparent 52%),var(--chat-surface);color:var(--chat-text);box-shadow:0 22px 64px rgba(0,0,0,.52);overflow:hidden}',
    '.sbk-wiz__hd,.sbk-wiz__ft{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;flex-shrink:0}',
    '.sbk-wiz__hd,.sbk-wiz__hrow,.sbk-wiz__steps{border-bottom:1px solid var(--sbk-line);flex-shrink:0}',
    '.sbk-wiz__hd{background:color-mix(in srgb,var(--chat-surface) 88%,transparent);backdrop-filter:blur(10px)}',
    '.sbk-wiz__ft{padding:11px 16px;border-top:1px solid var(--sbk-line)}',
    '.sbk-wiz__hact,.sbk-wiz__ftl,.sbk-wiz__flbl-r,.sbk-wiz__inwrap{display:flex;align-items:center;gap:6px}',
    '.sbk-wiz__hact,.sbk-wiz__flbl-r,.sbk-wiz__unit,.sbk-wiz__dot{flex-shrink:0}',
    '.sbk-wiz__ti{font-size:15.5px;font-weight:700;color:var(--chat-text)}.sbk-wiz__sub{font-size:11.5px;color:var(--chat-text-muted);margin-top:2px}',
    '.sbk-wiz__hrow{display:flex;flex-wrap:wrap;gap:8px 12px;padding:10px 16px;background:var(--sbk-lift)}',
    '.sbk-wiz__hfld{flex:1 1 180px;min-width:140px;display:flex;flex-direction:column;gap:4px}',
    '.sbk-wiz__steps{display:flex;gap:6px;padding:9px 16px;overflow-x:auto;scrollbar-width:none}.sbk-wiz__steps::-webkit-scrollbar{display:none}',
    '.sbk-wiz__st,.sbk-wiz__pill,.sbk-wiz__opt,.sbk-wiz__dice,.sbk-wiz__jbtn{appearance:none;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);font:inherit;cursor:pointer;transition:border-color .15s,background .15s,color .15s}',
    '.sbk-wiz__st{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;color:var(--chat-text-muted);font-size:11.5px;font-weight:600}',
    '.sbk-wiz__st--on{border-color:var(--chat-accent);background:var(--chat-accent);color:var(--sbk-on-accent)}',
    '.sbk-wiz__body,.sbk-wiz__sec,.sbk-wiz__fld,.sbk-wiz__outsec{display:flex;flex-direction:column}',
    '.sbk-wiz__body{flex:1 1 auto;min-height:0;overflow:auto;padding:14px 16px 22px;gap:16px}',
    '.sbk-wiz__sec{gap:12px}.sbk-wiz__fld{gap:6px}.sbk-wiz__outsec{gap:6px;padding-top:10px;border-top:1px dashed var(--sbk-line)}',
    '.sbk-wiz__secti{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;letter-spacing:.08em;color:var(--chat-accent);padding-top:4px}',
    '.sbk-wiz__secti::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,color-mix(in srgb,var(--chat-accent) 36%,var(--sbk-line)),transparent)}',
    '.sbk-wiz__flbl{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:700;color:var(--chat-text)}',
    '.sbk-wiz__fhint{font-size:11px;font-weight:400;color:var(--chat-text-muted)}',
    '.sbk-wiz__dice{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;color:var(--chat-text-muted)}',
    '.sbk-wiz__dice .sbk-ico{width:13px;height:13px}.sbk-wiz__dice:hover,.sbk-wiz__jbtn:hover{border-color:var(--chat-accent);color:var(--chat-accent)}',
    '.sbk-wiz__in,.sbk-wiz__ta,.sbk-wiz__out{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid var(--sbk-line);background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:13px;line-height:1.5}',
    '.sbk-wiz__in:focus,.sbk-wiz__ta:focus,.sbk-wiz__out:focus{outline:none;border-color:var(--chat-accent)}',
    '.sbk-wiz__ta{min-height:60px;resize:vertical}.sbk-wiz__out{min-height:108px;font-size:12px;line-height:1.55;resize:vertical}',
    '.sbk-wiz__unit{font-size:12px;color:var(--chat-text-muted)}.sbk-wiz__cust{margin-top:2px}',
    '.sbk-wiz__pills{display:flex;flex-wrap:wrap;gap:6px}',
    '.sbk-wiz__pill{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:500;--wiz-c:var(--chat-accent)}',
    '.sbk-wiz__dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.45}.sbk-wiz__pill--on .sbk-wiz__dot{opacity:1}',
    '.sbk-wiz__ptag,.sbk-wiz__optb{font-size:10px;padding:1px 6px;border-radius:999px;background:var(--sbk-lift-2);color:var(--chat-text-muted)}',
    '.sbk-wiz__pill:hover,.sbk-wiz__opt:hover{border-color:var(--wiz-c,var(--chat-accent))}',
    '.sbk-wiz__pill--on{border-color:var(--wiz-c);background:color-mix(in srgb,var(--wiz-c) 17%,transparent);color:var(--wiz-c);font-weight:700}',
    '.sbk-wiz__pill--on .sbk-wiz__ptag,.sbk-wiz__opt--on .sbk-wiz__optb{background:var(--wiz-c);color:var(--sbk-on-accent)}',
    '.sbk-wiz__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}',
    '.sbk-wiz__opt{display:flex;flex-direction:column;gap:3px;padding:9px 11px;text-align:left;border-radius:11px;--wiz-c:var(--chat-accent)}',
    '.sbk-wiz__opt--on{border-color:var(--wiz-c);background:color-mix(in srgb,var(--wiz-c) 15%,var(--sbk-lift))}',
    '.sbk-wiz__t-love{--wiz-c:var(--sbk-love,#fb7185)}.sbk-wiz__t-warn{--wiz-c:var(--sbk-warn,#f59e0b)}.sbk-wiz__t-danger{--wiz-c:var(--sbk-danger,#ef4444)}.sbk-wiz__t-info{--wiz-c:var(--sbk-info,#38bdf8)}.sbk-wiz__t-ok{--wiz-c:var(--sbk-sp,#4ade80)}',
    '.sbk-wiz__opth{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%}',
    '.sbk-wiz__optt{font-size:12.5px;font-weight:700;color:var(--chat-text)}.sbk-wiz__optd{font-size:11.5px;line-height:1.45;color:var(--chat-text-muted)}',
    '.sbk-wiz__tip{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .22s,opacity .22s}.sbk-wiz__tip--on{grid-template-rows:1fr;opacity:1}',
    '.sbk-wiz__tipi{overflow:hidden;font-size:11.5px;line-height:1.55;color:color-mix(in srgb,var(--chat-text) 82%,var(--chat-accent))}',
    '.sbk-wiz__tip--on .sbk-wiz__tipi{padding:7px 10px;border-radius:9px;background:color-mix(in srgb,var(--chat-accent) 9%,var(--sbk-lift));border-left:2px solid var(--chat-accent)}',
    '.sbk-wiz__jumps{position:absolute;right:14px;bottom:64px;display:flex;flex-direction:column;gap:6px;z-index:4;pointer-events:none}',
    '.sbk-wiz__jbtn{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;pointer-events:auto;background:color-mix(in srgb,var(--chat-surface) 90%,transparent);backdrop-filter:blur(8px);box-shadow:0 4px 12px rgba(0,0,0,.28)}',
    '.sbk-wiz__jbtn .sbk-ico{width:15px;height:15px}',
    '.sbk-wiz__spfb{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:var(--chat-surface)}',
    '@media (max-width:560px){.sbk-wiz__grid{grid-template-columns:1fr}.sbk-wiz{padding:6px}.sbk-wiz__card{max-height:94vh;border-radius:14px}.sbk-wiz__jumps{right:10px;bottom:60px}}',
    '@media (prefers-reduced-motion:reduce){.sbk-wiz__tip,.sbk-wiz__st,.sbk-wiz__pill,.sbk-wiz__opt{transition:none}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, el = head && kit.childById(head, CSS_ID);
    if (!head) return;
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }
  function ico(name, ch) {
    return (SBK.ui && SBK.ui.icon && (!SBK.ui.icon.has || SBK.ui.icon.has(name))) ? SBK.ui.icon(name) : h('span', null, ch);
  }
  function cloneVal(v) { return Array.isArray(v) ? v.slice() : v; }
  function normOpt(raw) { return typeof raw === 'string' ? { id: raw, label: raw } : (raw || {}); }
  function optId(opt) { return String(opt.id || opt.label || ''); }
  function isMulti(f) { return f.type === 'toggles' || ((f.type === 'cards' || f.type === 'pills') && !!f.multiple); }
  function isRandomizable(f) {
    return !!(f && (f.random || (Array.isArray(f.namePool) && f.namePool.length) || f.randomMin !== undefined || f.randomMax !== undefined));
  }
  function matchVal(got, target) {
    if (Array.isArray(target)) return Array.isArray(got) ? target.some(function (t) { return got.indexOf(t) >= 0; }) : target.indexOf(got) >= 0;
    return Array.isArray(got) ? got.indexOf(target) >= 0 : got === target;
  }
  function visible(f, vals) {
    var sw = f && f.showWhen;
    if (!sw || typeof sw !== 'object') return true;
    if (sw.field) {
      var g = vals[sw.field];
      if (sw.eq !== undefined && !matchVal(g, sw.eq)) return false;
      if (sw.neq !== undefined && matchVal(g, sw.neq)) return false;
      if (sw.includes !== undefined && !(Array.isArray(g) ? g.indexOf(sw.includes) >= 0 : g === sw.includes)) return false;
      return true;
    }
    var ks = Object.keys(sw), i;
    for (i = 0; i < ks.length; i++) if (!matchVal(vals[ks[i]], sw[ks[i]])) return false;
    return true;
  }
  function filteredOptions(f, vals) {
    var list = (f.options || []).map(normOpt);
    return !f.filterBy ? list : list.filter(function (op) { return !op.parent || matchVal(vals[f.filterBy], op.parent); });
  }
  function optMeta(f, id) {
    var list = f.options || [], i, it;
    for (i = 0; i < list.length; i++) { it = normOpt(list[i]); if (optId(it) === id) return it; }
    return null;
  }
  function selectedList(f, vals) { var v = vals[f.id]; return isMulti(f) ? (Array.isArray(v) ? v : []) : (v ? [v] : []); }
  function applyBind(opt, vals) {
    if (opt && opt.bind && typeof opt.bind === 'object') Object.keys(opt.bind).forEach(function (k) { vals[k] = cloneVal(opt.bind[k]); });
  }
  function reconcile(fields, vals) {
    var pass, changed;
    for (pass = 0; pass < 6; pass++) {
      changed = false;
      fields.forEach(function (f) {
        var multi = isMulti(f);
        if (!visible(f, vals)) {
          if (multi ? (Array.isArray(vals[f.id]) && vals[f.id].length) : (vals[f.id] !== '' && vals[f.id] !== undefined)) { vals[f.id] = multi ? [] : ''; changed = true; }
          if (vals[f.id + '_custom'] !== undefined) { delete vals[f.id + '_custom']; changed = true; }
          return;
        }
        if (f.filterBy) {
          var okMap = {};
          filteredOptions(f, vals).forEach(function (op) { okMap[optId(op)] = 1; });
          if (multi && Array.isArray(vals[f.id])) {
            var kept = vals[f.id].filter(function (id) { return !!okMap[id]; });
            if (kept.length !== vals[f.id].length) { vals[f.id] = kept; changed = true; }
          } else if (!multi && vals[f.id] && !okMap[vals[f.id]]) { vals[f.id] = ''; changed = true; }
        }
      });
      if (!changed) break;
    }
  }

  function renderField(f, ctx) {
    var vals = ctx.vals, compact = !!ctx.compact;
    var diceBtn = isRandomizable(f) ? h('button', {
      type: 'button', 'class': 'sbk-wiz__dice', title: '随机',
      onclick: function (e) { stop(e); ctx.onRandom(f); }
    }, [ico('dice', '🎲'), compact ? null : h('span', null, '随机')].filter(Boolean)) : null;

    var hd = h('div', { 'class': 'sbk-wiz__flbl' }, [
      h('span', null, String(f.label || f.id)),
      (f.hint || diceBtn) ? h('span', { 'class': 'sbk-wiz__flbl-r' }, [
        f.hint ? h('span', { 'class': 'sbk-wiz__fhint' }, String(f.hint)) : null,
        diceBtn
      ].filter(Boolean)) : null
    ].filter(Boolean));

    var ctl, kids = [hd], opts = filteredOptions(f, vals), sel = selectedList(f, vals);

    if (f.type === 'textarea') {
      ctl = h('textarea', { 'class': 'sbk-wiz__ta', placeholder: f.placeholder || '' }, '');
      ctl.value = String(vals[f.id] || '');
      ctl.addEventListener('input', function () { vals[f.id] = ctl.value; ctx.onInput(); });
      kids.push(ctl);
    } else if (f.type === 'pills') {
      ctl = h('div', { 'class': 'sbk-wiz__pills' }, opts.map(function (opt) {
        var oid = optId(opt), on = sel.indexOf(oid) >= 0;
        var cls = 'sbk-wiz__pill' + (on ? ' sbk-wiz__pill--on' : '') + (opt.tone ? ' sbk-wiz__t-' + opt.tone : '');
        return h('button', {
          type: 'button', 'class': cls,
          onclick: function (e) { stop(e); ctx.onToggle(f, opt); }
        }, [
          h('span', { 'class': 'sbk-wiz__dot' }),
          h('span', null, String(opt.label || oid)),
          opt.tag ? h('span', { 'class': 'sbk-wiz__ptag' }, String(opt.tag)) : null
        ].filter(Boolean));
      }));
      kids.push(ctl);
    } else if (f.type === 'cards' || f.type === 'toggles') {
      ctl = h('div', { 'class': 'sbk-wiz__grid' }, opts.map(function (opt) {
        var oid = optId(opt), on = sel.indexOf(oid) >= 0;
        var badge = opt.tag || (f.type === 'toggles' ? (on ? 'ON' : 'OFF') : (on ? '已选' : ''));
        var cls = 'sbk-wiz__opt' + (on ? ' sbk-wiz__opt--on' : '') + (opt.tone ? ' sbk-wiz__t-' + opt.tone : '');
        var okids = [h('div', { 'class': 'sbk-wiz__opth' }, [
          h('span', { 'class': 'sbk-wiz__optt' }, String(opt.label || oid)),
          badge ? h('span', { 'class': 'sbk-wiz__optb' }, String(badge)) : null
        ].filter(Boolean))];
        if (opt.desc) okids.push(h('div', { 'class': 'sbk-wiz__optd' }, String(opt.desc)));
        return h('button', {
          type: 'button', 'class': cls,
          onclick: function (e) { stop(e); ctx.onToggle(f, opt); }
        }, okids);
      }));
      kids.push(ctl);
    } else {
      var inp = h('input', {
        type: f.type === 'number' ? 'number' : 'text',
        'class': 'sbk-wiz__in',
        placeholder: f.placeholder || '',
        value: String(vals[f.id] !== undefined ? vals[f.id] : '')
      });
      if (f.type === 'number') {
        if (f.min !== undefined) inp.setAttribute('min', String(f.min));
        if (f.max !== undefined) inp.setAttribute('max', String(f.max));
      }
      inp.addEventListener('input', function () {
        vals[f.id] = f.type === 'number' && inp.value !== '' ? Number(inp.value) : inp.value;
        ctx.onInput();
      });
      kids.push(f.unit ? h('div', { 'class': 'sbk-wiz__inwrap' }, [inp, h('span', { 'class': 'sbk-wiz__unit' }, String(f.unit))]) : inp);
    }

    var customOpt = null;
    opts.forEach(function (op) { if (!customOpt && sel.indexOf(optId(op)) >= 0 && op.input) customOpt = op; });
    if (customOpt) {
      var cKey = f.id + '_custom', isLong = customOpt.input === 'longtext' || customOpt.input === 'textarea', ph = customOpt.inputPlaceholder || '请输入自定义内容…';
      var cEl = isLong ? h('textarea', { 'class': 'sbk-wiz__ta sbk-wiz__cust', placeholder: ph }, '') : h('input', { type: 'text', 'class': 'sbk-wiz__in sbk-wiz__cust', placeholder: ph, value: String(vals[cKey] || '') });
      if (isLong) cEl.value = String(vals[cKey] || '');
      cEl.addEventListener('input', function () { vals[cKey] = cEl.value; ctx.onInput(); });
      kids.push(cEl);
    }
    var tips = [];
    opts.forEach(function (op) { if (sel.indexOf(optId(op)) >= 0 && op.tip) tips.push(String(op.tip)); });
    var tipTxt = tips.length ? tips.join('；') : (f.tip ? String(f.tip) : '');
    if (tipTxt || opts.some(function (op) { return !!op.tip; })) {
      kids.push(h('div', { 'class': 'sbk-wiz__tip' + (tipTxt ? ' sbk-wiz__tip--on' : '') }, [h('div', { 'class': 'sbk-wiz__tipi' }, tipTxt ? ('✦ ' + tipTxt) : '')]));
    }
    return h('div', { 'class': 'sbk-wiz__fld' + (compact ? ' sbk-wiz__hfld' : '') }, kids);
  }
  SBK._wizKit = {
    css: css, ico: ico, cloneVal: cloneVal, normOpt: normOpt, optId: optId, isMulti: isMulti,
    isRandomizable: isRandomizable, matchVal: matchVal, visible: visible, filteredOptions: filteredOptions,
    optMeta: optMeta, selectedList: selectedList, applyBind: applyBind, reconcile: reconcile, renderField: renderField
  };
  SBK.log('ui-wizard-fields 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
