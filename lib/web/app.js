import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, storageGet, storageSet, storageRemove, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, syncDirtyIndicator, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './modules/core.js';
import {
  renderOverview, doBuild, doCheck, doPreview, openPreview, hidePreview, setPreviewViewport, previewHref, sendPreviewHostPopup
} from './modules/overview.js';
import { renderPublishTab } from './modules/publish.js';
import { renderTextEditor, renderWorldbookTab, renderFilesTab, renderRulesTab } from './modules/editors.js';
import { renderContentTab } from './modules/content.js';
import { renderAssetsTab } from './modules/assets.js';

// ---------- theme & responsive rail ----------
function applyTheme(mode, persist = true) {
  const next = mode === 'light' ? 'light' : 'dark';
  state.theme = next;
  const rootEl = document.documentElement;
  rootEl.classList.add('theme-switching');
  rootEl.dataset.theme = next;
  void rootEl.offsetHeight;
  rootEl.classList.remove('theme-switching');
  const btn = $('#theme-toggle');
  if (btn) {
    btn.textContent = next === 'light' ? '☾' : '☀';
    btn.title = next === 'light' ? '切换到深色主题' : '切换到浅色主题';
    btn.setAttribute('aria-label', btn.title);
  }
  if (persist) storageSet('mmd.workbench.theme', next);
}

function isNarrowViewport() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 980px)').matches;
}

function syncRailToggleAria() {
  const rootEl = $('#app');
  const toggleBtn = $('#rail-toggle');
  if (!rootEl || !toggleBtn) return;
  const open = isNarrowViewport()
    ? rootEl.classList.contains('rail-open')
    : !rootEl.classList.contains('rail-collapsed');
  toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function setRailOpen(open) {
  const rootEl = $('#app');
  if (!rootEl) return;
  if (isNarrowViewport()) {
    rootEl.classList.toggle('rail-open', !!open);
  } else {
    rootEl.classList.toggle('rail-collapsed', !open);
    storageSet('mmd.workbench.railCollapsed', open ? '0' : '1');
  }
  syncRailToggleAria();
}

// ---------- shell ----------
function setAccent(color) {
  const c = String(color || '').trim();
  if (!c) {
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-ink');
    return;
  }
  document.documentElement.style.setProperty('--accent', c);
  const m = c.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (m) {
    const r = parseInt(m[1], 16) / 255;
    const g = parseInt(m[2], 16) / 255;
    const b = parseInt(m[3], 16) / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    document.documentElement.style.setProperty('--accent-ink', lum > 0.56 ? '#111827' : '#ffffff');
  }
}

function renderRail() {
  const host = $('#projects');
  if (!host) return;
  const prevTop = host.scrollTop;
  clear(host);
  const all = state.projects || [];
  const q = (state.projectFilter || '').trim().toLowerCase();
  const filtered = q
    ? all.filter((p) => (String(p.name || '') + ' ' + String(p.slug || '') + ' ' + String(p.summary || '')).toLowerCase().includes(q))
    : all;
  const count = $('#project-count');
  if (count) {
    count.textContent = state.projectsLoading
      ? '…'
      : (q ? (filtered.length + '/' + all.length) : (all.length ? String(all.length) : ''));
  }
  host.setAttribute('aria-busy', state.projectsLoading ? 'true' : 'false');
  if (state.projectsError) {
    const row = h('div', { class: 'rail-error' }, state.projectsError);
    row.appendChild(h('button', { class: 'small ghost', type: 'button', onclick: () => loadProjects(false) }, '重试'));
    host.appendChild(row);
  }
  if (state.projectsLoading && !all.length) {
    host.appendChild(h('div', { class: 'hint', style: { padding: '6px 8px' } }, h('span', { class: 'loading', 'aria-hidden': 'true' }), '正在读取项目…'));
    return;
  }
  if (!all.length) {
    if (!state.projectsError) host.appendChild(h('div', { class: 'hint', style: { padding: '6px 8px' } }, '暂无项目'));
    return;
  }
  if (!filtered.length) {
    host.appendChild(h('div', { class: 'hint', style: { padding: '6px 8px' } }, '无匹配项目'));
    return;
  }
  for (const p of filtered) {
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
        h('span', { class: 'pn-text' }, p.name || p.slug),
        h('span', { class: 'pv' }, p.version || '')
      )
    ));
  }
  if (prevTop) host.scrollTop = prevTop;
}

