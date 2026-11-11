(() => {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const state = {
    root: null, roots: [], artwork: null,
    projects: [], summary: null, slug: null, tab: 'overview', token: 0,
    dirty: false, saveAction: null, buildReport: null, checkReport: null,
    buildError: null, checkError: null, previewUrl: null, previewError: null,
    wb: null, wbKey: null, wbDirty: false, wbQuery: '',
    content: null, contentTab: 'characters', charId: null, charQuery: '',
    fieldSel: null, optionField: null, miscKey: null, files: null, tree: null,
    filePath: null, fileText: null, fileDirty: false, assets: null
  };
  const TEXT_RE = /\.(txt|json|js|mjs|cjs|css|md|html|htm|yml|yaml|xml|py|ts|tsx|jsx|svg|csv|ini|toml|log)$/i;
  const WHITELIST_RE = /^(src[\\/](persona\.txt|beginning\.txt|worldbook\.json|content\.json|sbk\.config\.json)|src[\\/]presets[\\/].+\.json)$/;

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
  function toast(message, bad = false) {
    const el = $('#toast');
    el.textContent = message;
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { el.className = 'toast'; }, bad ? 4200 : 2600);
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
    const init = { ...rest, headers: { ...(rest.headers || {}) } };
    if (init.body && typeof init.body !== 'string') { init.body = JSON.stringify(init.body); init.headers['content-type'] = 'application/json'; }
    const res = await fetch(target, init);
    let data = null;
    try { data = await res.json(); } catch { data = { error: 'HTTP ' + res.status }; }
    if (!res.ok || (data && data.error)) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data;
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
  function openModal(node) {
    const body = $('#modal-body');
    clear(body).appendChild(node);
    $('#modal').classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); clear($('#modal-body')); }

  // ---------- shell ----------
  function setAccent(color) {
    if (!color) return;
    document.documentElement.style.setProperty('--accent', color);
  }
  function renderRail() {
    const host = clear($('#projects'));
    if (!state.projects.length) {
      host.appendChild(h('div', { class: 'hint', style: { padding: '4px 8px' } }, 'projects/ 下没有项目'));
      return;
    }
    for (const p of state.projects) {
      host.appendChild(h('button', {
        class: 'project' + (p.slug === state.slug ? ' active' : ''),
        onclick: () => selectProject(p.slug)
      },
        h('div', { class: 'pn' },
          h('span', { class: 'dot', style: { background: p.built ? 'var(--ok)' : 'var(--dim)' } }),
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
    $('#title').textContent = s ? (s.name || s.slug) : 'MMD 沙盒工作台';
    $('#subtitle').textContent = s ? [s.version, s.status, s.summary].filter(Boolean).join(' · ') : '选择左侧项目开始。';
    updateStatus();
  }
  function updateStatus() {
    const el = $('#status');
    if (!state.summary) { el.className = 'pill muted'; el.textContent = '未选择'; return; }
    if (state.checkError) { el.className = 'pill bad'; el.textContent = '检查失败'; return; }
    if (state.checkReport) {
      if (state.checkReport.errors) { el.className = 'pill bad'; el.textContent = state.checkReport.errors + ' 项错误'; return; }
      if (state.checkReport.warnings) { el.className = 'pill warn'; el.textContent = '通过 · ' + state.checkReport.warnings + ' 警告'; return; }
      el.className = 'pill ok'; el.textContent = '检查通过'; return;
    }
    el.className = 'pill ' + (state.summary.built ? 'ok' : 'muted');
    el.textContent = state.summary.built ? '已构建' : '未构建';
  }
  function renderTabs() {
    const contentBtn = $('#tab-content');
    if (contentBtn) contentBtn.style.display = state.summary && state.summary.content ? '' : 'none';
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === state.tab);
  }
  function switchTab(tab, force = false) {
    if (!force && tab !== state.tab && !guardDirty()) return;
    state.tab = tab;
    state.dirty = false;
    renderTabs();
    renderTab();
  }
  async function selectProject(slug, opts = {}) {
    if (!opts.force && slug !== state.slug && !guardDirty()) return;
    const token = ++state.token;
    state.slug = slug;
    localStorage.setItem('mmd.workbench.slug', slug);
    state.summary = null; state.buildReport = null; state.checkReport = null; state.buildError = null; state.checkError = null;
    state.previewUrl = null; state.previewError = null; state.wb = null; state.wbEntries = null; state.wbKey = null; state.wbDirty = false;
    state.content = null; state.charId = null; state.fieldSel = null; state.optionField = null; state.miscKey = null;
    state.files = null; state.tree = null; state.filePath = null; state.fileText = null; state.fileDirty = false; state.assets = null;
    state.dirty = false;
    renderRail();
    clear($('#view')).appendChild(h('div', { class: 'empty' }, '正在读取项目…'));
    $('#title').textContent = '加载中…'; $('#subtitle').textContent = ''; updateStatus();
    try {
      const s = await api('/mmd/api/project/' + encodeURIComponent(slug));
      if (token !== state.token) return;
      state.summary = s;
      if (state.tab === 'content' && !s.content) state.tab = 'overview';
      renderHeader(); renderTabs();
      await loadBuildReport();
      if (token !== state.token) return;
      renderTab();
      loadProjects(true);
    } catch (e) {
      if (token !== state.token) return;
      clear($('#view')).appendChild(h('div', { class: 'empty' }, '读取项目失败：' + e.message));
      toast(e.message, true);
    }
  }
  function shortRoot(p) {
    if (!p) return '—';
    const parts = String(p).split(/[\\/]+/).filter(Boolean);
    return parts.slice(-2).join('/') || p;
  }
  function renderRootSelect() {
    const sel = document.getElementById('root-select');
    if (!sel) return;
    clear(sel);
    for (const r of state.roots) sel.appendChild(h('option', { value: r, selected: r === state.root }, shortRoot(r)));
    sel.title = state.root || '';
  }
  async function loadRoots() {
    try {
      const data = await api('/mmd/api/roots', { rootless: true });
      state.roots = data.roots || [];
      const saved = localStorage.getItem('mmd.workbench.root');
      state.root = state.roots.includes(saved) ? saved : (data.default || state.roots[0] || null);
      renderRootSelect();
    } catch (e) { toast('读取工作区失败：' + e.message, true); }
  }

  async function loadProjects(silent = false) {
    try {
      const data = await api('/mmd/api/projects');
      state.projects = data.projects || [];
      renderRail();
      if (!state.slug && state.projects.length) {
        const saved = localStorage.getItem('mmd.workbench.slug');
        const pick = state.projects.some((p) => p.slug === saved) ? saved : state.projects[0].slug;
        await selectProject(pick, { force: true });
      } else if (state.slug && !state.projects.some((p) => p.slug === state.slug) && state.projects.length) {
        await selectProject(state.projects[0].slug, { force: true });
      } else if (!state.projects.length) {
        state.summary = null; state.slug = null; renderHeader(); renderTabs();
        clear($('#view')).appendChild(h('div', { class: 'empty' }, 'projects/ 里还没有项目。'));
      }
    } catch (e) { if (!silent) toast('读取项目列表失败：' + e.message, true); }
  }
  async function loadBuildReport() {
    state.buildReport = null;
    try { const f = await api('/mmd/api/project/' + state.slug + '/file?path=' + encodeURIComponent('.mmd/build.json')); state.buildReport = JSON.parse(f.content); } catch {}
  }

  // ---------- overview ----------
  function renderTab() {
    state.saveAction = null;
    if (!state.summary) { clear($('#view')).appendChild(h('div', { class: 'empty' }, '选择一个项目。')); return; }
    const map = { overview: renderOverview, persona: () => renderTextEditor('persona'), beginning: () => renderTextEditor('beginning'), worldbook: renderWorldbookTab, content: renderContentTab, files: renderFilesTab, assets: renderAssetsTab };
    (map[state.tab] || renderOverview)();
  }
  function renderOverview() {
    const s = state.summary;
    const view = clear($('#view'));
    const content = s.content;
    const tags = [
      h('span', { class: 'tag accent' }, s.codename || s.slug),
      h('span', { class: 'tag' }, s.version || '未标版本'),
      h('span', { class: 'tag' }, s.status || '未标状态'),
      h('span', { class: 'tag' }, s.built ? '已有构建产物' : '尚未构建')
    ];
    view.appendChild(h('div', { class: 'card hero' },
      h('div', { class: 'hero-row' },
        h('div', { class: 'hero-main' },
          h('div', { class: 'hero-title' }, s.name || s.slug),
          h('p', { class: 'hero-desc' }, s.summary || '还没有写项目摘要。'),
          h('div', { class: 'hero-meta' }, tags)
        )
      ),
      h('div', { class: 'stats' },
        stat(s.worldbook.count, '世界书条目', 'worldbook.json'),
        stat(s.config.rules, '场景规则', 'sceneRules'),
        stat(content ? content.角色 : '—', content ? '角色' : '无内容库', content ? content.字段 + ' 字段 / ' + content.选项 + ' 选项' : 'persona + worldbook'),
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
        h('span', { class: 'hint' }, 'panorama 提取 · 同源 iframe'),
        h('button', { class: 'small ghost', onclick: (e) => doPreview(e.currentTarget) }, '生成 / 刷新预览')
      )
    );
    if (state.previewUrl) {
      previewCard.appendChild(h('div', { style: { marginTop: '12px' } },
        h('iframe', { class: 'preview-frame', src: state.previewUrl + '?t=' + Date.now(), title: '沙盒预览' })
      ));
    } else {
      previewCard.appendChild(h('div', { class: 'empty-card', style: { marginTop: '12px' } },
        h('div', {}, '还没有预览。点「生成 / 刷新预览」会先构建，再提取沙盒 iframe。'),
        state.previewError ? h('div', { class: 'terminal', style: { marginTop: '10px', textAlign: 'left' } }, state.previewError) : null
      ));
    }
    view.appendChild(previewCard);
  }
  function stat(value, label, sub) {
    return h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), sub ? h('div', { class: 'sub' }, sub) : null);
  }
  function artifactsCard() {
    const built = !!(state.summary && state.summary.built);
    const names = ['persona.txt', 'worldbook.json', 'regex.json'];
    const card = h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'row' },
        h('h3', { style: { margin: '0' } }, '产物'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, built ? '.mmd/ 下的三个文件' : '还没有构建')
      )
    );
    const row = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '10px' } });
    for (const name of names) {
      const href = '/mmd/download/' + state.slug + '/' + name + (state.root ? '?root=' + encodeURIComponent(state.root) : '');
      row.appendChild(built ? h('a', { class: 'tag', href, download: name }, name) : h('span', { class: 'tag', style: { opacity: '.45' } }, name));
    }
    card.appendChild(row);
    return card;
  }
  function buildCard() {
    const r = state.buildReport;
    const card = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '构建'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: (e) => doBuild(e.currentTarget) }, '重新构建'))
    );
    if (state.buildError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px' } }, state.buildError));
    else if (!r) card.appendChild(h('div', { class: 'hint', style: { marginTop: '6px' } }, '还没有构建记录。构建会注入人设、开场白、内容数据，调用 build_sbk.py。'));
    else {
      card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
        h('span', { class: 'pill ok' }, '构建成功'),
        h('span', { class: 'pill' }, 'regex ' + bytes(r.bytes && r.bytes.regex)),
        h('span', { class: 'pill' }, (r.errors || 0) + ' err / ' + (r.warnings || 0) + ' warn'),
        h('span', { class: 'hint' }, fmtTime(r.builtAt) + ' · ' + (r.ms || 0) + ' ms')
      ));
      if (r.content) card.appendChild(h('div', { class: 'hint', style: { marginTop: '4px' } }, '内容渲染：' + r.content.字段 + ' 字段 / ' + r.content.选项 + ' 选项 / ' + r.content.角色 + ' 角色'));
      if (r.log) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px', maxHeight: '190px' } }, r.log));
    }
    return card;
  }
  function checkCard() {
    const r = state.checkReport;
    const card = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '静态检查'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: (e) => doCheck(e.currentTarget) }, '运行检查'))
    );
    if (state.checkError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px' } }, state.checkError));
    else if (!r) card.appendChild(h('div', { class: 'hint', style: { marginTop: '6px' } }, '人设/开场白长度、世界书、内容数据、正则规则与平台校验。'));
    else {
      card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
        h('span', { class: 'pill ' + (r.errors ? 'bad' : 'ok') }, r.ok ? '通过' : r.errors + ' 项错误'),
        h('span', { class: 'pill' }, (r.warnings || 0) + ' 警告'),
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
    if (!state.slug) return;
    busy(btn, true, '构建中…'); state.buildError = null; state.checkError = null;
    try {
      const r = await api('/mmd/api/project/' + state.slug + '/build', { method: 'POST', body: {} });
      state.buildReport = r; state.summary.built = true; state.checkReport = null;
      toast('构建完成：regex ' + bytes(r.bytes && r.bytes.regex));
      await loadProjects(true);
      switchTab('overview', true);
      updateStatus();
    } catch (e) {
      state.buildError = e.message; toast('构建失败', true);
      showError('构建失败', e.message);
      switchTab('overview', true);
      updateStatus();
    } finally { busy(btn, false); }
  }
  async function doCheck(btn) {
    if (!state.slug) return;
    busy(btn, true, '检查中…'); state.checkError = null; state.buildError = null;
    try {
      const r = await api('/mmd/api/project/' + state.slug + '/check', { method: 'POST', body: { build: false } });
      state.checkReport = r;
      toast(r.errors ? '检查发现 ' + r.errors + ' 项错误' : '检查通过', !!r.errors);
      switchTab('overview', true);
      updateStatus();
    } catch (e) {
      state.checkError = e.message; toast('检查失败', true);
      showError('检查失败', e.message);
      switchTab('overview', true);
      updateStatus();
    } finally { busy(btn, false); }
  }
  async function doPreview(btn) {
    if (!state.slug) return;
    busy(btn, true, '生成预览…'); state.previewError = null;
    try {
      const r = await api('/mmd/api/project/' + state.slug + '/preview', { method: 'POST', body: {} });
      state.previewUrl = r.url;
      state.summary.built = true;
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'mmd:open-preview', url: r.url, slug: state.slug }, window.location.origin);
        }
      } catch {}
      toast('预览已生成：' + bytes(r.bytes));
      switchTab('overview', true);
      updateStatus();
    } catch (e) {
      state.previewError = e.message; toast('预览失败', true);
      showError('预览失败', e.message);
      switchTab('overview', true);
    } finally { busy(btn, false); }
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
    const view = clear($('#view'));
    view.appendChild(h('div', { class: 'empty' }, '正在读取世界书…'));
    try {
      if (!state.wb) {
        const f = await api('/mmd/api/project/' + state.slug + '/file?path=' + encodeURIComponent('src/worldbook.json'));
        const data = JSON.parse(f.content);
        state.wb = data;
        state.wbEntries = Object.entries(data.entries || {});
        state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
      }
      renderWorldbook(view);
    } catch (e) {
      clear(view).appendChild(h('div', { class: 'empty' }, '读取世界书失败：' + e.message));
    }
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
  async function renderContentTab() {
    if (!state.summary.content) { clear($('#view')).appendChild(h('div', { class: 'empty' }, '该项目没有内容数据。')); return; }
    const view = clear($('#view'));
    view.appendChild(h('div', { class: 'empty' }, '正在读取内容数据…'));
    try {
      if (!state.content) {
        const file = state.summary.content.file || 'content.json';
        const f = await api('/mmd/api/project/' + state.slug + '/file?path=' + encodeURIComponent('src/' + file));
        state.content = JSON.parse(f.content);
        state.charId = state.content.角色?.[0]?.id || null;
        state.optionField = Object.keys(state.content.选项 || {})[0] || state.content.字段?.[0]?.名 || null;
        state.miscKey = Object.keys(state.content.杂项 || {})[0] || null;
        state.fieldSel = state.content.字段?.[0]?.名 || null;
      }
      renderContent(view);
    } catch (e) { clear(view).appendChild(h('div', { class: 'empty' }, '读取内容数据失败：' + e.message)); }
  }
  function renderContent(view) {
    clear(view);
    const tabs = [['characters', '角色'], ['fields', '字段'], ['options', '选项'], ['groups', '分组 / 墙行'], ['misc', '杂项'], ['raw', '原始 JSON']];
    const toolbar = h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('div', { class: 'subtabs' }, ...tabs.map(([id, label]) => h('button', { class: 'subtab' + (state.contentTab === id ? ' active' : ''), onclick: () => { state.contentTab = id; renderContentTab(); } }, label))),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, (state.content.角色?.length || 0) + ' 角色 / ' + (state.content.字段?.length || 0) + ' 字段'),
      h('button', { class: 'primary small', onclick: (e) => saveContent(e.currentTarget) }, '保存内容数据')
    );
    state.saveAction = () => saveContent(null);
    view.appendChild(toolbar);
    const body = h('div');
    view.appendChild(body);
    if (state.contentTab === 'characters') renderCharacters(body);
    else if (state.contentTab === 'fields') renderFields(body);
    else if (state.contentTab === 'options') renderOptions(body);
    else if (state.contentTab === 'groups') renderGroups(body);
    else if (state.contentTab === 'misc') renderMisc(body);
    else renderRawContent(body);
  }
  function chars() { return state.content.角色 || []; }
  function currentChar() { return chars().find((c) => c.id === state.charId) || chars()[0] || null; }
  function optionList(name) { return (state.content.选项 && state.content.选项[name]) || []; }
  function renderCharacters(host) {
    const c = currentChar();
    if (c && !chars().some((x) => x.id === state.charId)) state.charId = c.id;
    const list = h('div', { class: 'char-list' });
    const drawList = () => {
      clear(list);
      const q = state.charQuery.trim().toLowerCase();
      for (const ch of chars()) {
        if (q && !(ch.id + ' ' + ch.名 + ' ' + (ch.类 || '')).toLowerCase().includes(q)) continue;
        const img = ch.数据?.立绘 ? h('img', { src: ch.数据.立绘, alt: ch.名, loading: 'lazy' }) : h('div', { class: 'char-ph' }, (ch.名 || '?').slice(0, 1));
        list.appendChild(h('button', { class: 'char' + (ch.id === state.charId ? ' active' : ''), onclick: () => { state.charId = ch.id; renderContentTab(); } },
          img, h('div', { style: { minWidth: '0' } }, h('div', { class: 'cn' }, ch.名 || ch.id, ch.类 === '主角' ? h('span', { class: 'badge' }, '主角') : null), h('div', { class: 'cm' }, ch.id + ' · #' + ch.序))
        ));
      }
      if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '12px' } }, '没有匹配的角色'));
    };
    const search = h('input', { type: 'search', placeholder: '搜索角色', value: state.charQuery });
    search.addEventListener('input', () => { state.charQuery = search.value; drawList(); });
    drawList();
    const left = h('div', { class: 'stack' },
      h('div', { class: 'toolbar', style: { margin: '0' } }, search),
      h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => addCharacter() }, '+ 新角色'), h('div', { class: 'spacer' }), h('span', { class: 'hint' }, chars().length + ' 个')),
      h('div', { class: 'card', style: { padding: '10px' } }, list)
    );
    const right = h('div', { class: 'card' });
    if (!c) right.appendChild(h('div', { class: 'empty-card' }, '没有角色。'));
    else right.appendChild(characterForm(c));
    host.appendChild(h('div', { class: 'content-grid' }, left, right));
  }
  function characterForm(c) {
    const form = h('div', { class: 'form' });
    const field = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
    form.appendChild(h('div', { class: 'f3' },
      field('id（小写字母开头）', h('input', { value: c.id, class: 'mono', onchange: (e) => { const v = e.target.value.trim(); if (!/^[a-z][a-z0-9]*$/.test(v)) { toast('id 只能小写字母开头、字母数字', true); e.target.value = c.id; return; } if (chars().some((x) => x !== c && x.id === v)) { toast('id 重复', true); e.target.value = c.id; return; } c.id = v; state.charId = v; markDirty(); } })),
      field('类', h('select', { onchange: (e) => { c.类 = e.target.value; markDirty(); } }, ...['主角', '预设'].map((v) => h('option', { value: v, selected: (c.类 || '预设') === v }, v)))),
      field('序', h('input', { type: 'number', value: c.序 ?? 0, oninput: (e) => { c.序 = Number(e.target.value) || 0; markDirty(); } }))
    ));
    form.appendChild(h('div', { class: 'f2' },
      field('名', h('input', { value: c.名 || '', oninput: (e) => { c.名 = e.target.value; markDirty(); } })),
      field('说明', h('input', { value: c.说明 || '', oninput: (e) => { c.说明 = e.target.value; markDirty(); } }))
    ));
    form.appendChild(h('div', { class: 'rule' }));
    c.数据 = c.数据 || {};
    const defs = [...(state.content.字段 || [])].sort((a, b) => (a.词表序 || 0) - (b.词表序 || 0));
    const groups = [...(state.content.分组 || [])].sort((a, b) => (a.序 || 0) - (b.序 || 0));
    const byGroup = new Map();
    for (const d of defs) { const g = d.组 || '未分组'; if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(d); }
    const order = [...groups.map((g) => g.名), ...byGroup.keys()].filter((v, i, a) => v && a.indexOf(v) === i);
    for (const gname of order) {
      const list = byGroup.get(gname) || [];
      if (!list.length) continue;
      form.appendChild(h('h3', { style: { marginTop: '10px' } }, gname));
      for (const d of list.sort((a, b) => (a.组内序 || 0) - (b.组内序 || 0))) {
        form.appendChild(contentField(c, d));
      }
    }
    form.appendChild(h('h3', { style: { marginTop: '14px' } }, '其他数据'));
    const known = new Set(defs.map((d) => d.名));
    for (const k of Object.keys(c.数据)) {
      if (known.has(k) || k === '计数初始') continue;
      form.appendChild(h('div', { class: 'field' }, h('label', {}, k),
        h('textarea', { value: typeof c.数据[k] === 'string' ? c.数据[k] : JSON.stringify(c.数据[k], null, 2), oninput: (e) => {
          let v = e.target.value;
          try { const parsed = JSON.parse(v); if (typeof parsed !== 'string') v = parsed; } catch { if (v === '') v = ''; }
          c.数据[k] = v; markDirty();
        }, rows: 2 })
      ));
    }
    const counts = c.数据.计数初始 || {};
    form.appendChild(h('h3', { style: { marginTop: '14px' } }, '计数初始'));
    const countGrid = h('div', { class: 'f3' });
    for (const k of Object.keys(counts)) {
      countGrid.appendChild(h('div', { class: 'field' }, h('label', {}, k), h('input', { type: 'number', value: counts[k] ?? 0, oninput: (e) => { counts[k] = Number(e.target.value) || 0; markDirty(); } })));
    }
    form.appendChild(countGrid);
    form.appendChild(h('div', { class: 'row', style: { marginTop: '16px' } },
      h('button', { class: 'danger small', onclick: () => deleteCharacter(c) }, '删除角色'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'primary small', onclick: () => saveContent(null) }, '保存内容数据')
    ));
    return form;
  }
  function contentField(c, d) {
    const name = d.名;
    const opts = optionList(name);
    const isArray = opts.length > 0 || Array.isArray(c.数据[name]);
    const label = h('label', {}, name + (d.上限 === 0 ? ' · 不限' : d.上限 ? ' · 上限 ' + d.上限 : ''));
    if (isArray) return h('div', { class: 'field' }, label, chipEditor(c, name, opts, d.上限 || 0));
    const value = c.数据[name] ?? '';
    const long = /背景故事|梦域|称号|说明/.test(name) || String(value).length > 70;
    const input = h(long ? 'textarea' : 'input', { value: String(value), rows: long ? 4 : undefined });
    input.addEventListener('input', (e) => { c.数据[name] = e.target.value; markDirty(); });
    return h('div', { class: 'field' }, label, input);
  }
  function chipEditor(c, name, options, max) {
    const host = h('div', { class: 'chips' });
    const draw = () => {
      clear(host);
      const arr = Array.isArray(c.数据[name]) ? c.数据[name] : (c.数据[name] ? [c.数据[name]] : []);
      c.数据[name] = arr;
      for (const v of arr) {
        host.appendChild(h('span', { class: 'chip on' }, v, h('button', { title: '移除', onclick: () => { arr.splice(arr.indexOf(v), 1); markDirty(); draw(); } }, '×')));
      }
      const avail = options.filter((o) => !arr.includes(o));
      for (const o of avail) {
        host.appendChild(h('button', { class: 'chip', onclick: () => add(o) }, o));
      }
      const custom = h('input', { placeholder: '自定义…', style: { width: '110px', padding: '2px 7px', fontSize: '11px' } });
      const addCustom = () => { const v = custom.value.trim(); if (v) add(v); };
      custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
      host.appendChild(custom);
      host.appendChild(h('button', { class: 'chip', onclick: addCustom }, '+'));
    };
    const add = (v) => {
      const arr = c.数据[name];
      if (max === 1) c.数据[name] = [v];
      else if (max > 0 && arr.length >= max) { toast('「' + name + '」最多选 ' + max + ' 项', true); return; }
      else if (!arr.includes(v)) arr.push(v);
      markDirty(); draw();
    };
    draw();
    return host;
  }
  function addCharacter() {
    const ids = new Set(chars().map((c) => c.id));
    let n = 1; while (ids.has('char' + n)) n++;
    const id = 'char' + n;
    const data = {};
    for (const d of (state.content.字段 || [])) data[d.名] = optionList(d.名).length ? [] : '';
    data.立绘 = ''; data.背景故事 = ''; data.世界 = ''; data.界 = ''; data.称号 = ''; data.梦域 = ''; data.出自作品 = '';
    data.计数初始 = { 唇舌: 0, 乳房: 0, 双手: 0, 玉足: 0, 小穴: 0, 菊穴: 0 };
    const c = { id, 类: '预设', 序: Math.max(0, ...chars().map((x) => Number(x.序) || 0)) + 1, 名: '新角色', 说明: '', 数据: data };
    chars().push(c); state.charId = id; markDirty(); renderContentTab(); toast('已新增角色，保存前可继续编辑');
  }
  function deleteCharacter(c) {
    if (c.类 === '主角') { toast('主角不能直接删除；先把另一个角色设为主角', true); return; }
    if (!confirm('删除角色「' + (c.名 || c.id) + '」？')) return;
    state.content.角色 = chars().filter((x) => x !== c);
    state.charId = chars()[0]?.id || null; markDirty(); renderContentTab();
  }

  function renderFields(host) {
    const fields = [...(state.content.字段 || [])].sort((a, b) => (a.词表序 || 0) - (b.词表序 || 0));
    const groupNames = (state.content.分组 || []).map((g) => g.名);
    const wallNames = (state.content.墙行 || []).map((w) => w.名);
    const table = h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['词表序', '名', '组', '组内序', '上限', '墙行', '墙内序', ''].map((x) => h('th', {}, x))))
    );
    const tbody = h('tbody');
    for (const f of fields) {
      const tr = h('tr');
      const num = (v, setter, nullable) => { const i = h('input', { type: 'number', value: v ?? '', class: 'mini' }); i.addEventListener('change', () => { setter(nullable && i.value === '' ? null : Number(i.value) || 0); markDirty(); }); return i; };
      const name = h('input', { value: f.名, class: 'name-input' });
      name.addEventListener('change', () => renameField(f, name.value.trim(), name));
      tr.appendChild(h('td', {}, num(f.词表序, (v) => f.词表序 = v)));
      tr.appendChild(h('td', {}, name));
      const group = h('select', {}, h('option', { value: '' }, '—'), ...groupNames.map((g) => h('option', { value: g, selected: f.组 === g }, g)));
      group.addEventListener('change', () => { f.组 = group.value; markDirty(); });
      tr.appendChild(h('td', {}, group));
      tr.appendChild(h('td', {}, num(f.组内序, (v) => f.组内序 = v)));
      const max = h('input', { type: 'number', value: f.上限 ?? 1, class: 'mini' });
      max.addEventListener('change', () => { f.上限 = Number(max.value) || 0; markDirty(); });
      tr.appendChild(h('td', {}, max));
      const wall = h('select', {}, h('option', { value: '' }, '—'), ...wallNames.map((w) => h('option', { value: w, selected: f.墙行 === w }, w)));
      wall.addEventListener('change', () => { f.墙行 = wall.value || null; markDirty(); });
      tr.appendChild(h('td', {}, wall));
      tr.appendChild(h('td', {}, num(f.墙内序, (v) => f.墙内序 = v, true)));
      tr.appendChild(h('td', {}, h('button', { class: 'danger small', onclick: () => deleteField(f) }, '删')));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('button', { class: 'small', onclick: addField }, '+ 新字段'),
      h('span', { class: 'hint' }, '上限 0 = 不限，1 = 单选。改名会同步选项与所有角色数据。')
    ));
    host.appendChild(h('div', { class: 'card', style: { overflow: 'auto' } }, table));
  }
  function renameField(f, newName, input) {
    if (!newName || newName === f.名) { input.value = f.名; return; }
    if ((state.content.字段 || []).some((x) => x !== f && x.名 === newName)) { toast('字段名重复', true); input.value = f.名; return; }
    const old = f.名;
    if (state.content.选项 && Object.prototype.hasOwnProperty.call(state.content.选项, old)) {
      const next = {};
      for (const [k, v] of Object.entries(state.content.选项)) next[k === old ? newName : k] = v;
      state.content.选项 = next;
    }
    for (const c of chars()) {
      if (c.数据 && Object.prototype.hasOwnProperty.call(c.数据, old)) {
        const entries = Object.entries(c.数据).map(([k, v]) => [k === old ? newName : k, v]);
        c.数据 = Object.fromEntries(entries);
      }
    }
    f.名 = newName; markDirty(); renderContentTab();
  }
  function addField() {
    const names = new Set((state.content.字段 || []).map((f) => f.名));
    let n = 1; while (names.has('新字段' + n)) n++;
    const name = '新字段' + n;
    const group = state.content.分组?.[0]?.名 || '';
    const groupOrder = Math.max(0, ...(state.content.字段 || []).filter((f) => f.组 === group).map((f) => Number(f.组内序) || 0)) + 1;
    const f = { 名: name, 词表序: Math.max(0, ...(state.content.字段 || []).map((x) => Number(x.词表序) || 0)) + 1, 上限: 1, 组: group, 组内序: groupOrder, 墙行: null, 墙内序: null };
    state.content.字段.push(f);
    state.content.选项 = state.content.选项 || {}; state.content.选项[name] = ['新选项'];
    for (const c of chars()) c.数据[name] = [];
    markDirty(); renderContentTab();
  }
  function deleteField(f) {
    if (!confirm('删除字段「' + f.名 + '」？所有角色里的该字段也会删除。')) return;
    state.content.字段 = (state.content.字段 || []).filter((x) => x !== f);
    if (state.content.选项) delete state.content.选项[f.名];
    for (const c of chars()) if (c.数据) delete c.数据[f.名];
    markDirty(); renderContentTab();
  }

  function renderOptions(host) {
    const fields = [...(state.content.字段 || [])].sort((a, b) => (a.词表序 || 0) - (b.词表序 || 0));
    if (!fields.length) { host.appendChild(h('div', { class: 'empty' }, '先创建字段。')); return; }
    if (!fields.some((f) => f.名 === state.optionField)) state.optionField = fields[0].名;
    const select = h('select', { style: { minWidth: '180px' } }, ...fields.map((f) => h('option', { value: f.名, selected: f.名 === state.optionField }, f.名)));
    select.addEventListener('change', () => { state.optionField = select.value; renderContentTab(); });
    const name = state.optionField;
    state.content.选项 = state.content.选项 || {};
    const arr = state.content.选项[name] = Array.isArray(state.content.选项[name]) ? state.content.选项[name] : [];
    const list = h('div', { class: 'list' });
    const draw = () => {
      clear(list);
      arr.forEach((v, i) => {
        const input = h('input', { value: v, class: 'opt-input' });
        input.addEventListener('input', () => { arr[i] = input.value; markDirty(); });
        list.appendChild(h('div', { class: 'opt-row' },
          h('span', { class: 'idx mono' }, String(i + 1).padStart(2, '0')),
          input,
          h('button', { class: 'small ghost', onclick: () => { if (i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; markDirty(); draw(); } } }, '↑'),
          h('button', { class: 'small ghost', onclick: () => { if (i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; markDirty(); draw(); } } }, '↓'),
          h('button', { class: 'small danger', onclick: () => { arr.splice(i, 1); markDirty(); draw(); } }, '删')
        ));
      });
      if (!arr.length) list.appendChild(h('div', { class: 'hint', style: { padding: '10px' } }, '这个字段还没有选项。'));
    };
    draw();
    const add = h('button', { class: 'small', onclick: () => { arr.push('新选项'); markDirty(); draw(); } }, '+ 添加选项');
    const bulk = h('button', { class: 'small ghost', onclick: () => { const text = window.prompt('每行一个选项，批量追加：'); if (text) { for (const line of text.split(/\r?\n/)) { const v = line.trim(); if (v) arr.push(v); } markDirty(); draw(); } } }, '批量追加');
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '12px' } }, h('span', { class: 'hint' }, '字段'), select, h('span', { class: 'hint' }, arr.length + ' 个选项'), h('div', { class: 'spacer' }), bulk, add));
    host.appendChild(h('div', { class: 'card' }, list));
  }

  function renderGroups(host) {
    const grid = h('div', { class: 'grid g2' });
    grid.appendChild(groupCard('分组', state.content.分组 || [], (g, name) => renameGroup(g, name), (g) => deleteGroup(g), () => addGroup()));
    grid.appendChild(groupCard('墙行', state.content.墙行 || [], (w, name) => renameWall(w, name), (w) => deleteWall(w), () => addWall(), true));
    host.appendChild(grid);
  }
  function groupCard(title, list, onRename, onDelete, onAdd, isWall) {
    const card = h('div', { class: 'card' });
    card.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('h3', { style: { margin: '0' } }, title), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: onAdd }, '+ 新增')));
    const rows = h('div', { class: 'list' });
    for (const item of [...list].sort((a, b) => (a.序 || 0) - (b.序 || 0))) {
      const used = (state.content.字段 || []).filter((f) => isWall ? f.墙行 === item.名 : f.组 === item.名).length;
      const name = h('input', { value: item.名, class: 'opt-input' });
      name.addEventListener('change', () => onRename(item, name.value.trim()));
      const order = h('input', { type: 'number', value: item.序 ?? 0, class: 'mini' });
      order.addEventListener('change', () => { item.序 = Number(order.value) || 0; markDirty(); });
      rows.appendChild(h('div', { class: 'opt-row', style: { padding: '4px 0' } },
        name, order, h('span', { class: 'hint', style: { width: '72px', textAlign: 'right' } }, used + ' 字段'),
        h('button', { class: 'small danger', onclick: () => onDelete(item) }, '删')
      ));
    }
    card.appendChild(rows);
    return card;
  }
  function renameGroup(g, name) {
    if (!name || name === g.名) return;
    if ((state.content.分组 || []).some((x) => x !== g && x.名 === name)) { toast('分组重名', true); renderContentTab(); return; }
    const old = g.名;
    for (const f of state.content.字段 || []) if (f.组 === old) f.组 = name;
    g.名 = name; markDirty(); renderContentTab();
  }
  function addGroup() { const names = new Set((state.content.分组 || []).map((g) => g.名)); let n = 1; while (names.has('新分组' + n)) n++; state.content.分组.push({ 名: '新分组' + n, 序: (state.content.分组?.length || 0) + 1 }); markDirty(); renderContentTab(); }
  function deleteGroup(g) {
    const used = (state.content.字段 || []).filter((f) => f.组 === g.名).length;
    if (used) { toast('还有 ' + used + ' 个字段在用这个分组', true); return; }
    if (!confirm('删除分组「' + g.名 + '」？')) return;
    state.content.分组 = (state.content.分组 || []).filter((x) => x !== g); markDirty(); renderContentTab();
  }
  function renameWall(w, name) {
    if (!name || name === w.名) return;
    if ((state.content.墙行 || []).some((x) => x !== w && x.名 === name)) { toast('墙行重名', true); renderContentTab(); return; }
    const old = w.名;
    for (const f of state.content.字段 || []) if (f.墙行 === old) f.墙行 = name;
    w.名 = name; markDirty(); renderContentTab();
  }
  function addWall() { const names = new Set((state.content.墙行 || []).map((w) => w.名)); let n = 1; while (names.has('新墙行' + n)) n++; state.content.墙行.push({ 名: '新墙行' + n, 序: (state.content.墙行?.length || 0) + 1 }); markDirty(); renderContentTab(); }
  function deleteWall(w) {
    const used = (state.content.字段 || []).filter((f) => f.墙行 === w.名).length;
    if (used) { toast('还有 ' + used + ' 个字段在这个墙行', true); return; }
    if (!confirm('删除墙行「' + w.名 + '」？')) return;
    state.content.墙行 = (state.content.墙行 || []).filter((x) => x !== w); markDirty(); renderContentTab();
  }

  function renderMisc(host) {
    const misc = state.content.杂项 || (state.content.杂项 = {});
    const keys = Object.keys(misc);
    if (!keys.length) { host.appendChild(h('div', { class: 'empty' }, '没有杂项。')); return; }
    if (!keys.includes(state.miscKey)) state.miscKey = keys[0];
    const list = h('div', { class: 'list' });
    for (const k of keys) {
      const v = misc[k];
      const label = Array.isArray(v) ? 'array ' + v.length : v && typeof v === 'object' ? Object.keys(v).length + ' keys' : typeof v;
      list.appendChild(h('button', { class: 'list-item' + (k === state.miscKey ? ' active' : ''), onclick: () => { state.miscKey = k; renderContentTab(); } },
        h('span', { class: 'nm' }, k), h('span', { class: 'meta' }, label)
      ));
    }
    const valueHost = h('div', { class: 'json-host' });
    const redraw = () => { clear(valueHost); valueHost.appendChild(jsonEditor(() => misc[state.miscKey], (v) => { misc[state.miscKey] = v; markDirty(); }, redraw)); };
    redraw();
    const editor = h('div', { class: 'card' },
      h('div', { class: 'row', style: { marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, state.miscKey),
        h('div', { class: 'spacer' }),
        h('button', { class: 'small danger', onclick: () => { if (confirm('删除杂项「' + state.miscKey + '」？')) { delete misc[state.miscKey]; state.miscKey = Object.keys(misc)[0] || null; markDirty(); renderContentTab(); } } }, '删除此项')
      ),
      valueHost
    );
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('span', { class: 'hint' }, '杂项按 key 编辑；数组/对象可直接增删节点。'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'small', onclick: () => { const k = window.prompt('新杂项 key：'); if (!k) return; if (Object.prototype.hasOwnProperty.call(misc, k)) { toast('key 已存在', true); return; } misc[k] = ''; state.miscKey = k; markDirty(); renderContentTab(); } }, '+ 新 key')
    ));
    host.appendChild(h('div', { class: 'content-grid' }, h('div', { class: 'card', style: { padding: '10px' } }, list), editor));
  }

  function jsonEditor(get, set, redraw) {
    const value = get();
    const box = h('div', { class: 'json-node' });
    if (Array.isArray(value)) {
      const tools = h('div', { class: 'json-tools' },
        h('span', { class: 'hint' }, '数组 · ' + value.length),
        h('button', { class: 'small ghost', onclick: () => { value.push(''); markDirty(); redraw(); } }, '+ 文本'),
        h('button', { class: 'small ghost', onclick: () => { value.push(0); markDirty(); redraw(); } }, '+ 数字'),
        h('button', { class: 'small ghost', onclick: () => { value.push({}); markDirty(); redraw(); } }, '+ 对象')
      );
      box.appendChild(tools);
      value.forEach((item, i) => {
        const row = h('div', { class: 'json-row' },
          h('div', { class: 'json-key mono' }, '[' + i + ']'),
          h('div', { class: 'json-val' }, jsonEditor(() => value[i], (v) => { value[i] = v; markDirty(); }, redraw)),
          h('button', { class: 'small danger', onclick: () => { value.splice(i, 1); markDirty(); redraw(); } }, '×')
        );
        box.appendChild(row);
      });
      return box;
    }
    if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      box.appendChild(h('div', { class: 'json-tools' }, h('span', { class: 'hint' }, '对象 · ' + keys.length)));
      for (const k of keys) {
        const keyInput = h('input', { class: 'json-key-input mono', value: k });
        keyInput.addEventListener('change', () => {
          const nk = keyInput.value.trim();
          if (!nk || nk === k) { keyInput.value = k; return; }
          if (Object.prototype.hasOwnProperty.call(value, nk)) { toast('key 重复', true); keyInput.value = k; return; }
          const entries = Object.entries(value).map(([x, v]) => [x === k ? nk : x, v]);
          const next = Object.fromEntries(entries);
          for (const x of Object.keys(value)) delete value[x];
          Object.assign(value, next);
          markDirty(); redraw();
        });
        box.appendChild(h('div', { class: 'json-row' },
          keyInput,
          h('div', { class: 'json-val' }, jsonEditor(() => value[k], (v) => { value[k] = v; markDirty(); }, redraw)),
          h('button', { class: 'small danger', onclick: () => { delete value[k]; markDirty(); redraw(); } }, '×')
        ));
      }
      const nk = h('input', { placeholder: '新 key', class: 'json-key-input mono' });
      box.appendChild(h('div', { class: 'json-tools' }, nk, h('button', { class: 'small ghost', onclick: () => { const k = nk.value.trim(); if (!k) return; if (Object.prototype.hasOwnProperty.call(value, k)) { toast('key 重复', true); return; } value[k] = ''; markDirty(); redraw(); } }, '+ 字段')));
      return box;
    }
    if (typeof value === 'string') {
      const ta = h('textarea', { class: 'json-str', rows: Math.min(8, Math.max(2, value.split('\n').length)), value: value });
      ta.addEventListener('input', () => set(ta.value));
      box.appendChild(ta);
      return box;
    }
    if (typeof value === 'number') {
      const i = h('input', { type: 'number', value: value });
      i.addEventListener('input', () => set(Number(i.value) || 0));
      box.appendChild(i);
      return box;
    }
    if (typeof value === 'boolean') {
      const c = h('input', { type: 'checkbox', checked: value });
      c.addEventListener('change', () => set(c.checked));
      box.appendChild(h('label', { class: 'checkline' }, c, value ? 'true' : 'false'));
      return box;
    }
    box.appendChild(h('div', { class: 'hint' }, '空值'));
    const b = h('button', { class: 'small ghost', onclick: () => { set(''); markDirty(); redraw(); } }, '设为文本');
    box.appendChild(b);
    return box;
  }

  function renderRawContent(host) {
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: JSON.stringify(state.content, null, 2) });
    ta.addEventListener('input', () => { markDirty(); });
    const save = h('button', { class: 'primary small', onclick: () => {
      try { state.content = JSON.parse(ta.value); state.charId = state.content.角色?.[0]?.id || null; markDirty(); saveContent(null); }
      catch (e) { toast('JSON 解析失败：' + e.message, true); }
    } }, '解析并保存');
    host.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'hint' }, '整份 content.json。保存前服务端会跑内容校验。'), h('div', { class: 'spacer' }), save));
    host.appendChild(ta);
  }
  async function saveContent(btn) {
    if (!state.content) return;
    busy(btn, true, '保存中…');
    try {
      await api('/mmd/api/project/' + state.slug + '/content', { method: 'POST', body: { content: state.content } });
      state.content = JSON.parse(JSON.stringify(state.content));
      state.dirty = false;
      state.summary.content = state.summary.content || {};
      state.summary.content.角色 = state.content.角色.length;
      state.summary.content.字段 = state.content.字段.length;
      state.summary.content.选项 = Object.values(state.content.选项 || {}).flat().length;
      state.summary.content.分组 = state.content.分组.length;
      state.summary.content.墙行 = state.content.墙行.length;
      if (!state.content.角色?.some((c) => c.id === state.charId)) state.charId = state.content.角色?.[0]?.id || null;
      toast('内容数据已保存');
      renderContentTab();
    } catch (e) { toast('保存失败', true); showError('内容数据校验失败', e.message); }
    finally { busy(btn, false); }
  }

  // ---------- files ----------
  async function renderFilesTab() {
    const view = clear($('#view'));
    view.appendChild(h('div', { class: 'empty' }, '正在读取文件树…'));
    try {
      if (!state.tree) state.tree = (await api('/mmd/api/project/' + state.slug + '/tree?path=')).tree;
      renderFiles(view);
    } catch (e) { clear(view).appendChild(h('div', { class: 'empty' }, '读取文件树失败：' + e.message)); }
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
          const node = h('div', { class: 'node', onclick: () => { kids.style.display = kids.style.display === 'none' ? '' : 'none'; } }, h('span', { class: 'ic' }, '▾'), h('span', {}, n.name));
          host.appendChild(node); host.appendChild(kids); drawTree(n.children || [], kids, depth + 1);
        } else {
          const active = state.filePath === n.path;
          host.appendChild(h('div', { class: 'node' + (active ? ' active' : ''), onclick: () => openFile(n) },
            h('span', { class: 'ic' }, TEXT_RE.test(n.name) ? '·' : '×'), h('span', {}, n.name), h('span', { class: 'dim', style: { marginLeft: 'auto', fontSize: '10px' } }, bytes(n.bytes))
          ));
        }
      }
    };
    drawTree(state.tree, treeHost);
    left.appendChild(treeHost);
    const right = h('div', { class: 'card' });
    if (!state.filePath) right.appendChild(h('div', { class: 'empty-card' }, '点左侧文本文件查看/编辑。只用 src/ 下白名单文件可保存。'));
    else {
      const ok = WHITELIST_RE.test(state.filePath);
      const pathLabel = h('span', { class: 'path mono' }, state.filePath);
      const save = h('button', { class: 'primary small', disabled: !ok, onclick: () => saveFile(save) }, ok ? '保存' : '只读');
      const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.fileText ?? '' });
      ta.addEventListener('input', () => { state.fileText = ta.value; state.fileDirty = true; markDirty(); });
      right.appendChild(h('div', { class: 'editor-head' }, h('h2', {}, '文件编辑'), pathLabel, h('div', { class: 'spacer' }), ok ? h('span', { class: 'hint' }, '白名单') : h('span', { class: 'hint' }, '只读'), save));
      if (!ok) right.appendChild(h('div', { class: 'notice' }, '该文件不在写入白名单：人设、开场白、世界书、内容数据、sbk.config.json、src/presets/*.json。'));
      right.appendChild(ta);
      state.saveAction = ok ? () => saveFile(save) : null;
    }
    view.appendChild(h('div', { class: 'split wide' }, left, right));
  }
  async function openFile(n) {
    if (!TEXT_RE.test(n.name)) { toast('二进制/媒体文件请到资产页查看', true); return; }
    if (n.bytes > 3 * 1024 * 1024) { toast('文件超过 3MB，工作台不打开', true); return; }
    try {
      const f = await api('/mmd/api/project/' + state.slug + '/file?path=' + encodeURIComponent(n.path));
      state.filePath = n.path; state.fileText = f.content; state.fileDirty = false; state.dirty = false;
      renderFilesTab();
    } catch (e) { toast(e.message, true); }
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

  // ---------- assets ----------
  async function renderAssetsTab() {
    const view = clear($('#view'));
    view.appendChild(h('div', { class: 'empty' }, '正在读取资产…'));
    try {
      if (!state.assets) state.assets = (await api('/mmd/api/project/' + state.slug + '/assets')).assets;
      if (!state.artwork) state.artwork = (await api('/mmd/api/project/' + state.slug + '/artwork')).items || [];
      renderAssets(view);
    } catch (e) { clear(view).appendChild(h('div', { class: 'empty' }, '读取资产失败：' + e.message)); }
  }
  const ASSET_TYPE_LABELS = { image: '图片', audio: '音频', video: '视频', other: '其他' };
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
  function artThumb(item) {
    const type = assetTypeOf(item);
    const s = String(item && item.src || '');
    const icon = (ch) => h('div', { class: 'art-thumb', style: { display: 'grid', placeItems: 'center', fontSize: '18px' } }, ch);
    if (type === 'audio') return icon('♫');
    if (type === 'video') return icon('▶');
    if (type === 'image') {
      if (/^https?:|^data:/i.test(s)) return h('img', { class: 'art-thumb', src: s, alt: '' });
      return h('img', { class: 'art-thumb', src: assetUrl(s), alt: '' });
    }
    return icon('▤');
  }
  function artworkCard() {
    const items = state.artwork || [];
    const card = h('div', { class: 'card', style: { marginTop: '12px' } },
      h('div', { class: 'row' },
        h('h3', { style: { margin: '0' } }, '资产表'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, items.length + ' 条 · 图片可用 {{art:名}}，音视频只登记地址')
      )
    );
    const list = h('div', { style: { marginTop: '6px' } });
    if (!items.length) list.appendChild(h('div', { class: 'hint' }, '还没有资产。上传文件或填外链；按扩展名自动分到图片 / 音频 / 视频 / 其他。'));
    for (const type of ['image', 'audio', 'video', 'other']) {
      const group = items.map((item, index) => ({ item, index })).filter((x) => assetTypeOf(x.item) === type);
      if (!group.length) continue;
      list.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } },
        h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type]),
        h('span', { class: 'hint' }, group.length + ' 条')
      ));
      for (const { item, index } of group) {
        list.appendChild(h('div', { class: 'art-row' },
          artThumb(item),
          h('div', { class: 'art-name' }, item.name || '(未命名)'),
          h('div', { class: 'art-src' }, item.src || ''),
          h('button', { class: 'small danger', onclick: async () => {
            state.artwork = items.filter((_, i) => i !== index);
            await saveArtwork();
          } }, '删除')
        ));
      }
    }
    card.appendChild(list);

    const nameInput = h('input', { placeholder: '名字，如 邻居 / BGM' });
    const urlInput = h('input', { placeholder: '外链 https://… 或 assets/…' });
    const addBtn = h('button', { class: 'small', onclick: async () => {
      const name = nameInput.value.trim();
      const src = urlInput.value.trim();
      if (!name || !src) { toast('名字和地址都要填', true); return; }
      state.artwork = [...items, { name, src }];
      await saveArtwork();
    } }, '添加外链');
    const fileInput = h('input', { type: 'file', accept: 'image/*,audio/*,video/*', style: { maxWidth: '190px' }, onchange: async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) await uploadArt(file);
    } });
    card.appendChild(h('div', { class: 'art-form' }, nameInput, urlInput, addBtn, fileInput));
    return card;
  }
  async function saveArtwork() {
    await api('/mmd/api/project/' + state.slug + '/artwork', { method: 'POST', body: { items: state.artwork || [] } });
    state.assets = null;
    await renderAssetsTab();
    toast('资产表已保存');
  }
  async function uploadArt(file) {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    try {
      const up = await api('/mmd/api/project/' + state.slug + '/upload', { method: 'POST', body: { name: file.name, data } });
      const name = file.name.replace(/\.[^.]+$/, '');
      state.artwork = [...(state.artwork || []), { name, src: up.path }];
      await saveArtwork();
    } catch (e) { toast('上传失败：' + e.message, true); }
  }
  function assetUrl(p) { return '/mmd/asset/' + state.slug + '/' + p.split('/').map(encodeURIComponent).join('/'); }
  function renderAssets(view) {
    clear(view);
    const groups = new Map();
    for (const a of state.assets || []) {
      const parts = a.path.split('/');
      const cat = parts.length > 2 ? parts[1] : 'other';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(a);
    }
    view.appendChild(h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('span', { class: 'hint' }, (state.assets || []).length + ' 个文件 · ' + bytes((state.assets || []).reduce((s, a) => s + a.bytes, 0))),
      h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: async () => { state.assets = null; state.artwork = null; await renderAssetsTab(); } }, '刷新')
    ));
    view.appendChild(artworkCard());
    if (!(state.assets || []).length) { view.appendChild(h('div', { class: 'empty', style: { marginTop: '10px' } }, 'assets/ 里还没有文件。')); return; }
    for (const [cat, items] of groups) {
      view.appendChild(h('h3', { style: { marginTop: '16px' } }, cat + ' · ' + items.length));
      const grid = h('div', { class: 'asset-grid' });
      for (const a of items) {
        const name = a.path.split('/').pop();
        const isImg = /\.(png|jpe?g|webp|gif)$/i.test(name);
        const isVid = /\.mp4$/i.test(name);
        const isAudio = /\.mp3$/i.test(name);
        const card = h('div', { class: 'asset', onclick: () => openAsset(a, isImg, isVid, isAudio) });
        if (isImg) card.appendChild(h('img', { src: assetUrl(a.path), loading: 'lazy', alt: name }));
        else if (isVid) card.appendChild(h('div', { class: 'asset-ph' }, '▶'));
        else if (isAudio) card.appendChild(h('div', { class: 'asset-ph' }, '♫'));
        else card.appendChild(h('div', { class: 'asset-ph' }, 'TXT'));
        card.appendChild(h('span', { class: 'ab' }, bytes(a.bytes)));
        card.appendChild(h('div', { class: 'am', title: a.path }, name));
        grid.appendChild(card);
      }
      view.appendChild(grid);
    }
  }
  function openAsset(a, isImg, isVid, isAudio) {
    const name = a.path.split('/').pop();
    const content = h('div');
    if (isImg) content.appendChild(h('img', { src: assetUrl(a.path), style: { maxWidth: '70vw', maxHeight: '72vh', borderRadius: '8px' } }));
    else if (isVid) content.appendChild(h('video', { src: assetUrl(a.path), controls: true, autoplay: true, style: { maxWidth: '70vw', maxHeight: '72vh' } }));
    else if (isAudio) content.appendChild(h('audio', { src: assetUrl(a.path), controls: true, autoplay: true, style: { width: '420px' } }));
    else {
      content.appendChild(h('div', { class: 'hint' }, '正在读取文本…'));
      fetch(assetUrl(a.path)).then((r) => r.text()).then((t) => { clear(content); content.appendChild(h('pre', { class: 'terminal', style: { maxHeight: '60vh' } }, t.slice(0, 20000))); }).catch((e) => { clear(content).appendChild(h('div', { class: 'terminal' }, e.message)); });
    }
    openModal(frag(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('h2', { style: { margin: '0', fontSize: '15px' } }, name), h('div', { class: 'spacer' }), h('a', { class: 'tag', href: assetUrl(a.path), target: '_blank' }, '新窗口打开')), content));
  }

  // ---------- wiring ----------
  function init() {
    $('#btn-build').addEventListener('click', (e) => doBuild(e.currentTarget));
    $('#btn-check').addEventListener('click', (e) => doCheck(e.currentTarget));
    $('#btn-preview').addEventListener('click', (e) => doPreview(e.currentTarget));
    $('#refresh').addEventListener('click', () => loadProjects(false));
    for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => switchTab(b.dataset.tab));
    $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (state.saveAction) { e.preventDefault(); state.saveAction(); }
      }
    });
    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
    const rootSel = $('#root-select');
    const switchRoot = async (value) => {
      state.root = value;
      if (state.root && !state.roots.includes(state.root)) state.roots = [state.root, ...state.roots];
      localStorage.setItem('mmd.workbench.root', state.root);
      state.slug = null; state.summary = null; state.projects = []; state.assets = null; state.artwork = null;
      renderRootSelect();
      await loadProjects(false);
    };
    if (rootSel) rootSel.addEventListener('change', (e) => switchRoot(e.target.value));
    const go = $('#root-go');
    if (go) go.addEventListener('click', async () => {
      const value = ($('#root-path').value || '').trim();
      if (!value) { toast('先填工作区绝对路径', true); return; }
      await switchRoot(value);
    });
    loadRoots().then(() => loadProjects(false));
  }
  init();
})();
