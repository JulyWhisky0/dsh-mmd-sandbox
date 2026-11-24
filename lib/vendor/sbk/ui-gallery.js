/* ui-gallery —— SBK 3.0 CG / 立绘 / 场景画廊与全屏灯箱（支持分类筛选、解锁进度与全屏翻页）。
   公开：SBK.ui.gallery(opts) → { el, setItems, unlock, openLightbox, closeLightbox, count }。
   依赖 core.js 与 ui.js；兼容 {{assetGroup?:...}} 资产数组直接投喂。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-gallery.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-gallery')) return;

  var kit = SBK._uiKit;
  if (!kit) { SBK.warn('ui-gallery: SBK._uiKit missing (ui.js not loaded?)'); return; }

  var d = W.document, h = SBK.dom.h, stop = kit.stop, armStop = kit.armStop, slotOf = kit.slotOf;
  var CSS_ID = 'sbk-gal-css';
  var CSS = [
    '.sbk-gal{display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.sbk-gal__prog{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--chat-text-muted)}',
    '.sbk-gal__bar{flex:1 1 auto;height:5px;border-radius:99px;background:var(--sbk-track,rgba(255,255,255,.12));overflow:hidden}',
    '.sbk-gal__fill{height:100%;background:var(--chat-accent);border-radius:inherit}',
    '.sbk-gal__cats{display:flex;flex-wrap:wrap;gap:5px}',
    '.sbk-gal__cat{appearance:none;-webkit-appearance:none;padding:3px 10px;border-radius:999px;border:1px solid var(--sbk-line,var(--chat-border));' +
      'background:var(--sbk-lift,rgba(255,255,255,.04));color:var(--chat-text-muted);font:600 11px/1.3 inherit;cursor:pointer}',
    '.sbk-gal__cat--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-gal__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
    '.sbk-gal__card{appearance:none;-webkit-appearance:none;position:relative;display:flex;flex-direction:column;overflow:hidden;padding:0;text-align:left;' +
      'border-radius:11px;border:1px solid var(--sbk-line,var(--chat-border));background:var(--sbk-lift,rgba(255,255,255,.045));cursor:pointer;transition:transform .15s ease,border-color .15s ease}',
    '.sbk-gal__card:hover{border-color:var(--chat-accent);transform:translateY(-1px)}',
    '.sbk-gal__card--lock{opacity:.6;border-style:dashed;cursor:default}.sbk-gal__card--lock:hover{transform:none;border-color:var(--sbk-line,var(--chat-border))}',
    '.sbk-gal__thumb{position:relative;width:100%;aspect-ratio:4/5;background:linear-gradient(145deg,color-mix(in srgb,var(--chat-accent) 16%,var(--chat-bg)),var(--chat-bg));' +
      'display:flex;align-items:center;justify-content:center;overflow:hidden}',
    '.sbk-gal__thumb img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-gal__thumb--bad img{display:none}',
    '.sbk-gal__ph{font-size:20px;font-weight:700;color:var(--chat-text-muted);opacity:.65}',
    '.sbk-gal__cap{padding:7px 9px;display:flex;flex-direction:column;gap:2px}',
    '.sbk-gal__nm{font-size:12px;font-weight:600;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-gal__sub{font-size:10.5px;color:var(--chat-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-gal-lb{position:fixed;inset:0;z-index:4100;display:flex;align-items:center;justify-content:center;padding:16px;' +
      'background:rgba(6,7,12,.86);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}',
    '.sbk-gal-lb__box{position:relative;width:min(640px,100%);max-height:90vh;display:flex;flex-direction:column;gap:10px;' +
      'padding:14px;border-radius:16px;border:1px solid var(--sbk-line,var(--chat-border));background:var(--chat-surface);color:var(--chat-text);box-shadow:0 18px 50px rgba(0,0,0,.6)}',
    '.sbk-gal-lb__hd{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-gal-lb__imgw{flex:1 1 auto;min-height:180px;max-height:66vh;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:11px;background:var(--chat-bg)}',
    '.sbk-gal-lb__imgw img{max-width:100%;max-height:66vh;object-fit:contain;display:block}',
    '.sbk-gal-lb__ft{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sbk-gal-lb__cap{font-size:12.5px;line-height:1.5;color:var(--chat-text-muted)}',
    '.sbk-gal-lb__nav{display:flex;align-items:center;gap:6px}'
  ].join('');

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
  }

  function normItem(x, idx) {
    var tags = Array.isArray(x.tags) ? x.tags : [];
    return {
      id: String(x.id || x.name || ('img-' + idx)),
      name: String(x.name || x.title || ('\u753b\u4f5c ' + (idx + 1))),
      src: String(x.src || x.image || ''),
      category: String(x.category || tags[0] || ''),
      caption: String(x.caption || x.note || x.desc || ''),
      locked: x.locked === true,
      lockedHint: String(x.lockedHint || '\u5c1a\u672a\u89e3\u9501')
    };
  }

  function gallery(opts) {
    css();
    var o = opts || {};
    var rawItems = o.items;
    if (typeof rawItems === 'string') { try { rawItems = JSON.parse(rawItems); } catch (e) { rawItems = []; } }
    var items = (Array.isArray(rawItems) ? rawItems : []).filter(Boolean).map(normItem);
    var activeCat = '', lb = null, lbIdx = 0;
    var box = h('div', { 'class': 'sbk-gal' });
    var progHost = h('div');
    var catHost = h('div', { 'class': 'sbk-gal__cats' });
    var gridHost = h('div', { 'class': 'sbk-gal__grid' });
    box.appendChild(progHost);
    box.appendChild(catHost);
    box.appendChild(gridHost);

    function visibleList() {
      return activeCat ? items.filter(function (it) { return it.category === activeCat; }) : items;
    }

    function closeLightbox() {
      if (lb && lb.parentNode) lb.parentNode.removeChild(lb);
      lb = null;
      try { d.removeEventListener('keydown', onKey, true); } catch (e) {}
    }

    function onKey(e) {
      if (!lb) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') openLightbox(lbIdx - 1);
      else if (e.key === 'ArrowRight') openLightbox(lbIdx + 1);
    }

    function openLightbox(index) {
      var unlocked = visibleList().filter(function (it) { return !it.locked; });
      if (!unlocked.length) return;
      lbIdx = ((index % unlocked.length) + unlocked.length) % unlocked.length;
      var cur = unlocked[lbIdx];
      closeLightbox();
      var slot = slotOf('right') || d.body || d.documentElement;
      if (!slot) return;
      var hd = h('div', { 'class': 'sbk-gal-lb__hd' }, [
        h('strong', null, cur.name),
        h('button', { type: 'button', 'class': 'sbk-x', onclick: function (e) { stop(e); closeLightbox(); } }, '\u00d7')
      ]);
      var imgWrap = h('div', { 'class': 'sbk-gal-lb__imgw' }, [h('img', { src: cur.src, alt: cur.name })]);
      var nav = h('div', { 'class': 'sbk-gal-lb__nav' }, [
        h('button', { type: 'button', 'class': 'sbk-btn', onclick: function (e) { stop(e); openLightbox(lbIdx - 1); } }, '\u2039'),
        h('span', { 'class': 'sbk-gal-lb__cap' }, (lbIdx + 1) + ' / ' + unlocked.length),
        h('button', { type: 'button', 'class': 'sbk-btn', onclick: function (e) { stop(e); openLightbox(lbIdx + 1); } }, '\u203a')
      ]);
      var ft = h('div', { 'class': 'sbk-gal-lb__ft' }, [h('span', { 'class': 'sbk-gal-lb__cap' }, cur.caption || cur.category || ''), nav]);
      var card = h('div', { 'class': 'sbk-gal-lb__box' }, [hd, imgWrap, ft]);
      armStop(card);
      lb = h('div', { 'class': 'sbk-gal-lb', onclick: function (e) { if (e.target === lb) closeLightbox(); } }, [card]);
      slot.appendChild(lb);
      try { d.addEventListener('keydown', onKey, true); } catch (e) {}
    }

    function draw() {
      while (progHost.firstChild) progHost.removeChild(progHost.firstChild);
      var hasLocked = items.some(function (it) { return it.locked; });
      if (hasLocked && items.length) {
        var got = items.filter(function (it) { return !it.locked; }).length;
        var pct = Math.round(got / items.length * 100);
        progHost.appendChild(h('div', { 'class': 'sbk-gal__prog' }, [
          h('span', null, '\u5df2\u6536\u5f55 ' + got + ' / ' + items.length),
          h('div', { 'class': 'sbk-gal__bar' }, [h('div', { 'class': 'sbk-gal__fill', style: 'width:' + pct + '%' })])
        ]));
      }

      while (catHost.firstChild) catHost.removeChild(catHost.firstChild);
      var cats = [], seen = {};
      items.forEach(function (it) { if (it.category && !seen[it.category]) { seen[it.category] = 1; cats.push(it.category); } });
      if (cats.length > 1) {
        catHost.style.display = 'flex';
        [''].concat(cats).forEach(function (c) {
          catHost.appendChild(h('button', {
            type: 'button', 'class': 'sbk-gal__cat' + (activeCat === c ? ' sbk-gal__cat--on' : ''),
            onclick: function (e) { stop(e); activeCat = c; draw(); }
          }, c || '\u5168\u90e8'));
        });
      } else {
        catHost.style.display = 'none';
      }

      while (gridHost.firstChild) gridHost.removeChild(gridHost.firstChild);
      var list = visibleList();
      var unlocked = list.filter(function (it) { return !it.locked; });
      list.forEach(function (it) {
        var ph = h('span', { 'class': 'sbk-gal__ph' }, it.locked ? '?' : it.name.charAt(0));
        var tKids = [ph];
        var thumb = h('div', { 'class': 'sbk-gal__thumb' });
        if (!it.locked && it.src) {
          var img = h('img', { src: it.src, alt: it.name, loading: 'lazy' });
          img.addEventListener('load', function () { ph.style.display = 'none'; });
          img.addEventListener('error', function () { thumb.setAttribute('class', 'sbk-gal__thumb sbk-gal__thumb--bad'); ph.style.display = ''; });
          tKids.unshift(img);
        }
        tKids.forEach(function (k) { thumb.appendChild(k); });
        var cap = h('div', { 'class': 'sbk-gal__cap' }, [
          h('div', { 'class': 'sbk-gal__nm' }, it.locked ? '???' : it.name),
          h('div', { 'class': 'sbk-gal__sub' }, it.locked ? it.lockedHint : (it.caption || it.category || ''))
        ]);
        var card = h('button', {
          type: 'button', 'class': 'sbk-gal__card' + (it.locked ? ' sbk-gal__card--lock' : ''),
          onclick: function (e) {
            stop(e);
            if (it.locked) return;
            var uIdx = unlocked.indexOf(it);
            if (uIdx >= 0) openLightbox(uIdx);
          }
        }, [thumb, cap]);
        gridHost.appendChild(card);
      });
    }

    draw();
    return {
      el: function () { return box; },
      count: function () { return items.length; },
      setItems: function (next) { items = (next || []).filter(Boolean).map(normItem); draw(); },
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
