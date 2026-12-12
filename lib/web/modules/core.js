// Shared workbench state, DOM helpers, API client, modal & status utilities.
export const app = {};

const $ = (sel, root = document) => root.querySelector(sel);
const state = {
  root: null, roots: [], artwork: null, artworkGroups: [],
  projects: [], summary: null, slug: null, tab: 'overview', token: 0,
  dirty: false, saveAction: null, buildReport: null, checkReport: null,
  buildError: null, checkError: null, previewUrl: null, previewError: null,
  pending: { build: false, check: false, preview: false },
  viewSeq: 0, projectError: null, projectsLoading: false, projectsError: null,
  rootsLoading: false, rootError: null, rootSwitching: false,
  previewToken: 0, previewOpen: false, previewViewport: 'desktop', previewReturnFocus: null,
  modalReturnFocus: null, fileToken: 0,
  wb: null, wbEntries: null, wbKey: null, wbDirty: false, wbQuery: '', wbFilter: 'all', wbAdvOpen: false,
  contentSchema: null, contentData: null, contentSummary: null,
  contentSection: 'records', contentCollection: null, contentRecordId: null,
  contentSingleton: null, contentQuery: '', dragRecordId: null,
  schemaTab: 'types', schemaTypeSel: null, schemaCollectionSel: null, schemaSingletonSel: null,
  contentView: null, contentViewText: null, contentViewDirty: false,
  files: null, tree: null, filesWhitelistOnly: false, filesCollapsedDirs: new Set(),
  filePath: null, fileText: null, fileDirty: false,
  rules: null, ruleName: null, ruleText: null, ruleMeta: null, ruleDirty: false, ruleQuery: '', ruleFilter: 'all',
  publish: null, publishCatalog: null, publishValidation: null, publishMetrics: null, publishSheet: '', publishDirty: false, coverStamp: 0,
  assetSection: 'items', assetTypeFilter: 'all', assetTagFilter: '', assetQuery: '', assetView: 'grid', assetAddExpanded: false,
  personaWide: false,
  projectFilter: '',
  theme: 'dark'
};

function storageGet(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try { window.localStorage.setItem(key, String(value)); } catch {}
}
function storageRemove(key) {
  try { window.localStorage.removeItem(key); } catch {}
}
const EMBED = new URLSearchParams(location.search).get('embed') || 'standalone';
// 工作台可能是 dsh-app:// 外壳里的第三方 iframe，SameSite=Strict Cookie 不会
// 随子资源/API 发送；服务端把同一 token 注入到这里，API 用请求头，iframe 与
// 下载用查询参数。
const AUTH_TOKEN = (typeof window !== 'undefined' && window.__MMD_TOKEN__) || '';
document.body.dataset.embed = EMBED;
const TEXT_RE = /\.(txt|json|js|mjs|cjs|css|md|html|htm|yml|yaml|xml|py|ts|tsx|jsx|svg|csv|ini|toml|log)$/i;
// 与服务端 lib/engine/whitelist.mjs 保持一致；优先使用服务端下发的 summary.writeWhitelist。
const WHITELIST_RE = /^(src[\\/](persona\.txt|beginning\.txt|worldbook\.json|publish\.json|content\.json|content\.schema\.json|sbk\.config\.json|artwork\.json)|src[\\/]presets[\\/].+\.json|src[\\/]rules[\\/].+\.(js|css|html|txt)|src[\\/]tests[\\/].+\.json|src[\\/](views|content\.views)[\\/].+\.(mjs|js|txt|html|css))$/;
function isWritableFile(rel) {
  const normalized = String(rel || '').replace(/\\/g, '/');
  const wl = state.summary && state.summary.writeWhitelist;
  if (wl && Array.isArray(wl.staticFiles) && Array.isArray(wl.patterns)) {
    if (wl.staticFiles.includes(normalized)) return true;
    for (const pat of wl.patterns) {
      try { if (new RegExp(pat).test(normalized)) return true; } catch {}
    }
    return false;
  }
  return WHITELIST_RE.test(normalized);
}

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'disabled') el.disabled = !!v;
    else if (k === 'selected') el.selected = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
