/* ui-splash —— SBK 3.0 去特殊化开屏动画组件：Canvas 2D 氛围预设 + 错落显隐 + 自动/手动收起。
   公开：SBK.ui.splash(opts) → { open, close, opened, reset, el, destroy }。
   依赖 core.js 与 ui.js；支持独立 components.splash 或被 ui-wizard.js 复用。
   坑：严格按先建内容再显影原则，默认 display:none；支持 Esc 兜底关闭，绝不留黑屏死锁。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-splash.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-splash')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-splash: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h;
  var stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf, childById = kit.childById, defer = kit.defer;
  var CSS_ID = 'sbk-spl-css';
  var EFFECTS = { none: 1, dust: 1, helix: 1, stars: 1, rings: 1 };

  var CSS = [
    '.sbk-spl{position:fixed;inset:0;z-index:var(--sbk-z-splash,4300);display:none;align-items:center;justify-content:center;padding:24px;overflow:clip;' +
      'background:radial-gradient(circle at 50% 24%,color-mix(in srgb,var(--chat-accent) 22%,var(--chat-surface)),var(--chat-bg) 74%);color:var(--chat-text);' +
      'opacity:0;transition:opacity .32s ease}',
    '.sbk-spl--on{display:flex;opacity:1}',
    '.sbk-spl__cv{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block}',
    '.sbk-spl__in{position:relative;z-index:2;width:min(540px,100%);max-height:90vh;overflow:auto;display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;padding:12px 8px}',
    '.sbk-spl__st{opacity:0;transform:translateY(10px);animation:sbkSplUp .58s cubic-bezier(.22,1,.36,1) var(--sbk-d,0ms) forwards}',
    '.sbk-spl__eye{font-size:11px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:var(--chat-accent)}',
    '.sbk-spl__ti{font-size:clamp(26px,5vw,38px);font-weight:800;letter-spacing:.08em;line-height:1.25;color:var(--chat-text);' +
      'text-shadow:0 0 28px color-mix(in srgb,var(--chat-accent) 36%,transparent)}',
    '.sbk-spl__sub{font-size:13.5px;font-weight:500;letter-spacing:.04em;color:color-mix(in srgb,var(--chat-text) 82%,transparent);max-width:440px}',
    '.sbk-spl__rule{width:64px;height:1px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--chat-accent) 70%,var(--sbk-line)),transparent)}',
    '.sbk-spl__lines{display:flex;flex-direction:column;gap:7px;max-width:440px;font-size:13.5px;line-height:1.7;color:var(--chat-text-muted)}',
    '.sbk-spl__prompt{font-size:11.5px;letter-spacing:.08em;color:var(--chat-text-muted);opacity:.85}',
    '.sbk-spl__prog{width:min(240px,72%);height:3px;border-radius:99px;background:var(--sbk-track,rgba(255,255,255,.14));overflow:hidden}',
    '.sbk-spl__progi{height:100%;width:100%;background:var(--chat-accent);transform-origin:left;animation:sbkSplBar var(--sbk-dur,2500ms) linear forwards}',
    '.sbk-spl__acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;margin-top:4px}',
    '.sbk-spl__cta{padding:9px 24px;border-radius:999px;font-size:13.5px;font-weight:700;letter-spacing:.04em;' +
      'box-shadow:0 6px 22px color-mix(in srgb,var(--chat-accent) 32%,transparent)}',
    '.sbk-spl__skip{border-radius:999px;font-size:12.5px;padding:7px 16px}',
    '@keyframes sbkSplUp{to{opacity:1;transform:none}}',
    '@keyframes sbkSplBar{from{transform:scaleX(0)}to{transform:scaleX(1)}}',
    '@media (prefers-reduced-motion:reduce){.sbk-spl{transition:none}.sbk-spl__st{opacity:1;transform:none;animation:none}.sbk-spl__progi{animation:none}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement;
    if (!head) return;
    var el = childById(head, CSS_ID);
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function reducedMotion() {
    try { return !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  function parseRgb(str, fallback) {
    if (!str || typeof str !== 'string') return fallback;
    var s = str.trim();
    if (s.charAt(0) === '#') {
      var hx = s.slice(1);
      if (hx.length === 3) hx = hx[0] + hx[0] + hx[1] + hx[1] + hx[2] + hx[2];
      if (hx.length >= 6) {
        var n = parseInt(hx.slice(0, 6), 16);
        if (!isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      }
    }
    var m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return fallback;
  }

  function readColors(el) {
    var acc = [243, 131, 149], txt = [250, 240, 244];
    try {
      var cs = W.getComputedStyle(el || d.documentElement);
      acc = parseRgb(cs.getPropertyValue('--chat-accent'), acc);
      txt = parseRgb(cs.getPropertyValue('--chat-text'), txt);
    } catch (e) {}
    return { acc: acc, txt: txt };
  }

  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a.toFixed(3) + ')';
  }

  function startCanvas(canvas, effect, hostEl) {
    if (!canvas || effect === 'none' || reducedMotion()) return null;
    var ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
    if (!ctx) return null;

    var raf = 0, stopped = false, w = 0, ht = 0, dpr = 1, t0 = Date.now(), col = readColors(hostEl);
    var items = [];

    function resize() {
      var rect = hostEl.getBoundingClientRect ? hostEl.getBoundingClientRect() : null;
      w = Math.max(240, Math.round((rect && rect.width) || W.innerWidth || 800));
      ht = Math.max(200, Math.round((rect && rect.height) || W.innerHeight || 600));
      dpr = Math.min(W.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(ht * dpr);
      if (ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    function seed() {
      items = [];
      var i, cnt;
      if (effect === 'dust') {
        cnt = Math.min(48, Math.max(20, Math.round((w * ht) / 22000)));
        for (i = 0; i < cnt; i++) {
          items.push({
            x: Math.random() * w, y: Math.random() * ht,
            r: 0.9 + Math.random() * 2.2,
            vx: (Math.random() - 0.5) * 0.28, vy: -0.15 - Math.random() * 0.35,
            ph: Math.random() * 6.28, a: 0.25 + Math.random() * 0.5
          });
        }
      } else if (effect === 'stars') {
        cnt = Math.min(72, Math.max(30, Math.round((w * ht) / 15000)));
        for (i = 0; i < cnt; i++) {
          items.push({
            x: Math.random() * w, y: Math.random() * ht,
            r: 0.7 + Math.random() * 1.6,
            vx: -0.06 - Math.random() * 0.14,
            ph: Math.random() * 6.28, sp: 1.2 + Math.random() * 2.2
          });
        }
      } else if (effect === 'rings') {
        for (i = 0; i < 5; i++) items.push({ p: i / 5 });
      }
    }

    function draw() {
      if (stopped) return;
      if (d.hidden) { raf = W.requestAnimationFrame(draw); return; }
      var t = (Date.now() - t0) * 0.001;
      ctx.clearRect(0, 0, w, ht);
      var i, it;

      if (effect === 'dust') {
        for (i = 0; i < items.length; i++) {
          it = items[i];
          it.x += it.vx + Math.sin(t * 0.7 + it.ph) * 0.16;
          it.y += it.vy;
          if (it.y < -8) it.y = ht + 8;
          if (it.x < -8) it.x = w + 8; else if (it.x > w + 8) it.x = -8;
          var al = it.a * (0.55 + 0.45 * Math.sin(t * 1.6 + it.ph));
          ctx.beginPath();
          ctx.fillStyle = rgba(i % 3 === 0 ? col.txt : col.acc, al);
          ctx.arc(it.x, it.y, it.r, 0, 6.283);
          ctx.fill();
        }
      } else if (effect === 'stars') {
        for (i = 0; i < items.length; i++) {
          it = items[i];
          it.x += it.vx;
          if (it.x < -4) it.x = w + 4;
          var sa = 0.2 + 0.65 * (0.5 + 0.5 * Math.sin(t * it.sp + it.ph));
          ctx.beginPath();
          ctx.fillStyle = rgba(i % 4 === 0 ? col.acc : col.txt, sa);
          ctx.arc(it.x, it.y, it.r, 0, 6.283);
          ctx.fill();
        }
      } else if (effect === 'rings') {
        var cx = w * 0.5, cy = ht * 0.42, maxR = Math.hypot(w, ht) * 0.52;
        ctx.lineWidth = 1.25;
        for (i = 0; i < items.length; i++) {
          it = items[i];
          it.p = (it.p + 0.0022) % 1;
          var rr = it.p * maxR, ra = (1 - it.p) * 0.28;
          ctx.beginPath();
          ctx.strokeStyle = rgba(i % 2 ? col.txt : col.acc, ra);
          ctx.arc(cx, cy, rr, 0, 6.283);
          ctx.stroke();
        }
      } else if (effect === 'helix') {
        var midX = w * 0.5, amp = Math.min(w * 0.22, 140), step = 28, n = Math.ceil(ht / step) + 2;
        for (var s = 0; s < 2; s++) {
          ctx.beginPath();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = rgba(s ? col.txt : col.acc, s ? 0.16 : 0.34);
          for (i = 0; i <= n; i++) {
            var y = (i - 1) * step;
            var ang = y * 0.015 - t * 1.15 + s * 3.14159;
            var x = midX + Math.sin(ang) * amp;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
          for (i = 0; i <= n; i += 2) {
            var ny = (i - 1) * step;
            var nang = ny * 0.015 - t * 1.15 + s * 3.14159;
            var nx = midX + Math.sin(nang) * amp;
            var dep = (Math.cos(nang) + 1) * 0.5;
            ctx.beginPath();
            ctx.fillStyle = rgba(s ? col.txt : col.acc, 0.18 + dep * 0.45);
            ctx.arc(nx, ny, 1.5 + dep * 2.2, 0, 6.283);
            ctx.fill();
          }
        }
      }

      raf = W.requestAnimationFrame(draw);
    }

    resize();
    try { W.addEventListener('resize', resize); } catch (e) {}
    raf = W.requestAnimationFrame(draw);

    return function stopCanvas() {
      stopped = true;
      if (raf && W.cancelAnimationFrame) { try { W.cancelAnimationFrame(raf); } catch (e) {} }
      try { W.removeEventListener('resize', resize); } catch (e) {}
    };
  }

  function onceRead(key) {
    if (!key) return false;
    try { return !!(W.localStorage && W.localStorage.getItem(key) === '1'); } catch (e) { return false; }
  }
  function onceWrite(key, on) {
    if (!key) return;
    try {
      if (!W.localStorage) return;
      if (on) W.localStorage.setItem(key, '1');
      else W.localStorage.removeItem(key);
    } catch (e) {}
  }

  function splash(opts) {
    var o = opts || {};
    var eff = EFFECTS[o.effect] ? String(o.effect) : 'dust';
    var dur = o.duration ? Math.max(600, Math.min(15000, Number(o.duration) || 2500)) : 0;
    var onceKey = o.onceKey ? String(o.onceKey) : '';
    var wrap = null, timer = 0, stopFx = null, isOpen = false, keyBound = false;

    function onKey(e) {
      if (isOpen && e && e.key === 'Escape') { stop(e); close(); }
    }

    function clearTimers() {
      if (timer) { W.clearTimeout(timer); timer = 0; }
      if (stopFx) { try { stopFx(); } catch (e) {} stopFx = null; }
      if (keyBound) {
        keyBound = false;
        try { d.removeEventListener('keydown', onKey, true); } catch (e) {}
      }
    }

    function close() {
      var was = isOpen;
      isOpen = false;
      clearTimers();
      if (wrap) {
        wrap.setAttribute('class', 'sbk-spl');
        while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      }
      if (was && typeof o.onClose === 'function') {
        try { o.onClose(api); } catch (e) { SBK.warn('ui-splash: onClose threw', e && e.message); }
      }
      return api;
    }

    function buildContent() {
      var kids = [], delay = 40;
      function stagger(node) {
        node.setAttribute('class', node.getAttribute('class') + ' sbk-spl__st');
        node.style.setProperty('--sbk-d', delay + 'ms');
        delay += 90;
        return node;
      }

      if (o.eyebrow) kids.push(stagger(h('div', { 'class': 'sbk-spl__eye' }, String(o.eyebrow))));
      kids.push(stagger(h('div', { 'class': 'sbk-spl__ti' }, String(o.title || '\u4e16\u754c\u542f\u52a8'))));
      if (o.subtitle) kids.push(stagger(h('div', { 'class': 'sbk-spl__sub' }, String(o.subtitle))));
      kids.push(stagger(h('div', { 'class': 'sbk-spl__rule' })));

      if (Array.isArray(o.lines) && o.lines.length) {
        kids.push(stagger(h('div', { 'class': 'sbk-spl__lines' },
          o.lines.map(function (ln) { return h('div', null, String(ln)); }))));
      }

      if (dur > 0) {
        var bar = h('div', { 'class': 'sbk-spl__progi' });
        bar.style.setProperty('--sbk-dur', dur + 'ms');
        kids.push(stagger(h('div', { 'class': 'sbk-spl__prog' }, [bar])));
      }

      if (o.prompt) kids.push(stagger(h('div', { 'class': 'sbk-spl__prompt' }, String(o.prompt))));

      var acts = [];
      var ctaText = o.ctaLabel ? String(o.ctaLabel) : (dur <= 0 && !o.skipLabel ? '\u8fdb\u5165\u4f53\u9a8c' : '');
      var skipText = o.skipLabel ? String(o.skipLabel) : (dur > 0 && !ctaText ? '\u8df3\u8fc7\u52a8\u753b' : '');
      if (ctaText) {
        acts.push(h('button', {
          type: 'button', 'class': 'sbk-btn sbk-btn--accent sbk-spl__cta',
          onclick: function (e) { stop(e); close(); }
        }, ctaText));
      }
      if (skipText) {
        acts.push(h('button', {
          type: 'button', 'class': 'sbk-btn sbk-spl__skip',
          onclick: function (e) { stop(e); close(); }
        }, skipText));
      }
      if (acts.length) kids.push(stagger(h('div', { 'class': 'sbk-spl__acts' }, acts)));

      var inner = h('div', { 'class': 'sbk-spl__in' }, kids);
      armStop(inner);
      return inner;
    }

    function ensureEl() {
      css();
      if (wrap && wrap.parentNode) return wrap;
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return null;
      wrap = h('div', {
        'class': 'sbk-spl',
        onclick: function (e) {
          if (o.dismissOnBackdrop === true && e && e.target === wrap) { stop(e); close(); }
        }
      });
      slot.appendChild(wrap);
      return wrap;
    }

    function open(force) {
      if (force !== true && onceRead(onceKey)) return api;
      clearTimers();
      var el = ensureEl();
      if (!el) return api;

      while (el.firstChild) el.removeChild(el.firstChild);
      var inner = buildContent();
      if (!inner || !inner.firstChild) return api;

      if (eff !== 'none') {
        var cv = d.createElement('canvas');
        cv.className = 'sbk-spl__cv';
        el.appendChild(cv);
        el.appendChild(inner);
        el.setAttribute('class', 'sbk-spl sbk-spl--on');
        stopFx = startCanvas(cv, eff, el);
      } else {
        el.appendChild(inner);
        el.setAttribute('class', 'sbk-spl sbk-spl--on');
      }

      isOpen = true;
      onceWrite(onceKey, true);
      keyBound = true;
      try { d.addEventListener('keydown', onKey, true); } catch (e) {}
      if (dur > 0) timer = W.setTimeout(close, dur);
      return api;
    }

    function destroy() {
      close();
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
      wrap = null;
    }

    var api = {
      el: function () { return ensureEl(); },
      open: open,
      close: close,
      opened: function () { return isOpen; },
      reset: function () { onceWrite(onceKey, false); return api; },
      destroy: destroy
    };

    if (o.autoOpen === true) {
      defer(function () { open(false); });
    }
    return api;
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.splash = splash;
  SBK.log('ui-splash 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