function renderHeader() {
  const s = state.summary;
  setAccent(s && s.accent);
  $('#crumb-slug').textContent = state.slug || '—';
  let title = 'MMD 沙盒工作台';
  let subtitle = '选择或新建一个项目。';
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
  const titleEl = $('#title');
  titleEl.textContent = title;
  titleEl.title = state.slug ? '项目标识：' + state.slug : '';
  const subEl = $('#subtitle');
  subEl.textContent = subtitle;
  subEl.classList.toggle('hidden', !!s);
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
  syncDirtyIndicator();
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
  const view = $('#view');
  if (view) view.scrollTop = 0;
  renderTabs();
  renderTab();
  if (view) view.scrollTop = 0;
}

async function selectProject(slug, opts = {}) {
  if (anyPending()) { toast('正在构建 / 检查 / 预览，完成后再切换项目', true); return; }
  if (!opts.force && slug !== state.slug && !guardDirty()) return;
  const token = ++state.token;
  state.slug = slug;
  storageSet('mmd.workbench.slug', slug);
  state.summary = null; state.buildReport = null; state.checkReport = null; state.buildError = null; state.checkError = null;
  state.projectError = null;
  state.previewUrl = null; state.previewError = null; state.artwork = null; state.artworkGroups = []; state.wb = null; state.wbEntries = null; state.wbKey = null; state.wbDirty = false;
  try { hidePreview() } catch {}
  if (isNarrowViewport()) setRailOpen(false);
  state.contentSchema = null; state.contentData = null; state.contentSummary = null;
  state.contentSection = 'records'; state.contentCollection = null; state.contentRecordId = null;
  state.contentSingleton = null; state.contentQuery = ''; state.dragRecordId = null;
  state.schemaTab = 'types'; state.schemaTypeSel = null; state.schemaCollectionSel = null; state.schemaSingletonSel = null;
  state.contentView = null; state.contentViewText = null; state.contentViewDirty = false;
  state.files = null; state.tree = null; state.filesCollapsedDirs = new Set(); state.filePath = null; state.fileText = null; state.fileDirty = false;
  state.rules = null; state.ruleName = null; state.ruleText = null; state.ruleMeta = null; state.ruleDirty = false; state.ruleQuery = ''; state.ruleFilter = 'all'; state.rulesSection = 'scene'; state.hostStyleData = null; state.hostStyleCss = ''; state.hostStyleEnabled = false; state.hostStyleDirty = false;
  state.wbFilter = 'all';
  state.publish = null; state.publishCatalog = null; state.publishValidation = null; state.publishMetrics = null; state.publishSheet = ''; state.publishDirty = false; state.coverStamp = 0;
  state.assetSection = 'items'; state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
  markDirty(false);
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
    const saved = storageGet('mmd.workbench.root');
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

function emptyProjectsActions() {
  return [
    { label: '+ 新建项目', class: 'primary', onClick: () => openNewProjectModal() },
    { label: '刷新列表', class: 'ghost', onClick: () => loadProjects(false) }
  ];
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
      const saved = storageGet('mmd.workbench.slug');
      const pick = state.projects.some((p) => p.slug === saved) ? saved : state.projects[0].slug;
      await selectProject(pick, { force: true });
    } else if (state.slug && !state.projects.some((p) => p.slug === state.slug)) {
      if (state.projects.length) {
        await selectProject(state.projects[0].slug, { force: true });
      } else {
        state.summary = null; state.slug = null; state.projectError = null;
        renderHeader(); renderTabs();
        viewState('empty', '还没有角色卡项目', '当前工作区还没有项目。', emptyProjectsActions());
      }
    } else if (!state.projects.length) {
      state.summary = null; state.slug = null; state.projectError = null;
      renderHeader(); renderTabs();
      viewState('empty', '还没有角色卡项目', '当前工作区还没有项目。', emptyProjectsActions());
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
        { label: '重试', class: 'primary', onClick: () => loadProjects(false) },
        { label: '重新读取工作区', class: 'ghost', onClick: () => boot() }
      ]);
    }
    return false;
  }
}

let pendingHostNav = null;
let bootedOnce = false;