function frag(...children) { const f = document.createDocumentFragment(); append(f, children); return f; }
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
function captureScroll(root = $('#view')) {
  if (!root) return null;
  const regions = new Map();
  for (const el of root.querySelectorAll('[data-scroll-key]')) {
    const key = el.dataset.scrollKey;
    if (key) regions.set(key, { top: el.scrollTop, left: el.scrollLeft });
  }
  return { top: root.scrollTop, left: root.scrollLeft, regions };
}
function restoreScroll(snap, root = $('#view')) {
  if (!snap || !root) return;
  for (const el of root.querySelectorAll('[data-scroll-key]')) {
    const pos = snap.regions.get(el.dataset.scrollKey);
    if (pos) { el.scrollTop = pos.top; el.scrollLeft = pos.left; }
  }
  root.scrollTop = snap.top;
  root.scrollLeft = snap.left;
}
function bytes(n) {
  if (n === null || n === undefined) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
function fmtTime(iso) {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch { return iso; }
}
function ruleCountText(counts) {
  if (!counts || typeof counts.total !== 'number') return '';
  return '规则 ' + counts.total + '（项目 ' + counts.project + ' / SBK 运行时 ' + counts.runtime + '）';
}
function toast(message, bad = false) {
  const el = $('#toast');
  if (!el) return;
  el.setAttribute('aria-live', bad ? 'assertive' : 'polite');
  el.textContent = message;
  el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = 'toast'; }, bad ? 4200 : 2600);
}
function readErrorText(e) {
  const text = errorText(e);
  if (e && (e.status === 401 || e.code === 'token_invalid')) {
    return text + '\n工作台会话可能已失效，请从 /mmd/ 入口重新打开页面。';
  }
  return text;
}
function anyPending() {
  return !!(state.pending.build || state.pending.check || state.pending.preview);
}
function setPending(kind, on) {
  if (!Object.prototype.hasOwnProperty.call(state.pending, kind)) return;
  state.pending[kind] = !!on;
  app.updateStatus();
  syncActionButtons();
  if ((kind === 'build' || kind === 'check') && state.tab === 'overview' && state.summary) app.renderTab();
}
function syncActionButtons() {
  const labels = { build: '构建中…', check: '检查中…', preview: '读取预览…' };
  for (const btn of document.querySelectorAll('[data-action]')) {
    const action = btn.dataset.action;
    if (!labels[action]) continue;
    if (!btn.dataset.idleText) btn.dataset.idleText = btn.textContent.trim();
    const pending = !!state.pending[action];
    btn.disabled = !state.summary || state.rootSwitching || anyPending();
    btn.textContent = pending ? labels[action] : btn.dataset.idleText;
    btn.classList.toggle('is-busy', pending);
    if (pending) btn.setAttribute('aria-busy', 'true');
    else btn.removeAttribute('aria-busy');
  }
  const open = $('#pv-open');
  const keep = $('#pv-keep');
  if (keep) keep.disabled = !state.previewUrl || !!state.pending.preview;
  if (open) {
    open.disabled = !state.previewUrl || !!state.pending.preview;
    open.title = state.previewUrl ? '在新窗口打开预览' : '还没有可打开的预览';
  }
}
function pendingLine(text) {
  return h('div', { class: 'pending-line' }, h('span', { class: 'loading', 'aria-hidden': 'true' }), text);
}
function setViewBusy(on) {
  const view = $('#view');
  if (!view) return;
  view.setAttribute('aria-busy', on ? 'true' : 'false');
  view.classList.toggle('is-busy', !!on);
}
function beginViewWork() {
  const seq = ++state.viewSeq;
  setViewBusy(true);
  return seq;
}
function viewWorkCurrent(seq) { return seq === state.viewSeq; }
function endViewWork(seq) { if (seq === state.viewSeq) setViewBusy(false); }
function viewActions(actions) {
  const row = h('div', { class: 'view-actions' });
  for (const action of actions || []) {
    if (!action) continue;
    row.appendChild(h('button', { class: (action.class || 'small') + '', type: 'button', onclick: action.onClick }, action.label));
  }
  return row;
}
function viewState(kind, title, message, actions = []) {
  const view = clear($('#view'));
  const loading = kind === 'loading';
  setViewBusy(loading);
  const cls = kind === 'error' ? 'bad' : kind;
  const box = h('div', { class: 'view-state ' + cls, role: kind === 'error' ? 'alert' : 'status' });
  if (loading) {
    box.appendChild(h('div', {}, h('span', { class: 'loading', 'aria-hidden': 'true' }), title));
    if (message) box.appendChild(h('div', { class: 'hint', style: { marginTop: '8px', textAlign: 'center' } }, message));
  } else {
    box.appendChild(h('h2', {}, title));
    if (message) {
      if (typeof message === 'string' && message.includes('\n')) box.appendChild(h('div', { class: 'terminal' }, message));
      else box.appendChild(h('p', { class: 'hint' }, String(message)));
    }
    if (actions.length) box.appendChild(viewActions(actions));
  }
  view.appendChild(box);
  view.scrollTop = 0;
  return box;
}
function projectErrorView() {
  const slug = state.slug;
  viewState('error', '读取项目失败', state.projectError || '项目读取失败。', [
    { label: '重试', class: 'primary small', onClick: () => app.selectProject(slug, { force: true }) },
    { label: '刷新项目列表', class: 'ghost small', onClick: () => app.loadProjects(false) }
  ]);
}
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => !el.hasAttribute('hidden') && (el.offsetParent !== null || el === document.activeElement));
}
function activeDialog() {
  const modal = $('#modal');
  if (modal && !modal.classList.contains('hidden')) return modal;
  const preview = $('#preview-overlay');
  if (preview && !preview.classList.contains('hidden')) return preview;
  return null;
}
function trapDialogFocus(event) {
  if (event.key !== 'Tab') return;
  const root = activeDialog();
  if (!root) return;
  const list = focusables(root);
  if (!list.length) { event.preventDefault(); return; }
  const first = list[0];
  const last = list[list.length - 1];
  if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}
