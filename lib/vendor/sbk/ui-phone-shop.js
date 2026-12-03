/* ui-phone-shop —— SBK 3.0 手机「商店 + 钱包」子应用（分类筛选、购物车增减、余额结算、历史订单）。
   依赖 core.js、ui.js 与 ui-phone.js；向 SBK.ui.phone.app 注册 shop、shop-cart 与 wallet。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK, ph = SBK && SBK.ui && SBK.ui.phone;
  if (!SBK || !SBK.claim || !ph || typeof ph.app !== 'function' || !ph._kit) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-shop.js loaded before ui-phone.js');
    return;
  }
  if (!SBK.claim('ui-phone-shop')) return;

  var h = SBK.dom.h, k = ph._kit;
  var CSS_ID = 'sbk-phs-css';
  var CSS = [
    '.sbk-phs-hcart{position:relative}.sbk-phs-hcnum{position:absolute;top:-4px;right:-4px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center}',
    '.sbk-phs-cats{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px}',
    '.sbk-phs-cat{appearance:none;padding:3px 10px;border-radius:999px;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text-muted);font:inherit;font-size:11px;cursor:pointer}',
    '.sbk-phs-cat--on{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff);font-weight:700}',
    '.sbk-phs-list{display:flex;flex-direction:column;gap:8px;padding-bottom:72px}',
    '.sbk-phs-row,.sbk-phw-ord{display:flex;align-items:center;gap:10px;padding:10px 11px;border-radius:14px;border:1px solid var(--sbk-line);background:var(--sbk-lift)}',
    '.sbk-phs-ico{width:34px;height:34px;border-radius:10px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--chat-accent) 16%,var(--sbk-lift-2));color:var(--chat-accent)}',
    '.sbk-phs-ico .sbk-ico{width:18px;height:18px}',
    '.sbk-phs-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.sbk-phs-nm{font-size:12.5px;font-weight:600;color:var(--chat-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phs-desc{font-size:10.5px;color:var(--chat-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phs-pr{font-size:12px;font-weight:700;color:var(--chat-accent);flex-shrink:0}',
    '.sbk-phs-add,.sbk-phs-qb{width:28px;height:28px;border-radius:9px;flex-shrink:0;border:1px solid var(--sbk-line);background:var(--sbk-lift-2);color:var(--chat-accent);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}',
    '.sbk-phs-add:hover,.sbk-phs-qb:hover{border-color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 16%,transparent)}',
    '.sbk-phs-add .sbk-ico,.sbk-phs-qb .sbk-ico{width:14px;height:14px}',
    '.sbk-phs-qty{display:flex;align-items:center;gap:6px;flex-shrink:0}.sbk-phs-qn{min-width:16px;text-align:center;font-size:12px;font-weight:700}',
    '.sbk-phs-bar{position:absolute;left:14px;right:14px;bottom:20px;z-index:4;display:flex;align-items:center;gap:10px;height:48px;padding:0 8px 0 14px;border-radius:16px;border:1px solid color-mix(in srgb,var(--chat-accent) 28%,var(--sbk-line));background:color-mix(in srgb,var(--chat-surface) 92%,transparent);backdrop-filter:blur(12px);box-shadow:0 12px 26px rgba(0,0,0,.32)}',
    '.sbk-phs-barn{font-size:11px;color:var(--chat-text-muted)}.sbk-phs-barp{font-size:14px;font-weight:700;color:var(--chat-text)}',
    '.sbk-phs-bargo{margin-left:auto;padding:7px 14px;border-radius:11px;border:0;background:var(--chat-accent);color:var(--sbk-on-accent,#fff);font:inherit;font-size:12px;font-weight:700;cursor:pointer}',
    '.sbk-phs-bargo:disabled{opacity:.42;cursor:not-allowed}',
    '.sbk-phs-hint{margin-bottom:8px;padding:7px 10px;border-radius:10px;background:color-mix(in srgb,var(--sbk-warn,#f59e0b) 16%,transparent);color:var(--sbk-warn,#f59e0b);font-size:11.5px}',
    '.sbk-phw-card{padding:18px;border-radius:18px;border:1px solid color-mix(in srgb,var(--chat-accent) 30%,var(--sbk-line));background:linear-gradient(135deg,color-mix(in srgb,var(--chat-accent) 18%,var(--chat-surface)),var(--sbk-lift));box-shadow:0 12px 28px rgba(0,0,0,.2)}',
    '.sbk-phw-k{font-size:11px;color:var(--chat-text-muted);letter-spacing:.12em}.sbk-phw-v{margin-top:6px;font-size:28px;font-weight:700;color:var(--chat-text)}',
    '.sbk-phw-h{margin:16px 2px 8px;font-size:13px;font-weight:700;color:var(--chat-text)}',
    '.sbk-phw-orders{display:flex;flex-direction:column;gap:8px}.sbk-phw-ord{flex-direction:column;align-items:stretch;gap:4px}',
    '.sbk-phw-otop{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:var(--chat-text-muted)}.sbk-phw-ov{color:var(--chat-accent);font-weight:700}',
    '.sbk-phw-onm{font-size:12px;color:var(--chat-text)}'
  ].join('');

  var activeCat = '';

  function shopCfg(ctx) { return ctx.appsCfg.shop && typeof ctx.appsCfg.shop === 'object' ? ctx.appsCfg.shop : {}; }
  function walletCfg(ctx) { return ctx.appsCfg.wallet && typeof ctx.appsCfg.wallet === 'object' ? ctx.appsCfg.wallet : {}; }
  function curOf(ctx) { return String(shopCfg(ctx).currency || walletCfg(ctx).currency || ctx.opts.currency || '¥'); }
  function money(ctx, amount) { return k.fmtMoney(amount, curOf(ctx), ctx.opts.decimals); }
  function shopItems(ctx) {
    if (Array.isArray(ctx.state.shopItems)) return ctx.state.shopItems;
    var s = shopCfg(ctx);
    return Array.isArray(s.items) ? s.items : [];
  }
  function cartList(ctx) { return Array.isArray(ctx.state.cart) ? ctx.state.cart : []; }
  function cartCount(ctx) { return cartList(ctx).reduce(function (a, c) { return a + (Number(c.qty) || 0); }, 0); }
  function cartTotal(ctx) { return cartList(ctx).reduce(function (a, c) { return a + (Number(c.price) || 0) * (Number(c.qty) || 0); }, 0); }

  function addItem(ctx, it, idx) {
    var id = String((it && (it.id || it.name)) || ('item-' + idx));
    var list = cartList(ctx).slice(), hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { hit = list[i]; break; }
    if (hit) hit.qty = Math.min(99, (Number(hit.qty) || 1) + 1);
    else list.push({ id: id, name: String(it.name || id), price: Math.max(0, Number(it.price) || 0), qty: 1 });
    ctx.state.cart = list;
    ctx.save(false);
    ctx.notifyBadge();
    ctx.render();
  }

  function renderShop(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var cfg = shopCfg(ctx), items = shopItems(ctx), cnt = cartCount(ctx), tot = cartTotal(ctx);
    var cartBtn = k.btn('sbk-ph-hbtn sbk-phs-hcart', [
      k.ico('cart', '🛒'),
      cnt > 0 ? h('span', { 'class': 'sbk-phs-hcnum' }, cnt > 99 ? '99+' : String(cnt)) : null
    ].filter(Boolean), function () { ctx.go({ app: 'shop-cart' }); }, '购物车');

    var sh = ctx.appShell(String(cfg.title || '商店'), [cartBtn]);
    if (!items.length) { sh.body.appendChild(k.empty('暂无商品')); return; }

    var cats = [], seen = {};
    items.forEach(function (it) { if (it && it.category && !seen[it.category]) { seen[it.category] = 1; cats.push(String(it.category)); } });
    if (activeCat && !seen[activeCat]) activeCat = '';
    if (cats.length > 1) {
      sh.body.appendChild(h('div', { 'class': 'sbk-phs-cats' }, [''].concat(cats).map(function (c) {
        return k.btn('sbk-phs-cat' + (activeCat === c ? ' sbk-phs-cat--on' : ''), c || '全部', function () { activeCat = c; ctx.render(); });
      })));
    }

    var vis = activeCat ? items.filter(function (it) { return it && String(it.category || '') === activeCat; }) : items;
    var list = h('div', { 'class': 'sbk-phs-list' });
    vis.forEach(function (it, i) {
      if (!it) return;
      list.appendChild(h('div', { 'class': 'sbk-phs-row' }, [
        h('div', { 'class': 'sbk-phs-ico' }, [k.ico(it.icon || 'bag', '🛍')]),
        h('div', { 'class': 'sbk-phs-info' }, [
          h('div', { 'class': 'sbk-phs-nm' }, String(it.name || '')),
          it.desc ? h('div', { 'class': 'sbk-phs-desc' }, String(it.desc)) : null
        ].filter(Boolean)),
        h('div', { 'class': 'sbk-phs-pr' }, money(ctx, it.price)),
        k.btn('sbk-phs-add', [k.ico('plus', '+')], function () { addItem(ctx, it, i); }, '加入购物车')
      ]));
    });
    sh.body.appendChild(list);

    var barBtn = k.btn('sbk-phs-bargo', '去结算', function () { ctx.go({ app: 'shop-cart' }); });
    sh.wrap.appendChild(h('div', { 'class': 'sbk-phs-bar' }, [
      h('span', { 'class': 'sbk-phs-barn' }, '已选 ' + cnt + ' 件'),
      h('span', { 'class': 'sbk-phs-barp' }, money(ctx, tot)),
      barBtn
    ]));
  }

  function stepQty(ctx, id, delta) {
    var list = cartList(ctx).slice();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        list[i].qty = (Number(list[i].qty) || 1) + delta;
        if (list[i].qty <= 0) list.splice(i, 1);
        else if (list[i].qty > 99) list[i].qty = 99;
        break;
      }
    }
    ctx.state.cart = list; ctx.save(false); ctx.notifyBadge(); ctx.render();
  }

  function checkout(ctx) {
    var tot = cartTotal(ctx), bal = Number(ctx.state.balance) || 0;
    if (!cartList(ctx).length || bal < tot) { ctx.toast('余额不足'); return; }
    ctx.state.balance = bal - tot;
    var sold = cartList(ctx).slice();
    ctx.state.cart = [];
    if (!Array.isArray(ctx.state.orders)) ctx.state.orders = [];
    ctx.state.orders.unshift({ time: (ctx.state.date ? ctx.state.date + ' ' : '') + (ctx.state.time || ''), total: tot, items: sold });
    if (ctx.state.orders.length > 50) ctx.state.orders.length = 50;
    ctx.save(true);
    ctx.notifyBadge();
    ctx.toast('下单成功');
    if (ctx.appsCfg.wallet) ctx.go({ app: 'wallet' });
    else ctx.back();
  }

  function renderCart(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var sh = ctx.appShell('购物车'), c = cartList(ctx);
    if (!c.length) { sh.body.appendChild(k.empty('购物车是空的')); return; }

    var tot = cartTotal(ctx), bal = Number(ctx.state.balance) || 0;
    if (bal < tot) {
      sh.body.appendChild(h('div', { 'class': 'sbk-phs-hint' }, '当前余额 ' + money(ctx, bal) + '，不足以支付合计金额'));
    }

    var list = h('div', { 'class': 'sbk-phs-list' });
    c.forEach(function (it) {
      list.appendChild(h('div', { 'class': 'sbk-phs-row' }, [
        h('div', { 'class': 'sbk-phs-info' }, [h('div', { 'class': 'sbk-phs-nm' }, String(it.name || ''))]),
        h('div', { 'class': 'sbk-phs-pr' }, money(ctx, it.price)),
        h('div', { 'class': 'sbk-phs-qty' }, [
          k.btn('sbk-phs-qb', [k.ico('minus', '-')], function () { stepQty(ctx, it.id, -1); }, '减少'),
          h('span', { 'class': 'sbk-phs-qn' }, String(it.qty || 1)),
          k.btn('sbk-phs-qb', [k.ico('plus', '+')], function () { stepQty(ctx, it.id, 1); }, '增加')
        ])
      ]));
    });
    sh.body.appendChild(list);

    var pay = k.btn('sbk-phs-bargo sbk-phs-pay', '立即结算', function () { checkout(ctx); });
    if (bal < tot) pay.setAttribute('disabled', 'disabled');
    sh.wrap.appendChild(h('div', { 'class': 'sbk-phs-bar' }, [
      h('span', { 'class': 'sbk-phs-barn' }, '合计'),
      h('span', { 'class': 'sbk-phs-barp' }, money(ctx, tot)),
      pay
    ]));
  }

  function renderWallet(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var cfg = walletCfg(ctx), sh = ctx.appShell(String(cfg.title || '钱包'));
    sh.body.appendChild(h('div', { 'class': 'sbk-phw-card' }, [
      h('div', { 'class': 'sbk-phw-k' }, '当前可用余额'),
      h('div', { 'class': 'sbk-phw-v' }, money(ctx, ctx.state.balance))
    ]));
    var orders = (ctx.state.orders || []).concat(Array.isArray(cfg.orders) ? cfg.orders : []);
    sh.body.appendChild(h('div', { 'class': 'sbk-phw-h' }, '消费记录'));
    if (!orders.length) { sh.body.appendChild(k.empty('暂无订单')); return; }
    var list = h('div', { 'class': 'sbk-phw-orders' });
    orders.forEach(function (ord) {
      if (!ord) return;
      var names = Array.isArray(ord.items) ? ord.items.map(function (it) { return String(it.name || '') + (it.qty > 1 ? '×' + it.qty : ''); }) : [];
      list.appendChild(h('div', { 'class': 'sbk-phw-ord' }, [
        h('div', { 'class': 'sbk-phw-otop' }, [
          h('span', null, String(ord.time || '')),
          h('span', { 'class': 'sbk-phw-ov' }, '-' + money(ctx, ord.total))
        ]),
        h('div', { 'class': 'sbk-phw-onm' }, names.join('、') || String(ord.title || '消费记录'))
      ]));
    });
    sh.body.appendChild(list);
  }

  ph.app('shop', { defaultTitle: '商店', defaultIcon: 'bag', badge: cartCount, render: renderShop });
  ph.app('shop-cart', { hidden: true, render: renderCart });
  ph.app('wallet', { defaultTitle: '钱包', defaultIcon: 'wallet', render: renderWallet });
  SBK.log('ui-phone-shop 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
