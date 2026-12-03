/* ui-phone-kit —— SBK 3.0 手机样式表与共享 DOM/格式化/时钟解析原语。
   内部：SBK._phoneKit（供 ui-phone 与 ui-phone-* 子应用复用）。
   依赖 core.js 与 ui.js；可选 ui-icon.js。严格 0 innerHTML、0 role/aria/data。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-kit.js before core'); return; }
  if (!SBK.claim('ui-phone-kit')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-phone-kit: ui.js missing'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, childById = kit.childById;
  var CSS_ID = 'sbk-ph-css';
  var CSS = [
    '.sbk-ph{position:fixed;inset:0;z-index:var(--sbk-z-phone,4150);display:none;align-items:center;justify-content:center;padding:12px;overflow:clip}',
    '.sbk-ph--on{display:flex}',
    '.sbk-ph__stage{position:absolute;inset:0;background:radial-gradient(640px 540px at 50% 42%,color-mix(in srgb,var(--chat-accent) 22%,transparent),rgba(6,8,14,.74) 74%);backdrop-filter:blur(14px)}',
    '.sbk-ph__dev{position:relative;z-index:1;flex:0 0 auto;width:calc(min(820px,100vh - 36px) * 390 / 844);height:min(820px,calc(100vh - 36px));max-width:96vw;aspect-ratio:390/844}',
    '.sbk-ph__scr{position:relative;width:100%;height:100%;border-radius:34px;overflow:hidden;display:flex;flex-direction:column;isolation:isolate;color:var(--chat-text);' +
      'background:radial-gradient(360px 300px at 14% -6%,color-mix(in srgb,var(--chat-accent) 18%,transparent),transparent 64%),' +
      'radial-gradient(320px 280px at 100% 100%,color-mix(in srgb,var(--chat-accent) 12%,transparent),transparent 62%),var(--chat-surface);' +
      'border:1px solid color-mix(in srgb,var(--chat-accent) 26%,var(--sbk-line));box-shadow:0 28px 72px rgba(0,0,0,.52),inset 0 0 0 2px color-mix(in srgb,var(--chat-text) 8%,transparent)}',
    '.sbk-ph__wall{position:absolute;inset:0;z-index:0;background-position:50% 20%;background-size:cover;background-repeat:no-repeat;opacity:0;transition:opacity .3s ease}',
    '.sbk-ph__scr--home .sbk-ph__wall--on{opacity:1}',
    '.sbk-ph__wall::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,color-mix(in srgb,var(--chat-bg) 52%,transparent) 0%,color-mix(in srgb,var(--chat-bg) 18%,transparent) 42%,color-mix(in srgb,var(--chat-bg) 62%,transparent) 100%)}',
    '.sbk-ph__isl{position:absolute;z-index:8;top:10px;left:50%;width:86px;height:20px;transform:translateX(-50%);border-radius:99px;background:#0e0f14;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}',
    '.sbk-ph__st{position:relative;z-index:6;flex:0 0 auto;height:44px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 44px 6px 20px;font-size:11px;font-weight:600;color:var(--chat-text)}',
    '.sbk-ph__st-i{display:inline-flex;align-items:center;gap:4px;opacity:.85}.sbk-ph__st-i .sbk-ico{width:13px;height:13px}',
    '.sbk-ph__x{position:absolute;z-index:10;top:9px;right:10px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:50%;border:1px solid var(--sbk-line);background:color-mix(in srgb,var(--chat-surface) 74%,transparent);color:var(--chat-text);cursor:pointer;font-size:16px;line-height:1}',
    '.sbk-ph__x:hover{border-color:var(--chat-accent);color:var(--chat-accent)}',
    '.sbk-ph__view{position:relative;z-index:2;flex:1 1 auto;min-height:0;overflow:hidden;display:flex;flex-direction:column}',
    '.sbk-ph__hbar{position:absolute;z-index:8;bottom:7px;left:50%;width:96px;height:4px;transform:translateX(-50%);border:0;padding:0;border-radius:99px;background:color-mix(in srgb,var(--chat-text) 34%,transparent);cursor:pointer}',
    '.sbk-ph__hbar:hover{background:var(--chat-accent)}',
    '.sbk-ph__toast{position:absolute;z-index:9;left:50%;bottom:24px;max-width:84%;padding:7px 14px;border-radius:999px;background:color-mix(in srgb,var(--chat-text) 90%,var(--chat-bg));color:var(--chat-bg);font-size:11.5px;font-weight:600;opacity:0;pointer-events:none;transform:translateX(-50%) translateY(8px);transition:opacity .2s,transform .2s}',
    '.sbk-ph__toast--on{opacity:1;transform:translateX(-50%) translateY(0)}',
    '.sbk-ph-home{position:relative;z-index:2;height:100%;padding:0 22px 24px;display:flex;flex-direction:column;overflow:auto}',
    '.sbk-ph-clk{margin-top:24px;font-size:48px;font-weight:300;line-height:1;letter-spacing:.02em;color:var(--chat-text)}',
    '.sbk-ph-dt{margin-top:8px;font-size:12px;letter-spacing:.12em;color:var(--chat-text-muted)}',
    '.sbk-ph-wth{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;margin-top:12px;padding:4px 10px;border-radius:999px;border:1px solid var(--sbk-line);background:color-mix(in srgb,var(--chat-surface) 72%,transparent);font-size:11px;color:var(--chat-text-muted)}',
    '.sbk-ph-wth__d{width:5px;height:5px;border-radius:50%;background:var(--chat-accent)}',
    '.sbk-ph-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px 10px;margin-top:34px}',
    '.sbk-ph-tile{position:relative;appearance:none;border:0;background:transparent;padding:4px 0;display:flex;flex-direction:column;align-items:center;gap:7px;color:var(--chat-text);font:inherit;font-size:11.5px;cursor:pointer}',
    '.sbk-ph-ico{width:54px;height:54px;border-radius:17px;display:flex;align-items:center;justify-content:center;border:1px solid color-mix(in srgb,var(--chat-accent) 24%,var(--sbk-line));background:color-mix(in srgb,var(--chat-surface) 84%,var(--chat-accent) 8%);color:var(--chat-accent);box-shadow:0 8px 18px rgba(0,0,0,.18);transition:transform .16s,border-color .16s}',
    '.sbk-ph-tile:hover .sbk-ph-ico{transform:translateY(-2px);border-color:var(--chat-accent)}',
    '.sbk-ph-ico .sbk-ico{width:24px;height:24px}',
    '.sbk-ph-nm{font-size:11.5px;font-weight:500;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-ph-bdg{position:absolute;top:0;right:12px;min-width:17px;height:17px;padding:0 5px;border-radius:999px;background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-size:9.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.28)}',
    '.sbk-ph-app{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden}',
    '.sbk-ph-hd{flex:0 0 auto;display:flex;align-items:center;gap:8px;height:44px;padding:0 14px;border-bottom:1px solid var(--sbk-line);background:color-mix(in srgb,var(--chat-surface) 88%,transparent)}',
    '.sbk-ph-hbtn{width:30px;height:30px;border-radius:50%;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}',
    '.sbk-ph-hbtn:hover{border-color:var(--chat-accent);color:var(--chat-accent)}.sbk-ph-hbtn .sbk-ico{width:16px;height:16px}',
    '.sbk-ph-hti{flex:1 1 auto;min-width:0;font-size:14.5px;font-weight:700;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-ph-hact{display:flex;align-items:center;gap:6px;flex-shrink:0}',
    '.sbk-ph-bd{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 14px 28px;overscroll-behavior:contain}',
    '.sbk-ph-emp{padding:36px 12px;text-align:center;font-size:12.5px;color:var(--chat-text-muted)}',
    '.sbk-ph-av{position:relative;flex:0 0 auto;width:42px;height:42px;border-radius:13px;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px;color:var(--chat-accent);border:1px solid var(--sbk-line)}',
    '.sbk-ph-av--v0{background:color-mix(in srgb,var(--chat-accent) 16%,var(--sbk-lift))}',
    '.sbk-ph-av--v1{background:color-mix(in srgb,var(--sbk-info,#38bdf8) 18%,var(--sbk-lift))}',
    '.sbk-ph-av--v2{background:color-mix(in srgb,var(--sbk-love,#fb7185) 18%,var(--sbk-lift))}',
    '.sbk-ph-av--v3{background:color-mix(in srgb,var(--sbk-sp,#4ade80) 16%,var(--sbk-lift))}',
    '.sbk-ph-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 0}',
    '@media (max-width:600px){.sbk-ph{padding:0}.sbk-ph__dev{width:100vw;height:100vh;height:100dvh;max-width:none;aspect-ratio:auto}.sbk-ph__scr{border-radius:0;border:0}}',
    '@media (prefers-reduced-motion:reduce){.sbk-ph__wall,.sbk-ph__toast,.sbk-ph-ico{transition:none}}'
  ].join('');

  function injectStyle(id, text) {
    var head = d.head || d.documentElement, el = head && childById(head, id);
    if (!head) return;
    if (!el) { el = d.createElement('style'); el.id = id; head.appendChild(el); }
    if (el.textContent !== text) el.textContent = text;
  }
  function css() { injectStyle(CSS_ID, CSS); }
  function ico(name, ch) {
    return (SBK.ui && SBK.ui.icon && (!SBK.ui.icon.has || SBK.ui.icon.has(name))) ? SBK.ui.icon(name) : h('span', null, ch || '');
  }
  function btn(cls, kids, fn, title) {
    var a = { type: 'button', 'class': cls, onclick: function (e) { stop(e); if (fn) fn(e); } };
    if (title) a.title = String(title);
    return h('button', a, kids);
  }
  function clr(el) { while (el && el.firstChild) el.removeChild(el.firstChild); }
  function safeUrl(u) { return /^(https?:|data:image\/|blob:)/i.test(String(u || '').trim()); }
  function hash(s) {
    var v = 0, t = String(s || '');
    for (var i = 0; i < t.length; i++) v = (v * 31 + t.charCodeAt(i)) | 0;
    return Math.abs(v);
  }
  function fmtMoney(amount, currency, decimals) {
    var n = Number(amount), val = isFinite(n) ? n : 0;
    var dec = typeof decimals === 'number' ? Math.max(0, Math.min(4, decimals)) : (Math.abs(val - Math.round(val)) > 1e-4 ? 2 : 0);
    var num = val.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    var cur = currency === undefined || currency === null ? '¥' : String(currency).trim();
    if (!cur) return num;
    return ['¥', '$', '€', '£', '￥'].indexOf(cur) >= 0 ? (cur + num) : (num + ' ' + cur);
  }
  function avatar(name, src, seed) {
    var n = String(name || '?').trim() || '?';
    var box = h('div', { 'class': 'sbk-ph-av sbk-ph-av--v' + (hash(seed || n) % 4) }, [h('span', null, n.charAt(0))]);
    if (safeUrl(src)) {
      var img = h('img', { src: src, alt: n, loading: 'lazy' });
      img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
      box.appendChild(img);
    }
    return box;
  }
  function empty(text) { return h('div', { 'class': 'sbk-ph-emp' }, String(text || '暂无内容')); }
  function cloneJson(x, fb) { try { return JSON.parse(JSON.stringify(x)); } catch (e) { return fb; } }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function parseClock(rawTime, rawDate) {
    var s = rawTime != null ? String(rawTime).trim() : '';
    var hasDate = rawDate != null && String(rawDate).trim() !== '';
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s](\d{1,2}):(\d{2})/);
    if (m) {
      var dtObj = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      var wd = '日一二三四五六'.charAt(isNaN(dtObj.getDay()) ? 0 : dtObj.getDay());
      return { time: pad2(+m[4]) + ':' + pad2(+m[5]), date: hasDate ? String(rawDate) : (+m[2] + '月' + +m[3] + '日 · 周' + wd) };
    }
    return { time: s || '08:30', date: hasDate ? String(rawDate) : '今日' };
  }

  SBK._phoneKit = {
    css: css, injectStyle: injectStyle, ico: ico, btn: btn, clr: clr,
    safeUrl: safeUrl, hash: hash, fmtMoney: fmtMoney, avatar: avatar,
    empty: empty, cloneJson: cloneJson, parseClock: parseClock
  };
  SBK.log('ui-phone-kit 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
