/* ui-phone-news —— SBK 3.0 手机「资讯 / 新闻」子应用（快讯列表、未读标记、全文段落与锐评区）。
   依赖 core.js、ui.js 与 ui-phone.js；向 SBK.ui.phone.app 注册 news 与 news-article。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK, ph = SBK && SBK.ui && SBK.ui.phone;
  if (!SBK || !SBK.claim || !ph || typeof ph.app !== 'function' || !ph._kit) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-news.js loaded before ui-phone.js');
    return;
  }
  if (!SBK.claim('ui-phone-news')) return;

  var h = SBK.dom.h, k = ph._kit;
  var CSS_ID = 'sbk-phn-css';
  var CSS = [
    '.sbk-phn-list{display:flex;flex-direction:column;gap:4px}',
    '.sbk-phn-row{appearance:none;width:100%;padding:11px 4px 12px;border:0;border-bottom:1px solid var(--sbk-line);background:transparent;color:var(--chat-text);text-align:left;cursor:pointer;font:inherit}',
    '.sbk-phn-row:hover .sbk-phn-ti{color:var(--chat-accent)}',
    '.sbk-phn-top{display:flex;align-items:center;gap:6px}',
    '.sbk-phn-cat{padding:2px 8px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent) 28%,var(--sbk-line));color:var(--chat-accent);font-size:10px;font-weight:600}',
    '.sbk-phn-dot{width:6px;height:6px;border-radius:50%;background:var(--chat-accent)}',
    '.sbk-phn-ti{margin-top:6px;font-size:14px;font-weight:700;line-height:1.45;color:var(--chat-text);transition:color .15s}',
    '.sbk-phn-meta{display:flex;gap:10px;margin-top:5px;font-size:10.5px;color:var(--chat-text-muted)}',
    '.sbk-phn-hot{appearance:none;width:100%;margin-top:14px;padding:12px 13px;border-radius:14px;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);text-align:left;cursor:pointer;font:inherit}',
    '.sbk-phn-hot__h{font-size:10.5px;font-weight:700;letter-spacing:.12em;color:var(--chat-accent)}',
    '.sbk-phn-hot__q{margin-top:7px;font-size:12px;line-height:1.6;color:var(--chat-text-muted)}',
    '.sbk-phn-hot__n{color:var(--chat-text);font-weight:600}',
    '.sbk-phn-art{padding-top:4px}',
    '.sbk-phn-ati{margin:2px 0 8px;font-size:17px;font-weight:700;line-height:1.5;color:var(--chat-text)}',
    '.sbk-phn-ameta{display:flex;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--sbk-line);font-size:11px;color:var(--chat-text-muted)}',
    '.sbk-phn-p{margin:11px 0 0;font-size:13px;line-height:1.85;color:var(--chat-text)}',
    '.sbk-phn-cms{margin-top:18px;padding-top:12px;border-top:1px solid var(--sbk-line)}',
    '.sbk-phn-cmh{font-size:11px;font-weight:700;letter-spacing:.12em;color:var(--chat-accent)}',
    '.sbk-phn-cm{margin-top:10px;padding:8px 10px;border-radius:11px;background:var(--sbk-lift)}',
    '.sbk-phn-cmn{font-size:11px;font-weight:700;color:var(--chat-text-muted)}',
    '.sbk-phn-cmt{margin-top:3px;font-size:12px;line-height:1.65;color:var(--chat-text)}'
  ].join('');

  function newsCfg(ctx) { return ctx.appsCfg.news && typeof ctx.appsCfg.news === 'object' ? ctx.appsCfg.news : {}; }
  function newsList(ctx) {
    var items = newsCfg(ctx).items;
    return (ctx.state.extraNews || []).concat(Array.isArray(items) ? items : []).filter(Boolean);
  }
  function nidOf(n, i) { return String((n && (n.id || n.title)) || ('news-' + i)); }
  function unreadCount(ctx) {
    var read = ctx.state.newsRead || {}, n = 0;
    newsList(ctx).forEach(function (it, i) { if (!read[nidOf(it, i)]) n++; });
    return n;
  }

  function renderNews(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var cfg = newsCfg(ctx), sh = ctx.appShell(String(cfg.title || '资讯')), list = newsList(ctx);
    if (!list.length) { sh.body.appendChild(k.empty('暂无资讯')); return; }

    var read = ctx.state.newsRead || {}, host = h('div', { 'class': 'sbk-phn-list' });
    list.forEach(function (n, i) {
      var id = nidOf(n, i);
      host.appendChild(k.btn('sbk-phn-row', [
        h('div', { 'class': 'sbk-phn-top' }, [
          h('span', { 'class': 'sbk-phn-cat' }, String(n.category || '资讯')),
          !read[id] ? h('span', { 'class': 'sbk-phn-dot' }) : null
        ].filter(Boolean)),
        h('div', { 'class': 'sbk-phn-ti' }, String(n.title || '')),
        (n.source || n.date) ? h('div', { 'class': 'sbk-phn-meta' }, [
          n.source ? h('span', null, String(n.source)) : null,
          n.date ? h('span', null, String(n.date)) : null
        ].filter(Boolean)) : null
      ].filter(Boolean), function () { ctx.go({ app: 'news-article', id: id }); }));
    });
    sh.body.appendChild(host);

    var first = list[0], hot = first && Array.isArray(first.comments) ? first.comments : [];
    if (hot.length) {
      sh.body.appendChild(k.btn('sbk-phn-hot', [h('div', { 'class': 'sbk-phn-hot__h' }, '热门锐评')].concat(
        hot.slice(0, 2).map(function (c) {
          return h('div', { 'class': 'sbk-phn-hot__q' }, [
            h('span', { 'class': 'sbk-phn-hot__n' }, String(c.name || '匿名') + '：'),
            h('span', null, String(c.text || ''))
          ]);
        })
      ), function () { ctx.go({ app: 'news-article', id: nidOf(first, 0) }); }));
    }
  }

  function renderArticle(ctx, route) {
    k.injectStyle(CSS_ID, CSS);
    var list = newsList(ctx), n = null, i;
    for (i = 0; i < list.length; i++) if (nidOf(list[i], i) === route.id) { n = list[i]; break; }
    if (!n) { ctx.back(); return; }

    if (!ctx.state.newsRead) ctx.state.newsRead = {};
    if (!ctx.state.newsRead[route.id]) { ctx.state.newsRead[route.id] = 1; ctx.save(false); ctx.notifyBadge(); }

    var sh = ctx.appShell(String(newsCfg(ctx).title || '资讯'));
    var kids = [
      h('h1', { 'class': 'sbk-phn-ati' }, String(n.title || '')),
      h('div', { 'class': 'sbk-phn-ameta' }, [
        n.source ? h('span', null, String(n.source)) : null,
        n.category ? h('span', null, String(n.category)) : null,
        n.date ? h('span', null, String(n.date)) : null
      ].filter(Boolean))
    ];
    String(n.body || '').split(/\n{2,}/).forEach(function (p) {
      if (p.trim()) kids.push(h('p', { 'class': 'sbk-phn-p' }, p.trim()));
    });
    if (Array.isArray(n.comments) && n.comments.length) {
      kids.push(h('div', { 'class': 'sbk-phn-cms' }, [h('div', { 'class': 'sbk-phn-cmh' }, '读者评论')].concat(
        n.comments.map(function (c) {
          return h('div', { 'class': 'sbk-phn-cm' }, [
            h('div', { 'class': 'sbk-phn-cmn' }, String(c.name || '匿名')),
            h('div', { 'class': 'sbk-phn-cmt' }, String(c.text || ''))
          ]);
        })
      )));
    }
    sh.body.appendChild(h('div', { 'class': 'sbk-phn-art' }, kids));
  }

  ph.app('news', { defaultTitle: '资讯', defaultIcon: 'news', badge: unreadCount, render: renderNews });
  ph.app('news-article', { hidden: true, render: renderArticle });
  SBK.log('ui-phone-news 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