async function applyHostNav(nav) {
  if (!nav || typeof nav !== 'object') return;
  if (!bootedOnce) {
    pendingHostNav = nav;
    return;
  }
  try {
    if (nav.root && nav.root !== state.root) {
      await switchRoot(nav.root);
    }
    if (nav.slug && nav.slug !== state.slug) {
      await selectProject(nav.slug);
    }
    if (nav.tab && nav.tab !== state.tab) {
      switchTab(nav.tab);
    }
  } catch {}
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
      { label: '重试', class: 'primary', onClick: () => boot() }
    ]);
    return;
  }
  await loadProjects(false);
  bootedOnce = true;
  if (pendingHostNav) {
    const nav = pendingHostNav;
    pendingHostNav = null;
    await applyHostNav(nav);
  }
}

async function loadBuildReport() {
  state.buildReport = null;
  try {
    const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent('.mmd/build.json'));
    state.buildReport = JSON.parse(f.content);
  } catch {}
}

// ---------- new project modal ----------
function openNewProjectModal() {
  if (isNarrowViewport()) setRailOpen(false);
  const slugInput = h('input', { placeholder: '如 rainy-store', autocomplete: 'off', spellcheck: 'false' });
  const nameInput = h('input', { placeholder: '如 雨夜便利店' });
  const titleInput = h('input', { placeholder: '默认同显示名' });
  const summaryInput = h('input', { placeholder: '可选' });
  const sbkInput = h('select', { 'aria-label': '项目模板' },
    h('option', { value: 'auto' }, 'SBK 状态栏与示例世界书'),
    h('option', { value: 'off' }, '纯文字 / 自研界面（零规则、空世界书）')
  );
  const accentColor = h('input', { type: 'color', value: '#9333ea', style: { width: '48px', height: '38px', padding: '3px', cursor: 'pointer' } });
  const accentText = h('input', { value: '#9333ea', placeholder: '#9333ea', style: { flex: '1' } });
  accentColor.addEventListener('input', () => { accentText.value = accentColor.value; });
  accentText.addEventListener('input', () => {
    if (/^#[0-9a-fA-F]{6}$/.test(accentText.value.trim())) accentColor.value = accentText.value.trim();
  });

  const submit = async (ev) => {
    const slug = slugInput.value.trim();
    const name = nameInput.value.trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      toast('项目 slug 只能包含小写字母、数字和连字符，且以字母或数字开头', true);
      slugInput.focus();
      return;
    }
    if (!name) {
      toast('请填写角色卡显示名', true);
      nameInput.focus();
      return;
    }
    const btn = ev.currentTarget;
    busy(btn, true, '创建中…');
    try {
      const created = await api('/mmd/api/projects', {
        method: 'POST',
        body: {
          slug,
          name,
          title: titleInput.value.trim() || name,
          summary: summaryInput.value.trim(),
          sbk: sbkInput.value !== 'off',
          accent: accentText.value.trim() || '#9333ea'
        }
      });
      closeModal();
      toast('已创建项目：' + (created.name || created.slug));
      await loadProjects(true);
      await selectProject(created.slug, { force: true });
    } catch (e) {
      toast('创建失败：' + e.message, true);
    } finally {
      busy(btn, false);
    }
  };

  openModal(frag(
    h('h2', {}, '新建项目'),
    h('div', { class: 'form' },
      h('div', { class: 'f2' },
        h('div', { class: 'field' }, h('label', {}, '目录标识 (slug) *'), slugInput),
        h('div', { class: 'field' }, h('label', {}, '显示名称 *'), nameInput)
      ),
      h('div', { class: 'f2' },
        h('div', { class: 'field' }, h('label', {}, '主角色名'), titleInput),
        h('div', { class: 'field' },
          h('label', {}, '强调色'),
          h('div', { class: 'row', style: { gap: '8px' } }, accentColor, accentText)
        )
      ),
      h('div', { class: 'field' }, h('label', {}, '项目模板'), sbkInput),
      h('div', { class: 'field' }, h('label', {}, '简介'), summaryInput),
      h('div', { class: 'row', style: { marginTop: '6px', justifyContent: 'flex-end' } },
        h('button', { type: 'button', class: 'ghost', onclick: closeModal }, '取消'),
        h('button', { type: 'button', class: 'primary', onclick: submit }, '创建项目')
      )
    )
  ), '新建项目');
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
        { label: '重试', class: 'primary', onClick: () => loadProjects(false) },
        { label: '重新读取工作区', class: 'ghost', onClick: () => boot() }
      ]);
      return;
    }
    if (state.rootSwitching) { viewState('loading', '正在切换工作区…'); return; }
    viewState('empty', '选择一个项目', '从左侧项目列表选择项目，或点击下方新建一个项目。', emptyProjectsActions());
    return;
  }
  const map = { overview: renderOverview, publish: renderPublishTab, persona: () => renderTextEditor('persona'), beginning: () => renderTextEditor('beginning'), worldbook: renderWorldbookTab, content: renderContentTab, rules: renderRulesTab, files: renderFilesTab, assets: renderAssetsTab };
  (map[state.tab] || renderOverview)();
  syncActionButtons();
}

