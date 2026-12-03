/* ui-gallery —— SBK 3.0 CG / 相册与全屏灯箱（支持平铺图 & 多图叠层相册、加载/重试、圆点翻页与安全下载）。
   公开：SBK.ui.gallery(opts) → { el, setItems, unlock, openLightbox, closeLightbox, count }。
   依赖 core.js 与 ui.js；可选 ui-icon.js；兼容 {{assetGroup?:...}} 资产数组直接投喂。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) { (W.console && W.console.warn) && W.console.warn('[SBK] ui-gallery.js loaded before core.js'); return; }
  if (!SBK.claim('ui-gallery')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-gallery: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;
  var CSS_ID = 'sbk-gal-css';
  var CSS = [
    '.sbk-gal,.sbk-gal__cap,.sbk-gal-lb__box,.sbk-gal-lb__load,.sbk-gal-lb__err{display:flex;flex-direction:column}',
    '.sbk-gal{gap:10px;min-width:0}.sbk-gal__cap{padding:7px 9px;gap:2px}',
    '.sbk-gal__prog,.sbk-gal-lb__hd,.sbk-gal-lb__ft,.sbk-gal-lb__hact,.sbk-gal-lb__nav,.sbk-gal-lb__dots{display:flex;align-items:center}',
    '.sbk-gal__prog{gap:8px;font-size:11.5px;color:var(--chat-text-muted)}',
    '.sbk-gal__bar{flex:1 1 auto;height:5px;border-radius:99px;background:var(--sbk-track,rgba(255,255,255,.12));overflow:hidden}',
    '.sbk-gal__fill{height:100%;background:var(--chat-accent);border-radius:inherit}',
    '.sbk-gal__cats{display:flex;flex-wrap:wrap;gap:5px}',
    '.sbk-gal__cat,.sbk-gal__card{appearance:none;border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.04));cursor:pointer}',
    '.sbk-gal__cat{padding:3px 10px;border-radius:999px;color:var(--chat-text-muted);font:600 11px/1.3 inherit}',
    '.sbk-gal__cat--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-gal__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
    '.sbk-gal__card{position:relative;display:flex;flex-direction:column;overflow:hidden;padding:0;text-align:left;border-radius:11px;transition:transform .16s,border-color .16s}',
    '.sbk-gal__card:hover{border-color:var(--chat-accent);transform:translateY(-1px)}.sbk-gal__card--alb{overflow:visible}',
    '.sbk-gal__card--lock{opacity:.6;border-style:dashed;cursor:default}.sbk-gal__card--lock:hover{transform:none;border-color:var(--sbk-line,var(--chat-border))}',
    '.sbk-gal__stack{position:relative;width:100%;padding:4px 4px 0;box-sizing:border-box}',
    '.sbk-gal__stk1,.sbk-gal__stk2{position:absolute;inset:4px 4px 0;border-radius:10px;border:1px solid var(--sbk-line);background:var(--chat-surface);pointer-events:none;transition:transform .22s}',
    '.sbk-gal__stk1{transform:rotate(-3deg) translate(-3px,-2px);opacity:.55}.sbk-gal__stk2{transform:rotate(2.8deg) translate(3px,-1px);opacity:.72}',
    '.sbk-gal__card--alb:hover .sbk-gal__stk1{transform:rotate(-5deg) translate(-5px,-3px)}.sbk-gal__card--alb:hover .sbk-gal__stk2{transform:rotate(4.5deg) translate(5px,-2px)}',
    '.sbk-gal__thumb{position:relative;z-index:2;width:100%;aspect-ratio:4/5;border-radius:9px;background:linear-gradient(145deg,color-mix(in srgb,var(--chat-accent) 16%,var(--chat-bg)),var(--chat-bg));display:flex;align-items:center;justify-content:center;overflow:hidden}',
    '.sbk-gal__card:not(.sbk-gal__card--alb) .sbk-gal__thumb{border-radius:0}',
    '.sbk-gal__thumb img{width:100%;height:100%;object-fit:cover;display:block}.sbk-gal__thumb--bad img{display:none}',
    '.sbk-gal__cnt{position:absolute;top:6px;right:6px;z-index:3;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(10,12,18,.68);color:#fff;border:1px solid rgba(255,255,255,.22)}',
    '.sbk-gal__ph{font-size:20px;font-weight:700;color:var(--chat-text-muted);opacity:.65}',
    '.sbk-gal__nm,.sbk-gal__sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-gal__nm{font-size:12px;font-weight:600;color:var(--chat-text)}.sbk-gal__sub{font-size:10.5px;color:var(--chat-text-muted)}',
    '.sbk-gal-lb{position:fixed;inset:0;z-index:4100;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(6,7,12,.86);backdrop-filter:blur(14px)}',
    '.sbk-gal-lb__box{position:relative;width:min(680px,100%);max-height:90vh;gap:10px;padding:14px;border-radius:16px;border:1px solid var(--sbk-line,var(--chat-border));background:var(--chat-surface);color:var(--chat-text);box-shadow:0 18px 50px rgba(0,0,0,.6)}',
    '.sbk-gal-lb__hd,.sbk-gal-lb__ft{justify-content:space-between;gap:8px}.sbk-gal-lb__hact,.sbk-gal-lb__nav{gap:6px}',
    '.sbk-gal-lb__dl{text-decoration:none;display:inline-flex;align-items:center;gap:4px;font-size:11.5px;padding:4px 9px}.sbk-gal-lb__dl .sbk-ico{width:14px;height:14px}',
    '.sbk-gal-lb__imgw{position:relative;flex:1 1 auto;min-height:200px;max-height:66vh;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:11px;background:var(--chat-bg)}',
    '.sbk-gal-lb__imgw img{max-width:100%;max-height:66vh;object-fit:contain;display:block}',
    '.sbk-gal-lb__load,.sbk-gal-lb__err{position:absolute;inset:0;align-items:center;justify-content:center;gap:8px;font-size:12.5px;color:var(--chat-text-muted);background:color-mix(in srgb,var(--chat-bg) 85%,transparent)}',
    '.sbk-gal-lb__arr{position:absolute;top:50%;transform:translateY(-50%);width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(10,12,18,.58);color:#fff;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
    '.sbk-gal-lb__arr:hover{background:var(--chat-accent);border-color:var(--chat-accent)}.sbk-gal-lb__arr--l{left:8px}.sbk-gal-lb__arr--r{right:8px}',
    '.sbk-gal-lb__dots{justify-content:center;gap:5px}.sbk-gal-lb__dot{width:7px;height:7px;padding:0;border-radius:50%;border:0;background:var(--sbk-track,rgba(255,255,255,.22));cursor:pointer;transition:transform .15s,background .15s}',
    '.sbk-gal-lb__dot--on{background:var(--chat-accent);transform:scale(1.25)}.sbk-gal-lb__cap{font-size:12.5px;line-height:1.5;color:var(--chat-text-muted)}',
    '@media (prefers-reduced-motion:reduce){.sbk-gal__card,.sbk-gal__stk1,.sbk-gal__stk2,.sbk-gal-lb__dot{transition:none}}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, el = head && kit.childById(head, CSS_ID);
    if (!head) return;
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function safeUrl(u) { return /^(https?:|data:image\/|blob:)/i.test(String(u || '').trim()); }
  function ico(name, ch) {
    return (SBK.ui && SBK.ui.icon && (!SBK.ui.icon.has || SBK.ui.icon.has(name))) ? SBK.ui.icon(name) : h('span', null, ch);
  }
  function clr(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function btn(cls, kids, fn, title) {
    var a = { type: 'button', 'class': cls, onclick: function (e) { stop(e); fn(); } };
    if (title) a.title = title;
    return h('button', a, kids);
  }
  function normSlide(s, idx, defName, defCap) {
    if (typeof s === 'string') return { src: s, name: defName + ' #' + (idx + 1), caption: defCap || '' };
    var o = s || {};
    return { src: String(o.src || o.image || ''), name: String(o.name || o.title || (defName + ' #' + (idx + 1))), caption: String(o.caption || o.note || o.desc || defCap || '') };
  }
  function normItem(x, idx) {
    var tags = Array.isArray(x.tags) ? x.tags : [], name = String(x.name || x.title || ('画作 ' + (idx + 1))), cap = String(x.caption || x.note || x.desc || '');
    var rawImgs = Array.isArray(x.images) && x.images.length ? x.images : null;
    var images = rawImgs ? rawImgs.filter(Boolean).map(function (im, k) { return normSlide(im, k, name, cap); }) : [];
    var cover = String(x.cover || x.src || x.image || (images[0] && images[0].src) || '');
    if (!images.length && cover) images = [{ src: cover, name: name, caption: cap }];
    return { id: String(x.id || x.name || ('img-' + idx)), name: name, src: cover, images: images, category: String(x.category || tags[0] || ''), caption: cap, locked: x.locked === true, lockedHint: String(x.lockedHint || '尚未解锁') };
  }
  function parseRaw(v) {
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = []; } }
    return Array.isArray(v) ? v : [];
  }

  function gallery(opts) {
    css();
    var o = opts || {};
    function mergeRaw(itemsIn, albumsIn) { return parseRaw(itemsIn).concat(parseRaw(albumsIn)).filter(Boolean).map(normItem); }
    var items = mergeRaw(o.items, o.albums), activeCat = '', lb = null, lbIdx = 0, lbSub = 0, lbMode = 'flat';
    var box = h('div', { 'class': 'sbk-gal' }), progHost = h('div'), catHost = h('div', { 'class': 'sbk-gal__cats' }), gridHost = h('div', { 'class': 'sbk-gal__grid' });
    box.appendChild(progHost); box.appendChild(catHost); box.appendChild(gridHost);

    function visibleList() { return activeCat ? items.filter(function (it) { return it.category === activeCat; }) : items; }
    function closeLightbox() { if (lb && lb.parentNode) lb.parentNode.removeChild(lb); lb = null; try { d.removeEventListener('keydown', onKey, true); } catch (e) {} }
    function stepSlide(delta) { if (lbMode === 'album') openLightbox(lbIdx, lbSub + delta); else openLightbox(lbIdx + delta); }
    function onKey(e) {
      if (!lb) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') stepSlide(-1);
      else if (e.key === 'ArrowRight') stepSlide(1);
    }

    function openLightbox(index, subIndex) {
      var unlocked = visibleList().filter(function (it) { return !it.locked; });
      if (!unlocked.length) return;
      lbIdx = ((index % unlocked.length) + unlocked.length) % unlocked.length;
      var cur = unlocked[lbIdx], isAlb = cur.images && cur.images.length > 1;
      lbMode = isAlb ? 'album' : 'flat';
      var slides = isAlb ? cur.images : unlocked, rawSub = isAlb ? (subIndex || 0) : lbIdx;
      lbSub = ((rawSub % slides.length) + slides.length) % slides.length;
      var slide = slides[lbSub];

      closeLightbox();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;

      var hAct = [
        safeUrl(slide.src) ? h('a', { 'class': 'sbk-btn sbk-gal-lb__dl', href: slide.src, download: slide.name || 'image', target: '_blank', rel: 'noopener noreferrer', title: '下载原图' }, [ico('download', '↓'), h('span', null, '保存')]) : null,
        btn('sbk-x', '×', closeLightbox)
      ].filter(Boolean);
      var hd = h('div', { 'class': 'sbk-gal-lb__hd' }, [
        h('strong', null, isAlb ? (cur.name + (slides.length > 1 ? ' (' + (lbSub + 1) + '/' + slides.length + ')' : '')) : slide.name),
        h('div', { 'class': 'sbk-gal-lb__hact' }, hAct)
      ]);

      var imgWrap = h('div', { 'class': 'sbk-gal-lb__imgw' }), loadEl = h('div', { 'class': 'sbk-gal-lb__load' }, '加载中…'), imgEl = h('img', { src: slide.src, alt: slide.name });
      function showErr() {
        loadEl.style.display = 'none';
        var errEl = h('div', { 'class': 'sbk-gal-lb__err' }, [
          h('span', null, '图片加载失败'),
          btn('sbk-btn', '重试', function () {
            if (errEl.parentNode) errEl.parentNode.removeChild(errEl);
            loadEl.style.display = 'flex';
            var u = slide.src;
            imgEl.src = /^https?:/i.test(u) ? (u + (u.indexOf('?') >= 0 ? '&' : '?') + '_t=' + Date.now()) : u;
          })
        ]);
        imgWrap.appendChild(errEl);
      }
      imgEl.addEventListener('load', function () { loadEl.style.display = 'none'; });
      imgEl.addEventListener('error', showErr);
      imgWrap.appendChild(imgEl);
      if (slide.src) imgWrap.appendChild(loadEl); else loadEl.style.display = 'none';
      if (imgEl.complete && imgEl.naturalWidth > 0) loadEl.style.display = 'none';

      if (slides.length > 1) {
        imgWrap.appendChild(btn('sbk-gal-lb__arr sbk-gal-lb__arr--l', '‹', function () { stepSlide(-1); }, '上一张'));
        imgWrap.appendChild(btn('sbk-gal-lb__arr sbk-gal-lb__arr--r', '›', function () { stepSlide(1); }, '下一张'));
      }

      var dotsEl = (slides.length > 1 && slides.length <= 12) ? h('div', { 'class': 'sbk-gal-lb__dots' }, slides.map(function (_, di) {
        return btn('sbk-gal-lb__dot' + (di === lbSub ? ' sbk-gal-lb__dot--on' : ''), null, function () { if (lbMode === 'album') openLightbox(lbIdx, di); else openLightbox(di); });
      })) : null;

      var nav = h('div', { 'class': 'sbk-gal-lb__nav' }, [
        btn('sbk-btn', '‹', function () { stepSlide(-1); }),
        h('span', { 'class': 'sbk-gal-lb__cap' }, (lbSub + 1) + ' / ' + slides.length),
        btn('sbk-btn', '›', function () { stepSlide(1); })
      ]);
      var card = h('div', { 'class': 'sbk-gal-lb__box' }, [
        hd, imgWrap, dotsEl, h('div', { 'class': 'sbk-gal-lb__ft' }, [h('span', { 'class': 'sbk-gal-lb__cap' }, slide.caption || cur.category || ''), nav])
      ].filter(Boolean));
      armStop(card);
      lb = h('div', { 'class': 'sbk-gal-lb', onclick: function (e) { if (e.target === lb) closeLightbox(); } }, [card]);
      slot.appendChild(lb);
      try { d.addEventListener('keydown', onKey, true); } catch (e) {}
    }

    function draw() {
      clr(progHost);
      if (items.length && items.some(function (it) { return it.locked; })) {
        var got = items.filter(function (it) { return !it.locked; }).length, pct = Math.round(got / items.length * 100);
        progHost.appendChild(h('div', { 'class': 'sbk-gal__prog' }, [
          h('span', null, '已收录 ' + got + ' / ' + items.length),
          h('div', { 'class': 'sbk-gal__bar' }, [h('div', { 'class': 'sbk-gal__fill', style: 'width:' + pct + '%' })])
        ]));
      }
      clr(catHost);
      var cats = [], seen = {};
      items.forEach(function (it) { if (it.category && !seen[it.category]) { seen[it.category] = 1; cats.push(it.category); } });
      if (cats.length > 1) {
        catHost.style.display = 'flex';
        [''].concat(cats).forEach(function (c) {
          catHost.appendChild(btn('sbk-gal__cat' + (activeCat === c ? ' sbk-gal__cat--on' : ''), c || '全部', function () { activeCat = c; draw(); }));
        });
      } else catHost.style.display = 'none';

      clr(gridHost);
      var list = visibleList(), unlocked = list.filter(function (it) { return !it.locked; });
      list.forEach(function (it) {
        var isAlb = !it.locked && it.images && it.images.length > 1;
        var ph = h('span', { 'class': 'sbk-gal__ph' }, it.locked ? '?' : it.name.charAt(0));
        var thumb = h('div', { 'class': 'sbk-gal__thumb' });
        if (!it.locked && it.src) {
          var img = h('img', { src: it.src, alt: it.name, loading: 'lazy' });
          img.addEventListener('load', function () { ph.style.display = 'none'; });
          img.addEventListener('error', function () { thumb.setAttribute('class', 'sbk-gal__thumb sbk-gal__thumb--bad'); ph.style.display = ''; });
          thumb.appendChild(img);
        }
        thumb.appendChild(ph);
        if (isAlb) thumb.appendChild(h('span', { 'class': 'sbk-gal__cnt' }, it.images.length + 'P'));
        var visual = isAlb ? h('div', { 'class': 'sbk-gal__stack' }, [h('div', { 'class': 'sbk-gal__stk1' }), h('div', { 'class': 'sbk-gal__stk2' }), thumb]) : thumb;
        var cap = h('div', { 'class': 'sbk-gal__cap' }, [
          h('div', { 'class': 'sbk-gal__nm' }, it.locked ? '???' : it.name),
          h('div', { 'class': 'sbk-gal__sub' }, it.locked ? it.lockedHint : (it.caption || it.category || ''))
        ]);
        gridHost.appendChild(btn('sbk-gal__card' + (it.locked ? ' sbk-gal__card--lock' : '') + (isAlb ? ' sbk-gal__card--alb' : ''), [visual, cap], function () {
          if (it.locked) return;
          var uIdx = unlocked.indexOf(it);
          if (uIdx >= 0) openLightbox(uIdx, 0);
        }));
      });
    }

    draw();
    return {
      el: function () { return box; },
      count: function () { return items.length; },
      setItems: function (next) { items = mergeRaw(next, []); draw(); },
      unlock: function (idOrName) {
        var key = String(idOrName || ''), changed = false;
        items.forEach(function (it) { if ((it.id === key || it.name === key) && it.locked) { it.locked = false; changed = true; } });
        if (changed) draw();
        return changed;
      },
      openLightbox: openLightbox,
      closeLightbox: closeLightbox
    };
  }

  SBK.ui = SBK.ui || {};
  SBK.ui.gallery = gallery;
  SBK.log('ui-gallery 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
