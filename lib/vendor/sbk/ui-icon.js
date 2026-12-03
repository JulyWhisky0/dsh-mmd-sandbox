/* ui-icon —— 内置 24×24 SVG 图标集（49 枚），供导轨页签、手机组件与作者按钮复用。
   公开：SBK.ui.icon(name, extraClass) / SBK.ui.icons() / SBK.ui.icon.has(name)。
   依赖 core.js 的 SBK.dom.h；须早于 ui-dock.js 或同期装载。
   坑：SVG 内的 on* 会被平台净化器删掉；事件绑在外层 HTML 元素。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-icon.js loaded before core.js');
    return;
  }
  if (!SBK.claim('ui-icon')) return;

  var d = W.document, h = SBK.dom.h;
  var CSS_ID = 'sbk-ico-css';
  var CSS = '.sbk-ico{width:19px;height:19px;display:block;flex-shrink:0;pointer-events:none}';

  var ICONS = {
    gear: 'M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7zM12 2v3M12 19v3M4.9 4.9L7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1',
    wrench: 'M20.7 5.3a5 5 0 0 1-6.6 6.6l-8.7 8.7a2 2 0 0 1-2.8-2.8l8.7-8.7a5 5 0 0 1 6.6-6.6l-3 3 2.8 2.8 3-3z',
    tools: 'M15.5 3.5a4 4 0 0 0 5 5L21 9 9 21l-3-3L18 6zM6.5 3.5l4 4-3 3-4-4zM3.5 17.5l3 3',
    sliders: 'M4 7h6M14 7h6M4 17h10M18 17h2M12 4.5v5M16 14.5v5',
    map: 'M9 3L3 6v15l6-3 6 3 6-3V3l-6 3zM9 3v15M15 6v15',
    book: 'M3 5a2 2 0 0 1 2-2h5v18H5a2 2 0 0 1-2-2zM21 5a2 2 0 0 0-2-2h-5v18h5a2 2 0 0 0 2-2z',
    spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
    dots: 'M12 5.5h.01M12 12h.01M12 18.5h.01',
    heart: 'M12 20.5S4 15.2 4 9.5A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9c0 5.7-8 11-8 11z',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16.5 10.5a3 3 0 1 0 0-6M21.5 20a5.5 5.5 0 0 0-4.5-5.4',
    bag: 'M6 7h12l1 13H5L6 7zM9 7V5a3 3 0 0 1 6 0v2',
    music: 'M9 18V6l11-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
    mute: 'M11 5L6 9H3v6h3l5 4V5zM16 9l5 6M21 9l-5 6',
    eye: 'M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'eye-off': 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M6.5 6.8C4 8.4 2 12 2 12s3.8 6 10 6c1.7 0 3.3-.4 4.7-1.1M9.9 4.2A10 10 0 0 1 12 4c6.2 0 10 8 10 8a17 17 0 0 1-2.5 3.4',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
    list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    choice: 'M4 7h16M4 12h11M4 17h8M17 14l3 3-3 3',
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
    back: 'M15 18l-6-6 6-6',
    close: 'M6 6l12 12M18 6l-12 12',
    check: 'M5 13l4 4L19 7',
    alert: 'M12 3L2.5 19.5h19L12 3zM12 10v4M12 17h.01',
    star: 'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 21l1.1-6.5L2.6 9.8l6.5-.9L12 3z',
    chat: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 19',
    dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01',
    download: 'M12 3v12M7 10l5 5 5-5M5 19h14',
    refresh: 'M20 11a8 8 0 1 0 2 5.3M20 4v7h-7',
    send: 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z',
    up: 'M18 15l-6-6-6 6',
    down: 'M6 9l6 6 6-6',
    next: 'M9 18l6-6-6-6',
    phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
    cart: 'M6 6h15l-1.5 9h-12zM6 6L5 3H2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
    wallet: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zM16 12h5',
    news: 'M4 5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5zM8 9h8M8 13h8M8 17h5',
    play: 'M6 4l14 8-14 8V4z',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    prev: 'M19 5l-9 7 9 7V5zM5 5v14',
    skip: 'M5 5l9 7-9 7V5zM19 5v14',
    shuffle: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
    repeat: 'M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    signal: 'M4 18v-3M9 18v-6M14 18v-9M19 18V6',
    wifi: 'M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M12 19.5h.01',
    battery: 'M3 8h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM22 11v2'
  };
  var FALLBACK = 'gear';

  function css() {
    var head = d.head || d.documentElement, kids = head.childNodes, el = null, i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1 && kids[i].id === CSS_ID) { el = kids[i]; break; }
    }
    if (!el) { el = d.createElement('style'); el.id = CSS_ID; head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
    return el;
  }

  /* icon(name, extraClass?) → <svg>；未知名回落 FALLBACK 并告警。 */
  function icon(name, extra) {
    css();
    var key = ICONS[name] ? name : FALLBACK;
    if (!ICONS[name] && name) SBK.warn('ui.icon: unknown icon "' + name + '", using ' + FALLBACK);
    return h('svg', {
      'class': 'sbk-ico' + (extra ? ' ' + extra : ''),
      viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', 'stroke-width': '1.8',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    }, [h('path', { d: ICONS[key] })]);
  }
  function names() {
    var a = [], k;
    for (k in ICONS) if (Object.prototype.hasOwnProperty.call(ICONS, k)) a.push(k);
    return a;
  }
  function has(n) { return !!ICONS[n]; }

  SBK.ui = SBK.ui || {};
  SBK.ui.icon = icon;
  SBK.ui.icons = names;
  SBK.ui.icon.has = has;
  SBK.log('ui-icon ready (' + names().length + ' icons)');
})(typeof window !== 'undefined' ? window : globalThis);