// ---------- workspace switching + MCP App bridge ----------
const pendingHostAdds = new Map();
let hostAddSeq = 1;

function registerWorkspaceViaHost(dirPath) {
  if (EMBED !== 'antigravity' || !window.parent || window.parent === window) {
    return Promise.resolve({ skipped: true });
  }
  const reqId = 'ws-' + (hostAddSeq++);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingHostAdds.delete(reqId);
      reject(new Error('主机注册工作区超时'));
    }, 8000);
    pendingHostAdds.set(reqId, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); }
    });
    window.parent.postMessage({ type: 'mmd-add-workspace', path: dirPath, reqId }, '*');
  });
}

async function handleManualRootSubmit(rawPath) {
  const next = String(rawPath || '').trim();
  if (!next) { toast('先填工作区绝对路径', true); return false; }
  if (EMBED === 'antigravity' && window.parent && window.parent !== window) {
    try {
      const reg = await registerWorkspaceViaHost(next);
      if (reg && !reg.skipped) {
        if (!reg.ok) {
          toast(reg.error || '注册工作区失败', true);
          return false;
        }
        await loadRoots();
        return switchRoot(reg.root || next);
      }
    } catch (e) {
      toast(e.message || '注册工作区失败', true);
      return false;
    }
  }
  return switchRoot(next);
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
  storageSet('mmd.workbench.root', next);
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
  state.files = null; state.tree = null; state.filesCollapsedDirs = new Set(); state.filePath = null; state.fileText = null; state.fileDirty = false;
  state.rules = null; state.ruleName = null; state.ruleText = null; state.ruleMeta = null; state.ruleDirty = false; state.ruleQuery = ''; state.ruleFilter = 'all'; state.rulesSection = 'scene'; state.hostStyleData = null; state.hostStyleCss = ''; state.hostStyleEnabled = false; state.hostStyleDirty = false;
  state.wbFilter = 'all';
  state.publish = null; state.publishCatalog = null; state.publishValidation = null; state.publishMetrics = null; state.publishSheet = ''; state.publishDirty = false; state.coverStamp = 0;
  state.assetSection = 'items'; state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
  markDirty(false);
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
    if (previous) storageSet('mmd.workbench.root', previous);
    else storageRemove('mmd.workbench.root');
    renderRootSelect();
    renderRail();
    renderHeader();
    updateStatus();
    viewState('error', '切换工作区失败', state.projectsError || '无法读取这个工作区的项目列表。', [
      { label: '重试', class: 'primary', onClick: () => switchRoot(next, { force: true }) },
      { label: '重新读取工作区', class: 'ghost', onClick: () => boot() }
    ]);
    return false;
  }
  return true;
}

