/* ui-phone-gallery —— SBK 3.0 手机「相册 & 设为壁纸」子应用（叠层相册宫格、加载/重试、安全下载、壁纸切换）。
   依赖 core.js、ui.js 与 ui-phone.js；向 SBK.ui.phone.app 注册 gallery 与 gallery-viewer。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK, ph = SBK && SBK.ui && SBK.ui.phone;
  if (!SBK || !SBK.claim || !ph || typeof ph.app !== 'function' || !ph._kit) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-gallery.js loaded before ui-phone.js');
    return;
  }
  if (!SBK.claim('ui-phone-gallery')) return;

  var h = SBK.dom.h, k = ph._kit;
  var CSS_ID = 'sbk-phg-css';
  var CSS = [
    '.sbk-phg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
    '.sbk-phg-card{appearance:none;border:1px solid var(--sbk-line);background:var(--sbk-lift);border-radius:12px;padding:0;text-align:left;cursor:pointer;display:flex;flex-direction:column;overflow:hidden;transition:transform .16s,border-color .16s}',
    '.sbk-phg-card:hover{border-color:var(--chat-accent);transform:translateY(-1px)}.sbk-phg-card--alb{overflow:visible}',
    '.sbk-phg-stk{position:relative;width:100%;padding:4px 4px 0;box-sizing:border-box}',
    '.sbk-phg-s1,.sbk-phg-s2{position:absolute;inset:4px 4px 0;border-radius:10px;border:1px solid var(--sbk-line);background:var(--chat-surface);pointer-events:none;transition:transform .2s}',
    '.sbk-phg-s1{transform:rotate(-3deg) translate(-3px,-2px);opacity:.55}.sbk-phg-s2{transform:rotate(2.8deg) translate(3px,-1px);opacity:.72}',
    '.sbk-phg-card--alb:hover .sbk-phg-s1{transform:rotate(-5deg) translate(-4px,-3px)}.sbk-phg-card--alb:hover .sbk-phg-s2{transform:rotate(4.5deg) translate(4px,-2px)}',
    '.sbk-phg-th{position:relative;z-index:2;width:100%;aspect-ratio:4/5;border-radius:9px;background:color-mix(in srgb,var(--chat-accent) 12%,var(--chat-bg));display:flex;align-items:center;justify-content:center;overflow:hidden}',
    '.sbk-phg-card:not(.sbk-phg-card--alb) .sbk-phg-th{border-radius:0}',
    '.sbk-phg-th img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbk-phg-cnt{position:absolute;top:6px;right:6px;z-index:3;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(10,12,18,.68);color:#fff;border:1px solid rgba(255,255,255,.22)}',
    '.sbk-phg-cap{padding:7px 9px;font-size:11.5px;font-weight:600;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phg-vbd{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;padding:10px 14px 24px;gap:10px}',
    '.sbk-phg-pic{position:relative;flex:1 1 auto;min-height:0;border-radius:14px;background:var(--chat-bg);display:flex;align-items:center;justify-content:center;overflow:hidden}',
    '.sbk-phg-pic img{max-width:100%;max-height:100%;object-fit:contain;display:block}',
    '.sbk-phg-ov{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font-size:12px;color:var(--chat-text-muted);background:color-mix(in srgb,var(--chat-bg) 82%,transparent)}',
    '.sbk-phg-arr{position:absolute;top:50%;transform:translateY(-50%);width:30px;height:30px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(10,12,18,.58);color:#fff;font-size:17px;display:flex;align-items:center;justify-content:center;cursor:pointer}',
    '.sbk-phg-arr:hover{background:var(--chat-accent)}.sbk-phg-arr--l{left:8px}.sbk-phg-arr--r{right:8px}',
    '.sbk-phg-dots{display:flex;justify-content:center;gap:5px}',
    '.sbk-phg-dot{width:7px;height:7px;padding:0;border:0;border-radius:50%;background:var(--sbk-track);cursor:pointer}',
    '.sbk-phg-dot--on{background:var(--chat-accent);transform:scale(1.2)}',
    '.sbk-phg-acts{display:flex;align-items:center;justify-content:center;gap:8px;flex-shrink:0}',
    '.sbk-phg-acts .sbk-btn{display:inline-flex;align-items:center;gap:5px;text-decoration:none;font-size:12px;padding:6px 12px}',
    '.sbk-phg-acts .sbk-ico{width:14px;height:14px}',
    '@media (prefers-reduced-motion:reduce){.sbk-phg-card,.sbk-phg-s1,.sbk-phg-s2{transition:none}}'
  ].join('');

  function galCfg(ctx) { return ctx.appsCfg.gallery && typeof ctx.appsCfg.gallery === 'object' ? ctx.appsCfg.gallery : {}; }
  function normSlide(im, idx, defName) {
    if (typeof im === 'string') return { src: im, name: defName + ' #' + (idx + 1) };
    var o = im || {};
    return { src: String(o.src || o.image || ''), name: String(o.name || o.title || (defName + ' #' + (idx + 1))) };
  }
  function albumList(ctx) {
    var cfg = galCfg(ctx), raw = [];
    if (Array.isArray(cfg.albums)) raw = raw.concat(cfg.albums);
    if (Array.isArray(cfg.items)) raw = raw.concat(cfg.items);
    return raw.filter(Boolean).map(function (a, i) {
      var name = String(a.name || a.title || ('相册 ' + (i + 1)));
      var imgs = Array.isArray(a.images) && a.images.length ? a.images.filter(Boolean).map(function (im, j) { return normSlide(im, j, name); }) : [];
      var cover = String(a.cover || a.src || a.image || (imgs[0] && imgs[0].src) || '');
      if (!imgs.length && cover) imgs = [{ src: cover, name: name }];
      return { id: String(a.id || name), name: name, cover: cover, images: imgs };
    });
  }

  function renderGallery(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var cfg = galCfg(ctx), sh = ctx.appShell(String(cfg.title || '相册')), list = albumList(ctx);
    if (!list.length) { sh.body.appendChild(k.empty('暂无照片')); return; }

    var grid = h('div', { 'class': 'sbk-phg-grid' });
    list.forEach(function (al, i) {
      var isAlb = al.images.length > 1;
      var th = h('div', { 'class': 'sbk-phg-th' });
      if (k.safeUrl(al.cover)) {
        var img = h('img', { src: al.cover, alt: al.name, loading: 'lazy' });
        img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
        th.appendChild(img);
      }
      if (isAlb) th.appendChild(h('span', { 'class': 'sbk-phg-cnt' }, al.images.length + 'P'));
      var visual = isAlb ? h('div', { 'class': 'sbk-phg-stk' }, [h('div', { 'class': 'sbk-phg-s1' }), h('div', { 'class': 'sbk-phg-s2' }), th]) : th;
      grid.appendChild(k.btn('sbk-phg-card' + (isAlb ? ' sbk-phg-card--alb' : ''), [
        visual, h('div', { 'class': 'sbk-phg-cap' }, al.name)
      ], function () { ctx.go({ app: 'gallery-viewer', album: i, idx: 0 }); }));
    });
    sh.body.appendChild(grid);
  }

  function renderViewer(ctx, route) {
    k.injectStyle(CSS_ID, CSS);
    var list = albumList(ctx), al = list[route.album || 0];
    if (!al || !al.images.length) { ctx.back(); return; }
    var slides = al.images, idx = ((Number(route.idx) || 0) % slides.length + slides.length) % slides.length;
    var cur = slides[idx], sh = ctx.appShell(al.name + (slides.length > 1 ? ' (' + (idx + 1) + '/' + slides.length + ')' : ''));
    sh.body.setAttribute('class', 'sbk-ph-bd sbk-phg-vbd');

    var pic = h('div', { 'class': 'sbk-phg-pic' }), loadEl = h('div', { 'class': 'sbk-phg-ov' }, '加载中…');
    var img = h('img', { src: cur.src, alt: cur.name });
    img.addEventListener('load', function () { loadEl.style.display = 'none'; });
    img.addEventListener('error', function () {
      loadEl.style.display = 'none';
      var err = h('div', { 'class': 'sbk-phg-ov' }, [
        h('span', null, '图片加载失败'),
        k.btn('sbk-btn', '重试', function () {
          if (err.parentNode) err.parentNode.removeChild(err);
          loadEl.style.display = 'flex';
          var u = cur.src;
          img.src = /^https?:/i.test(u) ? (u + (u.indexOf('?') >= 0 ? '&' : '?') + '_t=' + Date.now()) : u;
        })
      ]);
      pic.appendChild(err);
    });
    pic.appendChild(img);
    if (cur.src) pic.appendChild(loadEl); else loadEl.style.display = 'none';
    if (img.complete && img.naturalWidth > 0) loadEl.style.display = 'none';

    function jump(n) { ctx.phoneApi.current().idx = (n + slides.length) % slides.length; ctx.render(); }
    if (slides.length > 1) {
      pic.appendChild(k.btn('sbk-phg-arr sbk-phg-arr--l', '‹', function () { jump(idx - 1); }, '上一张'));
      pic.appendChild(k.btn('sbk-phg-arr sbk-phg-arr--r', '›', function () { jump(idx + 1); }, '下一张'));
    }
    sh.body.appendChild(pic);

    if (slides.length > 1 && slides.length <= 12) {
      sh.body.appendChild(h('div', { 'class': 'sbk-phg-dots' }, slides.map(function (_, di) {
        return k.btn('sbk-phg-dot' + (di === idx ? ' sbk-phg-dot--on' : ''), null, function () { jump(di); });
      })));
    }

    sh.body.appendChild(h('div', { 'class': 'sbk-phg-acts' }, [
      k.safeUrl(cur.src) ? h('a', { 'class': 'sbk-btn sbk-phg-dl', href: cur.src, download: cur.name || 'image', target: '_blank', rel: 'noopener noreferrer' }, [k.ico('download', '↓'), h('span', null, '保存')]) : null,
      k.safeUrl(cur.src) ? k.btn('sbk-btn sbk-btn--accent', [k.ico('image', ''), h('span', null, '设为壁纸')], function () {
        ctx.setWallpaper(cur.src);
        ctx.toast('已设为壁纸');
      }) : null
    ].filter(Boolean)));
  }

  ph.app('gallery', { defaultTitle: '相册', defaultIcon: 'image', render: renderGallery });
  ph.app('gallery-viewer', { hidden: true, render: renderViewer });
  SBK.log('ui-phone-gallery 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
