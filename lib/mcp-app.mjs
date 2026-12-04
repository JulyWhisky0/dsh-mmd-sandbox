export const WORKBENCH_RESOURCE_URI = 'ui://mmd-sandbox/workbench.html'

export const WORKBENCH_TOOL_META = {
  ui: { resourceUri: WORKBENCH_RESOURCE_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'MMD 工作台' },
      { type: 'global', title: 'MMD 沙盒' }
    ]
  }
}

export function buildResourceMeta(origin) {
  return {
    ui: {
      prefersBorder: false,
      csp: {
        frameDomains: [origin],
        connectDomains: [origin]
      }
    }
  }
}

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Render the self-contained SEP-1865 MCP App HTML shell.
 * It establishes the JSON-RPC 2.0 postMessage handshake with the Antigravity
 * host and embeds the live loopback workbench (/mmd/?embed=antigravity).
 */
export function renderWorkbenchShellHtml({ origin, version = '0.1.4' } = {}) {
  const cleanOrigin = String(origin || '').replace(/\/+$/, '')
  const wbUrl = cleanOrigin + '/mmd/?embed=antigravity'
  const appInfo = { name: 'mmd-sandbox-workbench', version: String(version || '0.1.4') }

  return `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MMD 沙盒工作台</title>
<style>
  :root {
    --shell-bg: #111216;
    --shell-card: #1a1d24;
    --shell-line: rgba(255, 255, 255, 0.12);
    --shell-text: #f2f4f8;
    --shell-muted: #adb6c6;
    --shell-accent: #c084fc;
    --shell-accent-ink: #160c24;
  }
  :root[data-theme="light"] {
    --shell-bg: #f5f7fa;
    --shell-card: #ffffff;
    --shell-line: rgba(15, 23, 42, 0.12);
    --shell-text: #111827;
    --shell-muted: #4b5563;
    --shell-accent: #9333ea;
    --shell-accent-ink: #ffffff;
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--shell-bg);
    color: var(--shell-text);
    font: 14px/1.6 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif;
  }
  #wb {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: var(--shell-bg);
  }
  #shell-overlay {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 20px;
    background: var(--shell-bg);
    z-index: 10;
    transition: opacity 0.18s ease;
  }
  #shell-overlay.hidden {
    display: none;
  }
  .shell-card {
    max-width: 440px;
    width: 100%;
    background: var(--shell-card);
    border: 1px solid var(--shell-line);
    border-radius: 14px;
    padding: 24px;
    text-align: center;
  }
  .shell-spinner {
    display: inline-block;
    width: 24px;
    height: 24px;
    border: 2.5px solid var(--shell-line);
    border-top-color: var(--shell-accent);
    border-radius: 50%;
    animation: spin 0.75s linear infinite;
    margin-bottom: 12px;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .shell-title {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 600;
  }
  .shell-desc {
    margin: 0;
    font-size: 13.5px;
    color: var(--shell-muted);
    word-break: break-all;
  }
  .shell-fallback {
    display: none;
    margin-top: 16px;
    gap: 10px;
    justify-content: center;
    flex-wrap: wrap;
  }
  #shell-overlay.slow .shell-fallback {
    display: flex;
  }
  #shell-overlay.slow .shell-spinner {
    display: none;
  }
  .shell-btn {
    border: 1px solid var(--shell-line);
    background: transparent;
    color: var(--shell-text);
    border-radius: 8px;
    padding: 8px 14px;
    font: inherit;
    font-size: 13.5px;
    cursor: pointer;
  }
  .shell-btn.primary {
    background: var(--shell-accent);
    color: var(--shell-accent-ink);
    border-color: transparent;
    font-weight: 600;
  }
</style>
</head>
<body>
<iframe
  id="wb"
  title="MMD 沙盒工作台"
  src="${escapeHtmlAttr(wbUrl)}"
  allow="autoplay; clipboard-read; clipboard-write; fullscreen"
></iframe>
<div id="shell-overlay" role="status" aria-live="polite">
  <div class="shell-card">
    <div class="shell-spinner" aria-hidden="true"></div>
    <h1 class="shell-title" id="shell-status-title">正在连接 MMD 工作台…</h1>
    <p class="shell-desc" id="shell-status-desc">${escapeHtmlAttr(wbUrl)}</p>
    <div class="shell-fallback">
      <button type="button" class="shell-btn primary" id="shell-open-browser">在浏览器中打开</button>
      <button type="button" class="shell-btn" id="shell-reload">重新加载</button>
    </div>
  </div>
</div>
<script>
(function () {
  var ORIGIN = ${JSON.stringify(cleanOrigin)};
  var WB_URL = ${JSON.stringify(wbUrl)};
  var APP_INFO = ${JSON.stringify(appInfo)};
  var wb = document.getElementById('wb');
  var overlay = document.getElementById('shell-overlay');
  var statusTitle = document.getElementById('shell-status-title');
  var statusDesc = document.getElementById('shell-status-desc');
  var openBtn = document.getElementById('shell-open-browser');
  var reloadBtn = document.getElementById('shell-reload');

  var hasParent = !!(window.parent && window.parent !== window);
  var wbReady = false;
  var nextRpcId = 2;
  var pendingHostRpc = new Map();
  var pendingTheme = null;
  var pendingNav = null;
  var slowTimer = null;

  function applyShellTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    }
  }

  function postToParent(msg) {
    if (!hasParent) return false;
    window.parent.postMessage(msg, '*');
    return true;
  }

  function requestHost(method, params) {
    if (!hasParent) return Promise.reject(new Error('No parent host'));
    var id = nextRpcId++;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        pendingHostRpc.delete(id);
        reject(new Error('Host RPC timeout: ' + method));
      }, 15000);
      pendingHostRpc.set(id, {
        resolve: function (v) { clearTimeout(timer); resolve(v); },
        reject: function (e) { clearTimeout(timer); reject(e); }
      });
      postToParent({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    });
  }

  function flushToWb() {
    if (!wbReady || !wb || !wb.contentWindow) return;
    if (pendingTheme) {
      wb.contentWindow.postMessage({ type: 'mmd-host-theme', theme: pendingTheme }, ORIGIN);
      pendingTheme = null;
    }
    if (pendingNav) {
      wb.contentWindow.postMessage(Object.assign({ type: 'mmd-host-nav' }, pendingNav), ORIGIN);
      pendingNav = null;
    }
  }

  function extractNav(params) {
    if (!params || typeof params !== 'object') return null;
    var src = params.structuredContent || params.arguments || (params.result && params.result.structuredContent) || null;
    if (!src || typeof src !== 'object') return null;
    var root = typeof src.root === 'string' ? src.root.trim() : '';
    var slug = typeof src.slug === 'string' ? src.slug.trim() : '';
    var tab = typeof src.tab === 'string' ? src.tab.trim() : '';
    if (!root && !slug && !tab) return null;
    return { root: root, slug: slug, tab: tab };
  }

  function openExternal(url) {
    var target = url || WB_URL;
    if (hasParent) {
      requestHost('ui/open-link', { url: target }).catch(function () {
        try { window.open(target, '_blank', 'noopener,noreferrer'); } catch (e) {}
      });
    } else {
      try { window.open(target, '_blank', 'noopener,noreferrer'); } catch (e) {}
    }
  }

  function armSlowTimer() {
    clearTimeout(slowTimer);
    if (overlay) {
      overlay.classList.remove('hidden');
      overlay.classList.remove('slow');
    }
    statusTitle.textContent = '正在连接 MMD 工作台…';
    statusDesc.textContent = WB_URL;
    slowTimer = setTimeout(function () {
      if (wbReady || !overlay) return;
      overlay.classList.add('slow');
      statusTitle.textContent = '工作台嵌入加载较慢或被本地限制';
      statusDesc.textContent = '如果侧边栏内未能显示，可直接打开本地工作台地址：' + WB_URL;
    }, 5000);
  }

  openBtn.addEventListener('click', function () {
    openExternal(WB_URL);
  });
  reloadBtn.addEventListener('click', function () {
    wbReady = false;
    armSlowTimer();
    wb.src = WB_URL + '&t=' + Date.now();
  });

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;

    // 1. Messages from inner workbench iframe
    if (event.origin === ORIGIN || (wb && event.source === wb.contentWindow)) {
      if (data.type === 'mmd-wb-ready') {
        wbReady = true;
        clearTimeout(slowTimer);
        if (overlay) overlay.classList.add('hidden');
        flushToWb();
        return;
      }
      if (data.type === 'mmd-open-external') {
        openExternal(typeof data.url === 'string' ? data.url : WB_URL);
        return;
      }
      if (data.type === 'mmd-add-workspace') {
        var reqId = data.reqId;
        var wsPath = typeof data.path === 'string' ? data.path : '';
        requestHost('tools/call', {
          name: 'mmd_add_workspace',
          arguments: { path: wsPath }
        }).then(function (result) {
          var payload = (result && result.structuredContent) || null;
          if (!payload && result && Array.isArray(result.content) && result.content[0] && result.content[0].text) {
            try { payload = JSON.parse(result.content[0].text); } catch (e) {}
          }
          if (result && result.isError) {
            var errMsg = (result.content && result.content[0] && result.content[0].text) || '注册工作区失败';
            wb.contentWindow.postMessage({ type: 'mmd-add-workspace-result', reqId: reqId, ok: false, error: errMsg }, ORIGIN);
            return;
          }
          wb.contentWindow.postMessage({
            type: 'mmd-add-workspace-result',
            reqId: reqId,
            ok: true,
            root: payload && payload.root,
            roots: (payload && payload.roots) || []
          }, ORIGIN);
        }).catch(function (err) {
          if (wb && wb.contentWindow) {
            wb.contentWindow.postMessage({
              type: 'mmd-add-workspace-result',
              reqId: reqId,
              ok: false,
              error: String((err && err.message) || err || '请求失败')
            }, ORIGIN);
          }
        });
        return;
      }
      return;
    }

    // 2. JSON-RPC 2.0 messages from Antigravity host
    if (data.jsonrpc !== '2.0') return;

    // Response to an outbound request
    if (data.id !== undefined && !data.method) {
      if (data.id === 1) {
        if (data.error) return;
        var res = data.result || {};
        var ctx = res.hostContext || {};
        if (ctx.theme) {
          applyShellTheme(ctx.theme);
          pendingTheme = ctx.theme;
          flushToWb();
        }
        postToParent({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
        if (ctx.displayMode === 'inline') {
          postToParent({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 720 } });
        }
        return;
      }
      var pending = pendingHostRpc.get(data.id);
      if (pending) {
        pendingHostRpc.delete(data.id);
        if (data.error) pending.reject(new Error(data.error.message || 'Host RPC error'));
        else pending.resolve(data.result);
      }
      return;
    }

    // Request from host (e.g. ping)
    if (data.method === 'ping' && data.id !== undefined) {
      postToParent({ jsonrpc: '2.0', id: data.id, result: {} });
      return;
    }

    // Notifications from host
    if (data.method === 'ui/notifications/host-context-changed') {
      var nextTheme = data.params && data.params.theme;
      if (nextTheme) {
        applyShellTheme(nextTheme);
        pendingTheme = nextTheme;
        flushToWb();
      }
      return;
    }

    if (data.method === 'ui/notifications/tool-input' || data.method === 'ui/notifications/tool-result') {
      var nav = extractNav(data.params);
      if (nav) {
        pendingNav = nav;
        flushToWb();
      }
      return;
    }
  });

  armSlowTimer();
  if (hasParent) {
    postToParent({
      jsonrpc: '2.0',
      id: 1,
      method: 'ui/initialize',
      params: {
        appInfo: APP_INFO,
        appCapabilities: {},
        protocolVersion: '2026-01-26'
      }
    });
  }
})();
</script>
</body>
</html>
`
}