// ---------- wiring ----------
function init() {
  const savedTheme = storageGet('mmd.workbench.theme');
  applyTheme(savedTheme === 'light' ? 'light' : 'dark', false);
  if (!isNarrowViewport() && storageGet('mmd.workbench.railCollapsed') === '1') {
    const rootEl = $('#app');
    if (rootEl) rootEl.classList.add('rail-collapsed');
  }
  syncRailToggleAria();

  $('#btn-build').addEventListener('click', (e) => doBuild(e.currentTarget));
  $('#btn-check').addEventListener('click', (e) => doCheck(e.currentTarget));
  $('#btn-preview').addEventListener('click', (e) => doPreview(e.currentTarget));
  $('#pv-close').addEventListener('click', hidePreview);
  $('#pv-reload').addEventListener('click', () => openPreview(true));
  $('#pv-keep').addEventListener('click', () => {
    if (!state.previewUrl || state.pending.preview) return;
    $('#pv-host-select').value = '';
    $('#pv-frame').contentWindow?.postMessage({ type: 'mmd-preview-reload' }, '*');
  });
  if ($('#pv-vp-desktop')) $('#pv-vp-desktop').addEventListener('click', () => setPreviewViewport('desktop'));
  if ($('#pv-vp-mobile')) $('#pv-vp-mobile').addEventListener('click', () => setPreviewViewport('mobile'));
  if ($('#pv-host-select')) $('#pv-host-select').addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val) return;
    if (val === '__close__') {
      sendPreviewHostPopup('');
      e.target.value = '';
    } else {
      sendPreviewHostPopup(val);
    }
  });
  $('#pv-open').addEventListener('click', () => {
    if (!state.previewUrl) { toast('还没有可打开的预览', true); return; }
    const targetUrl = previewHref(state.previewUrl);
    if (EMBED === 'antigravity' && window.parent && window.parent !== window) {
      const absUrl = new URL(targetUrl, window.location.origin).href;
      window.parent.postMessage({ type: 'mmd-open-external', url: absUrl }, '*');
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  });

  $('#modal-close').addEventListener('click', closeModal);
  $('#refresh').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true, '刷新中…');
    try { await loadProjects(false); } finally { busy(btn, false); }
  });

  const themeBtn = $('#theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => applyTheme(state.theme === 'light' ? 'dark' : 'light', true));
  }

  const railToggle = $('#rail-toggle');
  if (railToggle) {
    railToggle.addEventListener('click', () => {
      const rootEl = $('#app');
      if (!rootEl) return;
      const isOpen = isNarrowViewport()
        ? rootEl.classList.contains('rail-open')
        : !rootEl.classList.contains('rail-collapsed');
      setRailOpen(!isOpen);
    });
  }
  const railClose = $('#rail-close');
  if (railClose) railClose.addEventListener('click', () => setRailOpen(false));
  const railBackdrop = $('#rail-backdrop');
  if (railBackdrop) railBackdrop.addEventListener('click', () => setRailOpen(false));
  window.addEventListener('resize', syncRailToggleAria);

  const newProjectBtn = $('#btn-new-project');
  if (newProjectBtn) newProjectBtn.addEventListener('click', openNewProjectModal);

  const projectFilter = $('#project-filter');
  if (projectFilter) {
    projectFilter.addEventListener('input', () => {
      state.projectFilter = projectFilter.value;
      renderRail();
    });
  }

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
      const rootEl = $('#app');
      if (rootEl && rootEl.classList.contains('rail-open')) { e.preventDefault(); setRailOpen(false); return; }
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

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'mmd-preview-reload-error' && event.source === $('#pv-frame').contentWindow) {
      toast('无法保留预览偏好。请检查数据是否超出 256K 字符，或选择重新生成。', true);
      return;
    }
    if (data.type === 'mmd-host-theme') {
      applyTheme(data.theme, false);
      return;
    }
    if (data.type === 'mmd-host-nav') {
      applyHostNav(data);
      return;
    }
    if (data.type === 'mmd-add-workspace-result') {
      const pending = pendingHostAdds.get(data.reqId);
      if (pending) {
        pendingHostAdds.delete(data.reqId);
        pending.resolve(data);
      }
    }
  });

  const rootSel = $('#root-select');
  if (rootSel) rootSel.addEventListener('change', (e) => { switchRoot(e.target.value); });
  const manualToggle = $('#root-manual-toggle');
  const manualBox = $('#root-manual-box');
  if (manualToggle && manualBox) {
    manualToggle.addEventListener('click', () => {
      const hidden = manualBox.classList.toggle('hidden');
      if (!hidden) {
        const inp = $('#root-path');
        if (inp) { inp.value = state.root || ''; inp.focus(); inp.select(); }
      }
    });
  }
  const rootPathInput = $('#root-path');
  if (rootPathInput) {
    rootPathInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); handleManualRootSubmit(rootPathInput.value); }
    });
  }
  const go = $('#root-go');
  if (go) go.addEventListener('click', () => { handleManualRootSubmit($('#root-path').value); });

  if (window.parent && window.parent !== window) {
    try { window.parent.postMessage({ type: 'mmd-wb-ready' }, '*'); } catch {}
  }

  boot();
}

Object.assign(app, {
  updateStatus, renderTab, switchTab, selectProject, loadProjects,
  renderHeader, renderTabs, renderRail, loadBuildReport, boot,
  applyTheme, openNewProjectModal
});

syncActionButtons();
init();
