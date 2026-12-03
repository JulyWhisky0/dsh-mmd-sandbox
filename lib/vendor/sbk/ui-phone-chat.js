/* ui-phone-chat —— SBK 3.0 手机「消息 / 联系人」子应用（收件箱、气泡对话、草稿回填、联系人档案）。
   依赖 core.js、ui.js 与 ui-phone.js；向 SBK.ui.phone.app 注册 chat/chat-thread/chat-contact/chat-portrait。
   坑：点击发送仅调用 SBK.sdk.input.set 填入聊天草稿并收起手机，绝不自动发出。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK, ph = SBK && SBK.ui && SBK.ui.phone;
  if (!SBK || !SBK.claim || !ph || typeof ph.app !== 'function' || !ph._kit) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-chat.js loaded before ui-phone.js');
    return;
  }
  if (!SBK.claim('ui-phone-chat')) return;

  var h = SBK.dom.h, k = ph._kit, stop = SBK._uiKit.stop;
  var CSS_ID = 'sbk-phc-css';
  var CSS = [
    '.sbk-phc-list{display:flex;flex-direction:column;gap:8px}',
    '.sbk-phc-row{appearance:none;width:100%;display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:14px;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-text);text-align:left;cursor:pointer;font:inherit;transition:border-color .15s}',
    '.sbk-phc-row:hover{border-color:var(--chat-accent)}',
    '.sbk-phc-tx{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
    '.sbk-phc-top{display:flex;align-items:center;gap:6px;min-width:0}',
    '.sbk-phc-nm{font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phc-rel{flex:0 0 auto;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent) 30%,var(--sbk-line));font-size:10px;color:var(--chat-accent)}',
    '.sbk-phc-last{font-size:11.5px;color:var(--chat-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phc-meta{display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex-shrink:0}',
    '.sbk-phc-tm{font-size:10px;color:var(--chat-text-muted)}.sbk-phc-dot{width:7px;height:7px;border-radius:50%;background:var(--chat-accent)}',
    '.sbk-phc-tb{padding:0;display:flex;flex-direction:column;overflow:hidden}',
    '.sbk-phc-msgs{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 14px;display:flex;flex-direction:column;gap:8px}',
    '.sbk-phc-msg{display:flex;justify-content:flex-start}.sbk-phc-msg--me{justify-content:flex-end}',
    '.sbk-phc-mcol{max-width:80%;display:flex;flex-direction:column;align-items:flex-start;gap:2px}.sbk-phc-msg--me .sbk-phc-mcol{align-items:flex-end}',
    '.sbk-phc-bub{padding:8px 11px;border-radius:14px;border:1px solid var(--sbk-line);background:var(--sbk-lift-2);color:var(--chat-text);font-size:12.5px;line-height:1.55;word-break:break-word}',
    '.sbk-phc-msg--me .sbk-phc-bub{border-color:transparent;background:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-phc-mtm{font-size:10px;color:var(--chat-text-muted);padding:0 4px}',
    '.sbk-phc-comp{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px 20px;border-top:1px solid var(--sbk-line);background:color-mix(in srgb,var(--chat-surface) 92%,transparent)}',
    '.sbk-phc-in{flex:1 1 auto;min-width:0;height:36px;padding:0 11px;border-radius:11px;border:1px solid var(--sbk-line);background:var(--chat-input-bg);color:var(--chat-input-text);font:inherit;font-size:12.5px}',
    '.sbk-phc-in:focus{outline:none;border-color:var(--chat-accent)}',
    '.sbk-phc-send{width:36px;height:36px;flex-shrink:0;border-radius:50%;border:0;background:var(--chat-accent);color:var(--sbk-on-accent,#fff);display:flex;align-items:center;justify-content:center;cursor:pointer}',
    '.sbk-phc-send .sbk-ico{width:16px;height:16px}',
    '.sbk-phc-prof{display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding-bottom:10px}',
    '.sbk-phc-port{position:relative;width:186px;max-width:85%;aspect-ratio:2/3;border-radius:18px;border:1px solid var(--sbk-line);overflow:hidden;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--chat-accent) 12%,var(--sbk-lift));font-size:48px;font-weight:700;color:var(--chat-accent)}',
    '.sbk-phc-port img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 0}',
    '.sbk-phc-pname{font-size:19px;font-weight:700;margin-top:4px}.sbk-phc-prole{font-size:12px;color:var(--chat-text-muted)}',
    '.sbk-phc-tags{display:flex;flex-wrap:wrap;justify-content:center;gap:5px}',
    '.sbk-phc-tag{padding:2px 8px;border-radius:999px;border:1px solid var(--sbk-line);background:var(--sbk-lift);font-size:11px;color:var(--chat-accent)}',
    '.sbk-phc-bio{font-size:12px;line-height:1.7;color:var(--chat-text-muted);margin:4px 6px 0}',
    '.sbk-phc-acts{display:flex;gap:8px;width:100%;margin-top:6px}.sbk-phc-acts .sbk-btn{flex:1 1 0;min-height:36px}',
    '.sbk-phc-viewimg{max-width:100%;max-height:74vh;border-radius:14px;display:block;margin:8px auto;object-fit:contain}'
  ].join('');

  function chatData(ctx) {
    var cfg = ctx.appsCfg.chat && typeof ctx.appsCfg.chat === 'object' ? ctx.appsCfg.chat : {};
    return {
      cfg: cfg,
      contacts: Array.isArray(cfg.contacts) ? cfg.contacts : [],
      messages: (Array.isArray(cfg.messages) ? cfg.messages : []).concat(ctx.state.extraMsgs || [])
    };
  }
  function cidOf(c, i) { return String((c && (c.id || c.name)) || ('c-' + i)); }
  function findContact(data, id) {
    for (var i = 0; i < data.contacts.length; i++) if (cidOf(data.contacts[i], i) === id) return data.contacts[i];
    return null;
  }
  function msgsFor(data, ctx, id) {
    var out = [];
    data.messages.forEach(function (m) { if (m && String(m.contact || '') === id) out.push(m); });
    ((ctx.state.sent && ctx.state.sent[id]) || []).forEach(function (m) {
      out.push({ side: 'me', text: m.text, time: m.time || '' });
    });
    return out;
  }
  function isUnread(c, idx, ctx) {
    var id = cidOf(c, idx);
    return !!(c && c.unread && !(ctx.state.read && ctx.state.read[id]));
  }
  function unreadTotal(ctx) {
    var data = chatData(ctx), total = 0;
    data.contacts.forEach(function (c, i) { if (isUnread(c, i, ctx)) total += Math.max(1, Number(c.unread) || 1); });
    return total;
  }
  function timeRank(t) {
    var s = String(t || ''), m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    return s === '刚刚' ? 99999 : -1;
  }

  function renderInbox(ctx) {
    k.injectStyle(CSS_ID, CSS);
    var data = chatData(ctx), title = String(data.cfg.title || '消息');
    var sh = ctx.appShell(title);
    if (!data.contacts.length) { sh.body.appendChild(k.empty('暂无联系人')); return; }

    var rows = data.contacts.map(function (c, i) {
      var id = cidOf(c, i), ms = msgsFor(data, ctx, id), last = ms.length ? ms[ms.length - 1] : null;
      return { c: c, id: id, last: last, rank: last ? timeRank(last.time) : -2, seq: i, unread: isUnread(c, i, ctx) };
    });
    rows.sort(function (a, b) { return (b.rank - a.rank) || (a.seq - b.seq); });

    var list = h('div', { 'class': 'sbk-phc-list' });
    rows.forEach(function (it) {
      var c = it.c;
      list.appendChild(k.btn('sbk-phc-row', [
        k.avatar(c.name, c.avatar, it.id),
        h('div', { 'class': 'sbk-phc-tx' }, [
          h('div', { 'class': 'sbk-phc-top' }, [
            h('span', { 'class': 'sbk-phc-nm' }, String(c.name || it.id)),
            c.relation ? h('span', { 'class': 'sbk-phc-rel' }, String(c.relation)) : null
          ].filter(Boolean)),
          h('div', { 'class': 'sbk-phc-last' }, it.last ? String(it.last.text || '') : String(c.role || '暂无消息'))
        ]),
        h('div', { 'class': 'sbk-phc-meta' }, [
          it.last && it.last.time ? h('span', { 'class': 'sbk-phc-tm' }, String(it.last.time)) : null,
          it.unread ? h('span', { 'class': 'sbk-phc-dot' }) : null
        ].filter(Boolean))
      ], function () { ctx.go({ app: 'chat-thread', id: it.id }); }));
    });
    sh.body.appendChild(list);
  }

  function sendDraft(ctx, c, id, inp) {
    var text = String(inp.value || '').trim();
    if (!text) return;
    if (!ctx.state.sent) ctx.state.sent = {};
    var arr = ctx.state.sent[id] || (ctx.state.sent[id] = []);
    arr.push({ text: text, time: '刚刚' });
    if (arr.length > 60) arr.shift();
    ctx.save(true);

    var tpl = String(ctx.opts.messagePrefix || '【手机】给{name}：{text}');
    var draft = tpl.replace(/\{name\}/g, String(c.name || id)).replace(/\{text\}/g, text);
    var filled = false;
    try {
      if (SBK.sdk && SBK.sdk.input && typeof SBK.sdk.input.set === 'function') {
        SBK.sdk.input.set(draft);
        filled = true;
      }
    } catch (e) {}
    ctx.render();
    W.setTimeout(function () {
      ctx.close();
      if (filled && SBK.ui && SBK.ui.toast) SBK.ui.toast('已填入输入框', { tone: 'ok' });
      try { if (SBK.sdk && SBK.sdk.input && SBK.sdk.input.focus) SBK.sdk.input.focus(); } catch (e) {}
    }, 60);
  }

  function renderThread(ctx, route) {
    k.injectStyle(CSS_ID, CSS);
    var data = chatData(ctx), c = findContact(data, route.id);
    if (!c) { ctx.back(); return; }
    if (!ctx.state.read) ctx.state.read = {};
    if (c.unread && !ctx.state.read[route.id]) { ctx.state.read[route.id] = 1; ctx.save(false); ctx.notifyBadge(); }

    var sh = ctx.appShell(String(c.name || route.id), [
      k.btn('sbk-ph-hbtn', [k.ico('dots', '⋯')], function () { ctx.go({ app: 'chat-contact', id: route.id }); }, '联系人详情')
    ]);
    sh.body.setAttribute('class', 'sbk-ph-bd sbk-phc-tb');

    var ms = msgsFor(data, ctx, route.id);
    var msgHost = h('div', { 'class': 'sbk-phc-msgs' });
    if (!ms.length) msgHost.appendChild(k.empty('发送第一条消息开始对话'));
    ms.forEach(function (m) {
      var me = m.side === 'me';
      msgHost.appendChild(h('div', { 'class': 'sbk-phc-msg' + (me ? ' sbk-phc-msg--me' : '') }, [
        h('div', { 'class': 'sbk-phc-mcol' }, [
          h('div', { 'class': 'sbk-phc-bub' }, String(m.text || '')),
          m.time ? h('span', { 'class': 'sbk-phc-mtm' }, String(m.time)) : null
        ].filter(Boolean))
      ]));
    });

    var inp = h('input', { type: 'text', 'class': 'sbk-phc-in', placeholder: '输入消息（将填入聊天草稿）' });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { stop(e); sendDraft(ctx, c, route.id, inp); } });
    var sendBtn = k.btn('sbk-phc-send', [k.ico('send', '➤')], function () { sendDraft(ctx, c, route.id, inp); }, '填入草稿');
    sh.body.appendChild(msgHost);
    sh.body.appendChild(h('div', { 'class': 'sbk-phc-comp' }, [inp, sendBtn]));
    W.setTimeout(function () { msgHost.scrollTop = msgHost.scrollHeight; }, 0);
  }

  function renderContact(ctx, route) {
    k.injectStyle(CSS_ID, CSS);
    var data = chatData(ctx), c = findContact(data, route.id);
    if (!c) { ctx.back(); return; }
    var sh = ctx.appShell(String(c.name || route.id));
    var port = h('div', { 'class': 'sbk-phc-port' }, [h('span', null, String(c.name || '?').charAt(0))]);
    if (k.safeUrl(c.avatar)) {
      var img = h('img', { src: c.avatar, alt: String(c.name || ''), loading: 'lazy' });
      img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
      port.appendChild(img);
    }
    var tags = Array.isArray(c.tags) && c.tags.length ? h('div', { 'class': 'sbk-phc-tags' }, c.tags.map(function (t) { return h('span', { 'class': 'sbk-phc-tag' }, String(t)); })) : null;
    sh.body.appendChild(h('div', { 'class': 'sbk-phc-prof' }, [
      port,
      h('div', { 'class': 'sbk-phc-pname' }, String(c.name || route.id)),
      c.role ? h('div', { 'class': 'sbk-phc-prole' }, String(c.role)) : null,
      tags,
      c.bio ? h('div', { 'class': 'sbk-phc-bio' }, String(c.bio)) : null,
      h('div', { 'class': 'sbk-phc-acts' }, [
        k.btn('sbk-btn sbk-btn--accent', '发消息', function () { ctx.go({ app: 'chat-thread', id: route.id }); }),
        k.safeUrl(c.avatar) ? k.btn('sbk-btn', '查看立绘', function () { ctx.go({ app: 'chat-portrait', src: c.avatar, title: c.name }); }) : null
      ].filter(Boolean))
    ].filter(Boolean)));
  }

  function renderPortrait(ctx, route) {
    k.injectStyle(CSS_ID, CSS);
    var sh = ctx.appShell(String(route.title || '立绘'));
    sh.body.appendChild(h('img', { 'class': 'sbk-phc-viewimg', src: String(route.src || ''), alt: String(route.title || '') }));
  }

  ph.app('chat', { defaultTitle: '消息', defaultIcon: 'chat', badge: unreadTotal, render: renderInbox });
  ph.app('chat-thread', { hidden: true, render: renderThread });
  ph.app('chat-contact', { hidden: true, render: renderContact });
  ph.app('chat-portrait', { hidden: true, render: renderPortrait });
  SBK.log('ui-phone-chat 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