function syncDirtyIndicator() {
  for (const b of document.querySelectorAll('#tabs button')) {
    b.classList.toggle('is-dirty', !!state.dirty && b.dataset.tab === state.tab);
  }
}
function markDirty(on = true) {
  state.dirty = !!on;
  syncDirtyIndicator();
}
function guardDirty() {
  if (!state.dirty) return true;
  return window.confirm('当前有未保存的改动，仍要离开吗？');
}
async function api(url, opts = {}) {
  const { rootless, ...rest } = opts;
  let target = url;
  if (!rootless && state.root && url.startsWith('/mmd/api/')) target += (url.includes('?') ? '&' : '?') + 'root=' + encodeURIComponent(state.root);
  // 工作台 token 由服务端注入；API 用 x-mmd-token，避免第三方 iframe 里
  // SameSite=Strict Cookie 不发送。no-store 避免把一次构建/预览的失败状态
  // 缓存成旧结果。
  const init = { ...rest, credentials: 'same-origin', cache: 'no-store', headers: { ...(rest.headers || {}) } };
  if (AUTH_TOKEN) init.headers['x-mmd-token'] = AUTH_TOKEN;
  if (init.body && typeof init.body !== 'string') { init.body = JSON.stringify(init.body); init.headers['content-type'] = 'application/json'; }
  const res = await fetch(target, init);
  let data = null;
  try { data = await res.json(); } catch { data = { error: 'HTTP ' + res.status }; }
  if (!res.ok || (data && data.error)) {
    const err = new Error((data && data.error) || ('HTTP ' + res.status));
    err.status = res.status;
    err.code = data && data.code;
    err.problems = Array.isArray(data && data.problems) ? data.problems : [];
    err.data = data;
    throw err;
  }
  return data;
}
function errorText(e) {
  const base = (e && e.message) || String(e);
  const problems = (e && Array.isArray(e.problems)) ? e.problems.filter((p) => p && p.level !== 'ok') : [];
  if (!problems.length) return base;
  return [base].concat(problems.slice(0, 20).map((p) => '· ' + (p.message || p.code || ''))).join('\n');
}
function tabForProblem(p) {
  if (!p) return null;
  const code = String(p.code || '');
  const origin = String(p.origin || '');
  if (origin === 'publish' || code.startsWith('publish-')) return 'publish';
  if (origin === 'rules' || code.startsWith('rule-') || code.startsWith('host-css-')) return 'rules';
  if (origin === 'assets' || code.startsWith('asset-')) return 'assets';
  if (origin === 'content' || origin === 'schema' || code.startsWith('content-')) return (state.summary && state.summary.content) ? 'content' : null;
  if (code.includes('worldbook') || String(p.message || '').includes('世界书')) return 'worldbook';
  if (code.includes('beginning') || String(p.message || '').includes('开场白')) return 'beginning';
  if (code.includes('persona') || String(p.message || '').includes('人设')) return 'persona';
  return null;
}
function problemRows(problems, max = 20) {
  const rows = (problems || []).filter((p) => p && p.level !== 'ok');
  const host = h('div', { class: 'problem-list', style: { marginTop: '8px' } });
  for (const p of rows.slice(0, max)) {
    const targetTab = tabForProblem(p);
    const jump = targetTab && targetTab !== state.tab && typeof app.switchTab === 'function'
      ? () => {
        if (targetTab === 'rules' && p.rule) state.ruleName = p.rule;
        app.switchTab(targetTab);
      }
      : null;
    host.appendChild(h('div', {
      class: 'check-row' + (jump ? ' clickable' : ''),
      title: jump ? '点击跳转到对应页签修复' : '',
      onclick: jump
    },
      h('span', { class: 'dot ' + (p.level === 'error' ? 'error' : 'warn') }),
      h('div', { style: { flex: '1', minWidth: '0' } },
        h('span', { class: 'cm' }, p.message || String(p)),
        h('span', { class: 'cc' }, [p.code, p.rule].filter(Boolean).join(' · '))
      ),
      jump ? h('span', { class: 'jump-pill' }, '去修复 →') : null
    ));
  }
  if (rows.length > max) host.appendChild(h('div', { class: 'hint' }, '还有 ' + (rows.length - max) + ' 条未显示'));
  return host;
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.disabled = true;
    btn.textContent = label || '处理中…';
  } else {
    btn.disabled = false;
    btn.textContent = btn.dataset.label || btn.textContent;
  }
}
function infoTip(text) {
  return h('button', {
    type: 'button',
    class: 'info-tip',
    title: text,
    'aria-label': text,
    onclick: () => toast(text)
  }, '?');
}
function showError(title, message) {
  openModal(frag(h('h2', {}, title), h('div', { class: 'terminal', style: { maxHeight: '52vh' } }, message)));
}
function openModal(node, label) {
  state.modalReturnFocus = document.activeElement;
  const body = clear($('#modal-body'));
  body.appendChild(node);
  const modal = $('#modal');
  const title = body.querySelector('h2');
  modal.setAttribute('aria-label', label || (title && title.textContent.trim()) || '对话框');
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  const box = modal.querySelector('.modal-box');
  if (box) box.scrollTop = 0;
  setTimeout(() => {
    if (modal.classList.contains('hidden')) return;
    const target = focusables(body)[0] || $('#modal-close') || modal;
    if (target && target.focus) target.focus();
  }, 20);
}
function closeModal() {
  const modal = $('#modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
  clear($('#modal-body'));
  const back = state.modalReturnFocus;
  state.modalReturnFocus = null;
  if (back && typeof back.focus === 'function' && document.contains(back)) {
    setTimeout(() => { try { back.focus({ preventScroll: true }); } catch { back.focus(); } }, 0);
  }
}


export {
  $, state, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, storageGet, storageSet, storageRemove, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, syncDirtyIndicator, guardDirty, api, errorText, tabForProblem, problemRows, busy, infoTip, showError, openModal, closeModal
};
