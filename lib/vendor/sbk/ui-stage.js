/* ui-stage —— 组件层：舞台面板 stage（content / full 两种模式）。
   公开：SBK.ui.stage(opts) → { open, close, toggle, visible, el, box, mode, rebuild, destroy }。
   依赖 ui.js 的 SBK._uiKit；必须晚于 ui.js 与 ui-panel.js。
   坑：claim 名必须是 'ui-stage'，与 ui.js 的 'ui' 重名会被哨兵拦掉。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK;
  if (!SBK || !SBK.claim) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-stage.js loaded before core.js');
    return;
  }
  /* claim('ui-stage') 的哨兵名不能与 ui.js 的 'ui' 相同，重名会让本文件整体被拦。 */
  if (!SBK.claim('ui-stage')) return;


  var kit = SBK._uiKit;
  if (!kit) {
    SBK.warn('ui-stage: SBK._uiKit missing (ui.js not loaded?) — stage unavailable');
    return;
  }
  var h = SBK.dom.h;
  var injectCss = kit.injectCss, childById = kit.childById;
  var defer = kit.defer, armStop = kit.armStop, headOf = kit.headOf;


  /* SBK.ui.stage(opts)：mode 为 content / full；render 只在首次构建调用一次，关闭再开复用内容。
   返回 api = { open, close, toggle, visible, el, box, mode, rebuild, destroy }。 */
  var S = SBK.sdk || {};

  /* sdk.stage.close() 不派发 stage:close；我方 close() 后必须主动同步内部状态与回调。 */

  function stage(opts) {
    var o = opts || {};
    var mode = o.mode === 'full' ? 'full' : 'content';
    var BOX_ID = SBK.dom.hostId ? SBK.dom.hostId(o.id || 'sbk-stage-box') : String(o.id || 'sbk-stage-box');
    var box = null, built = false, open_ = false, dead = false;
    var st = S.stage || null;
    var api;

    /* 延迟 open/rebuild/render 捕获单调 token；close/destroy 推进 token，过期回调直接放弃。 */
    var token = 0;
    function stale(t) { return dead || t !== token; }

    function later(fn) {
      var t = token;
      defer(function () {
        if (stale(t)) return;
        fn();
      });
    }

    if (!st || typeof st.open !== 'function') SBK.warn('ui.stage: sdk.stage unavailable');

    /* 判断开关只能用 sdk.stage.visible()：visible()===false 时 stage.el() 仍可能返回节点。 */
    function isVisible() {
      if (st && typeof st.visible === 'function') {
        try { return !!st.visible(); } catch (e) {}
      }
      return open_;
    }

    /* 舞台关掉再开内容还在：built 哨兵保证 render 只跑一次，重建走 rebuild()。 */
    function build() {
      if (dead) return false;
      if (!st || typeof st.el !== 'function') return false;
      var host = null;
      try { host = st.el(); } catch (e) { host = null; }

      if (!host || !host.appendChild) { SBK.warn('ui.stage: stage element not available'); return false; }
      injectCss();
      var found = childById(host, BOX_ID);
      if (found && found === box && built) return true;
      if (found && found !== box) { box = found; built = false; }
      if (!box) { box = h('div', { id: BOX_ID, 'class': 'sbk-stg' }); }
      if (box.parentNode !== host) host.appendChild(box);
      if (built) return true;
      while (box.firstChild) box.removeChild(box.firstChild);
      var hd = headOf(o.title, o.closeButton !== false, function () { api.close(); });
      if (hd) box.appendChild(hd);
      var bd = h('div', { 'class': 'sbk-pnl__bd' });
      box.appendChild(bd);
      armStop(box);
      if (typeof o.render === 'function') {
        try { o.render(bd, api); } catch (e) { SBK.warn('ui.stage: render threw', e && e.message); }
      } else if (o.content !== undefined && o.content !== null) {
        if (o.content.nodeType) bd.appendChild(o.content);
        else bd.appendChild(h('div', { 'class': 'sbk-pre' }, String(o.content)));
      }
      built = true;
      return true;
    }

    api = {
      visible: isVisible,
      el: function () { try { return st && st.el ? st.el() : null; } catch (e) { return null; } },
      box: function () { return box; },
      mode: function () { return mode; },
      open: function (m) {
        if (dead) { SBK.warn('ui.stage: open() on a destroyed stage, ignored'); return api; }
        if (m === 'full' || m === 'content') mode = m;


        later(function () {
          if (!st || typeof st.open !== 'function') return;
          try { st.open(mode); } catch (e) { SBK.warn('ui.stage: open failed', e && e.message); return; }
          open_ = true;
          build();
          if (typeof o.onOpen === 'function') { try { o.onOpen(api); } catch (e) {} }
        });
        return api;
      },
      close: function () {

        token++;
        if (st && typeof st.close === 'function') {
          try { st.close(); } catch (e) { SBK.warn('ui.stage: close failed', e && e.message); }
        }
        /* 我方 close 后必须手动把 open_ 置 false 并回调；否则 toggle 状态会反。 */
        open_ = false;
        if (typeof o.onClose === 'function') { try { o.onClose(api, false); } catch (e) {} }
        return api;
      },

      toggle: function (m) { return isVisible() ? api.close() : api.open(m); },
      rebuild: function () { if (dead) return api; built = false; later(build); return api; },
      render: function () { if (dead) return api; later(build); return api; },
      /* destroy 顺序：推进 token → 可见就 close → 退订 → 摘节点；不能留下空白舞台。 */
      destroy: function () {
        if (dead) return null;
        token++;
        var wasOpen = false;
        try { wasOpen = isVisible(); } catch (e) { wasOpen = open_; }
        if (wasOpen && st && typeof st.close === 'function') {

          try { st.close(); } catch (e) { SBK.warn('ui.stage: close during destroy failed', e && e.message); }
          open_ = false;
          if (typeof o.onClose === 'function') { try { o.onClose(api, false); } catch (e) {} }
        }
        SBK.off('stage:close', onPlatformClose);
        if (box && box.parentNode) box.parentNode.removeChild(box);
        box = null; built = false; open_ = false; dead = true;
        return null;
      }
    };

    /* 平台侧关闭已由内核桥接并派发；按实例订阅 SBK.on('stage:close')，不再自建 sdk.on。 */
    function onPlatformClose(payload) {
      if (dead) return;

      token++;
      open_ = false;
      if (typeof o.onClose === 'function') { try { o.onClose(api, true); } catch (e) {} }
    }
    SBK.on('stage:close', onPlatformClose);



    later(function () { if (isVisible()) { open_ = true; build(); } });
    return api;
  }

  /* 合并挂载 SBK.ui，不能整体赋值：会踩掉 hud/snapshot/panel/chrome。 */
  SBK.ui = SBK.ui || {};
  SBK.ui.stage = stage;
  SBK.log('ui-stage ready (stage)');
})(typeof window !== 'undefined' ? window : globalThis);
