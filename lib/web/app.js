(() => {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const state = {
    root: null, roots: [], artwork: null, artworkGroups: [],
    projects: [], summary: null, slug: null, tab: 'overview', token: 0,
    dirty: false, saveAction: null, buildReport: null, checkReport: null,
    buildError: null, checkError: null, previewUrl: null, previewError: null,
    pending: { build: false, check: false, preview: false },
    viewSeq: 0, projectError: null, projectsLoading: false, projectsError: null,
    rootsLoading: false, rootError: null, rootSwitching: false,
    previewToken: 0, previewOpen: false, previewReturnFocus: null,
    modalReturnFocus: null, fileToken: 0,
    wb: null, wbEntries: null, wbKey: null, wbDirty: false, wbQuery: '',
    contentSchema: null, contentData: null, contentSummary: null,
    contentSection: 'records', contentCollection: null, contentRecordId: null,
    contentSingleton: null, contentQuery: '', dragRecordId: null,
    schemaTab: 'types', schemaTypeSel: null, schemaCollectionSel: null, schemaSingletonSel: null,
    contentView: null, contentViewText: null, contentViewDirty: false,
    files: null, tree: null,
    filePath: null, fileText: null, fileDirty: false,
    rules: null, ruleName: null, ruleText: null, ruleMeta: null, ruleDirty: false,
    publish: null, publishCatalog: null, publishValidation: null, publishMetrics: null, publishSheet: '', publishDirty: false, coverStamp: 0,
    assetSection: 'items', assetTypeFilter: 'all', assetTagFilter: '', assetQuery: '', assetView: 'grid'
  };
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
    updateStatus();
    syncActionButtons();
    if ((kind === 'build' || kind === 'check') && state.tab === 'overview' && state.summary) renderTab();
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
      { label: '重试', class: 'primary small', onClick: () => selectProject(slug, { force: true }) },
      { label: '刷新项目列表', class: 'ghost small', onClick: () => loadProjects(false) }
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
  function markDirty() { state.dirty = true; }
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
  function problemRows(problems, max = 20) {
    const rows = (problems || []).filter((p) => p && p.level !== 'ok');
    const host = h('div', { class: 'problem-list', style: { marginTop: '8px' } });
    for (const p of rows.slice(0, max)) {
      host.appendChild(h('div', { class: 'check-row' },
        h('span', { class: 'dot ' + (p.level === 'error' ? 'error' : 'warn') }),
        h('div', {}, h('span', { class: 'cm' }, p.message || String(p)), h('span', { class: 'cc' }, [p.code, p.rule].filter(Boolean).join(' · ')))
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
  function showError(title, message) {
    openModal(frag(h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, title), h('div', { class: 'terminal', style: { maxHeight: '52vh' } }, message)));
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
    if (back && typeof back.focus === 'function' && document.contains(back)) setTimeout(() => back.focus(), 0);
  }

  // ---------- shell ----------
  function setAccent(color) {
    if (!color) return;
    document.documentElement.style.setProperty('--accent', color);
  }
  function renderRail() {
    const host = clear($('#projects'));
    if (!host) return;
    const count = $('#project-count');
    if (count) count.textContent = state.projectsLoading ? '…' : (state.projects.length ? String(state.projects.length) : '');
    host.setAttribute('aria-busy', state.projectsLoading ? 'true' : 'false');
    if (state.projectsError) {
      const row = h('div', { class: 'rail-error' }, state.projectsError);
      row.appendChild(h('button', { class: 'small ghost', type: 'button', onclick: () => loadProjects(false) }, '重试'));
      host.appendChild(row);
    }
    if (state.projectsLoading && !state.projects.length) {
      host.appendChild(h('div', { class: 'hint', style: { padding: '4px 8px' } }, h('span', { class: 'loading', 'aria-hidden': 'true' }), '正在读取项目…'));
      return;
    }
    if (!state.projects.length) {
      if (!state.projectsError) host.appendChild(h('div', { class: 'hint', style: { padding: '4px 8px' } }, 'projects/ 下没有项目。检查工作区路径后刷新列表。'));
      return;
    }
    for (const p of state.projects) {
      const active = p.slug === state.slug;
      host.appendChild(h('button', {
        class: 'project' + (active ? ' active' : ''),
        type: 'button',
        'aria-current': active ? 'true' : null,
        title: [p.name || p.slug, p.summary, p.built ? '已构建' : '未构建'].filter(Boolean).join(' · '),
        onclick: () => selectProject(p.slug)
      },
        h('div', { class: 'pn' },
          h('span', { class: 'dot', style: { background: p.built ? 'var(--ok)' : 'var(--dim)' }, title: p.built ? '已构建' : '未构建' }),
          h('span', {}, p.name || p.slug),
          h('span', { class: 'pv' }, p.version || '')
        ),
        h('div', { class: 'ps' }, p.summary || p.slug)
      ));
    }
  }
  function renderHeader() {
    const s = state.summary;
    setAccent(s && s.accent);
    $('#crumb-slug').textContent = state.slug || '—';
    let title = 'MMD 沙盒工作台';
    let subtitle = '选择左侧项目开始。';
    if (s) {
      title = s.name || s.slug;
      subtitle = [s.version, s.status, s.summary].filter(Boolean).join(' · ');
    } else if (state.slug) {
      const known = (state.projects || []).find((p) => p.slug === state.slug);
      title = (known && known.name) || state.slug;
      subtitle = state.projectError ? '读取失败，可重试或刷新列表。' : '正在读取项目…';
    } else if (state.rootSwitching) {
      subtitle = '正在切换工作区…';
    }
    $('#title').textContent = title;
    $('#subtitle').textContent = subtitle;
    document.title = (s ? (s.name || s.slug) + ' · ' : '') + 'MMD 沙盒工作台';
    updateStatus();
    syncActionButtons();
  }
  function updateStatus() {
    const el = $('#status');
    if (!el) return;
    el.removeAttribute('title');
    if (state.rootSwitching) { el.className = 'pill warn'; el.textContent = '切换工作区…'; return; }
    if (state.pending.build) { el.className = 'pill warn'; el.textContent = '构建中…'; el.title = '正在构建，完成后会刷新状态'; return; }
    if (state.pending.check) { el.className = 'pill warn'; el.textContent = '检查中…'; el.title = '正在运行静态检查'; return; }
    if (state.pending.preview) { el.className = 'pill warn'; el.textContent = '预览中…'; el.title = '正在生成沙盒预览'; return; }
    if (!state.summary) {
      if (state.projectError) { el.className = 'pill bad'; el.textContent = '读取失败'; el.title = state.projectError; return; }
      if (state.rootError) { el.className = 'pill bad'; el.textContent = '工作区读取失败'; el.title = state.rootError; return; }
      if (state.projectsError) { el.className = 'pill bad'; el.textContent = '项目列表失败'; el.title = state.projectsError; return; }
      el.className = 'pill muted';
      el.textContent = state.projectsLoading ? '读取中…' : '未选择';
      return;
    }
    // 构建失败优先于检查结果：失败构建会恢复旧 regex，不能让上一次「检查通过」
    // 把失败状态盖掉。请求本身失败（网络 / 500）时 buildReport 还是旧的，
    // 也必须让顶部状态显示这次构建失败，而不是继续显示「已构建」。
    if (state.buildError) { el.className = 'pill bad'; el.textContent = '构建失败'; el.title = state.buildError; return; }
    if (state.buildReport && state.buildReport.ok === false) {
      const problem = (state.buildReport.problems || []).find((p) => p && p.level !== 'ok');
      el.className = 'pill bad';
      el.textContent = '构建失败';
      el.title = state.buildError || (problem && problem.message) || '最近一次构建失败';
      return;
    }
    if (state.checkError) { el.className = 'pill bad'; el.textContent = '检查失败'; el.title = state.checkError; return; }
    if (state.checkReport) {
      if (state.checkReport.errors) { el.className = 'pill bad'; el.textContent = state.checkReport.errors + ' 项错误'; el.title = '静态检查未通过'; return; }
      if (state.checkReport.warnings) { el.className = 'pill warn'; el.textContent = '通过 · ' + state.checkReport.warnings + ' 警告'; el.title = '静态检查通过，但有警告'; return; }
      el.className = 'pill ok'; el.textContent = '检查通过'; el.title = '静态检查通过'; return;
    }
    el.className = 'pill ' + (state.summary.built ? 'ok' : 'muted');
    el.textContent = state.summary.built ? '已构建' : '未构建';
    el.title = state.summary.built ? '已有构建产物' : '还没有构建产物';
  }
  function renderTabs() {
    const contentBtn = $('#tab-content');
    const showContent = !!(state.summary && state.summary.content);
    if (contentBtn) {
      contentBtn.style.display = showContent ? '' : 'none';
      contentBtn.setAttribute('aria-hidden', showContent ? 'false' : 'true');
    }
    for (const b of document.querySelectorAll('#tabs button')) {
      const active = b.dataset.tab === state.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
      b.tabIndex = active ? 0 : -1;
    }
    const view = $('#view');
    if (view) view.setAttribute('aria-labelledby', 'tab-' + state.tab);
    const activeTab = document.querySelector('#tabs button.active');
    const tabs = $('#tabs');
    if (activeTab && tabs) {
      const rect = activeTab.getBoundingClientRect();
      const hostRect = tabs.getBoundingClientRect();
      if (rect.left < hostRect.left || rect.right > hostRect.right) {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'center' });
      }
    }
  }
  function switchTab(tab, force = false) {
    if (!force && tab === state.tab) { renderTabs(); return; }
    if (!force && !guardDirty()) return;
    state.tab = tab;
    state.dirty = false;
    state.viewSeq += 1;
    setViewBusy(false);
    renderTabs();
    renderTab();
    const view = $('#view');
    if (view) view.scrollTop = 0;
  }
  async function selectProject(slug, opts = {}) {
    if (anyPending()) { toast('正在构建 / 检查 / 预览，完成后再切换项目', true); return; }
    if (!opts.force && slug !== state.slug && !guardDirty()) return;
    const token = ++state.token;
    state.slug = slug;
    localStorage.setItem('mmd.workbench.slug', slug);
    state.summary = null; state.buildReport = null; state.checkReport = null; state.buildError = null; state.checkError = null;
    state.projectError = null;
    state.previewUrl = null; state.previewError = null; state.artwork = null; state.artworkGroups = []; state.wb = null; state.wbEntries = null; state.wbKey = null; state.wbDirty = false;
    try { hidePreview() } catch {}
    state.contentSchema = null; state.contentData = null; state.contentSummary = null;
    state.contentSection = 'records'; state.contentCollection = null; state.contentRecordId = null;
    state.contentSingleton = null; state.contentQuery = ''; state.dragRecordId = null;
    state.schemaTab = 'types'; state.schemaTypeSel = null; state.schemaCollectionSel = null; state.schemaSingletonSel = null;
    state.contentView = null; state.contentViewText = null; state.contentViewDirty = false;
    state.files = null; state.tree = null; state.filePath = null; state.fileText = null; state.fileDirty = false;
    state.rules = null; state.ruleName = null; state.ruleText = null; state.ruleMeta = null; state.ruleDirty = false;
    state.publish = null; state.publishCatalog = null; state.publishValidation = null; state.publishMetrics = null; state.publishSheet = ''; state.publishDirty = false; state.coverStamp = 0;
    state.assetSection = 'items'; state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
    state.dirty = false;
    state.viewSeq += 1;
    renderRail();
    renderHeader();
    renderTabs();
    viewState('loading', '正在读取项目…', slug);
    try {
      const s = await api('/mmd/api/project/' + encodeURIComponent(slug));
      if (token !== state.token) return;
      state.summary = s;
      state.projectError = null;
      if (state.tab === 'content' && !s.content) state.tab = 'overview';
      renderHeader(); renderTabs();
      await loadBuildReport();
      if (token !== state.token) return;
      renderTab();
      const view = $('#view');
      if (view) view.scrollTop = 0;
      loadProjects(true);
    } catch (e) {
      if (token !== state.token) return;
      state.projectError = readErrorText(e);
      renderHeader();
      setViewBusy(false);
      projectErrorView();
      toast('读取项目失败', true);
    }
  }
  function shortRoot(p) {
    if (!p) return '—';
    const parts = String(p).split(/[\\/]+/).filter(Boolean);
    return parts.slice(-2).join('/') || p;
  }
  function rootLabel(p) {
    if (!p) return '—';
    const parts = String(p).split(/[\\/]+/).filter(Boolean);
    const short = parts.slice(-2).join('/') || p;
    const duplicate = state.roots.filter((item) => shortRoot(item) === short).length > 1;
    return duplicate ? (parts.slice(-3).join('/') || p) : short;
  }
  function syncRootControls() {
    const sel = $('#root-select');
    if (sel) sel.disabled = state.rootSwitching || state.rootsLoading;
    const go = $('#root-go');
    if (go) go.disabled = state.rootSwitching;
    const current = $('#root-current');
    if (current) {
      current.textContent = state.root || '未选择工作区';
      current.title = state.root || '';
    }
  }
  function renderRootSelect() {
    const sel = document.getElementById('root-select');
    if (!sel) return;
    clear(sel);
    if (state.rootsLoading) sel.appendChild(h('option', { value: '' }, '正在读取工作区…'));
    else if (!state.roots.length) sel.appendChild(h('option', { value: '' }, '没有可用工作区'));
    for (const r of state.roots) sel.appendChild(h('option', { value: r, selected: r === state.root, title: r }, rootLabel(r)));
    if (state.root && state.roots.includes(state.root)) sel.value = state.root;
    sel.title = state.root || '';
    syncRootControls();
  }
  async function loadRoots() {
    state.rootsLoading = true;
    state.rootError = null;
    renderRootSelect();
    updateStatus();
    try {
      const data = await api('/mmd/api/roots', { rootless: true });
      state.roots = data.roots || [];
      const saved = localStorage.getItem('mmd.workbench.root');
      state.root = state.roots.includes(saved) ? saved : (data.default || state.roots[0] || null);
      state.rootsLoading = false;
      renderRootSelect();
      return true;
    } catch (e) {
      state.rootsLoading = false;
      state.rootError = readErrorText(e);
      renderRootSelect();
      updateStatus();
      toast('读取工作区失败', true);
      return false;
    }
  }

  async function loadProjects(silent = false) {
    const token = state.token;
    const root = state.root;
    state.projectsLoading = true;
    state.projectsError = null;
    renderRail();
    updateStatus();
    try {
      const data = await api('/mmd/api/projects');
      if (token !== state.token || root !== state.root) return false;
      state.projects = data.projects || [];
      state.projectsLoading = false;
      renderRail();
      if (!state.slug && state.projects.length) {
        const saved = localStorage.getItem('mmd.workbench.slug');
        const pick = state.projects.some((p) => p.slug === saved) ? saved : state.projects[0].slug;
        await selectProject(pick, { force: true });
      } else if (state.slug && !state.projects.some((p) => p.slug === state.slug)) {
        if (state.projects.length) {
          await selectProject(state.projects[0].slug, { force: true });
        } else {
          state.summary = null; state.slug = null; state.projectError = null;
          renderHeader(); renderTabs();
          viewState('empty', '还没有项目', '当前工作区的 projects/ 下没有项目。检查工作区路径，或新建项目后刷新列表。', [
            { label: '刷新列表', class: 'primary small', onClick: () => loadProjects(false) }
          ]);
        }
      } else if (!state.projects.length) {
        state.summary = null; state.slug = null; state.projectError = null;
        renderHeader(); renderTabs();
        viewState('empty', '还没有项目', '当前工作区的 projects/ 下没有项目。检查工作区路径，或新建项目后刷新列表。', [
          { label: '刷新列表', class: 'primary small', onClick: () => loadProjects(false) }
        ]);
      }
      return true;
    } catch (e) {
      if (token !== state.token || root !== state.root) return false;
      state.projectsLoading = false;
      state.projectsError = readErrorText(e);
      renderRail();
      updateStatus();
      if (!silent) toast('读取项目列表失败', true);
      if (!state.summary) {
        renderHeader();
        viewState('error', '读取项目列表失败', state.projectsError, [
          { label: '重试', class: 'primary small', onClick: () => loadProjects(false) },
          { label: '重新读取工作区', class: 'ghost small', onClick: () => boot() }
        ]);
      }
      return false;
    }
  }
  async function boot() {
    state.projectsLoading = true;
    state.projectsError = null;
    state.rootError = null;
    state.projectError = null;
    renderRail();
    updateStatus();
    viewState('loading', '正在准备工作台…');
    const rootsOk = await loadRoots();
    if (!rootsOk) {
      state.projectsLoading = false;
      renderRail();
      updateStatus();
      viewState('error', '读取工作区失败', state.rootError || '无法获取工作区列表。', [
        { label: '重试', class: 'primary small', onClick: () => boot() }
      ]);
      return;
    }
    await loadProjects(false);
  }
  async function loadBuildReport() {
    state.buildReport = null;
    try {
      const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent('.mmd/build.json'));
      state.buildReport = JSON.parse(f.content);
    } catch {}
  }

  // ---------- overview ----------
  function renderTab() {
    state.saveAction = null;
    state.viewSeq += 1;
    setViewBusy(false);
    if (!state.summary) {
      if (state.projectError) { projectErrorView(); return; }
      if (state.projectsError) {
        viewState('error', '读取项目列表失败', state.projectsError, [
          { label: '重试', class: 'primary small', onClick: () => loadProjects(false) },
          { label: '重新读取工作区', class: 'ghost small', onClick: () => boot() }
        ]);
        return;
      }
      if (state.rootSwitching) { viewState('loading', '正在切换工作区…'); return; }
      viewState('empty', '选择一个项目', '从左侧选择项目，或检查工作区路径后刷新列表。', [
        { label: '刷新项目列表', class: 'small', onClick: () => loadProjects(false) }
      ]);
      return;
    }
    const map = { overview: renderOverview, publish: renderPublishTab, persona: () => renderTextEditor('persona'), beginning: () => renderTextEditor('beginning'), worldbook: renderWorldbookTab, content: renderContentTab, rules: renderRulesTab, files: renderFilesTab, assets: renderAssetsTab };
    (map[state.tab] || renderOverview)();
    syncActionButtons();
  }
  function renderOverview() {
    const s = state.summary;
    const view = clear($('#view'));
    const content = s.content;
    const pub = s.publish || {};
    const pubParts = Array.isArray(pub.partitions) ? pub.partitions : [];
    const tags = [
      h('span', { class: 'tag accent' }, s.codename || s.slug),
      h('span', { class: 'tag' }, s.version || '未标版本'),
      h('span', { class: 'tag' }, s.status || '未标状态'),
      h('span', { class: 'tag' }, s.built ? '已有构建产物' : '尚未构建'),
      h('span', { class: 'tag' }, pubParts.includes('SFW') ? 'SFW 模式可见' : 'NSFW 默认'),
      pubParts.length ? h('span', { class: 'tag' }, pubParts.length + ' 个分区') : null
    ];
    view.appendChild(h('div', { class: 'card hero' },
      h('div', { class: 'hero-row' },
        h('div', { class: 'hero-main' },
          h('div', { class: 'hero-title' }, (pub.title && pub.title.trim()) || s.name || s.slug),
          h('p', { class: 'hero-desc' }, (pub.intro && pub.intro.trim()) || s.summary || '还没有写项目简介。'),
          h('div', { class: 'hero-meta' }, tags)
        ),
        h('button', { class: 'small ghost', type: 'button', onclick: () => switchTab('publish') }, '编辑发布信息')
      ),
      h('div', { class: 'stats' },
        stat(s.worldbook.count, '世界书条目', 'worldbook.json'),
        stat(s.config.rules, '场景规则', 'sceneRules'),
        stat(content ? content.records : '—', content ? '内容记录' : '无内容库', content ? (content.collections.length + ' 集合 / ' + content.singletons.length + ' 单例') : 'persona + worldbook'),
        stat(s.built ? 'OK' : '—', '构建状态', s.built ? 'regex.json 已生成' : '点右上角构建')
      )
    ));

    const grid = h('div', { class: 'grid g2', style: { marginTop: '14px' } });
    grid.appendChild(buildCard());
    grid.appendChild(checkCard());
    view.appendChild(grid);
    view.appendChild(artifactsCard());

    const previewCard = h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'row' },
        h('h3', { style: { margin: '0' } }, '沙盒预览'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, 'sandbox 隔离预览'),
        h('button', { class: 'small accent', type: 'button', 'data-action': 'preview', onclick: (e) => doPreview(e.currentTarget) }, '生成 / 刷新预览')
      )
    );
    if (state.previewUrl) {
      previewCard.appendChild(h('div', { style: { marginTop: '12px' } },
        h('iframe', { class: 'preview-frame', sandbox: 'allow-scripts allow-forms allow-modals allow-downloads', allow: 'autoplay; fullscreen', src: previewHref(state.previewUrl), title: '沙盒预览' })
      ));
    } else {
      previewCard.appendChild(h('div', { class: 'empty-card', style: { marginTop: '12px' } },
        h('div', {}, '还没有预览。点「生成 / 刷新预览」会先确认构建产物，再生成隔离预览。'),
        state.previewError ? h('div', { class: 'terminal', style: { marginTop: '10px', textAlign: 'left' } }, state.previewError) : null
      ));
    }
    view.appendChild(previewCard);
    syncActionButtons();
  }
  function stat(value, label, sub) {
    return h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), sub ? h('div', { class: 'sub' }, sub) : null);
  }
  function artifactDownloadHref(name) {
    const dl = [];
    if (state.root) dl.push('root=' + encodeURIComponent(state.root));
    if (AUTH_TOKEN) dl.push('token=' + encodeURIComponent(AUTH_TOKEN));
    return '/mmd/download/' + state.slug + '/' + name + (dl.length ? '?' + dl.join('&') : '');
  }
  async function doExportV2(btn) {
    if (!state.slug || anyPending()) return;
    busy(btn, true, '导出中…');
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/export', { method: 'POST', body: { format: 'all' } });
      if (state.summary) {
        state.summary.built = true;
        state.summary.exports = { json: true, png: true };
      }
      const sizes = (r.files || []).map((f) => f.name + ' (' + bytes(f.bytes) + ')').join(' · ');
      toast('已导出 v2 整卡：' + sizes);
      if (state.tab === 'overview') renderTab();
    } catch (e) {
      toast('导出失败：' + e.message, true);
      showError('导出 v2 整卡失败', readErrorText(e));
    } finally { busy(btn, false); }
  }
  function artifactsCard() {
    const built = !!(state.summary && state.summary.built);
    const ex = (state.summary && state.summary.exports) || {};
    const names = ['persona.txt', 'worldbook.json', 'regex.json'];
    const card = h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'row wrap' },
        h('h3', { style: { margin: '0' } }, '产物与整卡导出'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, built ? '.mmd/ 拆分三件套 + v2 整卡' : '还没有构建'),
        h('button', { class: 'small accent', type: 'button', onclick: (e) => doExportV2(e.currentTarget) }, '导出 v2 整卡 (JSON + PNG)')
      )
    );
    const row = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '10px' } });
    for (const name of names) {
      const href = artifactDownloadHref(name);
      row.appendChild(built ? h('a', { class: 'tag', href, download: name }, name) : h('span', { class: 'tag', style: { opacity: '.45' } }, name));
    }
    const v2List = [['card-v2.json', !!ex.json], ['card-v2.png', !!ex.png]];
    for (const [name, ready] of v2List) {
      const href = artifactDownloadHref(name);
      row.appendChild(ready ? h('a', { class: 'tag accent', href, download: name }, name) : h('span', { class: 'tag', style: { opacity: '.45' } }, name));
    }
    card.appendChild(row);
    card.appendChild(h('div', { class: 'hint', style: { marginTop: '8px' } },
      '提示：导入 v2 整卡前须在 MMD 新建角色卡，并在首次保存前将聊天页切换为「使用新版」（chatVersion: 1）；首次保存后不可修改。'));
    return card;
  }
  function buildCard() {
    const r = state.buildReport;
    const card = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '构建'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', type: 'button', 'data-action': 'build', onclick: (e) => doBuild(e.currentTarget) }, '重新构建'))
    );
    if (state.pending.build) {
      card.setAttribute('aria-busy', 'true');
      card.appendChild(pendingLine('正在构建，完成后会刷新报告…'));
    }
    if (state.buildError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px', maxHeight: '190px' } }, state.buildError));
    else if (!r) card.appendChild(h('div', { class: 'hint', style: { marginTop: '6px' } }, '还没有构建记录。构建会注入人设、开场白、内容数据，调用 build_sbk.py。'));
    else {
      // 只认 report.ok === true；失败构建也会写 build.json，不能看到记录就说成功。
      const ok = r.ok === true;
      card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
        h('span', { class: 'pill ' + (ok ? 'ok' : 'bad') }, ok ? '构建成功' : '构建失败'),
        h('span', { class: 'pill' }, 'regex ' + bytes(r.bytes && r.bytes.regex)),
        ruleCountText(r.ruleCounts) ? h('span', { class: 'pill' }, ruleCountText(r.ruleCounts)) : null,
        h('span', { class: 'pill' }, (r.errors || 0) + ' err / ' + (r.warnings || 0) + ' warn'),
        h('span', { class: 'hint' }, fmtTime(r.builtAt) + ' · ' + (r.ms || 0) + ' ms')
      ));
      if (!ok) {
        const problems = (r.problems || []).filter((p) => p && p.level !== 'ok');
        if (problems.length) card.appendChild(problemRows(problems));
        else if (Array.isArray(r.errorMessages) && r.errorMessages.length) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px', maxHeight: '190px' } }, r.errorMessages.join('\n')));
      }
      if (r.content) card.appendChild(h('div', { class: 'hint', style: { marginTop: '4px' } }, '内容渲染：' + r.content.collections + ' 集合 / ' + r.content.records + ' 记录 / ' + r.content.views + ' 视图'));
      if (r.log) {
        const details = h('details', { class: 'log-details' },
          h('summary', {}, '构建日志'),
          h('div', { class: 'terminal', style: { maxHeight: '190px' } }, r.log)
        );
        if (!ok) details.open = true;
        card.appendChild(details);
      }
    }
    return card;
  }
  function checkCard() {
    const r = state.checkReport;
    const card = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '静态检查'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', type: 'button', 'data-action': 'check', onclick: (e) => doCheck(e.currentTarget) }, '运行检查'))
    );
    if (state.pending.check) {
      card.setAttribute('aria-busy', 'true');
      card.appendChild(pendingLine('正在运行静态检查，不会构建或写产物…'));
      return card;
    }
    if (state.checkError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px' } }, state.checkError));
    else if (!r) card.appendChild(h('div', { class: 'empty-card check-empty', style: { marginTop: '10px' } },
      h('div', {}, '还没有运行静态检查。检查不会构建，也不写产物。'),
      h('ul', {},
        h('li', {}, '人设 / 开场白长度'),
        h('li', {}, '世界书结构与关键词'),
        h('li', {}, '内容数据与资产引用'),
        h('li', {}, '场景规则语法与平台校验')
      )
    ));
    else {
      card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
        h('span', { class: 'pill ' + (r.errors ? 'bad' : 'ok') }, r.ok ? '通过' : r.errors + ' 项错误'),
        h('span', { class: 'pill' }, (r.warnings || 0) + ' 警告'),
        ruleCountText(r.ruleCounts) ? h('span', { class: 'pill' }, ruleCountText(r.ruleCounts)) : null,
        h('span', { class: 'hint' }, fmtTime(r.checkedAt))
      ));
      const list = h('div', { style: { marginTop: '8px', maxHeight: '210px', overflow: 'auto' } });
      for (const c of (r.checks || [])) {
        list.appendChild(h('div', { class: 'check-row' },
          h('span', { class: 'dot ' + (c.level === 'error' ? 'error' : c.level === 'warn' ? 'warn' : 'ok') }),
          h('div', {}, h('span', { class: 'cm' }, c.message), h('span', { class: 'cc' }, c.code || ''))
        ));
      }
      card.appendChild(list);
    }
    return card;
  }
  function setCheckBusy() { updateStatus(); }

  async function doBuild(btn) {
    if (!state.slug || anyPending()) return;
    const slug = state.slug;
    const token = state.token;
    state.buildError = null; state.checkError = null;
    setPending('build', true);
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/build', { method: 'POST', body: {} });
      if (slug !== state.slug || token !== state.token) return;
      state.buildReport = r;
      if (r.ok === true) {
        if (state.summary) state.summary.built = true;
        state.checkReport = null;
        toast('构建完成：regex ' + bytes(r.bytes && r.bytes.regex) + (state.tab === 'overview' ? '' : '，可在概览查看'));
      } else {
        // HTTP 200 + ok:false：构建器已失败，旧产物被恢复。绝不能显示成功。
        if (state.summary) state.summary.built = false;
        const failed = Array.isArray(r.problems) ? r.problems.filter((p) => p && p.level === 'error').length : 0;
        const failText = (r.problems || []).filter((p) => p && p.level === 'error').map((p) => p.message || p.code || '').join('\n');
        toast('构建失败：' + ((r.errors || 0) || failed) + ' 项错误', true);
        if (state.tab !== 'overview') showError('构建失败', failText || (r.errorMessages || []).join('\n') || '构建器返回失败。');
      }
      await loadProjects(true);
      if (slug !== state.slug || token !== state.token) return;
      if (state.tab === 'overview') renderTab(); else updateStatus();
    } catch (e) {
      if (slug !== state.slug || token !== state.token) return;
      state.buildError = readErrorText(e);
      toast('构建失败', true);
      showError('构建失败', state.buildError);
      if (state.tab === 'overview') renderTab(); else updateStatus();
    } finally {
      setPending('build', false);
    }
  }
  async function doCheck(btn) {
    if (!state.slug || anyPending()) return;
    const slug = state.slug;
    const token = state.token;
    state.checkError = null; state.buildError = null;
    setPending('check', true);
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/check', { method: 'POST', body: { build: false } });
      if (slug !== state.slug || token !== state.token) return;
      state.checkReport = r;
      toast(r.errors ? '检查发现 ' + r.errors + ' 项错误' : '检查通过', !!r.errors);
      if (state.tab === 'overview') renderTab(); else updateStatus();
    } catch (e) {
      if (slug !== state.slug || token !== state.token) return;
      state.checkError = readErrorText(e);
      toast('检查失败', true);
      showError('检查失败', state.checkError);
      if (state.tab === 'overview') renderTab(); else updateStatus();
    } finally {
      setPending('check', false);
    }
  }
  // 预览 URL 也要带 root：多工作区时服务端的默认 root 不一定是当前工作区。
  function previewHref(url, bust = true) {
    const params = [];
    if (state.root) params.push('root=' + encodeURIComponent(state.root));
    if (AUTH_TOKEN) params.push('token=' + encodeURIComponent(AUTH_TOKEN));
    if (bust) params.push('t=' + Date.now());
    return params.length ? url + (url.includes('?') ? '&' : '?') + params.join('&') : url;
  }
  function openPreviewOverlay(returnFocus) {
    if (state.previewOpen) return;
    state.previewOpen = true;
    state.previewReturnFocus = returnFocus || document.activeElement;
    const overlay = $('#preview-overlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (!state.previewOpen) return;
      const close = $('#pv-close');
      if (close) close.focus();
    }, 20);
  }
  function showPreview(url) {
    if (!state.previewOpen) openPreviewOverlay();
    state.previewUrl = url;
    const frame = $('#pv-frame');
    if (frame) frame.src = previewHref(url);
    $('#pv-slug').textContent = state.slug || '';
    const detail = $('#pv-error-detail');
    if (detail) { detail.classList.add('hidden'); clear(detail); }
    $('#pv-loading').classList.add('hidden');
    syncActionButtons();
  }
  function showPreviewError(e) {
    const detail = $('#pv-error-detail');
    if (!detail) return;
    clear(detail);
    detail.appendChild(h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, (e && e.message) || String(e)));
    const problems = (e && Array.isArray(e.problems)) ? e.problems : [];
    if (problems.length) detail.appendChild(problemRows(problems, 12));
    detail.appendChild(h('div', { class: 'row wrap', style: { justifyContent: 'center', marginTop: '12px' } },
      h('button', { class: 'small accent', type: 'button', onclick: () => openPreview(true) }, '重试生成'),
      h('button', { class: 'small ghost', type: 'button', onclick: hidePreview }, '关闭预览')
    ));
    detail.classList.remove('hidden');
    const open = $('#pv-open');
    if (open) open.disabled = true;
  }
  function hidePreview() {
    const overlay = $('#preview-overlay');
    if (!overlay || overlay.classList.contains('hidden')) return;
    state.previewToken += 1;
    state.previewOpen = false;
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    const frame = $('#pv-frame');
    if (frame) frame.src = 'about:blank';
    const loading = $('#pv-loading');
    if (loading) loading.classList.add('hidden');
    const detail = $('#pv-error-detail');
    if (detail) { detail.classList.add('hidden'); clear(detail); }
    syncActionButtons();
    const back = state.previewReturnFocus;
    state.previewReturnFocus = null;
    if (back && typeof back.focus === 'function' && document.contains(back)) setTimeout(() => back.focus(), 0);
  }
  function previewCurrent(run, slug, token) {
    return run === state.previewToken && slug === state.slug && token === state.token;
  }
  async function openPreview(force = false, btn = null) {
    if (!state.slug) { toast('先选择项目', true); return; }
    if (state.pending.preview) return;
    if (anyPending()) { toast('正在构建 / 检查，完成后再预览', true); return; }
    const slug = state.slug;
    const token = state.token;
    const run = ++state.previewToken;
    const opener = document.activeElement;
    setPending('preview', true);
    state.previewError = null;
    openPreviewOverlay(opener);
    $('#pv-slug').textContent = slug;
    const detail = $('#pv-error-detail');
    if (detail) { detail.classList.add('hidden'); clear(detail); }
    $('#pv-loading').classList.remove('hidden');
    const frame = $('#pv-frame');
    if (frame) frame.src = 'about:blank';
    const label = $('#pv-loading-text');
    label.textContent = '读取预览…';
    const started = Date.now();
    const timer = setInterval(() => { label.textContent = '首次生成预览，已用 ' + Math.round((Date.now() - started) / 1000) + ' 秒'; }, 1000);
    try {
      let info = null;
      try { info = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/preview'); } catch {}
      if (!previewCurrent(run, slug, token)) return;
      // buildOk=false：最近一次构建失败，缓存里是旧产物；宁可在预览层报错，
      // 也不能把上一次的内容当成这次的结果展示。
      const mustBuild = force || !info || info.exists !== true || info.stale === true || info.buildOk === false;
      if (!mustBuild) {
        showPreview(info.url);
        toast('预览已就绪（缓存）');
        return;
      }
      label.textContent = '首次生成预览，约 10–20 秒…';
      const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/preview', { method: 'POST', body: { force } });
      if (!previewCurrent(run, slug, token)) return;
      if (state.summary) state.summary.built = true;
      showPreview(r.url);
      toast(r.cached ? '预览已就绪（缓存）' : '预览已生成：' + bytes(r.bytes));
      updateStatus();
    } catch (e) {
      if (!previewCurrent(run, slug, token)) return;
      state.previewError = readErrorText(e);
      state.previewUrl = null;
      label.textContent = '预览失败：' + ((e && e.message) || String(e));
      // 失败时不能把上一次的预览留在 iframe 里充当本次结果。
      if (frame) frame.src = 'about:blank';
      showPreviewError(e);
      toast('预览失败', true);
    } finally {
      clearInterval(timer);
      setPending('preview', false);
    }
  }
  function doPreview(btn) { return openPreview(false, btn); }

  // ---------- publish (标题 / 简介 / 分区 / 标签 + 首页卡片预览) ----------
  const LOCAL_COVER_RE = /^src\/cover\.(png|jpe?g|webp|gif|avif)$/i;
  function resolvePublishCoverUrl(cover) {
    const raw = String(cover || '').trim().replace(/\\/g, '/');
    if (!raw) return '';
    if (LOCAL_COVER_RE.test(raw)) {
      const qs = [];
      if (state.root) qs.push('root=' + encodeURIComponent(state.root));
      if (AUTH_TOKEN) qs.push('token=' + encodeURIComponent(AUTH_TOKEN));
      qs.push('t=' + (state.coverStamp || Date.now()));
      return '/mmd/api/project/' + encodeURIComponent(state.slug) + '/cover?' + qs.join('&');
    }
    if (raw.startsWith('@')) {
      const name = raw.slice(1).trim();
      const found = (state.artwork || []).find((x) => x && x.name === name);
      return found ? String(found.src || '') : '';
    }
    if (/^https?:\/\/[^\s]+$/i.test(raw) || /^data:image\//i.test(raw)) return raw;
    return '';
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取本地图片失败'));
      reader.readAsDataURL(file);
    });
  }
  async function uploadLocalCoverFile(file, btn, onDone) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { toast('封面图片不能超过 12 MB', true); return; }
    if (btn) busy(btn, true, '上传中…');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/cover', {
        method: 'POST',
        body: { filename: file.name || 'cover.png', dataUrl }
      });
      state.coverStamp = Date.now();
      state.publish = {
        title: res.publish.title || '',
        intro: res.publish.intro || '',
        partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
        tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
        origin: res.publish.origin || 'original',
        cover: res.publish.cover || ''
      };
      state.publishValidation = res.validation;
      state.publishMetrics = res.publishMetrics;
      state.publishSheet = res.sheet || '';
      if (state.summary) state.summary.publish = res.publish;
      toast('已上传本地封面：' + res.cover + '（' + bytes(res.coverBytes) + '）');
      if (typeof onDone === 'function') onDone(res);
    } catch (e) {
      toast('上传封面失败：' + e.message, true);
      showError('上传封面失败', readErrorText(e));
    } finally { if (btn) busy(btn, false); }
  }
  function buildClientPublishSheet(d, catalog) {
    const origins = (catalog && catalog.origins) || [
      { id: 'original', label: '原创' }, { id: 'repost', label: '转载' }, { id: 'adapted', label: '授权改编' }
    ];
    const originLabel = (origins.find((o) => o.id === d.origin) || origins[0]).label;
    const parts = Array.isArray(d.partitions) ? d.partitions : [];
    const tags = Array.isArray(d.tags) ? d.tags : [];
    return [
      '【标题】(' + (d.title || '').length + '/140)',
      d.title || '（未填写）',
      '',
      '【简介】(' + (d.intro || '').length + '/140)',
      d.intro || '（未填写）',
      '',
      '【原创属性】' + originLabel,
      '【尺度模式】' + (parts.includes('SFW') ? 'SFW（仅 SFW 模式可见，不上默认首页）' : 'NSFW（平台默认）'),
      '【分区】' + (parts.length ? parts.join(' / ') : '（未选择）'),
      '【自定义标签】' + (tags.length ? tags.map((t) => '#' + t).join(' ') : '（无）')
    ].join('\n');
  }
  async function renderPublishTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取发布信息…');
    try {
      const reqs = [api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish')];
      if (!state.artwork) reqs.push(api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork').catch(() => null));
      const [res, art] = await Promise.all(reqs);
      if (!viewWorkCurrent(seq)) return;
      if (art) {
        state.artwork = art.items || [];
        state.artworkGroups = art.groups || [];
      }
      state.publish = {
        title: res.publish.title || '',
        intro: res.publish.intro || '',
        partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
        tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
        origin: res.publish.origin || 'original',
        cover: res.publish.cover || ''
      };
      state.publishCatalog = res.catalog;
      state.publishValidation = res.validation;
      state.publishMetrics = res.publishMetrics;
      state.publishSheet = res.sheet || '';
      state.publishDirty = false;
      drawPublish(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取发布信息失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => renderPublishTab() },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function drawPublish(view) {
    clear(view);
    const d = state.publish;
    const cat = state.publishCatalog || { limits: { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 }, sensitivePartitions: [], categories: [], origins: [], snippets: [] };
    const limits = cat.limits || { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 };
    const sensitiveSet = new Set(cat.sensitivePartitions || []);
    const origins = cat.origins && cat.origins.length ? cat.origins : [
      { id: 'original', label: '原创' }, { id: 'repost', label: '转载' }, { id: 'adapted', label: '授权改编' }
    ];

    const modePill = h('span', { class: 'pill' });
    const titleCounter = h('span', { class: 'count' });
    const introCounter = h('span', { class: 'count' });
    const banner = h('div', { class: 'publish-banner' });
    const previewCardHost = h('div', {});
    const previewHint = h('div', { class: 'hint', style: { textAlign: 'center' } });
    const selectedPartsHost = h('div', { class: 'chips', style: { marginTop: '8px' } });
    const tagsHost = h('div', { class: 'chips', style: { marginBottom: '8px' } });
    const validationHost = h('div', {});

    const updateLiveUI = () => {
      const tLen = (d.title || '').length;
      const iLen = (d.intro || '').length;
      const isSfw = (d.partitions || []).includes('SFW');

      modePill.className = 'pill ' + (isSfw ? 'warn' : 'ok');
      modePill.textContent = isSfw ? 'SFW（仅 SFW 模式可见）' : 'NSFW（平台默认首页）';

      titleCounter.textContent = tLen + ' / ' + limits.title + (tLen > limits.title ? ' · 超出上限' : tLen > limits.titleVisibleHint ? ' · 首页两行外折叠' : '');
      titleCounter.className = 'count' + (tLen > limits.title ? ' over' : tLen > limits.titleVisibleHint ? ' warn' : '');

      introCounter.textContent = iLen + ' / ' + limits.intro + (iLen > limits.intro ? ' · 超出上限' : iLen > limits.introVisibleHint ? ' · 首页三行外折叠' : '');
      introCounter.className = 'count' + (iLen > limits.intro ? ' over' : iLen > limits.introVisibleHint ? ' warn' : '');

      banner.className = 'publish-banner' + (isSfw ? ' sfw' : '');
      banner.textContent = isSfw
        ? '注意：已勾选 SFW 分区——该卡不会出现在平台默认首页推送，只有用户手动切换到 SFW 模式才可见。普通成人向请取消勾选 SFW。'
        : '平台规则：MMD 默认 NSFW 成人向，无需单独勾选成人标签；仅纯全年龄作品才勾选 SFW（选 SFW 将从默认首页移除）。涉及敏感题材请优先选对应敏感分区。';

      // Render MMD Homepage Card Preview (matches MMD homepage visual layout)
      clear(previewCardHost);
      const coverUrl = resolvePublishCoverUrl(d.cover);
      const originLabel = (origins.find((o) => o.id === d.origin) || origins[0]).label;
      const cardTitle = (d.title || '').trim() || (state.summary && state.summary.name) || state.slug || '未命名作品';
      const cardIntro = (d.intro || '').trim() || '【卖点/版本/特性】填写简介后这里实时展示首页三行截断效果…';
      const coverBox = h('div', {
        class: 'mmd-home-cover',
        title: '可拖拽本地图片到这里直接上传为封面',
        ondragover: (ev) => { ev.preventDefault(); ev.currentTarget.classList.add('drop-active'); },
        ondragleave: (ev) => { ev.currentTarget.classList.remove('drop-active'); },
        ondrop: (ev) => {
          ev.preventDefault();
          ev.currentTarget.classList.remove('drop-active');
          const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
          if (file) uploadLocalCoverFile(file, null, () => drawPublish(view));
        }
      },
        coverUrl
          ? h('img', { src: coverUrl, alt: cardTitle })
          : h('div', { class: 'mmd-home-cover-ph' }, cardTitle.slice(0, 2)),
        isSfw ? h('span', { class: 'mmd-home-sfw' }, 'SFW') : null,
        h('span', { class: 'mmd-home-origin' }, originLabel),
        h('div', { class: 'mmd-home-cover-meta' },
          h('span', {}, '💬 12.8K'),
          h('span', { class: 'dim' }, '作者预览')
        )
      );
      const pillsBox = h('div', { class: 'mmd-home-pills' });
      const shownParts = (d.partitions || []).length ? d.partitions : ['未选分区'];
      for (const p of shownParts) {
        const cls = 'mmd-home-pill' + (sensitiveSet.has(p) ? ' sensitive' : p === 'SFW' ? ' sfw' : '');
        pillsBox.appendChild(h('span', { class: cls }, p));
      }
      previewCardHost.appendChild(h('div', { class: 'mmd-home-card' },
        coverBox,
        h('div', { class: 'mmd-home-body' },
          h('div', { class: 'mmd-home-title', title: cardTitle }, cardTitle),
          h('div', { class: 'mmd-home-intro', title: cardIntro }, cardIntro),
          pillsBox,
          h('div', { class: 'mmd-home-foot' },
            h('span', {}, '9.9分'),
            h('span', { class: 'mmd-home-stars' }, '★★★★★'),
            h('span', { class: 'dim' }, '(预览)')
          )
        )
      ));
      previewHint.textContent = '标题 ' + tLen + '/140（首屏约 ' + limits.titleVisibleHint + ' 字）· 简介 ' + iLen + '/140（首屏约 ' + limits.introVisibleHint + ' 字）';

      // Render selected partitions summary
      clear(selectedPartsHost);
      if (!d.partitions.length) {
        selectedPartsHost.appendChild(h('span', { class: 'hint' }, '尚未选择分区（公开发布至少选 1 个官方分区）'));
      } else {
        for (const p of d.partitions) {
          const cls = 'chip on' + (sensitiveSet.has(p) ? ' sensitive' : p === 'SFW' ? ' sfw-chip' : '');
          selectedPartsHost.appendChild(h('span', { class: cls }, p, h('button', {
            type: 'button', title: '取消选择', 'aria-label': '移除分区 ' + p,
            onclick: () => togglePartition(p)
          }, '×')));
        }
      }

      // Update partition buttons state
      for (const btn of view.querySelectorAll('[data-partition]')) {
        btn.classList.toggle('on', d.partitions.includes(btn.dataset.partition));
      }

      // Render custom tags
      clear(tagsHost);
      if (!d.tags.length) {
        tagsHost.appendChild(h('span', { class: 'hint' }, '暂无自定义标签（可选补充，不替代官方分区）'));
      } else {
        for (const tag of d.tags) {
          tagsHost.appendChild(h('span', { class: 'chip on' }, '#' + tag, h('button', {
            type: 'button', title: '移除标签', 'aria-label': '移除标签 ' + tag,
            onclick: () => {
              d.tags = d.tags.filter((x) => x !== tag);
              state.publishDirty = true; markDirty();
              updateLiveUI();
            }
          }, '×')));
        }
      }

      // Render validation & publish metrics
      clear(validationHost);
      const pm = state.publishMetrics;
      if (pm) {
        const txOk = pm.fixedTransmissionChars >= 2000 && pm.fixedTransmissionChars <= 15000;
        const begOk = pm.beginningChars >= 200;
        validationHost.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
          h('span', { class: 'pill ' + (txOk ? 'ok' : 'warn') }, '固定传输 ' + pm.fixedTransmissionChars + ' / 2000–15000'),
          h('span', { class: 'pill ' + (begOk ? 'ok' : 'warn') }, '开场白 ' + pm.beginningChars + ' / ≥200'),
          h('span', { class: 'pill ' + (tLen > 0 && tLen <= limits.title ? 'ok' : 'warn') }, '标题 ' + tLen + '/140'),
          h('span', { class: 'pill ' + (iLen > 0 && iLen <= limits.intro ? 'ok' : 'warn') }, '简介 ' + iLen + '/140')
        ));
      }
      const probs = (state.publishValidation && state.publishValidation.problems) || [];
      if (!probs.length) {
        validationHost.appendChild(h('div', { class: 'hint' }, '当前发布信息未检出合规错误或警告。点击「发布合规检查」可按公开投递标准做全量校验。'));
      } else {
        validationHost.appendChild(problemRows(probs, 30));
      }
    };

    const togglePartition = (name) => {
      if (d.partitions.includes(name)) d.partitions = d.partitions.filter((x) => x !== name);
      else d.partitions = [...d.partitions, name];
      state.publishDirty = true; markDirty();
      updateLiveUI();
    };

    const saveBtn = h('button', { class: 'primary small', type: 'button' }, '保存发布信息');
    const savePublish = async () => {
      if ((d.title || '').length > limits.title) { toast('标题超过 140 字符上限，请精简后再保存', true); return; }
      if ((d.intro || '').length > limits.intro) { toast('简介超过 140 字符上限，请精简后再保存', true); return; }
      busy(saveBtn, true, '保存中…');
      try {
        const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish', {
          method: 'POST',
          body: {
            title: d.title,
            intro: d.intro,
            partitions: d.partitions,
            tags: d.tags,
            origin: d.origin,
            cover: d.cover
          }
        });
        state.publish = {
          title: res.publish.title || '',
          intro: res.publish.intro || '',
          partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
          tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
          origin: res.publish.origin || 'original',
          cover: res.publish.cover || ''
        };
        state.publishValidation = res.validation;
        state.publishMetrics = res.publishMetrics;
        state.publishSheet = res.sheet || '';
        if (state.summary) state.summary.publish = res.publish;
        state.publishDirty = false;
        state.dirty = false;
        toast('已保存 src/publish.json');
        drawPublish(view);
      } catch (e) {
        toast('保存失败：' + e.message, true);
        showError('保存发布信息失败', readErrorText(e));
      } finally { busy(saveBtn, false); }
    };
    saveBtn.addEventListener('click', savePublish);
    state.saveAction = savePublish;

    const checkBtn = h('button', { class: 'small ghost', type: 'button' }, '发布合规检查');
    checkBtn.addEventListener('click', async () => {
      if (state.publishDirty) {
        toast('有未保存修改，先自动保存再检查…');
        await savePublish();
        if (state.publishDirty) return;
      }
      busy(checkBtn, true, '检查中…');
      try {
        const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish?check=1');
        state.publishValidation = { ok: res.ok, errors: res.errors, warnings: res.warnings, problems: res.problems || [] };
        state.publishMetrics = res.publishMetrics;
        state.publishSheet = res.sheet || '';
        updateLiveUI();
        toast(res.ok ? ('发布检查通过' + (res.warnings ? '（' + res.warnings + ' 条提示）' : '')) : ('发现 ' + res.errors + ' 项阻塞错误'), !res.ok);
      } catch (e) {
        toast('发布检查失败：' + e.message, true);
      } finally { busy(checkBtn, false); }
    });

    const copyBtn = h('button', { class: 'small ghost', type: 'button' }, '复制发布清单');
    copyBtn.addEventListener('click', async () => {
      const sheet = buildClientPublishSheet(d, cat);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(sheet);
          toast('已复制发布清单，可直接粘贴到 MMD 发布页');
        } else {
          throw new Error('clipboard unavailable');
        }
      } catch {
        openModal(frag(
          h('h2', { style: { margin: '0 0 8px', fontSize: '15px' } }, '发布清单（手动复制）'),
          h('div', { class: 'terminal' }, sheet)
        ), '发布清单');
      }
    });

    // Header row
    view.appendChild(h('div', { class: 'editor-head', style: { flexWrap: 'wrap' } },
      h('h2', {}, '发布信息'),
      h('span', { class: 'path' }, 'src/publish.json'),
      modePill,
      h('div', { class: 'spacer' }),
      checkBtn, copyBtn, saveBtn
    ));

    const leftCol = h('div', { class: 'stack' });

    // Card 1: Title / Intro / Origin / Cover
    const titleInput = h('input', {
      value: d.title || '',
      placeholder: '例：夜幕连线NightLink——主播/金主模拟器（前 24 字决定首页首屏观感）',
      oninput: (ev) => { d.title = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
    });
    const introInput = h('textarea', {
      value: d.intro || '',
      style: { minHeight: '96px' },
      placeholder: '例：【卖点/版本/特性】用 1–2 句有张力的钩子讲清场景、角色反差与核心玩法…',
      oninput: (ev) => { d.intro = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
    });
    const snippetBar = h('div', { class: 'chips', style: { marginTop: '6px' } });
    for (const snip of (cat.snippets || [])) {
      snippetBar.appendChild(h('button', {
        type: 'button',
        class: 'chip',
        title: '插入：' + snip.text,
        onclick: () => {
          const cur = introInput.value || '';
          const next = snip.id === 'feature'
            ? (cur.startsWith('【') ? cur : snip.text + cur)
            : (cur ? (cur.endsWith('\n') || cur.endsWith('。') ? cur + snip.text : cur + '\n' + snip.text) : snip.text);
          introInput.value = next;
          d.intro = next;
          state.publishDirty = true; markDirty();
          updateLiveUI();
          introInput.focus();
        }
      }, '+ ' + snip.label));
    }
    const originSel = h('select', {
      onchange: (ev) => { d.origin = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
    }, origins.map((o) => h('option', { value: o.id, selected: o.id === d.origin }, o.label)));
    const coverInput = h('input', {
      value: d.cover || '',
      placeholder: 'src/cover.jpg 或 @资产名 或 https://…',
      oninput: (ev) => { d.cover = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
    });
    const coverFileInput = h('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
      style: { display: 'none' },
      onchange: (ev) => {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (file) uploadLocalCoverFile(file, coverUploadBtn, () => drawPublish(view));
      }
    });
    const coverUploadBtn = h('button', {
      type: 'button',
      class: 'small accent',
      onclick: () => coverFileInput.click()
    }, '上传本地封面');
    const coverClearBtn = h('button', {
      type: 'button',
      class: 'small ghost',
      onclick: () => {
        d.cover = '';
        coverInput.value = '';
        state.publishDirty = true; markDirty();
        if (coverPicker) for (const el of coverPicker.querySelectorAll('.asset-pick')) el.classList.remove('on');
        updateLiveUI();
      }
    }, '清除');
    const imgAssets = (state.artwork || []).filter((x) => assetTypeOf(x) === 'image');
    const coverPicker = imgAssets.length ? h('div', { class: 'asset-picker' },
      imgAssets.map((item) => h('button', {
        type: 'button',
        class: 'asset-pick' + (d.cover === '@' + item.name ? ' on' : ''),
        onclick: (ev) => {
          d.cover = '@' + item.name;
          coverInput.value = d.cover;
          state.publishDirty = true; markDirty();
          for (const el of coverPicker.querySelectorAll('.asset-pick')) el.classList.remove('on');
          ev.currentTarget.classList.add('on');
          updateLiveUI();
        }
      }, h('img', { class: 'art-thumb', src: item.src, alt: '' }), h('span', { class: 'asset-pick-name' }, item.name)))
    ) : null;

    leftCol.appendChild(h('div', { class: 'card form' },
      h('h3', { style: { margin: '0' } }, '标题与简介（各上限 140 字符）'),
      h('div', { class: 'field' },
        h('div', { class: 'row', style: { marginBottom: '5px' } },
          h('label', { style: { margin: '0' } }, '作品标题'),
          h('div', { class: 'spacer' }),
          titleCounter
        ),
        titleInput
      ),
      h('div', { class: 'field' },
        h('div', { class: 'row', style: { marginBottom: '5px' } },
          h('label', { style: { margin: '0' } }, '作品简介'),
          h('div', { class: 'spacer' }),
          introCounter
        ),
        introInput,
        snippetBar
      ),
      h('div', { class: 'f2' },
        h('div', { class: 'field' }, h('label', {}, '原创属性'), originSel),
        h('div', { class: 'field' },
          h('div', { class: 'row', style: { marginBottom: '5px' } },
            h('label', { style: { margin: '0' } }, '封面图'),
            h('div', { class: 'spacer' }),
            coverUploadBtn,
            d.cover ? coverClearBtn : null,
            coverFileInput
          ),
          coverInput
        )
      ),
      h('div', { class: 'hint' }, '同步用作预览背景与顶栏头像；支持点击「上传本地封面」或直接拖拽图片到右侧预览卡片（保存为项目内 src/cover.*），也可填 @资产名 或图片外链。'),
      coverPicker ? h('div', { class: 'field' }, h('label', {}, '或从图片资产快速选用封面'), coverPicker) : null
    ));

    // Card 2: Official Partitions (v3.5)
    const partCard = h('div', { class: 'card' },
      h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, '官方分区（' + (cat.version || 'v3.5') + '）'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '敏感分区优先级：' + (cat.sensitivePriority || ''))
      ),
      banner,
      selectedPartsHost,
      h('div', { class: 'rule' })
    );
    for (const group of (cat.categories || [])) {
      const chips = h('div', { class: 'chips' });
      for (const name of (group.items || [])) {
        const cls = 'chip' + (sensitiveSet.has(name) ? ' sensitive' : name === 'SFW' ? ' sfw-chip' : '') + (d.partitions.includes(name) ? ' on' : '');
        chips.appendChild(h('button', {
          type: 'button',
          class: cls,
          dataset: { partition: name },
          onclick: () => togglePartition(name)
        }, name));
      }
      partCard.appendChild(h('div', { class: 'part-cat' },
        h('div', { class: 'part-cat-head' }, h('b', {}, group.label), group.note ? h('span', {}, group.note) : null),
        chips
      ));
    }
    leftCol.appendChild(partCard);

    // Card 3: Custom Tags
    const tagInput = h('input', { placeholder: '输入自定义标签，回车添加（如：多女主、双视角、高压博弈）', style: { flex: '1', padding: '7px 10px', fontSize: '12px' } });
    const addTag = () => {
      const raw = tagInput.value.trim().replace(/^#+/, '').trim();
      if (!raw) return;
      if (raw.length > (limits.maxTagLength || 24)) { toast('单个标签最多 ' + (limits.maxTagLength || 24) + ' 字符', true); return; }
      if (d.tags.length >= (limits.maxTags || 20)) { toast('自定义标签最多 ' + (limits.maxTags || 20) + ' 个', true); return; }
      if (!d.tags.includes(raw)) {
        d.tags = [...d.tags, raw];
        state.publishDirty = true; markDirty();
        updateLiveUI();
      }
      tagInput.value = '';
    };
    tagInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addTag(); } });
    leftCol.appendChild(h('div', { class: 'card' },
      h('div', { class: 'row', style: { marginBottom: '8px' } },
        h('h3', { style: { margin: '0' } }, '自定义标签'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '可选补充，不可替代必选敏感分区')
      ),
      tagsHost,
      h('div', { class: 'row' }, tagInput, h('button', { type: 'button', class: 'small', onclick: addTag }, '添加标签'))
    ));

    // Card 4: Compliance Validation
    leftCol.appendChild(h('div', { class: 'card' },
      h('div', { class: 'row', style: { marginBottom: '8px' } },
        h('h3', { style: { margin: '0' } }, '发布合规门禁'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '依据平台违规处罚细则 v3.5')
      ),
      validationHost
    ));

    // Right sticky column: Homepage Card Live Preview
    const rightCol = h('div', { class: 'publish-sticky' },
      h('div', { class: 'card' },
        h('div', { class: 'row', style: { marginBottom: '10px' } },
          h('h3', { style: { margin: '0' } }, '首页卡片实时预览'),
          h('div', { class: 'spacer' }),
          h('span', { class: 'hint' }, '暗色主题')
        ),
        previewCardHost,
        h('div', { style: { marginTop: '10px' } }, previewHint),
        h('div', { class: 'hint', style: { marginTop: '6px', textAlign: 'center' } }, '建议在简介开头用【卖点/版本/特性】点明亮点，钩子放在前 46 字内。')
      )
    );

    view.appendChild(h('div', { class: 'publish-layout' }, leftCol, rightCol));
    updateLiveUI();
  }

  // ---------- persona / beginning ----------
  function renderTextEditor(kind) {
    const isPersona = kind === 'persona';
    const path = isPersona ? 'src/persona.txt' : 'src/beginning.txt';
    const limit = isPersona ? 10000 : 4000;
    const text = state.summary[kind] || '';
    const view = clear($('#view'));
    const counter = h('span', { class: 'count' }, text.length + ' / ' + limit);
    const ta = h('textarea', { class: 'big-text', spellcheck: 'false', value: text });
    const updateCount = () => {
      const n = ta.value.length;
      counter.textContent = n + ' / ' + limit;
      counter.className = 'count' + (n > limit ? ' over' : '');
    };
    ta.addEventListener('input', () => { markDirty(); state.fileDirty = true; updateCount(); });
    const save = h('button', { class: 'primary', onclick: () => saveText(kind, ta, save) }, '保存');
    state.saveAction = () => saveText(kind, ta, save);
    state.fileDirty = false;
    updateCount();
    view.appendChild(h('div', { class: 'editor-head' },
      h('h2', {}, isPersona ? '人设 / personality' : '开场白 / beginning'),
      h('span', { class: 'path' }, path),
      h('div', { class: 'spacer' }),
      counter, save
    ));
    view.appendChild(h('div', { class: 'hint', style: { marginBottom: '10px' } },
      isPersona ? '人设上限 10000 字符；构建时注入角色卡 personality。' : '开场白上限 4000 字符；构建时注入 beginning。'
    ));
    view.appendChild(ta);
    setTimeout(() => ta.focus(), 20);
  }
  async function saveText(kind, ta, btn) {
    const path = kind === 'persona' ? 'src/persona.txt' : 'src/beginning.txt';
    busy(btn, true, '保存中…');
    try {
      await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path, content: ta.value } });
      state.summary[kind] = ta.value; state.dirty = false; state.fileDirty = false;
      toast('已保存 ' + path);
      renderTextEditor(kind);
    } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
    finally { busy(btn, false); }
  }

  // ---------- worldbook ----------
  async function renderWorldbookTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取世界书…');
    try {
      if (!state.wb) {
        const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent('src/worldbook.json'));
        if (!viewWorkCurrent(seq)) return;
        const data = JSON.parse(f.content);
        state.wb = data;
        state.wbEntries = Object.entries(data.entries || {});
        state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
      }
      if (!viewWorkCurrent(seq)) return;
      renderWorldbook(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取世界书失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => { state.wb = null; state.wbEntries = null; state.wbKey = null; renderWorldbookTab(); } },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function getWbEntry() { return (state.wbEntries || []).find(([k]) => k === state.wbKey)?.[1] || null; }
  function renderWorldbook(view) {
    clear(view);
    const entries = state.wbEntries || [];
    const sel = getWbEntry();
    const list = h('div', { class: 'wb-list' });
    const renderList = () => {
      clear(list);
      const q = state.wbQuery.trim().toLowerCase();
      for (const [key, e] of entries) {
        const title = e.comment || ('条目 ' + key);
        if (q && !(title + ' ' + (e.content || '') + ' ' + key).toLowerCase().includes(q)) continue;
        list.appendChild(h('button', { class: 'list-item' + (key === state.wbKey ? ' active' : ''), onclick: () => { state.wbKey = key; renderWorldbook(view); } },
          h('span', { class: 'idx' }, e.constant ? '常' : '#' + key),
          h('span', { class: 'nm' }, title),
          h('span', { class: 'meta' }, 'o' + e.order)
        ));
      }
      if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '12px' } }, '没有匹配的条目'));
    };
    const search = h('input', { type: 'search', placeholder: '搜索标题 / 内容 / 序号', value: state.wbQuery });
    search.addEventListener('input', () => { state.wbQuery = search.value; renderList(); });
    const addBtn = h('button', { class: 'small', onclick: () => addWorldbookEntry(view) }, '+ 新条目');
    const saveBtn = h('button', { class: 'small primary', onclick: (e) => saveWorldbook(e.currentTarget) }, '保存世界书');
    state.saveAction = () => saveWorldbook(saveBtn);
    const left = h('div', { class: 'stack' },
      h('div', { class: 'toolbar', style: { margin: '0' } }, search, h('div', { class: 'spacer' }), addBtn),
      h('div', { class: 'card', style: { padding: '10px' } }, list)
    );
    renderList();
    const right = h('div', { class: 'card' });
    if (!sel) right.appendChild(h('div', { class: 'empty-card' }, '左侧没有条目。'));
    else right.appendChild(worldbookForm(sel, view, saveBtn));
    view.appendChild(h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('div', { class: 'hint' }, entries.length + ' 条 · 标题上限 20 字符 · 保存后写回 src/worldbook.json'),
      h('div', { class: 'spacer' }), saveBtn
    ));
    view.appendChild(h('div', { class: 'split wide' }, left, right));
  }
  function worldbookForm(e, view, saveBtn) {
    const form = h('div', { class: 'form' });
    const field = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
    const comment = h('input', { value: e.comment || '', maxlength: '20' });
    comment.addEventListener('input', () => { e.comment = comment.value; markDirty(); });
    const content = h('textarea', { class: 'tall', value: e.content || '', spellcheck: 'false' });
    content.addEventListener('input', () => { e.content = content.value; markDirty(); });
    const key = h('input', { value: e.key ?? '[]', class: 'mono' });
    key.addEventListener('input', () => { e.key = key.value; markDirty(); });
    const key2 = h('input', { value: e.keysecondary ?? '[]', class: 'mono' });
    key2.addEventListener('input', () => { e.keysecondary = key2.value; markDirty(); });
    const num = (v, fn) => { const i = h('input', { type: 'number', value: v ?? 0 }); i.addEventListener('input', () => { fn(Number(i.value) || 0); markDirty(); }); return i; };
    const constant = h('input', { type: 'checkbox', checked: !!e.constant });
    constant.addEventListener('change', () => { e.constant = constant.checked; markDirty(); });
    const disable = h('input', { type: 'checkbox', checked: !!e.disable });
    disable.addEventListener('change', () => { e.disable = disable.checked; markDirty(); });
    form.appendChild(h('div', { class: 'f2' }, field('标题 comment', comment), field('uid', h('input', { value: e.uid ?? '', disabled: true }))));
    form.appendChild(field('内容 content', content));
    form.appendChild(h('div', { class: 'f2' }, field('主关键词 key（JSON 数组字符串）', key), field('次关键词 keysecondary', key2)));
    form.appendChild(h('div', { class: 'f3' },
      field('order', num(e.order, (v) => e.order = v)),
      field('depth', num(e.depth, (v) => e.depth = v)),
      field('position', num(e.position, (v) => e.position = v))
    ));
    form.appendChild(h('div', { class: 'f3' },
      field('role', num(e.role, (v) => e.role = v)),
      field('probability', h('input', { value: e.probability ?? '100.00', oninput: (ev) => { e.probability = ev.target.value; markDirty(); } })),
      h('div', { class: 'field' }, h('label', {}, '开关'),
        h('div', { class: 'checkline' },
          h('label', {}, constant, '常驻 constant'), h('label', {}, disable, '禁用 disable')
        )
      )
    ));
    form.appendChild(h('div', { class: 'row', style: { marginTop: '4px' } },
      h('button', { class: 'danger small', onclick: () => deleteWorldbookEntry(view) }, '删除条目'),
      h('div', { class: 'spacer' }), h('span', { class: 'hint' }, '保存写回整个 entries 对象')
    ));
    return form;
  }
  function addWorldbookEntry(view) {
    const uids = (state.wbEntries || []).map(([, e]) => Number(e.uid) || 0);
    const next = (uids.length ? Math.max(...uids) : -1) + 1;
    const entry = { comment: '新条目', disable: false, constant: false, position: 4, role: 0, depth: 4, order: 100, probability: '100.00', key: '[]', keysecondary: '[]', content: '', uid: next };
    const key = String(next);
    state.wbEntries.push([key, entry]); state.wbKey = key; markDirty(); state.wbDirty = true;
    renderWorldbook(view);
    toast('已新增条目，记得保存');
  }
  function deleteWorldbookEntry(view) {
    if (!state.wbKey) return;
    if (!confirm('删除条目「' + (getWbEntry()?.comment || state.wbKey) + '」？')) return;
    state.wbEntries = state.wbEntries.filter(([k]) => k !== state.wbKey);
    state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
    markDirty(); state.wbDirty = true; renderWorldbook(view);
  }
  async function saveWorldbook(btn) {
    for (const [k, e] of state.wbEntries) {
      for (const f of ['key', 'keysecondary']) {
        try { const v = JSON.parse(e[f] || '[]'); if (!Array.isArray(v)) throw new Error('不是数组'); }
        catch { toast('条目 ' + k + ' 的 ' + f + ' 不是合法 JSON 数组', true); return; }
      }
    }
    busy(btn, true, '保存中…');
    try {
      const worldbook = { ...state.wb, entries: Object.fromEntries(state.wbEntries) };
      await api('/mmd/api/project/' + state.slug + '/worldbook', { method: 'POST', body: { worldbook } });
      state.wb = worldbook; state.wbDirty = false; state.dirty = false;
      state.summary.worldbook.count = state.wbEntries.length;
      toast('世界书已保存');
      renderWorldbookTab();
    } catch (e) { toast(e.message, true); showError('保存世界书失败', e.message); }
    finally { busy(btn, false); }
  }

  // ---------- content ----------
  let schemaAssetListSeq = 0;
  async function renderContentTab() {
    if (!state.summary.content) { clear($('#view')).appendChild(h('div', { class: 'empty' }, '该项目没有内容库。')); return; }
    if (state.summary.content.mode !== 'schema') {
      clear($('#view')).appendChild(h('div', { class: 'empty' }, '该项目内容库缺少 content.schema；当前插件只支持 schema 内容库。'));
      return;
    }
    return renderSchemaContentTab();
  }

  // ---------- schema content ----------
  function schemaType(schema, typeId) { return (schema.types && schema.types[typeId]) || null; }
  function schemaFields(schema, typeId, seen = new Set()) {
    const type = schemaType(schema, typeId);
    if (!type || seen.has(typeId)) return [];
    const next = new Set(seen).add(typeId);
    const out = [];
    const put = (field) => {
      if (!field || typeof field.key !== 'string') return;
      const index = out.findIndex((item) => item.key === field.key);
      if (index >= 0) out[index] = field; else out.push(field);
    };
    for (const parent of [].concat(type.extends || [])) for (const field of schemaFields(schema, parent, next)) put(field);
    for (const setName of [].concat(type.fieldSets || [])) for (const field of ((schema.fieldSets || {})[setName] || [])) put(field);
    for (const field of (type.fields || [])) put(field);
    return out;
  }
  function schemaGroups(schema, typeId) {
    const type = schemaType(schema, typeId);
    const out = [];
    const add = (group) => { if (group && group.key && !out.some((item) => item.key === group.key)) out.push(group); };
    for (const parent of [].concat(type && type.extends || [])) for (const group of schemaGroups(schema, parent)) add(group);
    for (const group of (type && type.groups || [])) add(group);
    return out.sort((a, b) => (a.order || 0) - (b.order || 0));
  }
  function schemaCollectionFields(collection) {
    return schemaFields(state.contentSchema, collection && collection.type);
  }
  function schemaSingletonFields(id) {
    const singleton = (state.contentSchema.singletons || {})[id];
    if (!singleton) return [];
    const out = [];
    const put = (field) => { if (!field || typeof field.key !== 'string') return; const i = out.findIndex((item) => item.key === field.key); if (i >= 0) out[i] = field; else out.push(field); };
    for (const setName of [].concat(singleton.fieldSets || [])) for (const field of ((state.contentSchema.fieldSets || {})[setName] || [])) put(field);
    for (const field of (singleton.fields || [])) put(field);
    return out;
  }
  function schemaOptionItems(field) {
    const raw = typeof field.vocabulary === 'string'
      ? ((state.contentSchema.vocabularies || {})[field.vocabulary] || [])
      : (typeof field.options === 'string' ? ((state.contentSchema.vocabularies || {})[field.options] || []) : (field.options || []));
    return [].concat(raw).map((item) => typeof item === 'string' ? { value: item, label: item } : { value: item.value, label: item.label || item.value });
  }
  function schemaClone(value) { return JSON.parse(JSON.stringify(value)); }
  function contentCollections() { return Object.entries(state.contentSchema.collections || {}).map(([id, value]) => ({ id, ...value })); }
  function contentSingletons() { return Object.entries(state.contentSchema.singletons || {}).map(([id, value]) => ({ id, ...value })); }
  function contentRecords(collectionId) {
    if (!state.contentData.collections) state.contentData.collections = {};
    if (!Array.isArray(state.contentData.collections[collectionId])) state.contentData.collections[collectionId] = [];
    return state.contentData.collections[collectionId];
  }
  function contentCollection() { return contentCollections().find((item) => item.id === state.contentCollection) || contentCollections()[0] || null; }
  function contentRecord() {
    const collection = contentCollection();
    if (!collection) return null;
    const rows = contentRecords(collection.id);
    return rows.find((row) => row.id === state.contentRecordId) || rows[0] || null;
  }
  function contentSingletonValue(id) {
    if (!state.contentData.singletons) state.contentData.singletons = {};
    if (!state.contentData.singletons[id] || typeof state.contentData.singletons[id] !== 'object') state.contentData.singletons[id] = {};
    return state.contentData.singletons[id];
  }
  function missingAssetRefs(data, schema = state.contentSchema) {
    if (!schema || !data) return [];
    const names = new Set((state.artwork || []).map((item) => String(item && item.name || '').trim()).filter(Boolean));
    const missing = [];
    const inspect = (value, where, field) => {
      if (typeof value !== 'string') return;
      const raw = value.trim();
      if (!raw.startsWith('@')) return;
      const name = raw.slice(1).trim();
      if (!name || names.has(name)) return;
      missing.push(where + '「' + (field.label || field.key) + '」引用了资产表里没有的「' + name + '」');
    };
    for (const [id, collection] of Object.entries(schema.collections || {})) {
      const rows = data.collections && Array.isArray(data.collections[id]) ? data.collections[id] : [];
      const fields = schemaFields(schema, collection.type).filter((field) => field.type === 'asset');
      if (!fields.length) continue;
      for (const row of rows) {
        for (const field of fields) inspect(row && row[field.key], '记录「' + id + '/' + String(row && row.id || '?') + '」的', field);
      }
    }
    for (const [id] of Object.entries(schema.singletons || {})) {
      const value = data.singletons && data.singletons[id];
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const fields = schemaSingletonFields(id).filter((field) => field.type === 'asset');
      for (const field of fields) inspect(value[field.key], '单例「' + id + '」的', field);
    }
    return [...new Set(missing)];
  }
  function contentRecordTitle(collection, record) {
    const key = collection.titleField || 'name';
    return String(record && record[key] || record && record.id || '未命名');
  }
  function contentRecordSubtitle(collection, record) {
    const key = collection.subtitleField;
    return key ? String(record && record[key] || '') : String(record && record.id || '');
  }
  function newRecordId(collection) {
    const rows = contentRecords(collection.id);
    const prefix = String(collection.idPrefix || collection.id.replace(/s$/, '') || 'rec').replace(/[^a-z0-9_-]/g, '') || 'rec';
    let index = rows.length + 1;
    while (rows.some((row) => String(row.id) === prefix + index)) index += 1;
    return prefix + index;
  }
  function defaultRecordValue(field) {
    if (field.default !== undefined) return schemaClone(field.default);
    if (field.type === 'multiselect' || field.type === 'tags' || field.type === 'list') return [];
    if (field.type === 'boolean') return false;
    if (field.type === 'number') return undefined;
    if (field.type === 'json') return {};
    return '';
  }
  function newSchemaRecord(collection) {
    const record = { id: newRecordId(collection) };
    for (const field of schemaCollectionFields(collection)) {
      const value = defaultRecordValue(field);
      if (value !== undefined) record[field.key] = value;
    }
    Object.assign(record, schemaClone(collection.defaults || {}));
    contentRecords(collection.id).push(record);
    state.contentRecordId = record.id;
    state.contentSection = 'records';
    markDirty();
    renderContentTab();
    toast('已新增记录，保存前可继续编辑');
  }
  function deleteSchemaRecord(collection, record) {
    if (!record || !confirm('删除记录「' + contentRecordTitle(collection, record) + '」？')) return;
    state.contentData.collections[collection.id] = contentRecords(collection.id).filter((row) => row !== record);
    state.contentRecordId = contentRecords(collection.id)[0]?.id || null;
    markDirty();
    renderContentTab();
  }
  function cloneSchemaRecord(collection, record) {
    if (!record) return;
    const copy = schemaClone(record);
    copy.id = newRecordId(collection);
    if (collection.primary && copy[collection.primary.field] === collection.primary.value) copy[collection.primary.field] = '';
    const rows = contentRecords(collection.id);
    const index = rows.indexOf(record);
    rows.splice(index + 1, 0, copy);
    state.contentRecordId = copy.id;
    markDirty();
    renderContentTab();
    toast('已复制为新记录，保存后生效');
  }
  function moveSchemaRecordTo(collection, record, anchor, after) {
    const rows = contentRecords(collection.id);
    const from = rows.indexOf(record);
    const target = rows.indexOf(anchor);
    if (from < 0 || target < 0 || from === target) return false;
    const [item] = rows.splice(from, 1);
    let index = target > from ? target - 1 : target;
    if (after) index += 1;
    rows.splice(index, 0, item);
    markDirty();
    return true;
  }
  function moveSchemaRecord(collection, record, delta) {
    const rows = contentRecords(collection.id);
    const index = rows.indexOf(record);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= rows.length) return;
    const [item] = rows.splice(index, 1);
    rows.splice(target, 0, item);
    markDirty();
    renderContentTab();
  }
  function openRecordExport(collection) {
    const rows = contentRecords(collection.id);
    const text = JSON.stringify(rows, null, 2);
    const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, readonly: true, value: text });
    const copy = h('button', { class: 'primary small', onclick: async (e) => {
      const button = e.currentTarget;
      try { await navigator.clipboard.writeText(text); toast('已复制 ' + rows.length + ' 条记录'); }
      catch { ta.select(); toast('浏览器拒绝剪贴板，已选中文本', true); }
      finally { busy(button, false); }
    } }, '复制 JSON');
    openModal(frag(
      h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, '导出「' + (collection.label || collection.id) + '」'),
      h('div', { class: 'hint', style: { marginBottom: '8px' } }, rows.length + ' 条记录；按 id 保留，可直接改完再导入。'),
      ta,
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), copy, h('button', { class: 'small', onclick: closeModal }, '关闭'))
    ));
  }
  function openRecordImport(collection) {
    const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, placeholder: 'JSON 数组：[{ "id": "alan", ... }]' });
    const apply = h('button', { class: 'primary small', onclick: (e) => {
      let rows;
      try { rows = JSON.parse(ta.value); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
      if (!Array.isArray(rows)) { toast('导入内容必须是数组', true); return; }
      if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || !row.id)) { toast('每条记录都要有 id', true); return; }
      if (!confirm('导入 ' + rows.length + ' 条？同 id 会覆盖，未保存前可撤销。')) return;
      const current = contentRecords(collection.id);
      for (const row of rows) {
        const index = current.findIndex((item) => String(item.id) === String(row.id));
        if (index >= 0) current[index] = schemaClone(row);
        else current.push(schemaClone(row));
      }
      state.contentRecordId = String(rows[0].id);
      markDirty();
      closeModal();
      renderContentTab();
      toast('已导入，保存后写入 content.json');
    } }, '导入到当前数据');
    openModal(frag(
      h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, '导入「' + (collection.label || collection.id) + '」'),
      h('div', { class: 'hint', style: { marginBottom: '8px' } }, 'JSON 数组；按 id 覆盖或追加。导入只改当前编辑状态，点「保存数据」才落盘。'),
      ta,
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), apply)
    ));
  }

  async function renderSchemaContentTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取 schema 内容库…');
    try {
      if (!state.artwork) {
        try {
          const art = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork');
          if (!viewWorkCurrent(seq)) return;
          state.artwork = art.items || [];
        } catch (e) {
          if (!viewWorkCurrent(seq)) return;
          state.artwork = [];
          toast('读取资产表失败：' + e.message, true);
        }
      }
      if (!state.contentSchema || !state.contentData) {
        const info = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/content');
        if (!viewWorkCurrent(seq)) return;
        state.contentSchema = info.schema;
        state.contentData = info.data;
        state.contentSummary = info.summary;
        if (!state.contentCollection || !(state.contentSchema.collections || {})[state.contentCollection]) state.contentCollection = Object.keys(state.contentSchema.collections || {})[0] || null;
        if (!state.contentSingleton || !(state.contentSchema.singletons || {})[state.contentSingleton]) state.contentSingleton = Object.keys(state.contentSchema.singletons || {})[0] || null;
        const collection = contentCollection();
        const rows = collection ? contentRecords(collection.id) : [];
        if (!state.contentRecordId || !rows.some((row) => row.id === state.contentRecordId)) state.contentRecordId = rows[0]?.id || null;
        if (!state.contentSection || (state.contentSection === 'records' && !collection) || (state.contentSection === 'singletons' && !state.contentSingleton)) {
          state.contentSection = collection ? 'records' : state.contentSingleton ? 'singletons' : 'schema';
        }
      }
      if (!viewWorkCurrent(seq)) return;
      renderSchemaContent(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取 schema 内容库失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => { state.artwork = null; state.contentSchema = null; state.contentData = null; state.contentSummary = null; renderContentTab(); } },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function renderSchemaContent(view) {
    clear(view);
    const sections = [['records', '记录集合'], ['singletons', '单例文档'], ['views', '视图'], ['schema', 'Schema'], ['raw', '原始数据']];
    const summary = state.contentSummary || {};
    const toolbar = h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('div', { class: 'subtabs' }, ...sections.map(([id, label]) => h('button', { class: 'subtab' + (state.contentSection === id ? ' active' : ''), onclick: () => { state.contentSection = id; renderContentTab(); } }, label))),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, (summary.types || 0) + ' 类型 / ' + (summary.collections || []).length + ' 集合 / ' + (summary.records || 0) + ' 记录'),
      h('button', { class: 'primary small', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')
    );
    state.saveAction = () => saveSchemaData(null);
    view.appendChild(toolbar);
    const body = h('div');
    view.appendChild(body);
    if (state.contentSection === 'records') renderSchemaRecords(body);
    else if (state.contentSection === 'singletons') renderSchemaSingletons(body);
    else if (state.contentSection === 'views') renderSchemaViews(body);
    else if (state.contentSection === 'schema') renderSchemaEditor(body);
    else renderSchemaRaw(body);
  }
  function renderSchemaRecords(host) {
    const collections = contentCollections();
    if (!collections.length) { host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 collection；去「Schema」加一个。')); return; }
    if (!collections.some((item) => item.id === state.contentCollection)) state.contentCollection = collections[0].id;
    const collection = contentCollection();
    const rows = contentRecords(collection.id);
    if (!rows.some((row) => row.id === state.contentRecordId)) state.contentRecordId = rows[0]?.id || null;
    const record = contentRecord();
    const collectionList = h('div', { class: 'list' });
    for (const item of collections) {
      const count = contentRecords(item.id).length;
      collectionList.appendChild(h('button', { class: 'list-item' + (item.id === state.contentCollection ? ' active' : ''), onclick: () => { state.contentCollection = item.id; state.contentRecordId = contentRecords(item.id)[0]?.id || null; renderContentTab(); } },
        h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, count + ' 条')
      ));
    }
    const list = h('div', { class: 'char-list' });
    const clearDropMarks = () => {
      for (const el of list.children) el.classList.remove('dragging', 'drop-before', 'drop-after');
    };
    const drawList = () => {
      clear(list);
      const q = state.contentQuery.trim().toLowerCase();
      rows.forEach((row, index) => {
        const title = contentRecordTitle(collection, row);
        const subtitle = contentRecordSubtitle(collection, row);
        if (q && !(row.id + ' ' + title + ' ' + subtitle).toLowerCase().includes(q)) return;
        const imageField = collection.imageField;
        const image = imageField && row[imageField] ? h('img', { src: row[imageField], alt: title, loading: 'lazy' }) : h('div', { class: 'char-ph' }, title.slice(0, 1));
        const item = h('button', { class: 'char' + (row.id === state.contentRecordId ? ' active' : ''), draggable: 'true', title: '拖拽调整顺序', onclick: () => { state.contentRecordId = row.id; renderContentTab(); } },
          image, h('div', { style: { minWidth: '0' } }, h('div', { class: 'cn' }, title), h('div', { class: 'cm' }, (index + 1) + '. ' + row.id + (subtitle && subtitle !== row.id ? ' · ' + subtitle : '')))
        );
        item.addEventListener('dragstart', (event) => {
          state.dragRecordId = row.id;
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            try { event.dataTransfer.setData('text/plain', row.id); } catch {}
          }
          item.classList.add('dragging');
        });
        item.addEventListener('dragover', (event) => {
          if (!state.dragRecordId || state.dragRecordId === row.id) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          const rect = item.getBoundingClientRect();
          const after = event.clientY > rect.top + rect.height / 2;
          clearDropMarks();
          item.classList.add(after ? 'drop-after' : 'drop-before');
        });
        item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
        item.addEventListener('drop', (event) => {
          event.preventDefault();
          const draggedId = state.dragRecordId;
          state.dragRecordId = null;
          clearDropMarks();
          if (!draggedId || draggedId === row.id) return;
          const dragged = rows.find((entry) => String(entry.id) === draggedId);
          const rect = item.getBoundingClientRect();
          const after = event.clientY > rect.top + rect.height / 2;
          if (dragged && moveSchemaRecordTo(collection, dragged, row, after)) drawList();
        });
        item.addEventListener('dragend', () => {
          state.dragRecordId = null;
          clearDropMarks();
        });
        list.appendChild(item);
      });
      if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '12px' } }, '这个集合还没有记录'));
    };
    drawList();
    const search = h('input', { type: 'search', placeholder: '搜索记录', value: state.contentQuery });
    search.addEventListener('input', () => { state.contentQuery = search.value; drawList(); });
    const left = h('div', { class: 'stack' },
      h('div', { class: 'card', style: { padding: '10px' } }, collectionList),
      h('div', { class: 'card', style: { padding: '10px', marginTop: '10px' } },
        h('div', { class: 'toolbar', style: { margin: '0 0 8px' } }, search),
        h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
          h('button', { class: 'small', onclick: () => newSchemaRecord(collection) }, '+ 新记录'),
          h('button', { class: 'small ghost', onclick: () => openRecordImport(collection) }, '导入'),
          h('button', { class: 'small ghost', onclick: () => openRecordExport(collection) }, '导出'),
          h('div', { class: 'spacer' }),
          h('span', { class: 'hint' }, rows.length + ' 条')
        ),
        list
      )
    );
    const right = h('div', { class: 'card' });
    if (!record) right.appendChild(h('div', { class: 'empty-card' }, '这个集合没有记录。'));
    else right.appendChild(schemaRecordForm(collection, record));
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
  }
  function schemaRecordForm(collection, record) {
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      h('h3', { style: { margin: '0' } }, contentRecordTitle(collection, record)),
      h('span', { class: 'tag' }, record.id),
      h('div', { class: 'spacer' }),
      h('button', { class: 'small ghost', onclick: () => cloneSchemaRecord(collection, record) }, '复制'),
      h('button', { class: 'small ghost', type: 'button', title: '上移记录', 'aria-label': '上移记录', onclick: () => moveSchemaRecord(collection, record, -1) }, '↑'),
      h('button', { class: 'small ghost', type: 'button', title: '下移记录', 'aria-label': '下移记录', onclick: () => moveSchemaRecord(collection, record, 1) }, '↓'),
      h('button', { class: 'danger small', onclick: () => deleteSchemaRecord(collection, record) }, '删除记录')
    ));
    const fields = schemaCollectionFields(collection);
    const groups = schemaGroups(state.contentSchema, collection.type);
    const grouped = new Map();
    for (const field of fields) {
      const key = field.group || '';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(field);
    }
    const order = [...groups.map((group) => group.key), ...grouped.keys()].filter((key, index, all) => all.indexOf(key) === index);
    for (const groupKey of order) {
      const list = grouped.get(groupKey) || [];
      if (!list.length) continue;
      const label = (groups.find((group) => group.key === groupKey) || {}).label || groupKey || '未分组';
      form.appendChild(h('h3', { style: { marginTop: '12px' } }, label));
      for (const field of list) form.appendChild(schemaFieldInput(record, field));
    }
    form.appendChild(h('div', { class: 'row', style: { marginTop: '16px' } },
      h('div', { class: 'spacer' }),
      h('button', { class: 'primary small', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')
    ));
    return form;
  }
  function schemaFieldInput(record, field) {
    const value = record[field.key];
    const label = h('label', {}, field.label || field.key, field.required ? h('span', { class: 'badge', style: { marginLeft: '6px' } }, '必填') : null);
    const wrap = (input) => h('div', { class: 'field' }, label, input, field.help ? h('div', { class: 'hint' }, field.help) : null);
    if (field.type === 'longtext') {
      const ta = h('textarea', { rows: 4, value: value == null ? '' : String(value) });
      ta.addEventListener('input', () => { record[field.key] = ta.value; markDirty(); });
      return wrap(ta);
    }
    if (field.type === 'text' || field.type === 'color') {
      const input = h('input', { value: value == null ? '' : String(value) });
      input.addEventListener('input', () => { record[field.key] = input.value; markDirty(); });
      return wrap(input);
    }
    if (field.type === 'number') {
      const input = h('input', { type: 'number', value: value == null ? '' : value, step: field.step ?? 'any', min: field.min, max: field.max });
      input.addEventListener('input', () => { record[field.key] = input.value === '' ? undefined : Number(input.value); markDirty(); });
      return wrap(input);
    }
    if (field.type === 'boolean') {
      const input = h('input', { type: 'checkbox', checked: value === true });
      input.addEventListener('change', () => { record[field.key] = input.checked; markDirty(); });
      return wrap(h('label', { class: 'checkline' }, input, value === true ? 'true' : 'false'));
    }
    if (field.type === 'select') {
      const select = h('select', {});
      select.appendChild(h('option', { value: '' }, '—'));
      for (const item of schemaOptionItems(field)) select.appendChild(h('option', { value: item.value, selected: value === item.value }, item.label));
      select.addEventListener('change', () => { record[field.key] = select.value; markDirty(); });
      return wrap(select);
    }
    if (field.type === 'tags') {
      const host = h('div', { class: 'tags-editor' });
      const suggestions = schemaOptionItems(field);
      const draw = () => {
        clear(host);
        const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
        record[field.key] = arr;
        const selected = h('div', { class: 'chips' });
        arr.forEach((item, index) => selected.appendChild(h('span', { class: 'chip on' }, String(item), h('button', { type: 'button', title: '移除标签', 'aria-label': '移除标签 ' + String(item), onclick: () => { arr.splice(index, 1); markDirty(); draw(); } }, '×'))));
        if (!arr.length) selected.appendChild(h('span', { class: 'hint' }, '还没有标签'));
        const pool = h('div', { class: 'chips' });
        for (const item of suggestions.filter((item) => !arr.includes(item.value))) pool.appendChild(h('button', { class: 'chip', title: '建议标签，点击加入', onclick: () => { arr.push(item.value); markDirty(); draw(); } }, item.label));
        if (!pool.childNodes.length) pool.appendChild(h('span', { class: 'hint' }, '没有剩余建议'));
        const custom = h('input', { placeholder: '自由输入，回车添加…', style: { width: '170px', padding: '4px 8px', fontSize: '11.5px' } });
        const add = () => {
          const raw = custom.value.trim();
          if (!raw) return;
          if (!arr.includes(raw)) arr.push(raw);
          custom.value = '';
          markDirty();
          draw();
          const next = host.querySelector('.tag-custom input');
          if (next) next.focus();
        };
        custom.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
        host.appendChild(h('div', { class: 'tag-group' }, h('div', { class: 'tag-group-label' }, '已选'), selected));
        host.appendChild(h('div', { class: 'tag-group' }, h('div', { class: 'tag-group-label' }, '建议'), pool));
        host.appendChild(h('div', { class: 'tag-group tag-custom' }, h('div', { class: 'tag-group-label' }, '自由输入'), h('div', { class: 'row' }, custom, h('button', { class: 'chip', onclick: add }, '+'))));
      };
      draw();
      return wrap(host);
    }
    if (field.type === 'multiselect' || field.type === 'list') {
      const host = h('div', { class: 'chips' });
      const items = field.type === 'multiselect' ? schemaOptionItems(field) : [];
      const draw = () => {
        clear(host);
        const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
        record[field.key] = arr;
        arr.forEach((item, index) => host.appendChild(h('span', { class: 'chip on' }, String(item), h('button', { type: 'button', title: '移除', 'aria-label': '移除 ' + String(item), onclick: () => { arr.splice(index, 1); markDirty(); draw(); } }, '×'))));
        for (const item of items.filter((item) => !arr.includes(item.value))) host.appendChild(h('button', { class: 'chip', type: 'button', title: '加入标签', onclick: () => { arr.push(item.value); markDirty(); draw(); } }, item.label));
        const custom = h('input', { placeholder: field.type === 'list' ? '添加…' : '自定义…', style: { width: '120px', padding: '2px 7px', fontSize: '11px' } });
        const add = () => {
          const raw = custom.value.trim();
          if (!raw) return;
          let next = raw;
          if (field.type === 'list' && (field.itemType || 'text') === 'number') next = Number(raw);
          if (field.type === 'list' && typeof next === 'number' && !Number.isFinite(next)) { toast('需要数字', true); return; }
          if (!arr.includes(next)) arr.push(next);
          custom.value = ''; markDirty(); draw();
        };
        custom.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
        host.appendChild(custom);
        host.appendChild(h('button', { class: 'chip', onclick: add }, '+'));
      };
      draw();
      return wrap(host);
    }
    if (field.type === 'ref') {
      const target = contentCollections().find((item) => item.id === field.to);
      const targetRows = target ? contentRecords(target.id) : [];
      if (field.multiple === true) {
        const host = h('div', { class: 'chips' });
        const draw = () => {
          clear(host);
          const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
          record[field.key] = arr;
          for (const id of arr) {
            const row = targetRows.find((item) => item.id === id);
            host.appendChild(h('span', { class: 'chip on' }, contentRecordTitle(target || { id: field.to }, row || { id }), h('button', { type: 'button', title: '移除引用', 'aria-label': '移除引用', onclick: () => { const index = arr.indexOf(id); if (index >= 0) arr.splice(index, 1); markDirty(); draw(); } }, '×')));
          }
          const select = h('select', {});
          select.appendChild(h('option', { value: '' }, '选择引用…'));
          for (const row of targetRows.filter((row) => !arr.includes(row.id))) select.appendChild(h('option', { value: row.id }, contentRecordTitle(target, row)));
          select.addEventListener('change', () => { if (!select.value) return; arr.push(select.value); markDirty(); draw(); });
          host.appendChild(select);
        };
        draw();
        return wrap(host);
      }
      const select = h('select', {});
      select.appendChild(h('option', { value: '' }, '—'));
      for (const row of targetRows) select.appendChild(h('option', { value: row.id, selected: value === row.id }, contentRecordTitle(target || { id: field.to }, row)));
      select.addEventListener('change', () => { record[field.key] = select.value; markDirty(); });
      return wrap(select);
    }
    if (field.type === 'asset') {
      const listId = 'asset-list-' + (++schemaAssetListSeq);
      const assets = (state.artwork || []).filter((item) => String(item.name || '').trim());
      const byName = (name) => assets.find((item) => String(item.name || '').trim() === name) || null;
      const input = h('input', { value: value == null ? '' : String(value), placeholder: '@资产名 或 https://…', list: listId });
      const datalist = h('datalist', { id: listId },
        ...assets.map((item) => h('option', { value: '@' + String(item.name || '').trim() }, String(item.name || '') + ' · ' + String(item.src || '')))
      );
      const picker = h('div', { class: 'asset-picker' });
      for (const item of assets) {
        const name = String(item.name || '').trim();
        picker.appendChild(h('button', {
          class: 'asset-pick',
          type: 'button',
          'data-name': name,
          title: name + ' · ' + String(item.src || ''),
          onclick: () => {
            input.value = '@' + name;
            record[field.key] = input.value;
            markDirty();
            drawPreview();
            input.focus();
          }
        }, artThumb(item), h('span', { class: 'asset-pick-name' }, name)));
      }
      if (!assets.length) picker.appendChild(h('span', { class: 'hint' }, '资产表还没有可选的图片/音频/视频/其他外链。'));
      const preview = h('div', { class: 'hint' });
      const drawPreview = () => {
        clear(preview);
        const raw = String(record[field.key] == null ? '' : record[field.key]).trim();
        const name = raw.startsWith('@') ? raw.slice(1).trim() : '';
        const item = name ? byName(name) : null;
        const missing = !!(name && !item);
        input.classList.toggle('bad', missing);
        for (const button of picker.querySelectorAll('[data-name]')) button.classList.toggle('on', button.dataset.name === name);
        if (!raw) return;
        const src = item ? String(item.src || '').trim() : (/^(https?:|data:)/i.test(raw) ? raw : '');
        if (!src) {
          preview.appendChild(h('span', { class: missing ? 'asset-missing' : 'hint' }, name ? '资产表里没有「' + name + '」' : '只预览 http(s) / data URL / @资产名'));
          return;
        }
        const type = item ? assetTypeOf(item) : 'image';
        if (type === 'audio') preview.appendChild(h('audio', { src, controls: true, style: { marginTop: '6px', width: '100%', maxWidth: '280px' } }));
        else if (type === 'video') preview.appendChild(h('video', { src, controls: true, style: { marginTop: '6px', maxWidth: '220px', maxHeight: '130px', borderRadius: '6px' } }));
        else preview.appendChild(h('img', { src, alt: '', style: { maxWidth: '180px', maxHeight: '110px', borderRadius: '6px', marginTop: '6px' } }));
        if (name) preview.appendChild(h('div', { class: 'hint mono', style: { wordBreak: 'break-all' } }, '→ ' + src));
      };
      input.addEventListener('input', () => { record[field.key] = input.value; drawPreview(); markDirty(); });
      drawPreview();
      return wrap(frag(input, datalist, picker, preview));
    }
    if (field.type === 'json') {
      let draft = value === undefined ? '' : JSON.stringify(value, null, 2);
      const ta = h('textarea', { class: 'json-str', rows: 4, spellcheck: 'false', value: draft });
      ta.addEventListener('input', () => {
        draft = ta.value;
        if (!draft.trim()) { record[field.key] = null; markDirty(); return; }
        try { record[field.key] = JSON.parse(draft); markDirty(); ta.style.borderColor = ''; }
        catch { ta.style.borderColor = 'var(--bad)'; }
      });
      return wrap(ta);
    }
    const input = h('input', { value: value == null ? '' : String(value) });
    input.addEventListener('input', () => { record[field.key] = input.value; markDirty(); });
    return wrap(input);
  }
  function renderSchemaSingletons(host) {
    const singletons = contentSingletons();
    if (!singletons.length) { host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 singleton；去「Schema」加一个。')); return; }
    if (!state.contentSingleton || !singletons.some((item) => item.id === state.contentSingleton)) state.contentSingleton = singletons[0].id;
    const list = h('div', { class: 'list' });
    for (const item of singletons) {
      const present = state.contentData.singletons && state.contentData.singletons[item.id] !== undefined;
      list.appendChild(h('button', { class: 'list-item' + (item.id === state.contentSingleton ? ' active' : ''), onclick: () => { state.contentSingleton = item.id; renderContentTab(); } },
        h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, present ? '已填' : (item.required ? '必填' : '空'))
      ));
    }
    const singleton = singletons.find((item) => item.id === state.contentSingleton);
    const value = contentSingletonValue(singleton.id);
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('h3', { style: { margin: '0' } }, singleton.label || singleton.id), h('div', { class: 'spacer' }), h('span', { class: 'tag' }, singleton.id)));
    for (const field of schemaSingletonFields(singleton.id)) form.appendChild(schemaFieldInput(value, field));
    form.appendChild(h('div', { class: 'row', style: { marginTop: '16px' } }, h('div', { class: 'spacer' }), h('button', { class: 'primary small', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')));
    host.appendChild(h('div', { class: 'content-grid' }, h('div', { class: 'card', style: { padding: '10px' } }, list), h('div', { class: 'card' }, form)));
  }
  const SCHEMA_FIELD_TYPES = ['text', 'longtext', 'number', 'boolean', 'select', 'multiselect', 'tags', 'list', 'ref', 'asset', 'color', 'json'];
  function schemaTypes() { return Object.entries(state.contentSchema.types || {}).map(([id, type]) => ({ id, ...type })); }
  function schemaTypeById(id) { return (state.contentSchema.types || {})[id] || null; }
  function schemaTypeLabel(id) { const type = schemaTypeById(id); return type ? (type.label || id) : id; }
  function schemaSingletonList() { return Object.entries(state.contentSchema.singletons || {}).map(([id, value]) => ({ id, ...value })); }
  function uniqueFieldKey(fields) { let n = 1; const keys = new Set(fields.map((field) => field.key)); while (keys.has('field' + n)) n += 1; return 'field' + n; }
  function emptyTypeCoverage() { return Object.keys(state.contentSchema.types || {}).length > 0; }
  function ensureSchemaSelection() {
    const types = schemaTypes();
    if (!types.some((type) => type.id === state.schemaTypeSel)) state.schemaTypeSel = types[0]?.id || null;
    const collections = contentCollections();
    if (!collections.some((item) => item.id === state.schemaCollectionSel)) state.schemaCollectionSel = collections[0]?.id || null;
    const singletons = schemaSingletonList();
    if (!singletons.some((item) => item.id === state.schemaSingletonSel)) state.schemaSingletonSel = singletons[0]?.id || null;
  }
  function renderSchemaEditor(host) {
    ensureSchemaSelection();
    const tabs = [['types', '类型'], ['collections', '集合'], ['singletons', '单例'], ['json', 'JSON']];
    host.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      h('div', { class: 'subtabs' }, ...tabs.map(([id, label]) => h('button', { class: 'subtab' + (state.schemaTab === id ? ' active' : ''), onclick: () => { state.schemaTab = id; renderContentTab(); } }, label))),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, '字段、集合、单例都可以在这里增删；高级属性用字段详情。'),
      h('button', { class: 'primary small', onclick: (e) => saveSchema(e.currentTarget) }, '保存 Schema')
    ));
    const body = h('div');
    host.appendChild(body);
    if (state.schemaTab === 'types') renderSchemaTypes(body);
    else if (state.schemaTab === 'collections') renderSchemaCollections(body);
    else if (state.schemaTab === 'singletons') renderSchemaSingletonsEditor(body);
    else renderSchemaJSON(body);
  }
  function renderSchemaTypes(host) {
    const types = schemaTypes();
    const list = h('div', { class: 'list' });
    for (const type of types) {
      const count = type.fields?.length || 0;
      list.appendChild(h('button', { class: 'list-item' + (type.id === state.schemaTypeSel ? ' active' : ''), onclick: () => { state.schemaTypeSel = type.id; renderContentTab(); } },
        h('span', { class: 'nm' }, type.label || type.id), h('span', { class: 'meta' }, count + ' 字段')
      ));
    }
    const left = h('div', { class: 'stack' },
      h('div', { class: 'card', style: { padding: '10px' } },
        h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '类型'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaType() }, '+ 类型')),
        list
      )
    );
    const right = h('div', { class: 'card' });
    const type = schemaTypeById(state.schemaTypeSel);
    if (!type) right.appendChild(h('div', { class: 'empty-card' }, '还没有类型；先加一个。'));
    else {
      const form = h('div', { class: 'form' });
      form.appendChild(h('div', { class: 'f2' },
        schemaLabelField('类型名', type.label || '', (value) => { type.label = value; markDirty(); }),
        schemaLabelField('继承（逗号分隔）', [].concat(type.extends || []).join(', '), (value) => { const arr = value.split(',').map((x) => x.trim()).filter(Boolean); if (arr.length) type.extends = arr; else delete type.extends; markDirty(); })
      ));
      form.appendChild(h('div', { class: 'row wrap', style: { marginTop: '4px' } },
        h('button', { class: 'small ghost', onclick: () => openJsonEditor('分组 groups', type.groups || [], (value) => { if (Array.isArray(value)) type.groups = value; else delete type.groups; markDirty(); renderContentTab(); }) }, '分组 JSON'),
        h('button', { class: 'small ghost', onclick: () => openJsonEditor('字段组 fieldSets', type.fieldSets || [], (value) => { if (Array.isArray(value)) type.fieldSets = value; else delete type.fieldSets; markDirty(); renderContentTab(); }) }, '字段组 JSON'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'danger small', onclick: () => deleteSchemaType(type.id) }, '删除类型')
      ));
      type.fields = Array.isArray(type.fields) ? type.fields : [];
      form.appendChild(h('h3', { style: { marginTop: '14px' } }, '字段'));
      form.appendChild(schemaFieldTable(type.fields));
      right.appendChild(form);
    }
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
  }
  function addSchemaType() {
    state.contentSchema.types = state.contentSchema.types || {};
    let n = 1; while (state.contentSchema.types['type' + n]) n += 1;
    const id = 'type' + n;
    state.contentSchema.types[id] = { label: '新类型', fields: [] };
    state.schemaTypeSel = id;
    markDirty(); renderContentTab();
  }
  function deleteSchemaType(id) {
    const used = contentCollections().filter((item) => item.type === id);
    if (used.length) { toast('还有集合在使用这个类型：' + used.map((item) => item.label || item.id).join('、'), true); return; }
    if (!confirm('删除类型「' + schemaTypeLabel(id) + '」？')) return;
    delete state.contentSchema.types[id];
    state.schemaTypeSel = null;
    markDirty(); renderContentTab();
  }
  function schemaLabelField(label, value, setter) {
    return h('div', { class: 'field' }, h('label', {}, label), h('input', { value: value == null ? '' : String(value), oninput: (event) => setter(event.target.value) }));
  }
  function schemaFieldTable(fields) {
    const wrap = h('div');
    const table = h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['key', '类型', '显示名', '必填', '选项 / 引用', ''].map((label) => h('th', {}, label))))
    );
    const tbody = h('tbody');
    for (const [index, field] of fields.entries()) {
      const options = field.options && !Array.isArray(field.options) ? String(field.options) : (Array.isArray(field.options) ? field.options.length + ' 项' : (field.vocabulary ? '词表 ' + field.vocabulary : '—'));
      const tagHint = field.vocabulary ? '词表 ' + field.vocabulary : (typeof field.options === 'string' ? '词表 ' + field.options : (Array.isArray(field.options) ? '标签 · ' + field.options.length + ' 建议' : '标签 · 自由'));
      const ref = field.type === 'ref' ? (field.to || '未设') + (field.multiple ? ' · 多选' : '') : '';
      tbody.appendChild(h('tr', {},
        h('td', {}, h('code', {}, field.key)),
        h('td', {}, field.type),
        h('td', {}, h('input', { value: field.label || '', oninput: (event) => { field.label = event.target.value; markDirty(); } })),
        h('td', {}, h('input', { type: 'checkbox', checked: field.required === true, onchange: (event) => { field.required = event.target.checked; markDirty(); } })),
        h('td', {}, h('span', { class: 'hint' }, ref || (field.type === 'tags' ? tagHint : options))),
        h('td', {},
          h('button', { class: 'small ghost', type: 'button', onclick: () => openSchemaFieldEditor(fields, index) }, '编辑'),
          h('button', { class: 'small ghost', type: 'button', title: '上移字段', 'aria-label': '上移字段', onclick: () => { if (index > 0) { [fields[index - 1], fields[index]] = [fields[index], fields[index - 1]]; markDirty(); renderContentTab(); } } }, '↑'),
          h('button', { class: 'small ghost', type: 'button', title: '下移字段', 'aria-label': '下移字段', onclick: () => { if (index < fields.length - 1) { [fields[index + 1], fields[index]] = [fields[index], fields[index + 1]]; markDirty(); renderContentTab(); } } }, '↓'),
          h('button', { class: 'danger small', type: 'button', title: '删除字段', 'aria-label': '删除字段', onclick: () => { if (confirm('删除字段「' + (field.label || field.key) + '」？记录里旧值不会自动删。')) { fields.splice(index, 1); markDirty(); renderContentTab(); } } }, '删')
        )
      ));
    }
    table.appendChild(tbody);
    wrap.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'small', onclick: () => openSchemaFieldEditor(fields, -1) }, '+ 字段'), h('div', { class: 'spacer' }), h('span', { class: 'hint' }, fields.length + ' 个字段')));
    wrap.appendChild(h('div', { class: 'card', style: { overflow: 'auto', padding: '6px' } }, table));
    return wrap;
  }
  function openSchemaFieldEditor(fields, index) {
    const existing = index >= 0 ? fields[index] : null;
    const draft = existing ? schemaClone(existing) : { key: uniqueFieldKey(fields), label: '新字段', type: 'text' };
    const form = h('div', { class: 'form' });
    const entry = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
    const key = h('input', { value: draft.key || '', class: 'mono' });
    const label = h('input', { value: draft.label || '' });
    const type = h('select', {}, ...SCHEMA_FIELD_TYPES.map((item) => h('option', { value: item, selected: draft.type === item }, item)));
    const required = h('input', { type: 'checkbox', checked: draft.required === true });
    const unique = h('input', { type: 'checkbox', checked: draft.unique === true });
    const group = h('input', { value: draft.group || '' });
    const help = h('input', { value: draft.help || '' });
    const options = h('textarea', { rows: 3, value: Array.isArray(draft.options) ? draft.options.map((item) => typeof item === 'string' ? item : item.value).join('\n') : '' });
    const vocabulary = h('input', { value: draft.vocabulary || '' });
    const to = h('input', { value: draft.to || '', placeholder: 'worlds' });
    const multiple = h('input', { type: 'checkbox', checked: draft.multiple === true });
    const itemType = h('select', {}, ...['text', 'number'].map((item) => h('option', { value: item, selected: (draft.itemType || 'text') === item }, item)));
    const min = h('input', { type: 'number', value: draft.min ?? '' });
    const max = h('input', { type: 'number', value: draft.max ?? '' });
    const maxLength = h('input', { type: 'number', value: draft.maxLength ?? '' });
    const minItems = h('input', { type: 'number', value: draft.minItems ?? '' });
    const maxItems = h('input', { type: 'number', value: draft.maxItems ?? '' });
    const defaultValue = h('textarea', { class: 'json-str', rows: 2, value: draft.default === undefined ? '' : JSON.stringify(draft.default) });
    form.appendChild(h('div', { class: 'f2' }, entry('key（唯一，不能是 id）', key, '改 key 不会自动迁移已有记录数据。'), entry('显示名', label)));
    form.appendChild(h('div', { class: 'f2' }, entry('类型', type), entry('分组', group)));
    form.appendChild(h('div', { class: 'row wrap', style: { gap: '14px' } },
      h('label', { class: 'checkline' }, required, '必填'),
      h('label', { class: 'checkline' }, unique, '唯一'),
      h('label', { class: 'checkline' }, multiple, 'ref 多选')
    ));
    form.appendChild(h('div', { class: 'f2' },
      entry('选项（每行一个；select / multiselect / tags 用）', options, 'select / multiselect 是白名单；tags 只是建议项。也可以改用词表名，填在右侧。'),
      entry('词表 vocabulary', vocabulary, '引用 schema.vocabularies 的名字；tags 可省略。')
    ));
    form.appendChild(h('div', { class: 'f3' },
      entry('ref 指向集合', to),
      entry('list 项类型', itemType),
      entry('text 最大长度', maxLength)
    ));
    form.appendChild(h('div', { class: 'f2' },
      entry('tags / list 最少项数', minItems, '只对 tags / list 生效；留空不限制。'),
      entry('tags / list 最多项数', maxItems)
    ));
    form.appendChild(h('div', { class: 'f3' }, entry('数字最小', min), entry('数字最大', max), entry('帮助文本', help)));
    form.appendChild(entry('默认值（JSON，可留空）', defaultValue, '字符串要带引号；对象和数组直接写 JSON。'));
    const save = h('button', { class: 'primary small', onclick: () => {
      const next = schemaClone(draft);
      const nextKey = key.value.trim();
      if (!nextKey || /\s/.test(nextKey) || nextKey === 'id') { toast('key 不能为空、不能含空白、不能是 id', true); return; }
      if (fields.some((field, i) => i !== index && field.key === nextKey)) { toast('key 重复：' + nextKey, true); return; }
      next.key = nextKey;
      next.label = label.value.trim() || nextKey;
      next.type = type.value;
      if (required.checked) next.required = true; else delete next.required;
      if (unique.checked) next.unique = true; else delete next.unique;
      if (group.value.trim()) next.group = group.value.trim(); else delete next.group;
      if (help.value.trim()) next.help = help.value.trim(); else delete next.help;
      if (vocabulary.value.trim()) next.vocabulary = vocabulary.value.trim(); else delete next.vocabulary;
      if (to.value.trim()) next.to = to.value.trim(); else delete next.to;
      if (multiple.checked) next.multiple = true; else delete next.multiple;
      if (type.value === 'list') next.itemType = itemType.value; else delete next.itemType;
      for (const [keyName, input] of [['min', min], ['max', max], ['maxLength', maxLength], ['minItems', minItems], ['maxItems', maxItems]]) {
        if (input.value === '') delete next[keyName]; else next[keyName] = Number(input.value);
      }
      if (type.value !== 'list' && type.value !== 'tags') {
        delete next.minItems;
        delete next.maxItems;
      }
      if (type.value === 'select' || type.value === 'multiselect' || type.value === 'tags') {
        const lines = options.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (lines.length) next.options = lines; else delete next.options;
      } else {
        delete next.options;
        delete next.vocabulary;
      }
      if (defaultValue.value.trim()) {
        try { next.default = JSON.parse(defaultValue.value); } catch (error) { toast('默认值不是合法 JSON：' + error.message, true); return; }
      } else delete next.default;
      if (index >= 0) fields[index] = next; else fields.push(next);
      markDirty(); closeModal(); renderContentTab();
    } }, '保存字段');
    openModal(frag(h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, existing ? '编辑字段' : '新增字段'), form, h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), save)));
  }
  function openJsonEditor(title, value, onSave) {
    const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, value: JSON.stringify(value ?? null, null, 2) });
    const save = h('button', { class: 'primary small', onclick: () => {
      let parsed;
      try { parsed = JSON.parse(ta.value); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
      onSave(parsed); closeModal();
    } }, '保存');
    openModal(frag(h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, title), ta, h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), save)));
  }
  function renderSchemaCollections(host) {
    const collections = contentCollections();
    const list = h('div', { class: 'list' });
    for (const item of collections) {
      list.appendChild(h('button', { class: 'list-item' + (item.id === state.schemaCollectionSel ? ' active' : ''), onclick: () => { state.schemaCollectionSel = item.id; renderContentTab(); } },
        h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, contentRecords(item.id).length + ' 条')
      ));
    }
    const left = h('div', { class: 'card', style: { padding: '10px' } },
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '集合'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaCollection() }, '+ 集合')),
      list
    );
    const right = h('div', { class: 'card' });
    const collection = contentCollections().find((item) => item.id === state.schemaCollectionSel);
    if (!collection) right.appendChild(h('div', { class: 'empty-card' }, '还没有集合；先加一个类型，再加集合。'));
    else {
      const fields = schemaCollectionFields(collection);
      const form = h('div', { class: 'form' });
      form.appendChild(h('div', { class: 'f2' },
        schemaLabelField('集合名', collection.label || '', (value) => { collection.label = value; markDirty(); }),
        h('div', { class: 'field' }, h('label', {}, '类型'), h('select', { onchange: (event) => { collection.type = event.target.value; markDirty(); renderContentTab(); } }, ...schemaTypes().map((type) => h('option', { value: type.id, selected: collection.type === type.id }, type.label || type.id))))
      ));
      form.appendChild(h('div', { class: 'f3' },
        schemaLabelField('idPrefix', collection.idPrefix || '', (value) => { collection.idPrefix = value; markDirty(); }),
        schemaLabelField('最小条数', collection.min ?? '', (value) => { if (value === '') delete collection.min; else collection.min = Number(value); markDirty(); }),
        schemaLabelField('最大条数', collection.max ?? '', (value) => { if (value === '') delete collection.max; else collection.max = Number(value); markDirty(); })
      ));
      const fieldKeys = fields.map((field) => field.key);
      form.appendChild(h('div', { class: 'f3' },
        h('div', { class: 'field' }, h('label', {}, '标题字段'), h('select', { onchange: (event) => { if (event.target.value) collection.titleField = event.target.value; else delete collection.titleField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.titleField === key }, key)))),
        h('div', { class: 'field' }, h('label', {}, '副标题字段'), h('select', { onchange: (event) => { if (event.target.value) collection.subtitleField = event.target.value; else delete collection.subtitleField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.subtitleField === key }, key)))),
        h('div', { class: 'field' }, h('label', {}, '图片字段'), h('select', { onchange: (event) => { if (event.target.value) collection.imageField = event.target.value; else delete collection.imageField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.imageField === key }, key))))
      ));
      form.appendChild(h('div', { class: 'f3' },
        h('div', { class: 'field' }, h('label', {}, 'primary 字段'), h('select', { onchange: (event) => { const value = event.target.value; collection.primary = value ? { field: value, value: collection.primary?.value || '' } : undefined; if (!value) delete collection.primary; markDirty(); renderContentTab(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.primary?.field === key }, key)))),
        schemaLabelField('primary 值', collection.primary?.value || '', (value) => { if (!collection.primary) return; if (value === '') delete collection.primary.value; else collection.primary.value = value; markDirty(); }),
        h('div', { class: 'field' }, h('label', {}, '默认值 / 预设'), h('div', { class: 'row wrap' },
          h('button', { class: 'small ghost', onclick: () => openJsonEditor('集合 defaults', collection.defaults || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) collection.defaults = value; else delete collection.defaults; markDirty(); renderContentTab(); }) }, 'defaults'),
          h('button', { class: 'small ghost', onclick: () => openJsonEditor('集合 presets', collection.presets || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) collection.presets = value; else delete collection.presets; markDirty(); renderContentTab(); }) }, 'presets')
        ))
      ));
      form.appendChild(h('div', { class: 'row wrap', style: { marginTop: '10px' } },
        h('span', { class: 'hint' }, '字段由类型「' + schemaTypeLabel(collection.type) + '」决定，共 ' + fields.length + ' 个。'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'danger small', onclick: () => deleteSchemaCollection(collection) }, '删除集合')
      ));
      right.appendChild(form);
    }
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
  }
  function addSchemaCollection() {
    const type = schemaTypes()[0];
    if (!type) { toast('先加一个类型', true); return; }
    state.contentSchema.collections = state.contentSchema.collections || {};
    let n = 1; while (state.contentSchema.collections['collection' + n]) n += 1;
    const id = 'collection' + n;
    state.contentSchema.collections[id] = { label: '新集合', type: type.id, idPrefix: 'item' };
    state.schemaCollectionSel = id;
    markDirty(); renderContentTab();
  }
  function deleteSchemaCollection(collection) {
    const count = contentRecords(collection.id).length;
    if (!confirm('删除集合「' + (collection.label || collection.id) + '」' + (count ? '，同时删除 ' + count + ' 条记录' : '') + '？')) return;
    delete state.contentSchema.collections[collection.id];
    if (state.contentData.collections) delete state.contentData.collections[collection.id];
    state.schemaCollectionSel = null;
    markDirty(); renderContentTab();
  }
  function renderSchemaSingletonsEditor(host) {
    const singletons = schemaSingletonList();
    const list = h('div', { class: 'list' });
    for (const item of singletons) {
      list.appendChild(h('button', { class: 'list-item' + (item.id === state.schemaSingletonSel ? ' active' : ''), onclick: () => { state.schemaSingletonSel = item.id; renderContentTab(); } },
        h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, item.required ? '必填' : '')
      ));
    }
    const left = h('div', { class: 'card', style: { padding: '10px' } },
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '单例'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaSingleton() }, '+ 单例')),
      list
    );
    const right = h('div', { class: 'card' });
    const singleton = (state.contentSchema.singletons || {})[state.schemaSingletonSel];
    if (!singleton) right.appendChild(h('div', { class: 'empty-card' }, '还没有单例；说明、规则这类只存一份的文档放这里。'));
    else {
      singleton.fields = Array.isArray(singleton.fields) ? singleton.fields : [];
      const form = h('div', { class: 'form' });
      form.appendChild(h('div', { class: 'f2' },
        schemaLabelField('显示名', singleton.label || '', (value) => { singleton.label = value; markDirty(); }),
        h('label', { class: 'checkline', style: { alignSelf: 'end', paddingBottom: '9px' } }, h('input', { type: 'checkbox', checked: singleton.required === true, onchange: (event) => { singleton.required = event.target.checked; markDirty(); } }), '必填')
      ));
      form.appendChild(h('div', { class: 'f2' },
        schemaLabelField('字段组（逗号分隔）', [].concat(singleton.fieldSets || []).join(', '), (value) => { const arr = value.split(',').map((x) => x.trim()).filter(Boolean); if (arr.length) singleton.fieldSets = arr; else delete singleton.fieldSets; markDirty(); }),
        h('div', { class: 'field' }, h('label', {}, '默认值'), h('button', { class: 'small ghost', onclick: () => openJsonEditor('单例 defaults', singleton.defaults || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) singleton.defaults = value; else delete singleton.defaults; markDirty(); renderContentTab(); }) }, '编辑 defaults'))
      ));
      form.appendChild(h('h3', { style: { marginTop: '14px' } }, '字段'));
      form.appendChild(schemaFieldTable(singleton.fields));
      form.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'danger small', onclick: () => deleteSchemaSingleton(state.schemaSingletonSel) }, '删除单例')));
      right.appendChild(form);
    }
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
  }
  function addSchemaSingleton() {
    state.contentSchema.singletons = state.contentSchema.singletons || {};
    let n = 1; while (state.contentSchema.singletons['singleton' + n]) n += 1;
    const id = 'singleton' + n;
    state.contentSchema.singletons[id] = { label: '新单例', fields: [] };
    state.schemaSingletonSel = id;
    markDirty(); renderContentTab();
  }
  function deleteSchemaSingleton(id) {
    if (!confirm('删除单例「' + id + '」和它的数据？')) return;
    delete state.contentSchema.singletons[id];
    if (state.contentData.singletons) delete state.contentData.singletons[id];
    state.schemaSingletonSel = null;
    markDirty(); renderContentTab();
  }
  function renderSchemaViews(host) {
    const views = Object.entries(state.contentSchema.views || {}).map(([name, rel]) => ({ name, rel }));
    if (!views.length) {
      host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 views。先在「Schema」的 JSON 里加 views，或从 templates/content/views-example 复制一份。'));
      return;
    }
    if (!views.some((view) => view.name === state.contentView)) {
      state.contentView = views[0].name;
      state.contentViewText = null;
      state.contentViewDirty = false;
    }
    const view = views.find((item) => item.name === state.contentView);
    const list = h('div', { class: 'list' });
    for (const item of views) {
      const injects = (state.contentSchema.inject || []).filter((entry) => entry.view === item.name).map((entry) => entry.rule);
      list.appendChild(h('button', { class: 'list-item' + (item.name === state.contentView ? ' active' : ''), onclick: () => { state.contentView = item.name; state.contentViewText = null; state.contentViewDirty = false; renderContentTab(); } },
        h('span', { class: 'nm' }, item.name), h('span', { class: 'meta' }, injects.length ? injects.join(', ') : '未注入')
      ));
    }
    const left = h('div', { class: 'card', style: { padding: '10px' } },
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '视图'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: () => { state.contentViewText = null; renderContentTab(); } }, '刷新')),
      list
    );
    const injects = (state.contentSchema.inject || []).filter((entry) => entry.view === view.name);
    const right = h('div', { class: 'card' });
    right.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
      h('h3', { style: { margin: '0' } }, view.name),
      h('span', { class: 'tag mono' }, 'src/' + view.rel),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, injects.length ? '注入：' + injects.map((entry) => entry.rule).join('、') : '没有 inject 引用这个视图')
    ));
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.contentViewText === null ? '正在读取…' : state.contentViewText });
    ta.addEventListener('input', () => { state.contentViewText = ta.value; state.contentViewDirty = true; markDirty(); });
    const save = h('button', { class: 'primary small', onclick: async (e) => {
      const button = e.currentTarget;
      busy(button, true, '保存中…');
      try {
        if (state.contentViewText === null) { toast('视图还没读完', true); return; }
        await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path: 'src/' + view.rel, content: state.contentViewText } });
        state.contentViewDirty = false;
        toast('视图已保存；重新构建后生效');
      } catch (error) { toast(error.message, true); showError('视图保存失败', error.message); }
      finally { busy(button, false); }
    } }, '保存视图');
    right.appendChild(h('div', { class: 'row', style: { marginBottom: '6px' } }, h('span', { class: 'hint' }, '这是项目自己的渲染代码；保存后执行 mmd_build / 预览才会生效。'), h('div', { class: 'spacer' }), save));
    right.appendChild(ta);
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
    if (state.contentViewText === null) {
      const slug = state.slug;
      const seq = state.viewSeq;
      api('/mmd/api/project/' + encodeURIComponent(slug) + '/file?path=' + encodeURIComponent('src/' + view.rel))
        .then((file) => {
          if (state.slug !== slug || state.contentView !== view.name || state.tab !== 'content' || seq !== state.viewSeq) return;
          state.contentViewText = file.content;
          renderContentTab();
        })
        .catch((error) => {
          if (state.slug !== slug || state.contentView !== view.name || state.tab !== 'content' || seq !== state.viewSeq) return;
          state.contentViewText = '';
          toast('读取视图失败：' + error.message, true);
          renderContentTab();
        });
    }
  }
  function renderSchemaJSON(host) {
    let text = JSON.stringify(state.contentSchema, null, 2);
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: text });
    ta.addEventListener('input', () => { text = ta.value; markDirty(); });
    const save = h('button', { class: 'primary small', onclick: async (e) => {
      const button = e.currentTarget;
      let schema;
      try { schema = JSON.parse(text); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
      await saveSchema(button, schema);
    } }, '解析并保存');
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'hint' }, '整份 content.schema.json。表单页覆盖不到的属性在这里改。'), h('div', { class: 'spacer' }), save));
    host.appendChild(ta);
  }
  async function saveSchema(btn, schemaOverride) {
    const schema = schemaOverride || state.contentSchema;
    busy(btn, true, '保存中…');
    try {
      const result = await api('/mmd/api/project/' + state.slug + '/content-schema', { method: 'POST', body: { schema } });
      state.contentSchema = schema; state.contentData = null; state.contentSummary = null; state.dirty = false;
      toast('Schema 已保存' + (result.dataProblems && result.dataProblems.length ? '；现有数据有 ' + result.dataProblems.length + ' 个待修问题' : ''));
      if (result.dataProblems && result.dataProblems.length) showError('Schema 已保存，但数据需要修', result.dataProblems.join('\n'));
      renderContentTab();
    } catch (error) { toast(error.message, true); showError('Schema 保存失败', error.message); }
    finally { busy(btn, false); }
  }
  function renderSchemaRaw(host) {
    let text = JSON.stringify(state.contentData, null, 2);
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: text });
    ta.addEventListener('input', () => { text = ta.value; markDirty(); });
    const save = h('button', { class: 'primary small', onclick: async (e) => {
      const button = e.currentTarget;
      let data
      try { data = JSON.parse(text) } catch (err) { toast('JSON 解析失败：' + err.message, true); return; }
      if (!guardMissingAssetRefs(data)) return;
      busy(button, true, '保存中…');
      try {
        await api('/mmd/api/project/' + state.slug + '/content', { method: 'POST', body: { data } });
        state.contentData = data; state.dirty = false; state.contentSummary = null;
        toast('内容数据已保存'); renderContentTab();
      } catch (err) { toast(err.message, true); showError('内容数据校验失败', err.message); }
      finally { busy(button, false); }
    } }, '解析并保存');
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'hint' }, '整份内容数据。保存前服务端按 schema 校验。'), h('div', { class: 'spacer' }), save));
    host.appendChild(ta);
  }
  function guardMissingAssetRefs(data) {
    const problems = missingAssetRefs(data);
    if (!problems.length) return true;
    toast(problems[0], true);
    showError('保存前检查未通过', problems.join('\n'));
    return false;
  }
  async function saveSchemaData(btn) {
    if (!state.contentData) return;
    if (!guardMissingAssetRefs(state.contentData)) return;
    busy(btn, true, '保存中…');
    try {
      await api('/mmd/api/project/' + state.slug + '/content', { method: 'POST', body: { data: state.contentData } });
      state.dirty = false;
      state.contentSchema = null; state.contentData = null; state.contentSummary = null;
      toast('内容数据已保存');
      renderContentTab();
    } catch (e) { toast('保存失败', true); showError('内容数据校验失败', e.message); }
    finally { busy(btn, false); }
  }

  // ---------- files ----------
  async function renderFilesTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取文件树…');
    try {
      if (!state.tree) {
        const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/tree?path=');
        if (!viewWorkCurrent(seq)) return;
        state.tree = data.tree;
      }
      if (!viewWorkCurrent(seq)) return;
      renderFiles(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取文件树失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => { state.tree = null; renderFilesTab(); } },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function renderFiles(view) {
    clear(view);
    const left = h('div', { class: 'card', style: { padding: '10px' } });
    left.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '文件'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: async () => { state.tree = null; state.files = null; await renderFilesTab(); } }, '刷新')));
    const treeHost = h('div', { class: 'tree' });
    const drawTree = (nodes, host, depth = 0) => {
      for (const n of nodes || []) {
        if (n.type === 'dir') {
          const kids = h('div', { class: 'children' });
          const icon = h('span', { class: 'ic', 'aria-hidden': 'true' }, '▾');
          const node = h('div', { class: 'node', role: 'button', tabindex: '0', 'aria-expanded': 'true' },
            icon, h('span', {}, n.name)
          );
          const toggle = () => {
            const hidden = kids.style.display === 'none';
            kids.style.display = hidden ? '' : 'none';
            node.setAttribute('aria-expanded', hidden ? 'true' : 'false');
            icon.textContent = hidden ? '▾' : '▸';
          };
          node.addEventListener('click', toggle);
          node.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
          });
          host.appendChild(node); host.appendChild(kids); drawTree(n.children || [], kids, depth + 1);
        } else {
          const active = state.filePath === n.path;
          const node = h('div', { class: 'node' + (active ? ' active' : ''), role: 'button', tabindex: '0', onclick: () => openFile(n) },
            h('span', { class: 'ic', 'aria-hidden': 'true' }, TEXT_RE.test(n.name) ? '·' : '×'), h('span', {}, n.name), h('span', { class: 'dim', style: { marginLeft: 'auto', fontSize: '10px' } }, bytes(n.bytes))
          );
          node.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openFile(n); }
          });
          host.appendChild(node);
        }
      }
    };
    drawTree(state.tree, treeHost);
    left.appendChild(treeHost);
    const right = h('div', { class: 'card' });
    if (!state.filePath) right.appendChild(h('div', { class: 'empty-card' }, '点左侧文本文件查看/编辑。只用 src/ 下白名单文件可保存。'));
    else {
      const ok = isWritableFile(state.filePath);
      const pathLabel = h('span', { class: 'path mono' }, state.filePath);
      const save = h('button', { class: 'primary small', disabled: !ok, onclick: () => saveFile(save) }, ok ? '保存' : '只读');
      const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.fileText ?? '' });
      ta.addEventListener('input', () => { state.fileText = ta.value; state.fileDirty = true; markDirty(); });
      right.appendChild(h('div', { class: 'editor-head' }, h('h2', {}, '文件编辑'), pathLabel, h('div', { class: 'spacer' }), ok ? h('span', { class: 'hint' }, '白名单') : h('span', { class: 'hint' }, '只读'), save));
      if (!ok) right.appendChild(h('div', { class: 'notice' }, '该文件不在写入白名单：人设、开场白、世界书、发布信息、内容数据、资产表、sbk.config.json、src/presets/*.json、src/rules/*.{js,css,html,txt}、src/views/*、src/tests/*.json。'));
      right.appendChild(ta);
      state.saveAction = ok ? () => saveFile(save) : null;
    }
    view.appendChild(h('div', { class: 'split wide' }, left, right));
  }
  async function openFile(n) {
    if (!TEXT_RE.test(n.name)) { toast('二进制/媒体文件请到资产页查看', true); return; }
    if (n.bytes > 3 * 1024 * 1024) { toast('文件超过 3MB，工作台不打开', true); return; }
    const seq = state.viewSeq;
    const slug = state.slug;
    const token = ++state.fileToken;
    try {
      const f = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/file?path=' + encodeURIComponent(n.path));
      if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug || state.tab !== 'files') return;
      state.filePath = n.path; state.fileText = f.content; state.fileDirty = false; state.dirty = false;
      renderFilesTab();
    } catch (e) {
      if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug) return;
      toast(e.message, true);
    }
  }
  async function saveFile(btn) {
    if (!state.filePath) return;
    busy(btn, true, '保存中…');
    try {
      await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path: state.filePath, content: state.fileText ?? '' } });
      state.dirty = false; state.fileDirty = false; toast('已保存 ' + state.filePath);
      state.tree = null; renderFilesTab();
    } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
    finally { busy(btn, false); }
  }

  // ---------- rules ----------
  async function renderRulesTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取规则…');
    try {
      const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/rules');
      if (!viewWorkCurrent(seq)) return;
      state.rules = data.rules || [];
      drawRules(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取规则失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => renderRulesTab() },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function drawRules(view) {
    clear(view);
    const rules = state.rules || [];
    if (!rules.length) {
      view.appendChild(h('div', { class: 'empty' }, '这个项目还没有场景规则。在 src/sbk.config.json 的 sceneRules 里添加，或把大脚本放到 src/rules/ 后用 @file: 引用。'));
      return;
    }
    const split = h('div', { class: 'split wide' });
    const left = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '场景规则'), h('div', { class: 'spacer' }), h('span', { class: 'hint' }, rules.length + ' 条'))
    );
    const list = h('div', { class: 'list', style: { marginTop: '8px', maxHeight: 'calc(100vh - 300px)', overflow: 'auto' } });
    for (const rule of rules) {
      list.appendChild(h('button', { class: 'list-item' + (rule.scriptName === state.ruleName ? ' active' : ''), onclick: () => selectRule(rule.scriptName) },
        h('span', { class: 'idx' }, String(rule.index + 1).padStart(2, '0')),
        h('span', { class: 'nm' }, rule.scriptName),
        h('span', { class: 'meta' }, rule.kind + ' · ' + bytes(rule.bytes))
      ));
    }
    left.appendChild(list);
    split.appendChild(left);

    const right = h('div', { class: 'card' });
    if (!state.ruleName) {
      right.appendChild(h('div', { class: 'hint' }, '从左侧选一条规则。'));
    } else {
      const meta = state.ruleMeta || rules.find((r) => r.scriptName === state.ruleName) || {};
      const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.ruleText || '' });
      const count = h('span', { class: 'count' }, (state.ruleText || '').length + ' 字符');
      ta.addEventListener('input', () => {
        state.ruleText = ta.value; state.ruleDirty = true; state.dirty = true;
        count.textContent = ta.value.length + ' 字符';
      });
      const save = h('button', { class: 'primary small' }, '保存规则');
      const saveRule = async () => {
        busy(save, true, '保存中…');
        try {
          const r = await api('/mmd/api/project/' + state.slug + '/rule', { method: 'POST', body: { name: state.ruleName, replaceString: state.ruleText } });
          state.ruleMeta = r; state.ruleDirty = false; state.dirty = false;
          toast('已保存：' + r.scriptName + ' · ' + bytes(r.bytes));
          state.rules = null;
          await renderRulesTab();
        } catch (e) {
          toast('保存失败：' + e.message, true);
          showError('规则未写入', e.message);
        } finally { busy(save, false); }
      };
      save.addEventListener('click', saveRule);
      state.saveAction = saveRule;
      right.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
        h('h2', { style: { margin: '0', fontSize: '15px' } }, state.ruleName),
        h('span', { class: 'tag' }, meta.kind || 'text'),
        h('span', { class: 'tag' }, meta.source === 'file' ? '外置文件' : '内联'),
        h('span', { class: 'hint mono' }, meta.file || 'sbk.config.json'),
        h('div', { class: 'spacer' }),
        count,
        save
      ));
      right.appendChild(h('div', { class: 'hint', style: { marginBottom: '8px' } },
        '保存前会跑脚本语法检查；图片 / 音频 / 视频 / 其他资产不在这里，去「资产」页。'));
      right.appendChild(ta);
    }
    split.appendChild(right);
    view.appendChild(split);
  }
  async function selectRule(name) {
    if (state.ruleDirty && !window.confirm('当前规则还没保存，放弃修改？')) return;
    const seq = state.viewSeq;
    const slug = state.slug;
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/rule?name=' + encodeURIComponent(name));
      if (seq !== state.viewSeq || slug !== state.slug || state.tab !== 'rules') return;
      state.ruleName = name; state.ruleText = r.replaceString; state.ruleMeta = r; state.ruleDirty = false;
      drawRules(clear($('#view')));
    } catch (e) {
      if (seq !== state.viewSeq || slug !== state.slug) return;
      toast('读取规则失败：' + e.message, true);
    }
  }

  // ---------- assets ----------
  const ASSET_TYPE_LABELS = { image: '图片', audio: '音频', video: '视频', other: '其他' };
  const ASSET_TYPES = ['image', 'audio', 'video', 'other'];
  function assetTypeOf(item) {
    const type = item && item.type;
    if (ASSET_TYPE_LABELS[type]) return type;
    const s = String(item && item.src || '');
    if (/^data:image\//i.test(s)) return 'image';
    if (/^data:audio\//i.test(s)) return 'audio';
    if (/^data:video\//i.test(s)) return 'video';
    const ext = (s.split(/[?#]/)[0].match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp'].includes(ext)) return 'image';
    if (['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'].includes(ext)) return 'audio';
    if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) return 'video';
    return 'other';
  }
  function isRemoteAsset(src) {
    return /^https?:\/\/[^\s]+$/i.test(src) || /^data:(image|audio|video)\//i.test(src);
  }
  async function renderAssetsTab() {
    const seq = beginViewWork();
    viewState('loading', '正在读取资产…');
    try {
      const art = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork');
      if (!viewWorkCurrent(seq)) return;
      state.artwork = art.items || [];
      state.artworkGroups = art.groups || [];
      renderAssets(clear($('#view')));
    } catch (e) {
      if (!viewWorkCurrent(seq)) return;
      viewState('error', '读取资产失败', readErrorText(e), [
        { label: '重试', class: 'primary small', onClick: () => { state.artwork = null; renderAssetsTab(); } },
        { label: '返回概览', class: 'ghost small', onClick: () => switchTab('overview', true) }
      ]);
    } finally { endViewWork(seq); }
  }
  function artThumb(item) {
    const type = assetTypeOf(item);
    const s = String(item && item.src || '');
    const icon = (ch) => h('div', { class: 'art-thumb', style: { display: 'grid', placeItems: 'center', fontSize: '18px' } }, ch);
    if (type === 'audio') return icon('♫');
    if (type === 'video') return icon('▶');
    if (type === 'image') return h('img', { class: 'art-thumb', src: s, alt: '', loading: 'lazy' });
    return icon('▤');
  }
  function openArtworkItem(item) {
    const type = assetTypeOf(item);
    const src = String(item.src || '');
    const content = h('div');
    if (type === 'image') content.appendChild(h('img', { src, style: { maxWidth: '74vw', maxHeight: '72vh', borderRadius: '8px', background: '#0b0c0f' } }));
    else if (type === 'video') content.appendChild(h('video', { src, controls: true, autoplay: true, style: { maxWidth: '74vw', maxHeight: '72vh', borderRadius: '8px' } }));
    else if (type === 'audio') content.appendChild(h('audio', { src, controls: true, autoplay: true, style: { width: '460px' } }));
    else content.appendChild(h('div', { class: 'hint' }, '该类型不内嵌预览；用「新窗口打开」查看。'));
    openModal(frag(
      h('div', { class: 'row', style: { marginBottom: '10px' } },
        h('h2', { style: { margin: '0', fontSize: '15px' } }, item.name || '(未命名)'),
        h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type]),
        h('div', { class: 'spacer' }),
        h('a', { class: 'tag', href: src, target: '_blank', rel: 'noopener noreferrer' }, '新窗口打开')
      ),
      h('div', { class: 'hint mono', style: { marginBottom: '10px', wordBreak: 'break-all' } }, src),
      content
    ));
  }
  const ASSET_TAG_SUGGESTIONS = ['立绘', '场景', '道具', '界面', '音乐', '音效', '视频', '背景'];
  function copyAssetRef(text, label) {
    const done = () => toast('已复制 ' + label + '：' + text);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        try {
          const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
          done();
        } catch { toast('复制失败，请手动复制：' + text, true); }
      });
      return;
    }
    try {
      const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      done();
    } catch { toast('复制失败，请手动复制：' + text, true); }
  }
  function parseAssetTags(raw) {
    const seen = new Set();
    const out = [];
    for (const part of String(raw || '').split(/[\s,，、;；]+/)) {
      const t = part.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
    return out;
  }
  async function persistArtwork(nextItems, nextGroups, msg) {
    try {
      const saved = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork', {
        method: 'POST',
        body: { items: nextItems, groups: nextGroups }
      });
      if (saved.artwork) {
        state.artwork = saved.artwork.items || [];
        state.artworkGroups = saved.artwork.groups || [];
      } else {
        state.artwork = nextItems;
        state.artworkGroups = nextGroups;
      }
      if (state.summary) state.summary.artworkCount = state.artwork.length;
      renderAssets(clear($('#view')));
      toast(msg || '资产表已保存');
      return true;
    } catch (e) {
      toast('资产表保存失败：' + e.message, true);
      await renderAssetsTab();
      return false;
    }
  }
  async function setAssetAsPublishCover(item, btn) {
    if (!item || !item.name) return;
    if (btn) busy(btn, true, '设置中…');
    try {
      const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish', {
        method: 'POST',
        body: { cover: '@' + item.name }
      });
      if (res.publish) {
        state.publish = res.publish;
        state.publishValidation = res.validation || null;
        state.publishSheet = res.sheet || '';
        if (state.summary) state.summary.publish = res.publish;
      }
      toast('已将 @' + item.name + ' 设为发布封面（预览背景同步生效）');
    } catch (e) {
      toast('设为封面失败：' + e.message, true);
    } finally { if (btn) busy(btn, false); }
  }
  function openAssetTagsModal(index) {
    const item = (state.artwork || [])[index];
    if (!item) return;
    let draft = Array.isArray(item.tags) ? item.tags.slice() : [];
    const known = new Set(ASSET_TAG_SUGGESTIONS);
    for (const x of state.artwork || []) {
      for (const t of Array.isArray(x.tags) ? x.tags : []) known.add(String(t));
    }
    const chipsHost = h('div', { class: 'chips', style: { marginTop: '8px' } });
    const suggestHost = h('div', { class: 'chips', style: { marginTop: '6px' } });
    const draw = () => {
      clear(chipsHost);
      if (!draft.length) chipsHost.appendChild(h('span', { class: 'hint' }, '暂无标签'));
      for (const t of draft) {
        chipsHost.appendChild(h('span', { class: 'chip on' }, t, h('button', {
          type: 'button',
          title: '移除标签',
          onclick: () => { draft = draft.filter((v) => v !== t); draw(); }
        }, '×')));
      }
      clear(suggestHost);
      for (const t of known) {
        if (draft.includes(t)) continue;
        suggestHost.appendChild(h('button', {
          class: 'chip',
          type: 'button',
          onclick: () => { draft = [...draft, t]; draw(); }
        }, '+ ' + t));
      }
    };
    const customInput = h('input', { placeholder: '输入自定义标签，回车或点添加…', style: { flex: '1' } });
    const addCustom = () => {
      const parsed = parseAssetTags(customInput.value);
      if (!parsed.length) return;
      for (const t of parsed) {
        if (!draft.includes(t)) draft.push(t);
        known.add(t);
      }
      customInput.value = '';
      draw();
    };
    customInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addCustom(); } });
    draw();
    openModal(frag(
      h('h2', { style: { margin: '0 0 6px', fontSize: '15px' } }, '管理标签 · ' + (item.name || '(未命名)')),
      h('div', { class: 'hint' }, '标签用于资产筛选与默认分组；不直接写入导出卡包。'),
      h('div', { style: { marginTop: '10px', fontSize: '11.5px', color: 'var(--muted)' } }, '当前标签'),
      chipsHost,
      h('div', { style: { marginTop: '12px', fontSize: '11.5px', color: 'var(--muted)' } }, '快速添加建议标签'),
      suggestHost,
      h('div', { class: 'row', style: { marginTop: '12px' } },
        customInput,
        h('button', { class: 'small', type: 'button', onclick: addCustom }, '+ 添加')
      ),
      h('div', { class: 'row', style: { marginTop: '16px', justifyContent: 'flex-end' } },
        h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
        h('button', { class: 'small primary', type: 'button', onclick: async (ev) => {
          busy(ev.currentTarget, true, '保存中…');
          const next = (state.artwork || []).slice();
          const updated = { ...item };
          if (draft.length) updated.tags = draft.slice();
          else delete updated.tags;
          next[index] = updated;
          closeModal();
          await persistArtwork(next, state.artworkGroups || [], '标签已保存');
        } }, '保存标签')
      )
    ), '管理资产标签');
  }
  function openAssetEditModal(index) {
    const item = (state.artwork || [])[index];
    if (!item) return;
    const oldName = String(item.name || '');
    const nameInput = h('input', { value: oldName, placeholder: '唯一资产名，如 邻居 / BGM' });
    const srcInput = h('input', { value: String(item.src || ''), placeholder: 'https://… 或 data:image/…' });
    const typeSelect = h('select', {},
      h('option', { value: '', selected: !item.type }, '自动判断（当前：' + ASSET_TYPE_LABELS[assetTypeOf(item)] + '）'),
      h('option', { value: 'image', selected: item.type === 'image' }, '图片'),
      h('option', { value: 'audio', selected: item.type === 'audio' }, '音频'),
      h('option', { value: 'video', selected: item.type === 'video' }, '视频'),
      h('option', { value: 'other', selected: item.type === 'other' }, '其他')
    );
    const noteInput = h('input', { value: String(item.note || ''), placeholder: '可选备注，如 角色立绘-常服 / 深夜场景背景' });
    const tagsInput = h('input', { value: Array.isArray(item.tags) ? item.tags.join(' ') : '', placeholder: '多个标签用空格或逗号分隔' });
    const save = async (ev) => {
      const name = nameInput.value.trim();
      const src = srcInput.value.trim();
      if (!name || !src) { toast('资产名和外链地址都要填', true); return; }
      if ((state.artwork || []).some((x, i) => i !== index && x.name === name)) {
        toast('资产名重复：' + name, true); return;
      }
      if (!isRemoteAsset(src)) { toast('只接受 http(s) 外链或 data:image/audio/video URL', true); return; }
      busy(ev.currentTarget, true, '保存中…');
      const nextItem = { ...item, name, src };
      if (typeSelect.value) nextItem.type = typeSelect.value;
      else delete nextItem.type;
      const note = noteInput.value.trim();
      if (note) nextItem.note = note;
      else delete nextItem.note;
      const tags = parseAssetTags(tagsInput.value);
      if (tags.length) nextItem.tags = tags;
      else delete nextItem.tags;
      const nextItems = (state.artwork || []).slice();
      nextItems[index] = nextItem;
      let nextGroups = (state.artworkGroups || []).slice();
      if (name !== oldName && nextGroups.length) {
        nextGroups = nextGroups.map((g) => ({
          ...g,
          items: Array.isArray(g.items) ? g.items.map((n) => (n === oldName ? name : n)) : [],
          default: g.default === oldName ? name : g.default
        }));
      }
      closeModal();
      await persistArtwork(nextItems, nextGroups, '资产已更新');
    };
    openModal(frag(
      h('h2', { style: { margin: '0 0 10px', fontSize: '15px' } }, '编辑资产'),
      h('div', { class: 'field' }, h('label', {}, '资产名 *'), nameInput),
      h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, '外链地址 *'), srcInput),
      h('div', { class: 'g2', style: { marginTop: '10px' } },
        h('div', { class: 'field' }, h('label', {}, '类型'), typeSelect),
        h('div', { class: 'field' }, h('label', {}, '标签（空格/逗号分隔）'), tagsInput)
      ),
      h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, '备注说明'), noteInput),
      h('div', { class: 'hint', style: { marginTop: '8px' } }, '改名时会自动同步更新显式资产组里的同名引用；内容库与规则里的 @旧名 请按需检查。'),
      h('div', { class: 'row', style: { marginTop: '16px', justifyContent: 'flex-end' } },
        h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
        h('button', { class: 'small primary', type: 'button', onclick: save }, '保存修改')
      )
    ), '编辑资产');
  }
  function openBatchImportModal() {
    const ta = h('textarea', {
      rows: 9,
      placeholder: '每行一条，支持空格 / Tab / 逗号分隔：\n\n立绘-常服 https://example.com/char.png 角色默认立绘\n夜晚街道, https://example.com/street.webp, 场景图\n主界面BGM\thttps://example.com/bgm.mp3\t循环背景音',
      style: { width: '100%', fontFamily: 'var(--mono)', fontSize: '12px', marginTop: '8px' }
    });
    const commonTagsInput = h('input', { placeholder: '统一附加标签（可选，空格/逗号分隔，如 立绘）' });
    const run = async (ev) => {
      const lines = ta.value.split(/\r?\n/);
      const commonTags = parseAssetTags(commonTagsInput.value);
      const existing = new Set((state.artwork || []).map((x) => x.name));
      const added = [];
      const skipped = [];
      lines.forEach((raw, idx) => {
        const line = raw.trim();
        if (!line || line.startsWith('#') || line.startsWith('//')) return;
        let parts;
        if (line.includes('\t')) parts = line.split('\t').map((s) => s.trim()).filter(Boolean);
        else if (/[，,]/.test(line)) parts = line.split(/[，,]/).map((s) => s.trim()).filter(Boolean);
        else {
          const m = line.match(/^(\S+)\s+(\S+)(?:\s+([\s\S]+))?$/);
          parts = m ? [m[1], m[2], (m[3] || '').trim()].filter(Boolean) : [line];
        }
        if (parts.length < 2) { skipped.push('第 ' + (idx + 1) + ' 行格式不足（需“名字 外链”）'); return; }
        const [name, src, note] = parts;
        if (existing.has(name)) { skipped.push('第 ' + (idx + 1) + ' 行重名已跳过：' + name); return; }
        if (!isRemoteAsset(src)) { skipped.push('第 ' + (idx + 1) + ' 行链接无效：' + name); return; }
        existing.add(name);
        const item = { name, src };
        if (note) item.note = note;
        if (commonTags.length) item.tags = commonTags.slice();
        added.push(item);
      });
      if (!added.length) {
        toast(skipped.length ? skipped[0] : '没有可导入的有效行', true);
        return;
      }
      busy(ev.currentTarget, true, '导入中…');
      closeModal();
      const msg = '已导入 ' + added.length + ' 条资产' + (skipped.length ? '（跳过 ' + skipped.length + ' 行）' : '');
      await persistArtwork([...(state.artwork || []), ...added], state.artworkGroups || [], msg);
    };
    openModal(frag(
      h('h2', { style: { margin: '0 0 6px', fontSize: '15px' } }, '批量粘贴导入资产'),
      h('div', { class: 'hint' }, '每行一条，格式为「资产名 外链 [备注]」（支持空格、逗号或 Tab 分隔）；只接受 http(s) 或 data:image/audio/video URL，自动跳过重名行。'),
      ta,
      h('div', { class: 'field', style: { marginTop: '10px' } },
        h('label', {}, '为本批导入统一打标签（可选）'),
        commonTagsInput
      ),
      h('div', { class: 'row', style: { marginTop: '14px', justifyContent: 'flex-end' } },
        h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
        h('button', { class: 'small primary', type: 'button', onclick: run }, '开始导入')
      )
    ), '批量粘贴导入');
  }
  function assetAddCard() {
    const nameInput = h('input', { placeholder: '例：邻居 / 主界面BGM / 夜空背景', 'aria-label': '新资产名字' });
    const urlInput = h('input', { placeholder: 'https://… 或 data:image/…', 'aria-label': '新资产外链地址' });
    const typeInput = h('select', { title: '文件类型', 'aria-label': '新资产类型' },
      h('option', { value: '' }, '自动判断'),
      h('option', { value: 'image' }, '图片'),
      h('option', { value: 'audio' }, '音频'),
      h('option', { value: 'video' }, '视频'),
      h('option', { value: 'other' }, '其他')
    );
    const noteInput = h('input', { placeholder: '可选备注，如 角色常服立绘 / 走廊场景', 'aria-label': '新资产备注' });
    const tagsInput = h('input', { placeholder: '初始标签（空格或逗号分隔），如 立绘 角色', 'aria-label': '新资产标签' });
    const submit = async (ev) => {
      const btn = ev && ev.currentTarget && ev.currentTarget.tagName === 'BUTTON' ? ev.currentTarget : addBtn;
      const name = nameInput.value.trim();
      const src = urlInput.value.trim();
      if (!name || !src) { toast('资产名和外链地址都要填', true); (name ? urlInput : nameInput).focus(); return; }
      if ((state.artwork || []).some((x) => x.name === name)) { toast('资产名重复：' + name, true); nameInput.focus(); return; }
      if (!isRemoteAsset(src)) { toast('只接受 http(s) 外链或 data:image/audio/video URL', true); urlInput.focus(); return; }
      const item = { name, src };
      if (typeInput.value) item.type = typeInput.value;
      const note = noteInput.value.trim();
      if (note) item.note = note;
      const tags = parseAssetTags(tagsInput.value);
      if (tags.length) item.tags = tags;
      busy(btn, true, '添加中…');
      await persistArtwork([...(state.artwork || []), item], state.artworkGroups || [], '已添加资产：' + name);
    };
    const addBtn = h('button', { class: 'primary', type: 'button', onclick: submit }, '+ 添加资产');
    for (const inp of [nameInput, urlInput, noteInput, tagsInput]) {
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
    }
    return h('div', { class: 'card asset-add-card' },
      h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, '添加新资产'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '内容库填 @资产名 · 规则/配置填 {{asset:资产名}} · 本地封面图请在「发布信息」上传')
      ),
      h('div', { class: 'asset-add-grid' },
        h('div', { class: 'field' }, h('label', {}, '资产名 *'), nameInput),
        h('div', { class: 'field' }, h('label', {}, '外链地址 *（http(s) / data URL）'), urlInput),
        h('div', { class: 'field' }, h('label', {}, '类型'), typeInput)
      ),
      h('div', { class: 'asset-add-row2' },
        h('div', { class: 'field' }, h('label', {}, '备注说明（可选）'), noteInput),
        h('div', { class: 'field' }, h('label', {}, '初始标签（可选）'), tagsInput),
        addBtn
      )
    );
  }
  function assetActionButtons(item, index, type) {
    const name = item.name || '';
    const remove = async () => {
      if (!window.confirm('确定删除资产「' + name + '」吗？（显式资产组里如有引用将一并移除）')) return;
      const nextItems = (state.artwork || []).filter((_, i) => i !== index);
      const nextGroups = (state.artworkGroups || []).map((g) => {
        const members = Array.isArray(g.items) ? g.items.filter((n) => n !== name) : [];
        return { ...g, items: members, default: members.includes(g.default) ? g.default : (members[0] || '') };
      }).filter((g) => g.items.length > 0);
      await persistArtwork(nextItems, nextGroups, '已删除资产：' + name);
    };
    return frag(
      h('button', { class: 'ghost', type: 'button', title: '复制内容库引用 @' + name, onclick: () => copyAssetRef('@' + name, '内容引用') }, '@名'),
      h('button', { class: 'ghost', type: 'button', title: '复制构建占位符 {{asset:' + name + '}}', onclick: () => copyAssetRef('{{asset:' + name + '}}', '占位符') }, '{{}}'),
      type === 'image' ? h('button', { class: 'ghost', type: 'button', title: '将此图设为发布封面与预览背景', onclick: (ev) => setAssetAsPublishCover(item, ev.currentTarget) }, '设为封面') : null,
      h('button', { class: 'ghost', type: 'button', title: '编辑名称、外链、备注与标签', onclick: () => openAssetEditModal(index) }, '编辑'),
      h('button', { class: 'danger', type: 'button', title: '删除这条资产', onclick: remove }, '删除')
    );
  }
  function assetTagStrip(item, index) {
    const tags = Array.isArray(item.tags) ? item.tags : [];
    const removeTag = async (tag) => {
      const next = (state.artwork || []).slice();
      const updated = { ...item };
      const rest = tags.filter((t) => t !== tag);
      if (rest.length) updated.tags = rest;
      else delete updated.tags;
      next[index] = updated;
      await persistArtwork(next, state.artworkGroups || [], '已移除标签：' + tag);
    };
    return h('div', { class: 'asset-card-tags' },
      tags.map((t) => h('span', { class: 'chip on' }, String(t), h('button', {
        type: 'button',
        title: '移除标签 ' + t,
        onclick: () => removeTag(t)
      }, '×'))),
      h('button', { class: 'chip', type: 'button', title: '添加或管理标签', onclick: () => openAssetTagsModal(index) }, '+ 标签')
    );
  }
  function assetCardElement(item, index) {
    const type = assetTypeOf(item);
    const src = String(item.src || '');
    let media;
    if (type === 'image') {
      const img = h('img', { src, alt: item.name || '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => {
        img.style.display = 'none';
        if (!media.querySelector('.asset-img-err')) {
          media.appendChild(h('div', { class: 'hint asset-img-err', style: { padding: '8px', textAlign: 'center' } }, '外链图片未加载（点此查看链接）'));
        }
      });
      media = h('div', { class: 'asset-card-media', title: '点击放大预览', onclick: () => openArtworkItem(item) },
        img,
        h('span', { class: 'asset-card-badge' }, ASSET_TYPE_LABELS[type])
      );
    } else if (type === 'audio') {
      media = h('div', { class: 'asset-card-media audio-box' },
        h('div', { class: 'row', style: { width: '100%' } },
          h('span', { style: { fontSize: '18px' } }, '♫'),
          h('span', { class: 'hint' }, '音频外链 · 可直接试听'),
          h('div', { class: 'spacer' }),
          h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type])
        ),
        h('audio', { src, controls: true, preload: 'none' })
      );
    } else {
      media = h('div', { class: 'asset-card-media', title: '点击查看预览', onclick: () => openArtworkItem(item) },
        h('div', { style: { fontSize: '30px', opacity: '.72' } }, type === 'video' ? '▶' : '▤'),
        h('span', { class: 'asset-card-badge' }, ASSET_TYPE_LABELS[type])
      );
    }
    return h('div', { class: 'asset-card' },
      media,
      h('div', { class: 'asset-card-body' },
        h('div', { class: 'asset-card-title', title: item.name || '' }, item.name || '(未命名)'),
        h('div', { class: 'asset-card-note', title: (item.note ? item.note + '\n' : '') + src }, item.note || src),
        assetTagStrip(item, index),
        h('div', { class: 'asset-card-actions' }, assetActionButtons(item, index, type))
      )
    );
  }
  function assetListRowElement(item, index) {
    const type = assetTypeOf(item);
    const src = String(item.src || '');
    return h('div', { class: 'asset-list-row' },
      h('div', { style: { cursor: 'pointer' }, title: '点击预览', onclick: () => openArtworkItem(item) }, artThumb(item)),
      h('div', { class: 'asset-list-main' },
        h('div', { class: 'row', style: { gap: '6px' } },
          h('strong', { style: { fontSize: '13px' } }, item.name || '(未命名)'),
          h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type]),
          item.note ? h('span', { class: 'hint' }, item.note) : null
        ),
        h('div', { class: 'asset-list-url', title: src }, src),
        h('div', { style: { marginTop: '4px' } }, assetTagStrip(item, index))
      ),
      h('div', { class: 'row', style: { gap: '5px', flexWrap: 'wrap' } },
        h('button', { class: 'small ghost', type: 'button', onclick: () => openArtworkItem(item) }, '预览'),
        assetActionButtons(item, index, type)
      )
    );
  }
  function assetBrowserSection() {
    const items = state.artwork || [];
    const counts = { all: items.length, image: 0, audio: 0, video: 0, other: 0 };
    const allTags = new Set();
    let untaggedCount = 0;
    const indexed = items.map((item, index) => {
      const type = assetTypeOf(item);
      counts[type] = (counts[type] || 0) + 1;
      const tags = Array.isArray(item.tags) ? item.tags.map((t) => String(t)) : [];
      if (!tags.length) untaggedCount += 1;
      for (const t of tags) allTags.add(t);
      return { item, index, type, tags };
    });

    const host = h('div');
    const resultsHost = h('div');
    const countLabel = h('span', { class: 'hint' });

    const drawResults = () => {
      clear(resultsHost);
      const q = (state.assetQuery || '').trim().toLowerCase();
      const typeFilter = state.assetTypeFilter || 'all';
      const tagFilter = state.assetTagFilter || '';
      const filtered = indexed.filter(({ item, type, tags }) => {
        if (typeFilter !== 'all' && type !== typeFilter) return false;
        if (tagFilter === '__untagged__' && tags.length > 0) return false;
        if (tagFilter && tagFilter !== '__untagged__' && !tags.includes(tagFilter)) return false;
        if (q) {
          const hay = [item.name, item.note, item.src, ...tags].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const isFiltered = typeFilter !== 'all' || !!tagFilter || !!q;
      countLabel.textContent = isFiltered
        ? ('匹配 ' + filtered.length + ' / 共 ' + items.length + ' 条')
        : ('共 ' + items.length + ' 条资产');
      if (!items.length) {
        resultsHost.appendChild(h('div', { class: 'card', style: { marginTop: '12px', textAlign: 'center', padding: '28px 16px' } },
          h('div', { style: { fontSize: '14px', fontWeight: '600', marginBottom: '6px' } }, '还没有外链资产'),
          h('div', { class: 'hint' }, '在上方「添加新资产」填入资产名和 http(s) 外链即可添加，或点右上角「批量粘贴导入」一次导入多条。')
        ));
        return;
      }
      if (!filtered.length) {
        resultsHost.appendChild(h('div', { class: 'card', style: { marginTop: '12px', textAlign: 'center', padding: '24px 16px' } },
          h('div', { class: 'hint', style: { marginBottom: '10px' } }, '当前筛选条件下没有匹配的资产。'),
          h('button', { class: 'small', type: 'button', onclick: () => {
            state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
            renderAssets(clear($('#view')));
          } }, '重置筛选')
        ));
        return;
      }
      if (state.assetView === 'list') {
        const list = h('div', { class: 'asset-list' });
        for (const row of filtered) list.appendChild(assetListRowElement(row.item, row.index));
        resultsHost.appendChild(list);
      } else {
        const grid = h('div', { class: 'asset-cards' });
        for (const row of filtered) grid.appendChild(assetCardElement(row.item, row.index));
        resultsHost.appendChild(grid);
      }
    };

    const typeSeg = h('div', { class: 'subtabs' });
    const typeDefs = [['all', '全部'], ['image', '图片'], ['audio', '音频'], ['video', '视频'], ['other', '其他']];
    const typeButtons = [];
    for (const [key, label] of typeDefs) {
      if (key !== 'all' && counts[key] === 0 && state.assetTypeFilter !== key) continue;
      const btn = h('button', {
        class: (state.assetTypeFilter === key ? 'active' : ''),
        type: 'button',
        onclick: () => {
          state.assetTypeFilter = key;
          for (const [k, b] of typeButtons) b.classList.toggle('active', k === key);
          drawResults();
        }
      }, label + ' (' + counts[key] + ')');
      typeButtons.push([key, btn]);
      typeSeg.appendChild(btn);
    }

    const searchInput = h('input', {
      type: 'search',
      value: state.assetQuery || '',
      placeholder: '搜索名字 / 备注 / 标签 / 链接…',
      'aria-label': '搜索资产',
      oninput: (ev) => { state.assetQuery = ev.target.value; drawResults(); }
    });

    const tagSelect = h('select', {
      'aria-label': '按标签筛选',
      onchange: (ev) => { state.assetTagFilter = ev.target.value; drawResults(); }
    },
      h('option', { value: '', selected: !state.assetTagFilter }, '全部标签'),
      [...allTags].sort().map((t) => h('option', { value: t, selected: state.assetTagFilter === t }, '标签：' + t)),
      untaggedCount ? h('option', { value: '__untagged__', selected: state.assetTagFilter === '__untagged__' }, '未打标签 (' + untaggedCount + ')') : null
    );

    const viewSeg = h('div', { class: 'subtabs' });
    const gridBtn = h('button', {
      class: state.assetView !== 'list' ? 'active' : '',
      type: 'button',
      onclick: () => {
        state.assetView = 'grid';
        gridBtn.classList.add('active'); listBtn.classList.remove('active');
        drawResults();
      }
    }, '网格');
    const listBtn = h('button', {
      class: state.assetView === 'list' ? 'active' : '',
      type: 'button',
      onclick: () => {
        state.assetView = 'list';
        listBtn.classList.add('active'); gridBtn.classList.remove('active');
        drawResults();
      }
    }, '列表');
    viewSeg.appendChild(gridBtn);
    viewSeg.appendChild(listBtn);

    host.appendChild(h('div', { class: 'asset-filter-bar' },
      typeSeg,
      searchInput,
      tagSelect,
      countLabel,
      viewSeg
    ));
    host.appendChild(resultsHost);
    drawResults();
    return host;
  }
  async function saveAssetGroups(groups, btn) {
    if (btn) busy(btn, true, '保存中…');
    try {
      const saved = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork-groups', {
        method: 'POST',
        body: { groups }
      });
      if (saved.artwork) {
        state.artwork = saved.artwork.items || [];
        state.artworkGroups = saved.artwork.groups || [];
      } else if (Array.isArray(saved.groups)) {
        state.artworkGroups = saved.groups;
      }
      renderAssets(clear($('#view')));
      toast('资产组已保存');
    } catch (e) {
      toast('资产组保存失败：' + e.message, true);
      showError('资产组保存失败', readErrorText(e));
    } finally { if (btn) busy(btn, false); }
  }
  function assetGroupsCard() {
    const items = state.artwork || [];
    const groups = (state.artworkGroups || []).map((g) => ({
      key: String(g.key || ''),
      label: String(g.label || g.key || ''),
      items: Array.isArray(g.items) ? g.items.slice() : [],
      default: String(g.default || (Array.isArray(g.items) && g.items[0]) || '')
    }));
    const itemNames = items.map((x) => x.name).filter(Boolean);
    const saveGroupsBtn = h('button', { class: 'small primary', type: 'button', onclick: (e) => saveAssetGroups(groups, e.currentTarget) }, '保存资产组');
    const card = h('div', { class: 'card' },
      h('div', { class: 'row wrap' },
        h('h3', { style: { margin: '0' } }, '显式资产组（groups）'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, groups.length + ' 组 · 供内容视图按有序分组读取与设置默认项'),
        itemNames.length ? saveGroupsBtn : null
      )
    );
    if (!itemNames.length) {
      card.appendChild(h('div', { class: 'hint', style: { marginTop: '8px' } }, '先在「资产库」添加至少 1 条资产，即可编排有序资产组。'));
      return card;
    }
    const listHost = h('div', { style: { marginTop: '8px' } });
    const drawList = () => {
      clear(listHost);
      if (!groups.length) {
        listHost.appendChild(h('div', { class: 'hint' }, '当前还没有显式资产组（不配置时按资产标签顺序自动分组）。在下方新建组可固定成员顺序与默认项。'));
        return;
      }
      groups.forEach((group, gi) => {
        const keyInput = h('input', {
          value: group.key, placeholder: 'key（唯一标识）', style: { width: '130px' },
          oninput: (ev) => { group.key = ev.target.value.trim(); }
        });
        const labelInput = h('input', {
          value: group.label, placeholder: '显示名 label', style: { width: '140px' },
          oninput: (ev) => { group.label = ev.target.value; }
        });
        const defSel = h('select', {
          title: '默认资产',
          onchange: (ev) => { group.default = ev.target.value; }
        }, group.items.map((name) => h('option', { value: name, selected: name === group.default }, '默认：' + name)));
        const membersHost = h('div', { class: 'group-members' });
        group.items.forEach((name, mi) => {
          membersHost.appendChild(h('span', { class: 'group-member' },
            name,
            mi > 0 ? h('button', { type: 'button', title: '前移', onclick: () => {
              const tmp = group.items[mi - 1]; group.items[mi - 1] = group.items[mi]; group.items[mi] = tmp;
              drawList();
            } }, '←') : null,
            mi < group.items.length - 1 ? h('button', { type: 'button', title: '后移', onclick: () => {
              const tmp = group.items[mi + 1]; group.items[mi + 1] = group.items[mi]; group.items[mi] = tmp;
              drawList();
            } }, '→') : null,
            h('button', { type: 'button', title: '移出本组', onclick: () => {
              if (group.items.length <= 1) { toast('每个资产组至少保留 1 条资产；不需要请删除整组', true); return; }
              group.items.splice(mi, 1);
              if (!group.items.includes(group.default)) group.default = group.items[0] || '';
              drawList();
            } }, '×')
          ));
        });
        const remaining = itemNames.filter((n) => !group.items.includes(n));
        if (remaining.length) {
          const addSel = h('select', { style: { padding: '3px 7px', fontSize: '11px' } },
            h('option', { value: '' }, '+ 加入资产…'),
            remaining.map((n) => h('option', { value: n }, n))
          );
          addSel.addEventListener('change', () => {
            if (!addSel.value) return;
            group.items.push(addSel.value);
            if (!group.default) group.default = addSel.value;
            drawList();
          });
          membersHost.appendChild(addSel);
        }
        listHost.appendChild(h('div', { class: 'group-item' },
          h('div', { class: 'group-item-head' },
            keyInput, labelInput, defSel,
            h('div', { class: 'spacer' }),
            h('button', { class: 'small danger', type: 'button', onclick: () => { groups.splice(gi, 1); drawList(); } }, '删除组')
          ),
          membersHost
        ));
      });
    };
    drawList();
    card.appendChild(listHost);

    const newKey = h('input', { placeholder: '新组 key，如 portraits / bg' });
    const newLabel = h('input', { placeholder: '显示名，如 主角立绘' });
    const firstSel = h('select', {}, itemNames.map((n) => h('option', { value: n }, '首个资产：' + n)));
    const addGroupBtn = h('button', { class: 'small', type: 'button', onclick: () => {
      const key = newKey.value.trim();
      if (!key) { toast('请填写资产组 key', true); return; }
      if (groups.some((g) => g.key === key)) { toast('资产组 key 重复：' + key, true); return; }
      const first = firstSel.value || itemNames[0];
      groups.push({ key, label: newLabel.value.trim() || key, items: [first], default: first });
      newKey.value = ''; newLabel.value = '';
      drawList();
      toast('已添加到列表，点「保存资产组」生效');
    } }, '+ 新建资产组');
    card.appendChild(h('div', { class: 'art-form' }, newKey, newLabel, firstSel, addGroupBtn));
    return card;
  }
  function renderAssets(view) {
    clear(view);
    const items = state.artwork || [];
    const groups = state.artworkGroups || [];
    const section = state.assetSection === 'groups' ? 'groups' : 'items';
    view.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '12px' } },
      h('div', { class: 'subtabs' },
        h('button', {
          class: section === 'items' ? 'active' : '',
          type: 'button',
          onclick: () => { state.assetSection = 'items'; renderAssets(clear($('#view'))); }
        }, '资产库 (' + items.length + ')'),
        h('button', {
          class: section === 'groups' ? 'active' : '',
          type: 'button',
          onclick: () => { state.assetSection = 'groups'; renderAssets(clear($('#view'))); }
        }, '显式资产组 (' + groups.length + ')')
      ),
      h('div', { class: 'spacer' }),
      section === 'items' ? h('button', { class: 'small', type: 'button', onclick: openBatchImportModal }, '批量粘贴导入') : null,
      h('button', { class: 'small ghost', type: 'button', onclick: async () => { state.artwork = null; await renderAssetsTab(); } }, '刷新')
    ));
    if (section === 'groups') {
      view.appendChild(assetGroupsCard());
      return;
    }
    view.appendChild(assetAddCard());
    view.appendChild(assetBrowserSection());
  }

  async function switchRoot(value, opts = {}) {
    const next = String(value || '').trim();
    if (!next) { toast('先填工作区绝对路径', true); renderRootSelect(); return false; }
    if (next === state.root && !opts.force) { renderRootSelect(); return true; }
    if (anyPending()) {
      toast('正在构建 / 检查 / 预览，完成后再切换工作区', true);
      renderRootSelect();
      return false;
    }
    if (!opts.force && !guardDirty()) { renderRootSelect(); return false; }
    const previous = state.root;
    const previousProjects = state.projects;
    const roots = state.roots || [];
    const added = !roots.includes(next);
    state.rootSwitching = true;
    state.rootError = null;
    state.projectsError = null;
    state.projectError = null;
    state.projectsLoading = true;
    state.root = next;
    if (added) state.roots = [next, ...roots];
    try { localStorage.setItem('mmd.workbench.root', next); } catch {}
    state.slug = null;
    state.tab = 'overview';
    state.summary = null;
    state.projects = [];
    state.buildReport = null; state.checkReport = null; state.buildError = null; state.checkError = null;
    state.previewUrl = null; state.previewError = null;
    state.artwork = null; state.artworkGroups = [];
    state.wb = null; state.wbEntries = null; state.wbKey = null; state.wbDirty = false;
    state.contentSchema = null; state.contentData = null; state.contentSummary = null;
    state.contentSection = 'records'; state.contentCollection = null; state.contentRecordId = null;
    state.contentSingleton = null; state.contentQuery = ''; state.dragRecordId = null;
    state.schemaTab = 'types'; state.schemaTypeSel = null; state.schemaCollectionSel = null; state.schemaSingletonSel = null;
    state.contentView = null; state.contentViewText = null; state.contentViewDirty = false;
    state.files = null; state.tree = null; state.filePath = null; state.fileText = null; state.fileDirty = false;
    state.rules = null; state.ruleName = null; state.ruleText = null; state.ruleMeta = null; state.ruleDirty = false;
    state.publish = null; state.publishCatalog = null; state.publishValidation = null; state.publishMetrics = null; state.publishSheet = ''; state.publishDirty = false; state.coverStamp = 0;
    state.assetSection = 'items'; state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
    state.dirty = false;
    state.token += 1;
    state.viewSeq += 1;
    try { hidePreview(); } catch {}
    renderRootSelect();
    renderRail();
    renderHeader();
    renderTabs();
    viewState('loading', '正在切换工作区…', next);
    let ok = false;
    try {
      ok = await loadProjects(false);
    } finally {
      state.rootSwitching = false;
      state.projectsLoading = false;
      renderRootSelect();
      renderHeader();
    }
    if (!ok) {
      state.root = previous;
      state.projects = previousProjects;
      if (added) state.roots = (state.roots || []).filter((item) => item !== next);
      try {
        if (previous) localStorage.setItem('mmd.workbench.root', previous);
        else localStorage.removeItem('mmd.workbench.root');
      } catch {}
      renderRootSelect();
      renderRail();
      renderHeader();
      updateStatus();
      viewState('error', '切换工作区失败', state.projectsError || '无法读取这个工作区的项目列表。', [
        { label: '重试', class: 'primary small', onClick: () => switchRoot(next, { force: true }) },
        { label: '重新读取工作区', class: 'ghost small', onClick: () => boot() }
      ]);
      return false;
    }
    return true;
  }

  // ---------- wiring ----------
  function init() {
    $('#btn-build').addEventListener('click', (e) => doBuild(e.currentTarget));
    $('#btn-check').addEventListener('click', (e) => doCheck(e.currentTarget));
    $('#btn-preview').addEventListener('click', (e) => doPreview(e.currentTarget));
    $('#pv-close').addEventListener('click', hidePreview);
    $('#pv-reload').addEventListener('click', () => openPreview(true));
    $('#pv-open').addEventListener('click', () => {
      if (!state.previewUrl) { toast('还没有可打开的预览', true); return; }
      window.open(previewHref(state.previewUrl), '_blank', 'noopener,noreferrer');
    });
    $('#modal-close').addEventListener('click', closeModal);
    $('#refresh').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      busy(btn, true, '刷新中…');
      try { await loadProjects(false); } finally { busy(btn, false); }
    });

    const tabs = $('#tabs');
    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (btn) switchTab(btn.dataset.tab);
    });
    tabs.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      const list = Array.from(tabs.querySelectorAll('button[data-tab]')).filter((btn) => btn.style.display !== 'none' && !btn.hidden);
      if (!list.length) return;
      const index = list.indexOf(document.activeElement);
      if (index < 0) return;
      let next = index;
      if (e.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length;
      if (e.key === 'ArrowRight') next = (index + 1) % list.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = list.length - 1;
      e.preventDefault();
      list[next].focus();
      switchTab(list[next].dataset.tab);
    });

    $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
    $('#preview-overlay').addEventListener('click', (e) => { if (e.target.id === 'preview-overlay') hidePreview(); });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const modal = $('#modal');
        if (modal && !modal.classList.contains('hidden')) { e.preventDefault(); closeModal(); return; }
        if (state.previewOpen) { e.preventDefault(); hidePreview(); return; }
        return;
      }
      if (e.key === 'Tab' && activeDialog()) { trapDialogFocus(e); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (state.saveAction) {
          e.preventDefault();
          if (!activeDialog()) state.saveAction();
        }
      }
    });

    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

    const rootSel = $('#root-select');
    if (rootSel) rootSel.addEventListener('change', (e) => { switchRoot(e.target.value); });
    const go = $('#root-go');
    if (go) go.addEventListener('click', () => { switchRoot($('#root-path').value); });
    boot();
  }
  syncActionButtons();
  init();
})();
